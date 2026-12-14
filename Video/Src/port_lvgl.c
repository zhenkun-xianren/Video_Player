#include "device_lcd_lvgl_impl.h"
#include "port_video_devices.h"
#include "bsp_video.h"
#include "lvgl_widgets_trace.h"
#include "bsp_lcd.h"
#include "bsp_sdram.h"
#include "bsp_boot.h"
#include "lvgl/lvgl.h"
#if LVGL_FRAME_PIPELINE
#include "core/lv_global.h"
#include "display/lv_display_private.h"
#include "misc/lv_area_private.h"
#endif
#include <stddef.h>
#include <string.h>

#define TOUCH_POLL_MS        16U
#define STRIP_WIDTH         800U
#define CACHE_LINE_BYTES     32U
#define RGB565_BYTES          2U
#define PEAK_WINDOW_US  1000000UL
#define FPS_SCALE      1000000000ULL

/* 条带分布在 AXI 与 D2 SRAM，CPU 和 DMA2D 可以同时访问不同的存储体。 */
#define STRIP_BYTES (STRIP_WIDTH * LVGL_STRIP_ROWS * RGB565_BYTES)
__attribute__((aligned(CACHE_LINE_BYTES))) static uint8_t s_strip_axi[STRIP_BYTES];
__attribute__((aligned(CACHE_LINE_BYTES), section(".bss.lvgl_d2_strip")))
static uint8_t s_strip_d2[STRIP_BYTES];

#if LVGL_FRAME_PIPELINE
#define FRAME_BUFFERS 3U
#define SYNC_TILE_WIDTH 32U
#define SYNC_TILE_HEIGHT 16U
#define SYNC_ROWS (BSP_LCD_HEIGHT / SYNC_TILE_HEIGHT)
#define SYNC_COLUMNS (BSP_LCD_WIDTH / SYNC_TILE_WIDTH)
#define SYNC_FULL_ROW ((1UL << SYNC_COLUMNS) - 1UL)
#define PRESENT_TIMEOUT_MS 40U

_Static_assert(BSP_LCD_WIDTH % SYNC_TILE_WIDTH == 0U &&
               BSP_LCD_HEIGHT % SYNC_TILE_HEIGHT == 0U && SYNC_COLUMNS < 32U,
               "Sync tiles must cover the full RGB565 frame");

#define EXACT_DAMAGE_RECTS LV_INV_BUF_SIZE
#define DMA2D_RECT_COST_PIXELS 512U
typedef struct
{
    lv_area_t area[EXACT_DAMAGE_RECTS];
    uint8_t count;
    bool overflow;
} FrameDamage;

typedef struct
{
    uint32_t stale[FRAME_BUFFERS][SYNC_ROWS];
    uint32_t dirty[SYNC_ROWS];
    FrameDamage frame_damage[FRAME_BUFFERS];
    FrameDamage sync_damage;
    uint8_t scan_buffer;
    uint8_t latest_buffer;
    uint8_t render_buffer;
    bool pending;
    uint32_t queued_ms;
    uint32_t queued_work;
    bool tail_copy_pending;
    uint32_t tail_render_start;
} LvglPipeline;
#endif

/* LVGL 的全局调度器和板载 DMA 条带仅对应一套实体显示端口。 */
typedef struct
{
    LcdLvglDevice device;
    LcdVideoDevice *video;
    TouchDevice *touch;
    lv_display_t *display;
    LcdResult result;
#if !LVGL_FRAME_PIPELINE
    bool front_second;
#endif
    uint32_t frame_begin;
    uint32_t cycles_per_us;
    uint32_t window_begin;
    uint32_t window_frames;
    LcdLvglStats stats;
#if LVGL_FRAME_PIPELINE
    LvglPipeline pipeline;
#endif
} PortLvgl;

static PortLvgl s_port_lvgl;

/** @brief 转换 LVGL 的含边界矩形。 @param area 已裁剪的 LVGL 区域。
 *  @return 显示接口的矩形。 */
