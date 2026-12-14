#include "app_sd_playback.h"
#include "avi_reader.h"
#include "app_return_menu.h"
#include "device_lcd.h"
#include "player_file.h"
#include <string.h>

#define FILE_QUEUE_SIZE 3U
#define PCM_RATE 48000U
#define PCM_BLOCK_FRAMES 1024U
#define PCM_PREROLL 3072U
#define READY_CAPACITY (LCD_PLAYBACK_BUFFERS - 1U)
#define JPEG_READ_BYTES 4096U
#define CONVERT_TIMEOUT_MS 50U
#define FRAME_LEAD (PCM_RATE * 3U / 1000U)
#define AUDIO_END_GUARD (PCM_RATE / 50U)
#define LCD_RELOAD_TIMEOUT_MS 50U
#define BENCH_MIN_FPS 30U
#define BENCH_STEP_FPS 5U
_Static_assert(SD_PLAYBACK_TRIALS >= 2U + (AVI_MAX_FPS - BENCH_MIN_FPS) / BENCH_STEP_FPS,
               "Reserve a report slot for each benchmark rate");

typedef struct
{
    uint32_t bytes;
    uint32_t pts;
    _Alignas(32) uint8_t data[VIDEO_JPEG_LIMIT];
} Frame;

typedef struct
{
    AviReader avi;
    AviPacket packet;
    uint32_t skip_rate;
    uint32_t input_frames;
    uint32_t pcm_frames;
    uint32_t payload_offset;
    uint32_t head;
    uint32_t queued;
    bool has_packet;
    bool eof;
} Feed;

typedef struct
{
    uint32_t pts;
    uint8_t buffer;
} ReadyFrame;

typedef struct
{
    uint32_t stamp;
    bool decoding;
    bool jpeg_ready;
    bool converting;
    uint16_t converted_rows;
    uint16_t pending_rows;
    uint32_t convert_ms;
    bool presenting;
    bool armed;
    bool timing;
    uint32_t decode_pts;
    uint32_t reload_pts;
    uint32_t reload_ms;
    uint8_t render_buffer;
    uint8_t ready_head;
    uint8_t ready_count;
    ReadyFrame ready[READY_CAPACITY];
    uint8_t queued_buffer;
    uint32_t decode_ms;
    uint32_t start_ms;
    uint32_t last_present_ms;
} Display;

volatile SdPlaybackReport g_sd_playback;
volatile uint32_t g_sd_playback_command;

static Frame s_frames[FILE_QUEUE_SIZE] __attribute__((section(".bss.sd_playback_frames")));
static int16_t s_pcm[PCM_BLOCK_FRAMES];
static LcdVideoDevice *s_lcd;
static RuntimeDevice *s_runtime;
static PlayerFile *s_file;
static AudioDevice *s_audio;
static JpegDevice *s_jpeg;
static RgbDevice *s_rgb;
static uint8_t s_front;
static volatile SdPlaybackTrial *s_trial;

#if defined(VIDEO_BOOT_APPLICATION)
__attribute__((section(".bss.radial_menu"))) static AppReturnMenu s_radial;
static TouchDevice *s_touch;
static uint32_t s_last_touch;

/** @brief 准备触摸输入及独立菜单显示层。@param touch 已装配的触摸句柄。 */
static void StartReturnMenu(TouchDevice *touch)
{
    if (AppReturnMenu_Init(&s_radial, s_lcd) &&
        DevTouch_Init(touch, s_radial.width, s_radial.height) == TOUCH_ONLINE)
    {
        s_touch = touch;
    }
}

/** @brief 轮询长按拖动手势。@param now 毫秒时基。@return 是否选中了返回操作。 */
static bool ReturnTouched(uint32_t now)
{
    if (s_touch == NULL || now - s_last_touch < 24U)
        return false;
    s_last_touch = now;
    (void)AppReturnMenu_Touch(&s_radial, DevTouch_Read(s_touch), now);
    return AppReturnMenu_TakeReturn(&s_radial);
}
#endif


/* As on the RGB board diagnostic: PA0 blue, PA1 red, PA2 green, all active low. */
#define LED_BLUE  1U
#define LED_RED   2U
#define LED_GREEN 4U

static bool s_indicator_ready;
static uint32_t s_indicator_color = UINT32_MAX;

/**
 * @brief 按播放状态设置板载三色指示灯。
 * @param rgb 当前应点亮的逻辑颜色掩码。
 */

