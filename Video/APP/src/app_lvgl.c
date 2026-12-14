#include "app_lvgl.h"
#include "app_return_menu.h"
#include "device_lcd_lvgl.h"
#include "lvgl_widgets_trace.h"
#include "lvgl/lvgl.h"
#include "benchmark/lv_demo_benchmark.h"
#include <stddef.h>
#include <string.h>

#define TOUCH_MARKER_SIZE 22
#define MILLI_FPS_PER_MS 1000000ULL
/* 日常性能测试直接使用最快的缓存配置。设为 1 可恢复三组缓存对照。 */
#ifndef LVGL_BENCH_COMPARE_CACHES
#define LVGL_BENCH_COMPARE_CACHES 0
#endif
#ifndef LVGL_BENCH_AUTOSTART
#define LVGL_BENCH_AUTOSTART 0
#endif

typedef enum
{
    BENCH_IDLE, BENCH_RUNNING, BENCH_COMPLETE, BENCH_FAILED
} BenchStatus;

__attribute__((section(".bss.lvgl_monitor"))) volatile LvglBenchReport g_lvgl_report;

static LcdLvglDevice *s_device;
static RuntimeDevice *s_runtime;
static LvglBenchProfile s_profile;
static uint32_t s_started;
static bool s_next_profile;
static bool s_request_benchmark;
static bool s_request_touch;

#if defined(VIDEO_BOOT_APPLICATION)
__attribute__((section(".bss.radial_menu"))) static AppReturnMenu s_radial;
static const LcdTouchFilter s_return_filter = {.sample = AppReturnMenu_Touch, .context = &s_radial};
#endif
static TouchStatus s_touch_status;
static lv_obj_t *s_touch_label;
static lv_obj_t *s_marker;
static lv_point_t s_last;

#define FRAME_HISTORY 128U
static uint32_t s_present_cycles[FRAME_HISTORY];
static uint32_t s_sampled_frames;
static uint32_t s_prepare_total;
static uint32_t s_cycle_hz;
static uint32_t s_cycles_per_us;
static uint32_t s_scene_index = LVGL_BENCH_SCENES;
static uint32_t s_scene_started;
static uint32_t s_history_head;
static uint32_t s_history_tail;

#if LVGL_WIDGETS_TRACE
typedef struct
{
    uint32_t magic;
    uint32_t cycles_per_us;
    uint32_t worst_end_ms;
    uint32_t worst_span_us;
    uint32_t longest_gap_end_ms;
    LvWidgetsSlice slices[LVW_BUCKETS];
} LvWidgetsTrace;

__attribute__((aligned(32))) LvWidgetsTrace g_lvgl_widgets_trace;

static void UpdateWidgetsTrace(void)
{
    if (s_scene_index != LVGL_BENCH_SCENES - 1U)
    {
        return;
    }
    const uint32_t index = (lv_tick_get() - s_scene_started) / LVW_BUCKET_MS;
    if (index >= LVW_BUCKETS)
    {
        g_lvgl_widgets_bucket = NULL;
        return;
    }
    LvWidgetsSlice *slice = &g_lvgl_widgets_trace.slices[index];
    if (slice != g_lvgl_widgets_bucket)
    {
        g_lvgl_widgets_bucket = slice;
        lv_obj_t *tabview = lv_obj_get_child_by_type(lv_screen_active(), 0, &lv_tabview_class);
        if (tabview != NULL)
        {
            slice->tab = lv_tabview_get_tab_active(tabview) + 1U;
            lv_obj_t *tab = lv_obj_get_child(lv_tabview_get_content(tabview), (int32_t)slice->tab - 1);
            if (tab != NULL)
            {
                slice->scroll_y = lv_obj_get_scroll_y(tab);
            }
        }
    }
}
#endif