static LcdVideoRect ToRect(const lv_area_t *area)
{
    LcdVideoRect rect = {
        .x = (uint16_t)area->x1, .y = (uint16_t)area->y1,
        .width = (uint16_t)lv_area_get_width(area),
        .height = (uint16_t)lv_area_get_height(area)
    };
    return rect;
}

/** @brief 记录本帧布局、同步、绘制及搬运的开始时间。
 *  @param event LVGL 刷新开始事件。 */
static void PrepareRender(lv_event_t *event)
{
    (void)event;
    s_port_lvgl.frame_begin = BspVideo_Cycles();
}

#if !LVGL_FRAME_PIPELINE
/** @brief 将 LVGL 算出的未覆盖旧区域从前缓冲同步到后缓冲。
 *  @param display LVGL 显示对象。 @param area 需要同步的区域。 */
static void SyncFrame(lv_display_t *display, const lv_area_t *area)
{
    (void)display;
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        LcdVideoRect rect = ToRect(area);
        s_port_lvgl.result = DevLcdVideo_Copy(s_port_lvgl.video, !s_port_lvgl.front_second, &rect, NULL, 0U);
    }
}

#endif

/** @brief 等待上一条带的 DMA2D 搬运。 @param display 正在刷新的 LVGL 对象。 */
static void WaitFlush(lv_display_t *display)
{
    (void)display;
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        LVW_BEGIN(wait);
        s_port_lvgl.result = DevLcdVideo_WaitCopy(s_port_lvgl.video);
        LVW_END(wait, LVW_DMA_WAIT);
    }
}

/** @brief 统计经 LTDC 垂直消隐确认的帧。
 *  @param work_us 本帧刷新准备时间，单位微秒。 @param now 当前 CPU 周期计数。 */
static void RecordFrame(uint32_t work_us, uint32_t now)
{
    ++s_port_lvgl.stats.frames;
    s_port_lvgl.stats.present_cycle = now;
    s_port_lvgl.stats.prepare_total_us += work_us;
    if (work_us > s_port_lvgl.stats.prepare_max_us)
    {
        s_port_lvgl.stats.prepare_max_us = work_us;
    }
    if (s_port_lvgl.stats.frames == 1U)
    {
        s_port_lvgl.window_begin = now;
        return;
    }

    ++s_port_lvgl.window_frames;
    uint32_t elapsed_cycles = now - s_port_lvgl.window_begin;
    if (elapsed_cycles >= s_port_lvgl.cycles_per_us * PEAK_WINDOW_US)
    {
        uint32_t fps = (uint32_t)(s_port_lvgl.window_frames * FPS_SCALE * s_port_lvgl.cycles_per_us / elapsed_cycles);
        if (fps > s_port_lvgl.stats.peak_fps_milli)
        {
            s_port_lvgl.stats.peak_fps_milli = fps;
        }
        s_port_lvgl.window_begin = now;
        s_port_lvgl.window_frames = 0U;
    }
}

#if LVGL_FRAME_PIPELINE
static void FinishTailCopy(bool wait);

/**
 * @brief 确认挂起的 LTDC 地址更新，超时则记下错误。
 */

static void PollPresent(void)
{
    if (!s_port_lvgl.pipeline.pending || s_port_lvgl.result != LCD_RESULT_OK)
    {
        return;
    }
    if (DevLcdVideo_Latched(s_port_lvgl.video))
    {
        s_port_lvgl.pipeline.pending = false;
        s_port_lvgl.pipeline.scan_buffer = s_port_lvgl.pipeline.latest_buffer;
        RecordFrame(s_port_lvgl.pipeline.queued_work, BspLcd_ReloadCycle());
    }
    else if (BspBoot_TickMs() - s_port_lvgl.pipeline.queued_ms >= PRESENT_TIMEOUT_MS)
    {
        s_port_lvgl.result = LCD_RESULT_FRAME_TIMEOUT;
    }
}

static uint32_t TileSpan(uint32_t first, uint32_t end)
{
    return ((1UL << end) - 1UL) & ~((1UL << first) - 1UL);
}