static void SetIndicator(uint32_t rgb)
{
    if (!s_indicator_ready || rgb == s_indicator_color)
        return;
    (void)DevRgb_Set(s_rgb, (rgb & LED_RED) != 0U,
                     (rgb & LED_GREEN) != 0U ? RGB_FULL_SCALE : 0U,
                     (rgb & LED_BLUE) != 0U);
    s_indicator_color = rgb;
}

void AppSdPlayback_PollIndicator(uint32_t now)
{
    switch (g_sd_playback.stage)
    {
        case PLAYBACK_RUNNING:
        {
            uint32_t color = LED_GREEN;
            if (g_sd_playback.active_trial != 0U)
                color = s_trial->targeted_fps == 90U ? LED_RED | LED_GREEN : LED_BLUE;
            SetIndicator(now % 1000U < 780U ? color : 0U);
            break;
        }
        case PLAYBACK_COMPLETE:
            SetIndicator(g_sd_playback.highest_stable_fps ?
                         LED_RED | LED_GREEN | LED_BLUE : LED_RED | LED_GREEN);
            break;
        case PLAYBACK_FAILED:
        {
            uint32_t fault = g_sd_playback.fault_stage;
            uint32_t flashes = fault == PLAYBACK_DISPLAY ? 1U :
                               fault == PLAYBACK_AUDIO ? 3U :
                               fault == PLAYBACK_HEADER ? 4U : 2U;
            uint32_t part = now % 2400U;
            SetIndicator(part < flashes * 400U && part % 400U < 200U ? LED_RED : 0U);
            break;
        }
        default:
            SetIndicator(LED_BLUE);
            break;
    }
}


static bool Fail(PlaybackStage stage, uint32_t detail)
{
    g_sd_playback.fault_stage = stage;
    g_sd_playback.detail = detail;
    g_sd_playback.stage = PLAYBACK_FAILED;
    return false;
}

static void Peak(volatile uint32_t *peak, uint32_t millis)
{
    if (millis > *peak)
        *peak = millis;
}

static uint32_t Pts(const Feed *feed, uint32_t frame)
{
    return (uint32_t)(((uint64_t)frame * PCM_RATE * feed->avi.scale) / feed->avi.rate);
}

static bool SelectFrame(const Feed *feed)
{
    uint32_t frame = feed->input_frames;
    uint32_t take = feed->skip_rate * feed->avi.scale;
    return !feed->skip_rate || frame == 0U ||
           (((uint64_t)frame * take) / feed->avi.rate !=
            ((uint64_t)(frame - 1U) * take) / feed->avi.rate);
}

/* Consume one AVI packet, or part of a large PCM packet, per service call. */
/**
 * @brief 从 AVI 流读出数据并送入当前音视频队列。
 * @param feed AVI 数据流、解码输入和音频队列状态。
 * @return 前进或等待均正常时为 true，读取失败时为 false。
 */