static void SampleFrame(const LcdLvglStats *stats)
{
    if (stats->frames == s_sampled_frames || s_scene_index >= LVGL_BENCH_SCENES)
    {
        return;
    }
    volatile LvglBenchScene *scene = &g_lvgl_report.scenes[s_profile][s_scene_index];
    const uint32_t now = stats->present_cycle;
    if (s_history_head != s_history_tail)
    {
        const uint32_t previous = s_present_cycles[(s_history_head - 1U) % FRAME_HISTORY];
        const uint32_t gap_us = (now - previous) / s_cycles_per_us;
        if (gap_us > scene->longest_gap_us)
        {
            scene->longest_gap_us = gap_us;
#if LVGL_WIDGETS_TRACE
            if (g_lvgl_widgets_bucket != NULL)
            {
                g_lvgl_widgets_trace.longest_gap_end_ms = lv_tick_get() - s_scene_started;
            }
#endif
        }

        /* Keep the shortest window ending at this frame which spans at least one second. */
        while (s_history_tail + 1U < s_history_head &&
               now - s_present_cycles[(s_history_tail + 1U) % FRAME_HISTORY] >= s_cycle_hz)
        {
            ++s_history_tail;
        }
#if LVGL_WIDGETS_TRACE
        if (g_lvgl_widgets_bucket != NULL && gap_us > g_lvgl_widgets_bucket->max_gap_us)
        {
            g_lvgl_widgets_bucket->max_gap_us = gap_us;
        }
#endif
        const uint32_t elapsed = now - s_present_cycles[s_history_tail % FRAME_HISTORY];
        if (elapsed >= s_cycle_hz)
        {
            const uint32_t fps = (uint32_t)((uint64_t)(s_history_head - s_history_tail) *
                                            s_cycle_hz * 1000U / elapsed);
            if (scene->min_fps_milli == 0U || fps < scene->min_fps_milli)
            {
                scene->min_fps_milli = fps;
#if LVGL_WIDGETS_TRACE
                if (g_lvgl_widgets_bucket != NULL)
                {
                    g_lvgl_widgets_trace.worst_end_ms = lv_tick_get() - s_scene_started;
                    g_lvgl_widgets_trace.worst_span_us = elapsed / s_cycles_per_us;
                }
#endif
            }
        }
        if (s_history_head - s_history_tail == FRAME_HISTORY)
        {
            ++s_history_tail;
        }
    }

    s_present_cycles[s_history_head++ % FRAME_HISTORY] = now;
    scene->frames += stats->frames - s_sampled_frames;
    const uint32_t work_us = stats->prepare_total_us - s_prepare_total;
    scene->prepare_total_us += work_us;
#if LVGL_WIDGETS_TRACE
    if (g_lvgl_widgets_bucket != NULL)
    {
        g_lvgl_widgets_bucket->frames += stats->frames - s_sampled_frames;
        g_lvgl_widgets_bucket->prepare_us += work_us;
    }
#endif
    if (work_us > scene->prepare_max_us)
    {
        scene->prepare_max_us = work_us;
    }
    s_sampled_frames = stats->frames;
    s_prepare_total = stats->prepare_total_us;
}

/**
 * @brief 记录当前实测帧，并开始统计下一基准场景。
 * @param next_scene 即将开始的基准场景索引。
 */

static void BenchmarkScene(uint32_t next_scene)
{
    const LcdLvglStats stats = DevLcdLvgl_Stats(s_device);
    SampleFrame(&stats);
    const uint32_t now = lv_tick_get();
    if (s_scene_index < LVGL_BENCH_SCENES)
    {
        g_lvgl_report.scenes[s_profile][s_scene_index].elapsed_ms = now - s_scene_started;
    }
#if LVGL_WIDGETS_TRACE
    if (s_scene_index == LVGL_BENCH_SCENES - 1U)
    {
        g_lvgl_widgets_bucket = NULL;
        DevRuntime_CleanData(s_runtime, (void *)&g_lvgl_widgets_trace, sizeof(g_lvgl_widgets_trace));
    }
#endif
    s_scene_index = next_scene;
    s_scene_started = now;
#if LVGL_WIDGETS_TRACE
    if (next_scene == LVGL_BENCH_SCENES - 1U)
    {
        memset(&g_lvgl_widgets_trace, 0, sizeof(g_lvgl_widgets_trace));
        g_lvgl_widgets_trace.magic = 0x4C565732U;
        g_lvgl_widgets_trace.cycles_per_us = s_cycles_per_us;
        g_lvgl_widgets_bucket = &g_lvgl_widgets_trace.slices[0];
    }
#endif
    s_history_head = 0U;
    s_history_tail = 0U;
    s_sampled_frames = stats.frames;
    s_prepare_total = stats.prepare_total_us;
}