/**
 * @brief 标记 LVGL 当前刷新覆盖的同步图块。
 * @param display 显示或 LVGL 端口句柄。
 * @param covered 用于接收刷新图块掩码的行数组。
 */

static void MarkTiles(const lv_display_t *display, uint32_t covered[SYNC_ROWS])
{
    memset(s_port_lvgl.pipeline.dirty, 0, sizeof(s_port_lvgl.pipeline.dirty));
    for (uint32_t i = 0U; i < display->inv_p; ++i)
    {
        if (display->inv_area_joined[i])
        {
            continue;
        }
        const lv_area_t *area = &display->inv_areas[i];
        const uint32_t first = (uint32_t)area->x1 / SYNC_TILE_WIDTH;
        const uint32_t end = (uint32_t)area->x2 / SYNC_TILE_WIDTH + 1U;
        const uint32_t whole_first = ((uint32_t)area->x1 + SYNC_TILE_WIDTH - 1U) / SYNC_TILE_WIDTH;
        const uint32_t whole_end = ((uint32_t)area->x2 + 1U) / SYNC_TILE_WIDTH;
        const uint32_t dirty = TileSpan(first, end);
        const uint32_t whole = whole_end > whole_first ? TileSpan(whole_first, whole_end) : 0U;
        for (uint32_t row = (uint32_t)area->y1 / SYNC_TILE_HEIGHT;
             row <= (uint32_t)area->y2 / SYNC_TILE_HEIGHT; ++row)
        {
            s_port_lvgl.pipeline.dirty[row] |= dirty;
            if (row * SYNC_TILE_HEIGHT >= (uint32_t)area->y1 &&
                (row + 1U) * SYNC_TILE_HEIGHT <= (uint32_t)area->y2 + 1U)
            {
                covered[row] |= whole;
            }
        }
    }
}

/* Copy only stale tiles that this render will not fully overwrite. Merge runs
   across rows before starting DMA2D to keep transfers large. */
/**
 * @brief 将未被本轮刷新覆盖的图块同步到目标缓冲。
 * @param tiles 待同步图块的掩码行数组。
 */

static void SyncTiles(uint32_t tiles[SYNC_ROWS])
{
    for (uint32_t row = 0U; row < SYNC_ROWS && s_port_lvgl.result == LCD_RESULT_OK; ++row)
    {
        while (tiles[row] != 0U && s_port_lvgl.result == LCD_RESULT_OK)
        {
            const uint32_t first = (uint32_t)__builtin_ctz(tiles[row]);
            const uint32_t end = (uint32_t)__builtin_ctz(~(tiles[row] | ((1UL << first) - 1UL)));
            const uint32_t run = TileSpan(first, end);
            uint32_t next = row;
            do
            {
                tiles[next++] &= ~run;
            } while (next < SYNC_ROWS && (tiles[next] & run) == run);

            const LcdVideoRect rect = {
                .x = (uint16_t)(first * SYNC_TILE_WIDTH),
                .y = (uint16_t)(row * SYNC_TILE_HEIGHT),
                .width = (uint16_t)((end - first) * SYNC_TILE_WIDTH),
                .height = (uint16_t)((next - row) * SYNC_TILE_HEIGHT)
            };
            s_port_lvgl.result = DevLcdVideo_CopyTo(s_port_lvgl.video, s_port_lvgl.pipeline.render_buffer, s_port_lvgl.pipeline.latest_buffer, &rect, NULL, 0U);
            WaitFlush(NULL);
        }
    }
}

/**
 * @brief 记录指定缓冲缺失的原始刷新区域。
 * @param buffer 图形流水线中的缓冲编号。
 * @param display 显示或 LVGL 端口句柄。
 */