static bool FeedPacket(Feed *feed)
{
    if (feed->eof)
        return true;

    if (!feed->has_packet)
    {
        AviResult result = Avi_Next(&feed->avi, &feed->packet);
        if (result == AVI_END)
        {
            if (feed->input_frames != feed->avi.frame_count || !feed->pcm_frames)
                return Fail(PLAYBACK_HEADER, 0x100U);
            feed->eof = true;
            DevAudio_StreamEnd(s_audio);
            return true;
        }
        if (result != AVI_OK)
            return Fail(PLAYBACK_RUNNING, result == AVI_IO_ERROR ? DevPlayerFile_Error(s_file) : 0x101U);

        feed->has_packet = true;
        feed->payload_offset = 0U;
    }

    const AviPacket *packet = &feed->packet;
    if (packet->type == AVI_JPEG)
    {
        bool selected = SelectFrame(feed);
        if (selected && feed->queued == FILE_QUEUE_SIZE)
            return true;
        uint32_t size = packet->size;
        if (size < 4U || size > VIDEO_JPEG_LIMIT || feed->input_frames >= feed->avi.frame_count)
            return Fail(PLAYBACK_HEADER, 0x102U);
        if (selected)
        {
            Frame *frame = &s_frames[(feed->head + feed->queued) % FILE_QUEUE_SIZE];
            const uint32_t offset = feed->payload_offset;
            uint32_t bytes = size - offset;
            if (bytes > JPEG_READ_BYTES)
                bytes = JPEG_READ_BYTES;
            if (!DevPlayerFile_ReadAt(s_file, packet->offset + offset, frame->data + offset, bytes))
                return Fail(PLAYBACK_RUNNING, DevPlayerFile_Error(s_file));
            feed->payload_offset += bytes;
            if (feed->payload_offset < size)
                return true;
            if (frame->data[0] != 0xFFU || frame->data[1] != 0xD8U)
                return Fail(PLAYBACK_HEADER, 0x103U);
            frame->pts = Pts(feed, feed->input_frames);
            /* HAL rounds MDMA input down to a full FIFO threshold transfer. */
            frame->bytes = (size + VIDEO_JPEG_DMA_ALIGNMENT - 1U) &
                           ~(VIDEO_JPEG_DMA_ALIGNMENT - 1U);
            memset(frame->data + size, 0, frame->bytes - size);
            ++feed->queued;
            ++s_trial->scheduled_frames;
        }
        ++feed->input_frames;
        s_trial->source_frames = feed->input_frames;
    }
    else
    {
        if (packet->size & 1U)
            return Fail(PLAYBACK_HEADER, 0x104U);
        uint32_t frames = (packet->size - feed->payload_offset) / sizeof(s_pcm[0]);
        if (frames > PCM_BLOCK_FRAMES)
            frames = PCM_BLOCK_FRAMES;
        if (frames > DevAudio_StreamFree(s_audio))
            return true;
        uint32_t bytes = frames * sizeof(s_pcm[0]);
        if (!DevPlayerFile_ReadAt(s_file, packet->offset + feed->payload_offset, s_pcm, bytes))
            return Fail(PLAYBACK_RUNNING, DevPlayerFile_Error(s_file));
        DevAudio_StreamWrite(s_audio, s_pcm, frames);
        feed->pcm_frames += frames;
        feed->payload_offset += bytes;
        if (feed->payload_offset < packet->size)
            return true;
    }
    feed->has_packet = false;
    return true;
}

static uint8_t FindFreeBuffer(const Display *display)
{
    uint32_t used = 1UL << s_front;
    if (display->presenting)
        used |= 1UL << display->queued_buffer;
    for (uint8_t i = 0U; i < display->ready_count; ++i)
        used |= 1UL << display->ready[(display->ready_head + i) % READY_CAPACITY].buffer;
    for (uint8_t i = 0U; i < LCD_PLAYBACK_BUFFERS; ++i)
    {
        if (!(used & (1UL << i)))
            return i;
    }
    return LCD_PLAYBACK_BUFFERS;
}

static void PopReady(Display *display)
{
    display->ready_head = (uint8_t)((display->ready_head + 1U) % READY_CAPACITY);
    --display->ready_count;
}

/**
 * @brief 按音频时间基准处理 JPEG、DMA2D 和显示提交。
 * @param feed AVI 数据流、解码输入和音频队列状态。
 * @param display 当前帧、DMA2D 搬运与提交状态。
 * @param audio_pts 音频播放位置，单位为播放时间戳刻度。
 * @return 未检测到画面传输异常时为 true。
 */