/** @brief 保存错误并停止测试。 @param result 显示错误码。 @return 始终为 false。 */
static bool Fail(LcdResult result)
{
    g_lvgl_report.error = result;
    g_lvgl_report.status = BENCH_FAILED;
    return false;
}

/** @brief 排队进入 Benchmark。 @param event 按钮点击事件。 */
static void RequestBenchmark(lv_event_t *event)
{
    (void)event;
    s_request_benchmark = true;
}

/** @brief 排队返回触摸测试页。 @param event 按钮点击事件。 */
static void RequestTouchPage(lv_event_t *event)
{
    (void)event;
    s_request_touch = true;
}

/** @brief 创建测试页使用的操作按钮。 @param parent 按钮父容器。
 *  @param text 按钮文字。 @param cb 点击回调。 @return 按钮对象。 */
static lv_obj_t *CreateButton(lv_obj_t *parent, const char *text, lv_event_cb_t cb)
{
    lv_obj_t *button = lv_button_create(parent);
    lv_obj_add_event_cb(button, cb, LV_EVENT_CLICKED, NULL);
    lv_obj_t *label = lv_label_create(button);
    lv_label_set_text(label, text);
    lv_obj_center(label);
    return button;
}

/** @brief 跟随手指绘制标记并显示屏幕坐标。 @param event 点按、拖动或松手事件。 */
static void MoveTouchMarker(lv_event_t *event)
{
    lv_indev_t *input = lv_indev_active();
    if (input == NULL)
    {
        return;
    }
    lv_event_code_t code = lv_event_get_code(event);
    lv_point_t point;
    lv_indev_get_point(input, &point);
    if (code == LV_EVENT_PRESSING && point.x == s_last.x && point.y == s_last.y)
    {
        return;
    }
    s_last = point;

    lv_obj_t *area = lv_event_get_current_target_obj(event);
    lv_area_t coords;
    lv_obj_get_coords(area, &coords);
    lv_obj_set_hidden(s_marker, false);
    lv_obj_set_pos(s_marker, point.x - coords.x1 - TOUCH_MARKER_SIZE / 2,
                  point.y - coords.y1 - TOUCH_MARKER_SIZE / 2);
    bool down = code == LV_EVENT_PRESSED || code == LV_EVENT_PRESSING;
    lv_obj_set_style_bg_color(s_marker, lv_color_hex(down ? 0x2DE2A1 : 0x7491AF), 0);
    lv_label_set_text_fmt(s_touch_label, "%s   X %ld   Y %ld",
                          down ? "Touching" : "Released", (long)point.x, (long)point.y);
}