static void TrackDamage(uint8_t buffer, const lv_display_t *display)
{
    FrameDamage *damage = &s_port_lvgl.pipeline.frame_damage[buffer];
    if (buffer == s_port_lvgl.pipeline.render_buffer)
    {
        damage->count = 0U;
        damage->overflow = false;
        return;
    }

    for (uint32_t i = 0U; i < display->inv_p && !damage->overflow; ++i)
    {
        if (display->inv_area_joined[i])
        {
            continue;
        }
        const lv_area_t *next = &display->inv_areas[i];
        bool covered = false;
        for (uint8_t j = 0U; j < damage->count && !covered; ++j)
        {
            if (lv_area_is_in(next, &damage->area[j], 0))
            {
                covered = true;
            }
            else if (lv_area_is_in(&damage->area[j], next, 0))
            {
                damage->area[j] = damage->area[--damage->count];
                --j;
            }
        }
        if (!covered)
        {
            if (damage->count == EXACT_DAMAGE_RECTS)
            {
                damage->overflow = true;
            }
            else
            {
                damage->area[damage->count++] = *next;
            }
        }
    }
}

/* Exact rectangles avoid copying a full tile around small repeated redraws. */
/**
 * @brief 尝试通过精确矩形同步更新，必要时允许图块同步。
 * @param display 显示或 LVGL 端口句柄。
 * @param tile_pixels 图块同步需要搬运的像素数。
 * @return 使用精确矩形完成同步时为 true。
 */

static bool SyncExactDamage(const lv_display_t *display, uint32_t tile_pixels)
{
    const FrameDamage *damage = &s_port_lvgl.pipeline.frame_damage[s_port_lvgl.pipeline.render_buffer];
    if (damage->overflow)
    {
        return false;
    }
    s_port_lvgl.pipeline.sync_damage.count = damage->count;
    memcpy(s_port_lvgl.pipeline.sync_damage.area, damage->area, damage->count * sizeof(damage->area[0]));

    for (uint32_t i = 0U; i < display->inv_p; ++i)
    {
        if (display->inv_area_joined[i])
        {
            continue;
        }
        uint32_t j = 0U;
        while (j < s_port_lvgl.pipeline.sync_damage.count)
        {
            lv_area_t remaining[4];
            int8_t count = lv_area_diff(remaining, &s_port_lvgl.pipeline.sync_damage.area[j], &display->inv_areas[i]);
            if (count < 0)
            {
                ++j;
                continue;
            }
            if (count == 0)
            {
                s_port_lvgl.pipeline.sync_damage.area[j] = s_port_lvgl.pipeline.sync_damage.area[--s_port_lvgl.pipeline.sync_damage.count];
                continue;
            }
            if (s_port_lvgl.pipeline.sync_damage.count + (uint32_t)count - 1U > EXACT_DAMAGE_RECTS)
            {
                return false;
            }
            s_port_lvgl.pipeline.sync_damage.area[j++] = remaining[0];
            for (int8_t k = 1; k < count; ++k)
            {
                s_port_lvgl.pipeline.sync_damage.area[s_port_lvgl.pipeline.sync_damage.count++] = remaining[k];
            }
        }
    }

    uint32_t cost = s_port_lvgl.pipeline.sync_damage.count * DMA2D_RECT_COST_PIXELS;
    for (uint32_t i = 0U; i < s_port_lvgl.pipeline.sync_damage.count; ++i)
    {
        cost += (uint32_t)lv_area_get_size(&s_port_lvgl.pipeline.sync_damage.area[i]);
    }
    if (cost > tile_pixels)
    {
        return false;
    }
    for (uint32_t i = 0U; i < s_port_lvgl.pipeline.sync_damage.count && s_port_lvgl.result == LCD_RESULT_OK; ++i)
    {
        const LcdVideoRect rect = ToRect(&s_port_lvgl.pipeline.sync_damage.area[i]);
        s_port_lvgl.result = DevLcdVideo_CopyTo(s_port_lvgl.video, s_port_lvgl.pipeline.render_buffer, s_port_lvgl.pipeline.latest_buffer, &rect, NULL, 0U);
        WaitFlush(NULL);
    }
    return true;
}