static bool ServiceDisplay(Feed *feed, Display *display, uint32_t audio_pts)
{
    const uint32_t now = DevRuntime_TickMs(s_runtime);
    const uint32_t period = Pts(feed, 1U);
    if (display->presenting)
    {
        if (DevLcdVideo_Latched(s_lcd))
        {
            display->presenting = false;
            s_front = display->queued_buffer;
            if (!display->timing)
            {
                display->start_ms = now;
                display->timing = true;
            }
            else
                Peak(&s_trial->worst_interval_ms, now - display->last_present_ms);
            display->last_present_ms = now;
            ++s_trial->presented_frames;
            if (audio_pts > display->reload_pts + period)
                ++s_trial->late_frames;
        }
        else if (now - display->reload_ms >= LCD_RELOAD_TIMEOUT_MS)
            return Fail(PLAYBACK_DISPLAY, LCD_RESULT_FRAME_TIMEOUT);
    }
    LcdResult lcd = DevLcdVideo_ScanResult(s_lcd);
    if (lcd != LCD_RESULT_OK)
        return Fail(PLAYBACK_DISPLAY, lcd);

    if (display->decoding)
    {
        int result = DevJpeg_Poll(s_jpeg);
        if (result < 0)
            return Fail(PLAYBACK_DISPLAY, DevJpeg_Error(s_jpeg));
        if (result > 0)
        {
            display->decoding = false;
            display->jpeg_ready = true;
            feed->head = (feed->head + 1U) % FILE_QUEUE_SIZE;
            --feed->queued;
            Peak(&s_trial->jpeg_peak_ms, now - display->decode_ms);
        }
    }

    if (display->ready_count &&
        audio_pts >= display->ready[display->ready_head].pts + 2U * period &&
        (feed->queued || display->ready_count > 1U))
    {
        PopReady(display);
        ++s_trial->dropped_frames;
    }
    if (display->converting)
    {
        int result = DevLcdVideo_PollCopy(s_lcd);
        if (result < 0 || now - display->convert_ms >= CONVERT_TIMEOUT_MS)
            return Fail(PLAYBACK_DISPLAY, LCD_RESULT_DMA2D);
        if (result > 0)
        {
            display->converting = false;
            display->converted_rows += display->pending_rows;
            Peak(&s_trial->convert_peak_ms, now - display->convert_ms);
        }
    }
    if (display->jpeg_ready && display->converted_rows == VIDEO_JPEG_HEIGHT)
    {
        display->jpeg_ready = false;
        uint8_t tail = (uint8_t)((display->ready_head + display->ready_count) % READY_CAPACITY);
        display->ready[tail] = (ReadyFrame){display->decode_pts, display->render_buffer};
        ++display->ready_count;
    }
    if ((display->decoding || display->jpeg_ready) && !display->converting)
    {
        const uint16_t row = display->converted_rows;
        const uint16_t available = DevJpeg_AvailableRows(s_jpeg);
        const uint8_t buffer = row ? display->render_buffer : FindFreeBuffer(display);
        if (available > row && buffer < LCD_PLAYBACK_BUFFERS)
        {
            display->render_buffer = buffer;
            const LcdVideoRect rect = {
                (uint16_t)((DevLcdVideo_Width(s_lcd) - VIDEO_JPEG_WIDTH) / 2U),
                (uint16_t)((DevLcdVideo_Height(s_lcd) - VIDEO_JPEG_HEIGHT) / 2U + row),
                VIDEO_JPEG_WIDTH, (uint16_t)(available - row)
            };
            const uint8_t *source = DevJpeg_Pixels(s_jpeg);
            const void *mcu = source + row * VIDEO_JPEG_ROW_BYTES;
            lcd = DevLcdVideo_JpegToBack(s_lcd, display->render_buffer, &rect, mcu);
            if (lcd != LCD_RESULT_OK)
                return Fail(PLAYBACK_DISPLAY, lcd);
            display->pending_rows = rect.height;
            display->convert_ms = DevRuntime_TickMs(s_runtime);
            display->converting = true;
        }
    }

    if (!display->armed && display->ready_count &&
        (feed->eof || (display->ready_count == READY_CAPACITY &&
         (DevAudio_StreamBuffered(s_audio) >= PCM_PREROLL ||
          (feed->queued == FILE_QUEUE_SIZE && display->jpeg_ready)))))
    {
        DevAudio_StreamBegin(s_audio);
        display->armed = true;
        display->stamp = DevRuntime_TickMs(s_runtime);
        g_sd_playback.stage = PLAYBACK_RUNNING;
    }
    const ReadyFrame *ready = &display->ready[display->ready_head];
    if (display->armed && display->ready_count && !display->presenting &&
        audio_pts + FRAME_LEAD >= ready->pts)
    {
        lcd = DevLcdVideo_Queue(s_lcd, ready->buffer);
        if (lcd != LCD_RESULT_OK)
            return Fail(PLAYBACK_DISPLAY, lcd);
        display->reload_ms = DevRuntime_TickMs(s_runtime);
        display->reload_pts = ready->pts;
        display->queued_buffer = ready->buffer;
        PopReady(display);
        display->presenting = true;
    }

    if (!display->decoding && !display->jpeg_ready && !display->converting && feed->queued)
    {
        Frame *frame = &s_frames[feed->head];
        if (feed->queued > 1U && audio_pts >= frame->pts + 2U * period)
        {
            feed->head = (feed->head + 1U) % FILE_QUEUE_SIZE;
            --feed->queued;
            ++s_trial->dropped_frames;
        }
        else
        {
            display->converted_rows = 0U;
            display->decode_ms = DevRuntime_TickMs(s_runtime);
            if (!DevJpeg_Start(s_jpeg, frame->data, frame->bytes))
                return Fail(PLAYBACK_DISPLAY, DevJpeg_Error(s_jpeg));
            display->decode_pts = frame->pts;
            display->decoding = true;
        }
    }
    return true;
}