/** @brief 显示触摸状态、可拖动区域和官方 Benchmark 入口。 */
static void ShowTouchPage(void)
{
    lv_obj_clean(lv_layer_top());
    lv_obj_t *old = lv_screen_active();
    lv_obj_t *screen = lv_obj_create(NULL);
    lv_obj_remove_style_all(screen);
    lv_obj_set_scrollable(screen, false);
    lv_obj_set_style_bg_color(screen, lv_color_hex(0x101B2B), 0);
    lv_obj_set_style_bg_opa(screen, LV_OPA_COVER, 0);
    lv_obj_set_style_text_color(screen, lv_color_white(), 0);

    lv_obj_t *title = lv_label_create(screen);
    lv_label_set_text(title, "Touch test");
    lv_obj_set_style_text_font(title, &lv_font_montserrat_20, 0);
    lv_obj_set_pos(title, 20, 19);

    lv_obj_t *benchmark = CreateButton(screen, "Run Benchmark", RequestBenchmark);
    lv_obj_align(benchmark, LV_ALIGN_TOP_RIGHT, -20, 13);
    lv_obj_set_height(benchmark, 40);

    lv_obj_t *area = lv_obj_create(screen);
    lv_obj_remove_style_all(area);
    lv_obj_set_scrollable(area, false);
    lv_obj_set_clickable(area, true);
    lv_obj_set_size(area, lv_pct(95), lv_pct(76));
    lv_obj_align(area, LV_ALIGN_TOP_MID, 0, 64);
    lv_obj_set_style_bg_color(area, lv_color_hex(0x1B3047), 0);
    lv_obj_set_style_bg_opa(area, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(area, 10, 0);
    lv_obj_add_event_cb(area, MoveTouchMarker, LV_EVENT_PRESSED, NULL);
    lv_obj_add_event_cb(area, MoveTouchMarker, LV_EVENT_PRESSING, NULL);
    lv_obj_add_event_cb(area, MoveTouchMarker, LV_EVENT_RELEASED, NULL);
    lv_obj_add_event_cb(area, MoveTouchMarker, LV_EVENT_PRESS_LOST, NULL);

    lv_obj_t *tip = lv_label_create(area);
    lv_label_set_text(tip, "Tap or drag here");
    lv_obj_set_style_text_color(tip, lv_color_hex(0xA8BDD3), 0);
    lv_obj_center(tip);

    s_marker = lv_obj_create(area);
    lv_obj_remove_style_all(s_marker);
    lv_obj_set_clickable(s_marker, false);
    lv_obj_set_scrollable(s_marker, false);
    lv_obj_set_size(s_marker, TOUCH_MARKER_SIZE, TOUCH_MARKER_SIZE);
    lv_obj_set_style_radius(s_marker, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(s_marker, LV_OPA_COVER, 0);
    lv_obj_set_hidden(s_marker, true);

    s_touch_label = lv_label_create(screen);
    lv_label_set_text(s_touch_label, s_touch_status == TOUCH_ONLINE ? "Touch ready" :
                      s_touch_status == TOUCH_UNKNOWN_ID ? "Unsupported touch controller" : "Touch controller offline");
    lv_obj_align(s_touch_label, LV_ALIGN_BOTTOM_LEFT, 20, -16);
    lv_screen_load(screen);
    lv_obj_delete(old);
}

/** @brief 在官方总结表顶部显示当前配置的实际平均、最低 1 秒和最高换帧率。
 *  @param summary 本轮官方总结及结果界面。 */
static void ShowResult(const lv_demo_benchmark_summary_t *summary)
{
    lv_obj_clean(lv_layer_top());
    lv_demo_benchmark_summary_display(summary);
    const volatile LvglBenchResult *result = &g_lvgl_report.profiles[s_profile];
    const uint32_t average = result->present_avg_milli;
    const uint32_t peak = result->present_peak_milli;
    uint32_t lowest = 0U;
    lv_obj_t *table = lv_obj_get_child_by_type(summary->screen, 0, &lv_table_class);
    if (table != NULL)
    {
        lv_table_set_cell_value(table, 0, 2, "Avg. LCD FPS");
        lv_table_set_cell_value(table, 0, 3, "Min. 1s LCD FPS");
    }
    for (uint32_t i = 0U; i < LVGL_BENCH_SCENES; ++i)
    {
        const volatile LvglBenchScene *scene = &g_lvgl_report.scenes[s_profile][i];
        const uint32_t fps = scene->min_fps_milli;
        if (table != NULL && scene->elapsed_ms != 0U)
        {
            const uint32_t scene_avg = (uint32_t)(scene->frames * MILLI_FPS_PER_MS / scene->elapsed_ms);
            lv_table_set_cell_value_fmt(table, i + 2U, 2, "%lu.%lu",
                                         (unsigned long)(scene_avg / 1000U),
                                         (unsigned long)((scene_avg % 1000U) / 100U));
            if (fps != 0U)
            {
                lv_table_set_cell_value_fmt(table, i + 2U, 3, "%lu.%lu",
                                             (unsigned long)(fps / 1000U),
                                             (unsigned long)((fps % 1000U) / 100U));
            }
            else
            {
                lv_table_set_cell_value(table, i + 2U, 3, "-");
            }
        }
        if (fps != 0U && (lowest == 0U || fps < lowest))
        {
            lowest = fps;
        }
    }

    if (table != NULL)
    {
        lv_table_set_cell_value_fmt(table, 1, 2, "%lu.%lu",
                                     (unsigned long)(average / 1000U),
                                     (unsigned long)((average % 1000U) / 100U));
        lv_table_set_cell_value_fmt(table, 1, 3, "%lu.%lu",
                                     (unsigned long)(lowest / 1000U),
                                     (unsigned long)((lowest % 1000U) / 100U));
    }
    lv_sysmon_hide_performance(lv_display_get_default());
    lv_obj_t *title = lv_label_create(lv_layer_top());
    lv_obj_set_width(title, lv_pct(100));
    lv_obj_set_style_bg_opa(title, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(title, lv_color_hex(0x17324D), 0);
    lv_obj_set_style_text_color(title, lv_color_white(), 0);
    lv_obj_set_style_text_font(title, &lv_font_montserrat_20, 0);
    lv_obj_set_style_pad_all(title, 8, 0);
    lv_label_set_text_fmt(title, "LVGL 9.6   Avg %lu.%lu   Min 1s %lu.%lu   Peak %lu.%lu FPS",
                          (unsigned long)(average / 1000U), (unsigned long)((average % 1000U) / 100U),
                          (unsigned long)(lowest / 1000U), (unsigned long)((lowest % 1000U) / 100U),
                          (unsigned long)(peak / 1000U), (unsigned long)((peak % 1000U) / 100U));
    lv_obj_t *back = CreateButton(lv_layer_top(), "Touch test", RequestTouchPage);
    lv_obj_align(back, LV_ALIGN_TOP_RIGHT, -8, 3);
    lv_obj_set_height(back, 34);
}

/** @brief 接收原版官方 Benchmark 的结果，并保存实测换帧统计。
 *  @param summary LVGL 持有的场景和本轮统计。 */
static void BenchmarkEnded(const lv_demo_benchmark_summary_t *summary)
{
    LcdLvglStats stats = DevLcdLvgl_Stats(s_device);
    volatile LvglBenchResult *result = &g_lvgl_report.profiles[s_profile];
    uint32_t elapsed = lv_tick_get() - s_started;
    result->elapsed_ms = elapsed;
    result->present_frames = stats.frames;
    result->present_avg_milli = elapsed == 0U ? 0U : (uint32_t)(stats.frames * MILLI_FPS_PER_MS / elapsed);
    result->present_peak_milli = stats.peak_fps_milli;
    result->prepare_avg_us = stats.frames == 0U ? 0U : stats.prepare_total_us / stats.frames;
    result->prepare_max_us = stats.prepare_max_us;
    result->valid_scenes = (uint32_t)summary->valid_scene_cnt;
    result->official_avg_fps = summary->valid_scene_cnt == 0 ? 0U :
                              (uint32_t)(summary->total_avg_fps / summary->valid_scene_cnt);

    bool repeat = s_profile != LVGL_BENCH_BOTH;
    for (lv_demo_benchmark_scene_dsc_t *scene = summary->scenes; scene->create_cb != NULL; ++scene)
    {
        if (scene->measurement_cnt > 1U)
        {
            uint32_t fps = scene->fps_avg / (scene->measurement_cnt - 1U);
            if (fps > result->official_peak_fps)
            {
                result->official_peak_fps = fps;
            }
        }
    }
    ++g_lvgl_report.profiles_completed;
    if (repeat)
    {
        s_next_profile = true;
    }
    else
    {
        ShowResult(summary);
        g_lvgl_report.status = BENCH_COMPLETE;
    }

    /* 总结表已复制本轮数值，清零上游场景统计以支持从触摸页重新运行。 */
    for (lv_demo_benchmark_scene_dsc_t *scene = summary->scenes; scene->create_cb != NULL; ++scene)
    {
        scene->cpu_avg_usage = 0U;
        scene->fps_avg = 0U;
        scene->render_avg_time = 0U;
        scene->flush_avg_time = 0U;
        scene->measurement_cnt = 0U;
    }
}

/** @brief 应用缓存配置，并用相同的原版场景开始下一轮。 */
static void StartProfile(void)
{
    /* 官方首轮及重跑都从空场景开始，避免保留上轮标题或动画。 */
    lv_anim_delete_all();
    lv_obj_clean(lv_layer_top());
    DevLcdLvgl_StartProfile(s_device, s_profile != LVGL_BENCH_CACHE_OFF, s_profile == LVGL_BENCH_BOTH);
    g_lvgl_report.active_profile = (uint32_t)s_profile;
    g_lvgl_report.current_frames = 0U;
    g_lvgl_report.current_peak_milli = 0U;
    s_scene_index = LVGL_BENCH_SCENES;
    lv_sysmon_show_performance(lv_display_get_default());
    s_started = lv_tick_get();
    lv_demo_benchmark();
}

/** @brief 初始化显示与电容触摸，打开上电测试页。 @return 初始化显示成功时返回 true。
 * @param display 显示或 LVGL 端口句柄。
 * @param runtime 提供毫秒节拍或空闲等待的设备句柄。
 * @param video 提供叠加显示层的视频设备句柄。
 */
bool AppLvgl_Start(LcdLvglDevice *display, RuntimeDevice *runtime, LcdVideoDevice *video)
{
    s_device = display;
    s_runtime = runtime;
    if (s_device == NULL)
    {
        return Fail(LCD_RESULT_ARGUMENT);
    }
    LcdResult result = DevLcdLvgl_Init(s_device);
    if (result != LCD_RESULT_OK)
    {
        return Fail(result);
    }

    s_cycles_per_us = DevRuntime_CyclesPerUs(s_runtime);
    s_cycle_hz = s_cycles_per_us * 1000000U;
    lv_demo_benchmark_set_scene_cb(BenchmarkScene);
    lv_demo_benchmark_set_end_cb(BenchmarkEnded);
    DevLcdLvgl_StartProfile(s_device, true, true);
#if defined(VIDEO_BOOT_APPLICATION)
    const LcdTouchFilter *filter = AppReturnMenu_Init(&s_radial, video) ? &s_return_filter : NULL;
    s_touch_status = DevLcdLvgl_InitTouch(s_device, filter);
#else
    (void)video;
    s_touch_status = DevLcdLvgl_InitTouch(s_device, NULL);
#endif
    ShowTouchPage();
    s_request_benchmark = LVGL_BENCH_AUTOSTART;
    return true;
}

/** @brief 处理输入、界面切换及帧率统计。 @return 显示正常时返回 true。 */
bool AppLvgl_Poll(void)
{
#if LVGL_WIDGETS_TRACE
    UpdateWidgetsTrace();
#endif
    LcdResult result = DevLcdLvgl_Poll(s_device);
#if defined(VIDEO_BOOT_APPLICATION)
    if (AppReturnMenu_TakeReturn(&s_radial))
        DevRuntime_ReturnToMenu(s_runtime);
#endif
    if (result != LCD_RESULT_OK)
    {
        return Fail(result);
    }
    if (s_request_benchmark)
    {
        s_request_benchmark = false;
        lv_obj_clean(lv_screen_active());
        g_lvgl_report = (LvglBenchReport){.status = BENCH_RUNNING};
        s_profile = LVGL_BENCH_COMPARE_CACHES ? LVGL_BENCH_CACHE_OFF : LVGL_BENCH_BOTH;
        StartProfile();
    }
    if (s_request_touch)
    {
        s_request_touch = false;
        ShowTouchPage();
    }
    if (s_next_profile)
    {
        s_next_profile = false;
        s_profile = (LvglBenchProfile)(s_profile + 1U);
        StartProfile();
    }
    if (g_lvgl_report.status == BENCH_RUNNING)
    {
        LcdLvglStats stats = DevLcdLvgl_Stats(s_device);
        SampleFrame(&stats);
        g_lvgl_report.current_frames = stats.frames;
        g_lvgl_report.current_peak_milli = stats.peak_fps_milli;
    }
    return true;
}