static void ReadyPipelineRefresh(lv_event_t *event)
{
    lv_display_t *display = lv_event_get_current_target(event);
    if (display->inv_p == 1U)
    {
        lv_timer_ready(lv_display_get_refr_timer(display));
    }
}

/**
 * @brief 准备将要渲染的目标缓冲和同步范围。
 * @param event LVGL 渲染事件。
 */

static void BeginPipelineRender(lv_event_t *event)
{
    LVW_BEGIN(sync);
    PollPresent();
    FinishTailCopy(true);
    if (s_port_lvgl.result != LCD_RESULT_OK)
    {
        LVW_END(sync, LVW_SYNC);
        return;
    }
    uint32_t covered[SYNC_ROWS] = {0};
    lv_display_t *display = lv_event_get_current_target(event);
    MarkTiles(display, covered);

    uint32_t best_cost = UINT32_MAX;
    for (uint8_t buffer = 0U; buffer < FRAME_BUFFERS; ++buffer)
    {
        if (buffer == s_port_lvgl.pipeline.scan_buffer || buffer == s_port_lvgl.pipeline.latest_buffer)
        {
            continue;
        }
        uint32_t cost = 0U;
        for (uint32_t row = 0U; row < SYNC_ROWS; ++row)
        {
            cost += (uint32_t)__builtin_popcount(s_port_lvgl.pipeline.stale[buffer][row] & ~covered[row]);
        }
        if (cost < best_cost)
        {
            s_port_lvgl.pipeline.render_buffer = buffer;
            best_cost = cost;
        }
    }

    if (best_cost == 0U || SyncExactDamage(display, best_cost * SYNC_TILE_WIDTH * SYNC_TILE_HEIGHT))
    {
        LVW_END(sync, LVW_SYNC);
        return;
    }
    uint32_t tiles[SYNC_ROWS];
    for (uint32_t row = 0U; row < SYNC_ROWS; ++row)
    {
        tiles[row] = s_port_lvgl.pipeline.stale[s_port_lvgl.pipeline.render_buffer][row] & ~covered[row];
    }
    SyncTiles(tiles);
    LVW_END(sync, LVW_SYNC);
}

/**
 * @brief 把本轮绘制的帧排入待扫描队列。
 * @param work_us 本帧准备耗时，单位微秒。
 */

static void QueuePipelineFrame(uint32_t work_us)
{
    LVW_BEGIN(queue_wait);
    do
    {
        PollPresent();
    } while (s_port_lvgl.pipeline.pending && s_port_lvgl.result == LCD_RESULT_OK);
    LVW_END(queue_wait, LVW_QUEUE);
    if (s_port_lvgl.result != LCD_RESULT_OK)
    {
        return;
    }

    s_port_lvgl.result = DevLcdVideo_Queue(s_port_lvgl.video, s_port_lvgl.pipeline.render_buffer);
    if (s_port_lvgl.result != LCD_RESULT_OK)
    {
        return;
    }
    s_port_lvgl.pipeline.latest_buffer = s_port_lvgl.pipeline.render_buffer;
    s_port_lvgl.pipeline.queued_work = work_us;
    s_port_lvgl.pipeline.queued_ms = BspBoot_TickMs();
    s_port_lvgl.pipeline.pending = true;
}

/**
 * @brief 更新当前流水线各帧缓冲的脏区记录。
 * @param display 显示或 LVGL 端口句柄。
 */

static void TrackPipelineFrame(const lv_display_t *display)
{
    for (uint8_t buffer = 0U; buffer < FRAME_BUFFERS; ++buffer)
    {
        TrackDamage(buffer, display);
    }
    for (uint32_t row = 0U; row < SYNC_ROWS; ++row)
    {
        for (uint8_t buffer = 0U; buffer < FRAME_BUFFERS; ++buffer)
        {
            s_port_lvgl.pipeline.stale[buffer][row] = buffer == s_port_lvgl.pipeline.render_buffer ? 0U : s_port_lvgl.pipeline.stale[buffer][row] | s_port_lvgl.pipeline.dirty[row];
        }
    }
}