/**
 * @brief 打开、解析并播放指定媒体，退出前关闭文件。
 * @param path SD 存储中的媒体路径。
 * @param target 本轮测试目标帧率。
 * @param benchmark_source_fps 用来换算基准时间戳的源帧率。
 * @return 播放流程成功完成时为 true。
 */

static bool PlayFile(const char *path, uint32_t target, uint32_t benchmark_source_fps)
{
    uint32_t size;
    g_sd_playback.stage = PLAYBACK_OPEN;
    if (DevPlayerFile_Open(s_file, path, &size) != 0U)
        return Fail(PLAYBACK_OPEN, DevPlayerFile_Error(s_file));

    Feed feed = {.skip_rate = target};
    AviResult format = Avi_Open(&feed.avi, DevPlayerFile_ReadAt, s_file, size);
    if (format != AVI_OK || (target && (feed.avi.rate != benchmark_source_fps || feed.avi.scale != 1U)))
    {
        DevPlayerFile_Close(s_file);
        return Fail(PLAYBACK_HEADER, format ? format : 0x105U);
    }
    s_trial->targeted_fps = target ? target : feed.avi.rate / feed.avi.scale;
    g_sd_playback.stage = PLAYBACK_AUDIO;
    AudioResult audio = DevAudio_StreamStart(s_audio);
    if (audio != DEV_AUDIO_OK)
    {
        DevPlayerFile_Close(s_file);
        return Fail(PLAYBACK_AUDIO, audio);
    }

    Display display = {0};
    g_sd_playback.stage = PLAYBACK_BUFFERING;
    bool ok = true;
#if defined(VIDEO_BOOT_APPLICATION)
    bool returning = false;
#endif
    while (ok)
    {
        uint32_t now = DevRuntime_TickMs(s_runtime);
        AppSdPlayback_PollIndicator(now);
#if defined(VIDEO_BOOT_APPLICATION)
        if (ReturnTouched(now))
        {
            returning = true;
            if (display.converting)
                (void)DevLcdVideo_WaitCopy(s_lcd);
            break;
        }
#endif
        uint32_t audio_pts = DevAudio_StreamFrames(s_audio);
        uint32_t audio_error = DevAudio_StreamError(s_audio);
        s_trial->audio_underruns = DevAudio_StreamUnderruns(s_audio);
        if (audio_error || (display.armed && !audio_pts && DevRuntime_TickMs(s_runtime) - display.stamp > 100U))
        {
            ok = Fail(PLAYBACK_AUDIO, audio_error ? audio_error : 0x100U);
            break;
        }
        if (!target && g_sd_playback_command == SD_PLAYBACK_NEXT_REQUEST &&
            s_trial->presented_frames >= 25U && !display.presenting)
        {
            g_sd_playback_command = 0U;
            if (display.converting && DevLcdVideo_WaitCopy(s_lcd) != LCD_RESULT_OK)
                ok = Fail(PLAYBACK_DISPLAY, LCD_RESULT_DMA2D);
            break;
        }
        if (!ServiceDisplay(&feed, &display, audio_pts))
        {
            ok = false;
            break;
        }
        if (feed.eof && !feed.queued && !display.jpeg_ready && !display.converting && !display.ready_count &&
            !display.presenting && audio_pts >= feed.pcm_frames + AUDIO_END_GUARD)
            break;

        uint32_t begin = DevRuntime_TickMs(s_runtime);
        ok = FeedPacket(&feed);
        Peak(&s_trial->read_peak_ms, DevRuntime_TickMs(s_runtime) - begin);

        if (display.armed)
        {
            s_trial->elapsed_ms = DevRuntime_TickMs(s_runtime) - display.stamp;
            if (s_trial->elapsed_ms)
                s_trial->measured_fps_milli =
                    (uint32_t)((uint64_t)s_trial->presented_frames * 1000000U / s_trial->elapsed_ms);
        }
    }

    if (display.timing)
    {
        /* Count only frames acknowledged by an actual LTDC vertical blank reload. */
        s_trial->elapsed_ms = display.last_present_ms - display.start_ms;
        if (s_trial->presented_frames > 1U && s_trial->elapsed_ms)
            s_trial->measured_fps_milli =
                (uint32_t)((uint64_t)(s_trial->presented_frames - 1U) * 1000000U /
                           s_trial->elapsed_ms);
    }
    DevJpeg_Abort(s_jpeg);
    DevAudio_StreamStop(s_audio);
    DevPlayerFile_Close(s_file);
#if defined(VIDEO_BOOT_APPLICATION)
    if (returning)
    {
        DevRuntime_ReturnToMenu(s_runtime);
        return false;
    }
#endif
    return ok;
}

