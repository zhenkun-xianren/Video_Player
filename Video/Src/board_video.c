#include "board_video.h"

#include "bsp_audio.h"
#include "bsp_boot.h"
#include "bsp_jpeg.h"
#include "bsp_lcd.h"
#include "bsp_mic.h"
#include "bsp_nor.h"
#include "bsp_rgb.h"
#include "bsp_sd_slot.h"
#include "bsp_sdram.h"
#include "bsp_touch.h"
#include "bsp_video.h"
#include "dev_board_io_impl.h"
#include "player_file_impl.h"
#include "port_video_devices.h"
#include "video_mode.h"

#include <stddef.h>

#if LVGL_FRAME_PIPELINE
#define BOARD_FRAME_SPACING BSP_SDRAM_BANK_BYTES
#else
#define BOARD_FRAME_SPACING UINT32_C(0x00100000)
#endif

#if VIDEO_STARTUP_TEST != VIDEO_TEST_RGB
static const PortAudioOps s_audio_ops =
{
#if VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    .stream_start = BspAudio_StreamStart,
    .stream_begin = BspAudio_StreamBegin,
    .stream_free = BspAudio_StreamFree,
    .stream_buffered = BspAudio_StreamBuffered,
    .stream_write = BspAudio_StreamWrite,
    .stream_end = BspAudio_StreamEnd,
    .stream_frames = BspAudio_StreamFrames,
    .stream_underruns = BspAudio_StreamUnderruns,
    .stream_error = BspAudio_StreamError,
    .stream_stop = BspAudio_StreamStop,
#else
    .play = BspAudio_Play,
#if VIDEO_STARTUP_TEST == VIDEO_TEST_BOOT_AUDIO
    .play_pcm16 = BspAudio_PlayPcm16,
#endif
#endif
};
#endif

#if VIDEO_STARTUP_TEST == VIDEO_TEST_BOOT_AUDIO
static const PortMicOps s_mic_ops =
{
    .initialize = BspMic_Init,
    .capture = BspMic_Capture,
};
#endif

#if VIDEO_STARTUP_TEST == VIDEO_TEST_NOR || VIDEO_STARTUP_TEST == VIDEO_TEST_EXTERNAL_MEMORY
static const PortNorOps s_nor_ops =
{
    .initialize = BspNor_Init,
    .identify = BspNor_Identify,
    .is_sector_writable = BspNor_IsSectorWritable,
    .read_word = BspNor_ReadWord,
    .program_page = BspNor_ProgramPage,
    .erase_sector = BspNor_EraseSector,
};
#endif

#if VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
static const PortJpegOps s_jpeg_ops =
{
    .initialize = BspJpeg_Init,
    .start = BspJpeg_Start,
    .poll = BspJpeg_Poll,
    .pixels = BspJpeg_Pixels,
    .available_rows = BspJpeg_AvailableRows,
    .error = BspJpeg_Error,
    .abort = BspJpeg_Abort,
};

#endif

#if VIDEO_STARTUP_TEST == VIDEO_TEST_RGB || VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
static const PortRgbOps s_rgb_ops =
{
    .initialize = BspRgb_Init,
    .set = BspRgb_Set,
};
#endif

static const PortRuntimeOps s_runtime_ops =
{
    .tick_ms = BspBoot_TickMs,
    .idle = BspBoot_Idle,
    .cycles_per_us = BspVideo_CyclesPerUs,
    .clean_data = BspBoot_CleanData,
    .set_cache = BspVideo_SetCache,
    .return_to_menu = BspBoot_ReturnToMenu,
};

/**
 * @brief 将本板的硬件资源、显示几何和总线实例装配给应用入口。
 * @param devices 应用持有的能力集合输出。
 * @return 装配成功时为 true。
 */
bool BoardVideo_Bind(VideoDevices *devices)
{
#if VIDEO_STARTUP_TEST == VIDEO_TEST_RGB || VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    static PortSdCard card;
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL || (defined(VIDEO_BOOT_APPLICATION) && VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK)
    static const PortTouchBus touch_bus = {.initialize = BspTouch_Init, .transfer = BspTouch_Transfer};
#endif
    if (devices == NULL)
        return false;

    /* 只发布本启动模式使用的能力，保持各目标原有的存储布局。 */
    *devices = (VideoDevices){0};
    devices->runtime = PortRuntime_Bind(&s_runtime_ops);
#if VIDEO_STARTUP_TEST == VIDEO_TEST_LCD
    devices->lcd = PortLcd_Bind(BSP_LCD_WIDTH, BSP_LCD_HEIGHT);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK || VIDEO_STARTUP_TEST == VIDEO_TEST_DMA2D || VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL
    devices->video = PortLcdVideo_Bind(BSP_LCD_WIDTH, BSP_LCD_HEIGHT,
                                      BSP_SDRAM_BASE_ADDRESS, BOARD_FRAME_SPACING);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL || (defined(VIDEO_BOOT_APPLICATION) && VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK)
    devices->touch = PortTouch_Bind(&touch_bus);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL
    devices->lvgl = PortLvgl_Bind(devices->video, devices->touch);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_SDRAM || VIDEO_STARTUP_TEST == VIDEO_TEST_EXTERNAL_MEMORY
    devices->sdram = PortSdram_Bind(BSP_SDRAM_BASE_ADDRESS, BSP_SDRAM_SIZE_BYTES);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_RGB || VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    devices->card = PortSdCard_Bind(&card, BspSdSlot_Bus());
#endif
#if VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    devices->file = PortPlayerFile_Bind(devices->card);
#endif
#if VIDEO_STARTUP_TEST != VIDEO_TEST_RGB
    devices->audio = PortAudio_Bind(&s_audio_ops);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_BOOT_AUDIO
    devices->mic = PortMic_Bind(&s_mic_ops);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_NOR || VIDEO_STARTUP_TEST == VIDEO_TEST_EXTERNAL_MEMORY
    devices->nor = PortNor_Bind(&s_nor_ops);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    devices->jpeg = PortJpeg_Bind(&s_jpeg_ops);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_RGB || VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    devices->rgb = PortRgb_Bind(&s_rgb_ops);
#endif
    return true;
}