/* Poll after the final strip so animation and input work can run during the transfer. */
/**
 * @brief 处理末条带传输，完成后将帧排队。
 * @param wait 是否阻塞等待条带搬运结束。
 */

static void FinishTailCopy(bool wait)
{
    if (!s_port_lvgl.pipeline.tail_copy_pending)
    {
        return;
    }
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        if (wait)
        {
            WaitFlush(s_port_lvgl.display);
        }
        else
        {
            const int copy = BspVideo_PollDma2d();
            if (copy == 0)
            {
                return;
            }
            if (copy < 0)
            {
                s_port_lvgl.result = LCD_RESULT_DMA2D;
            }
            else if (s_port_lvgl.pipeline.pending)
            {
                return;
            }
        }
    }
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        QueuePipelineFrame((BspVideo_Cycles() - s_port_lvgl.pipeline.tail_render_start) / s_port_lvgl.cycles_per_us);
    }
    s_port_lvgl.pipeline.tail_copy_pending = false;
    lv_display_flush_ready(s_port_lvgl.display);
}
#endif

/** @brief 把已渲染条带提交给 DMA2D，最后一条带完成后翻转整帧。
 *  @param display LVGL 显示对象。 @param area 本次传输的目标区。 @param pixels 源条带。 */
static void FlushStrip(lv_display_t *display, const lv_area_t *area, uint8_t *pixels)
{
#if LVGL_DMA2D_RASTER
    if (BspVideo_RasterFailed())
    {
        s_port_lvgl.result = LCD_RESULT_DMA2D;
    }
#endif
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        LcdVideoRect rect = ToRect(area);
        const lv_draw_buf_t *buffer = lv_display_get_buf_active(display);
        uint16_t pitch = (uint16_t)(buffer->header.stride / RGB565_BYTES);
#if LVGL_FRAME_PIPELINE
        s_port_lvgl.result = DevLcdVideo_CopyTo(s_port_lvgl.video, s_port_lvgl.pipeline.render_buffer, s_port_lvgl.pipeline.latest_buffer, &rect, pixels, pitch);
#else
        s_port_lvgl.result = DevLcdVideo_Copy(s_port_lvgl.video, !s_port_lvgl.front_second, &rect, pixels, pitch);
#endif
    }

    if (!lv_display_flush_is_last(display))
    {
        return;
    }

#if LVGL_FRAME_PIPELINE
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        s_port_lvgl.pipeline.tail_render_start = s_port_lvgl.frame_begin;
        TrackPipelineFrame(display);
        s_port_lvgl.pipeline.tail_copy_pending = true;
        return;
    }
#else
    WaitFlush(display);
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        const uint32_t work_us = (BspVideo_Cycles() - s_port_lvgl.frame_begin) / s_port_lvgl.cycles_per_us;
        s_port_lvgl.result = DevLcdVideo_Present(s_port_lvgl.video, !s_port_lvgl.front_second);
        if (s_port_lvgl.result == LCD_RESULT_OK)
        {
            s_port_lvgl.front_second = !s_port_lvgl.front_second;
            RecordFrame(work_us, BspVideo_Cycles());
        }
    }
#endif
    lv_display_flush_ready(display);
}

/** @brief 初始化 RGB565 屏幕、缓冲与 LVGL 的部分渲染驱动。
 *  @param self 板载端口。 @return 初始化结果。 */