/**
 * @brief 装配并启动现有的 SD 媒体播放和指示灯业务。
 * @param devices 板级装配的媒体、显示、音频、JPEG、灯光和节拍资源。
 */

void AppSdPlayback_Run(const VideoDevices *devices)
{
    g_sd_playback_command = 0U;
    g_sd_playback = (SdPlaybackReport){.magic = SD_PLAYBACK_MAGIC};
    g_sd_playback.stage = PLAYBACK_DISPLAY;
    s_lcd = devices->video;
    s_runtime = devices->runtime;
    s_file = devices->file;
    s_audio = devices->audio;
    s_jpeg = devices->jpeg;
    s_rgb = devices->rgb;
    s_indicator_ready = DevRgb_Init(s_rgb, RGB_MODE_INDICATOR);
    SetIndicator(LED_BLUE);
    s_front = 0U;
    if (!s_lcd)
    {
        (void)Fail(PLAYBACK_DISPLAY, LCD_RESULT_ARGUMENT);
        return;
    }
    LcdResult lcd = DevLcdVideo_Init(s_lcd);
    if (lcd == LCD_RESULT_OK)
    {
        DevRuntime_SetCache(s_runtime, true, false);
        lcd = DevLcdVideo_Fill(s_lcd, false, 0U, 0U, DevLcdVideo_Width(s_lcd), DevLcdVideo_Height(s_lcd), 0U);
    }
    if (lcd == LCD_RESULT_OK)
        lcd = DevLcdVideo_Fill(s_lcd, true, 0U, 0U, DevLcdVideo_Width(s_lcd), DevLcdVideo_Height(s_lcd), 0U);
    if (lcd == LCD_RESULT_OK)
        lcd = DevLcdVideo_ScanWindow(s_lcd, false, VIDEO_JPEG_WIDTH);
    if (lcd != LCD_RESULT_OK || !DevJpeg_Init(s_jpeg))
    {
        (void)Fail(PLAYBACK_DISPLAY, lcd != LCD_RESULT_OK ? lcd : 0x106U);
        return;
    }

#if defined(VIDEO_BOOT_APPLICATION)
    StartReturnMenu(devices->touch);
#endif
    g_sd_playback.stage = PLAYBACK_MOUNT;
    if (DevPlayerFile_Init(s_file) != 0U)
    {
        (void)Fail(PLAYBACK_MOUNT, DevPlayerFile_Error(s_file));
        return;
    }

    s_trial = &g_sd_playback.trial[0];
    if (!PlayFile("0:/PLAY25.AVI", 0U, 0U))
        return;
    g_sd_playback.completed_trials = 1U;

    const char *benchmark = "0:/TEST90.AVI";
    uint32_t benchmark_fps = AVI_MAX_FPS;
    uint32_t size;
    if (DevPlayerFile_Open(s_file, benchmark, &size) == 0U)
        DevPlayerFile_Close(s_file);
    else if (DevPlayerFile_NotFound(s_file))
    {
        benchmark = "0:/TEST60.AVI";
        benchmark_fps = 60U;
    }
    else
    {
        (void)Fail(PLAYBACK_OPEN, DevPlayerFile_Error(s_file));
        return;
    }

    for (uint32_t fps = benchmark_fps; fps >= BENCH_MIN_FPS; fps -= BENCH_STEP_FPS)
    {
        uint32_t index = g_sd_playback.completed_trials;
        g_sd_playback.active_trial = index;
        s_trial = &g_sd_playback.trial[index];
        if (!PlayFile(benchmark, fps, benchmark_fps))
            return;
        ++g_sd_playback.completed_trials;
        if (s_trial->presented_frames == s_trial->scheduled_frames &&
            !s_trial->dropped_frames && !s_trial->late_frames && !s_trial->audio_underruns)
        {
            g_sd_playback.highest_stable_fps = fps;
            break;
        }
    }
    g_sd_playback.stage = PLAYBACK_COMPLETE;
}

#if defined(VIDEO_BOOT_APPLICATION)
/** @copydoc AppSdPlayback_PollReturn */
void AppSdPlayback_PollReturn(uint32_t now)
{
    if (ReturnTouched(now))
        DevRuntime_ReturnToMenu(s_runtime);
}
#endif