static LcdResult PortLvgl_Init(LcdLvglDevice *self)
{
    (void)self;
    if (s_port_lvgl.video == NULL || DevLcdVideo_Width(s_port_lvgl.video) != STRIP_WIDTH)
    {
        return LCD_RESULT_ARGUMENT;
    }

    LcdResult result = DevLcdVideo_Init(s_port_lvgl.video);
    for (unsigned i = 0U; i < 2U && result == LCD_RESULT_OK; ++i)
    {
        result = DevLcdVideo_Fill(s_port_lvgl.video, i != 0U, 0U, 0U, DevLcdVideo_Width(s_port_lvgl.video), DevLcdVideo_Height(s_port_lvgl.video), 0U);
    }
    if (result != LCD_RESULT_OK)
    {
        return result;
    }

    result = DevLcdVideo_Scan(s_port_lvgl.video, false);
    if (result != LCD_RESULT_OK)
    {
        return result;
    }

#if LVGL_ARC_MASK_CACHE
    if (!BspSdram_EnableArcCache())
    {
        return LCD_RESULT_SDRAM;
    }
#endif
    s_port_lvgl.cycles_per_us = BspVideo_CyclesPerUs();
    lv_init();
    lv_tick_set_cb(BspBoot_TickMs);
    s_port_lvgl.display = lv_display_create(DevLcdVideo_Width(s_port_lvgl.video), DevLcdVideo_Height(s_port_lvgl.video));
    if (s_port_lvgl.display == NULL)
    {
        return LCD_RESULT_ARGUMENT;
    }

    lv_display_set_color_format(s_port_lvgl.display, LV_COLOR_FORMAT_RGB565);
    /* 链接器保留 D2 区域，等时钟启用后再初始化。 */
    memset(s_strip_d2, 0, sizeof(s_strip_d2));
    lv_display_set_buffers(s_port_lvgl.display, s_strip_axi, s_strip_d2, sizeof(s_strip_axi),
                           LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(s_port_lvgl.display, FlushStrip);
    lv_display_set_flush_wait_cb(s_port_lvgl.display, WaitFlush);
#if LVGL_FRAME_PIPELINE
#if LVGL_DMA2D_RASTER
    BspVideo_EnableStripBlend(s_strip_axi, s_strip_d2);
#endif
    for (uint32_t row = 0U; row < SYNC_ROWS; ++row)
    {
        s_port_lvgl.pipeline.stale[2][row] = SYNC_FULL_ROW;
    }
    s_port_lvgl.pipeline.frame_damage[2].overflow = true;
    BspLcd_EnableReloadTiming();
    lv_display_add_event_cb(s_port_lvgl.display, BeginPipelineRender, LV_EVENT_RENDER_START, NULL);
    lv_display_add_event_cb(s_port_lvgl.display, ReadyPipelineRefresh, LV_EVENT_REFR_REQUEST, NULL);
    /* If both timers are due, apply the animation values before painting. */
    lv_timer_t *animation = lv_anim_get_timer();
    lv_timer_t *refresh = lv_display_get_refr_timer(s_port_lvgl.display);
    if (animation != NULL && refresh != NULL)
    {
        lv_ll_move_before(&LV_GLOBAL_DEFAULT()->timer_state.timer_ll, animation, refresh);
    }
#else
    lv_display_set_sync_cb(s_port_lvgl.display, SyncFrame);
    lv_display_set_sync_wait_cb(s_port_lvgl.display, WaitFlush);
#endif
    lv_display_add_event_cb(s_port_lvgl.display, PrepareRender, LV_EVENT_REFR_START, NULL);
    return LCD_RESULT_OK;
}

/** @brief 将设备触摸状态交给 LVGL 指针驱动。
 *  @param input LVGL 输入设备。 @param data 本次采样输出。 */
static void ReadTouch(lv_indev_t *input, lv_indev_data_t *data)
{
    LVW_BEGIN(touch);
    TouchPoint point = DevTouch_Read(s_port_lvgl.touch);
    LVW_END(touch, LVW_TOUCH);
    const LcdTouchFilter *filter = lv_indev_get_user_data(input);
    if (filter != NULL && filter->sample(filter->context, point, lv_tick_get()))
    {
        /* 以抬手结束已接管的手势，并取消底层控件的点击。 */
        lv_indev_wait_release(input);
    }
    data->point.x = point.x;
    data->point.y = point.y;
    data->state = point.down ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
}

/** @brief 在屏幕就绪后初始化触摸并绑定该显示对象。
 *  @param self 板载 LVGL 端口。 @param filter 可选的手势接管回调。
 *  @return 触摸初始化状态。 */
static TouchStatus PortLvgl_InitTouch(LcdLvglDevice *self, const LcdTouchFilter *filter)
{
    (void)self;
    TouchStatus status = DevTouch_Init(s_port_lvgl.touch, DevLcdVideo_Width(s_port_lvgl.video), DevLcdVideo_Height(s_port_lvgl.video));
    if (status == TOUCH_ONLINE)
    {
        lv_indev_t *input = lv_indev_create();
        if (input == NULL)
        {
            return TOUCH_BUS_ERROR;
        }
        lv_indev_set_type(input, LV_INDEV_TYPE_POINTER);
        lv_indev_set_display(input, s_port_lvgl.display);
        lv_indev_set_user_data(input, (void *)filter);
        lv_indev_set_read_cb(input, ReadTouch);
        lv_timer_set_period(lv_indev_get_read_timer(input), TOUCH_POLL_MS);
    }
    return status;
}

/** @brief 执行触摸测试、官方 Benchmark 或总结界面的 LVGL 任务。
 *  @param self 板载端口。 @return DMA2D 或 LTDC 的首个错误。 */
static LcdResult PortLvgl_Poll(LcdLvglDevice *self)
{
    (void)self;
#if LVGL_FRAME_PIPELINE
    PollPresent();
    FinishTailCopy(false);
#endif
    LVW_BEGIN(handler);
    lv_timer_handler();
    LVW_END(handler, LVW_HANDLER);
#if LVGL_FRAME_PIPELINE
    PollPresent();
    FinishTailCopy(false);
#endif
    if (s_port_lvgl.result == LCD_RESULT_OK)
    {
        const LcdResult scan = DevLcdVideo_ScanResult(s_port_lvgl.video);
#if defined(VIDEO_BOOT_APPLICATION) && LVGL_FRAME_PIPELINE
        /* LTDC 已在中断中确认欠载，保留诊断并继续运行触摸、绘制与换帧。 */
        if (scan != LCD_RESULT_UNDERRUN)
#endif
            s_port_lvgl.result = scan;
    }
    return s_port_lvgl.result;
}

/** @brief 切换缓存并归零性能采样。 @param self 板载端口。
 *  @param instruction 是否启用 I-Cache。 @param data 是否启用 D-Cache。 */
static void PortLvgl_StartProfile(LcdLvglDevice *self, bool instruction, bool data)
{
    (void)self;
#if LVGL_FRAME_PIPELINE
    FinishTailCopy(true);
    while (s_port_lvgl.pipeline.pending && s_port_lvgl.result == LCD_RESULT_OK)
    {
        PollPresent();
    }
#endif
    BspVideo_SetCache(instruction, data);
    memset(&s_port_lvgl.stats, 0, sizeof(s_port_lvgl.stats));
    s_port_lvgl.window_frames = 0U;
}

/** @brief 返回实测计数快照。 @param self 板载端口。 @return 当前采样的计数。 */
static LcdLvglStats PortLvgl_Stats(LcdLvglDevice *self)
{
    (void)self;
    return s_port_lvgl.stats;
}

static const LcdLvglDeviceOps lvgl_ops =
{
    .init = PortLvgl_Init, .init_touch = PortLvgl_InitTouch, .poll = PortLvgl_Poll,
    .start_profile = PortLvgl_StartProfile, .stats = PortLvgl_Stats
};

/**
 * @brief 绑定由本板独占的 LVGL 显示和触摸能力。
 * @param video 此前装配的 RGB565 视频句柄。
 * @param touch 此前装配的触摸句柄。
 * @return LVGL 端口句柄。
 */
LcdLvglDevice *PortLvgl_Bind(LcdVideoDevice *video, TouchDevice *touch)
{
    s_port_lvgl = (PortLvgl){.video = video, .touch = touch};
    DevLcdLvgl_BindBase(&s_port_lvgl.device, &lvgl_ops);
    return &s_port_lvgl.device;
}
