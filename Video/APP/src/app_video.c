#include "app_video.h"

#include "app_boot_audio.h"
#include "app_lcd_test.h"
#include "app_lcd_video.h"
#include "app_lvgl.h"
#include "app_mic_test.h"
#include "app_nor_flash.h"
#include "app_nor_full_test.h"
#include "app_rgb_test.h"
#include "app_sd_playback.h"
#include "app_sd_test.h"
#include "app_sdram_diag.h"
#include "app_sdram_test.h"
#include "video_mode.h"

#include <stddef.h>

/**
 * @brief 检查装配状态，按工程目标启动原有的裸机业务。
 * @param devices 整个固件运行周期有效的板级能力集合。
 * @return 需同步检查的启动阶段成功时为 true。
 */
bool AppVideo_Start(const VideoDevices *devices)
{
    if (devices == NULL || !DevRuntime_Init(devices->runtime))
        return false;
#if VIDEO_STARTUP_TEST != VIDEO_TEST_RGB
    if (!DevAudio_Init(devices->audio))
        return false;
#endif

#if VIDEO_STARTUP_TEST != VIDEO_TEST_RGB && VIDEO_STARTUP_TEST != VIDEO_SD_PLAYBACK
    AppBootAudio_Play(devices->audio, devices->runtime);
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_BOOT_AUDIO
    AppMicTest_Init(devices->mic, devices->audio, devices->runtime);
#elif VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    AppSdPlayback_Run(devices);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_RGB
    if (!AppRgbTest_Start(devices->rgb, DevRuntime_TickMs(devices->runtime)))
        return false;
    AppSdTest_Run(devices->card);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_EXTERNAL_MEMORY
    (void)AppSdramTest_Run(devices->sdram);
    AppNorFullTest_Run(devices->nor, devices->runtime);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_NOR
    AppNorFlash_Run(devices->nor, devices->runtime);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL
    return AppLvgl_Start(devices->lvgl, devices->runtime, devices->video);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_DMA2D
    return AppLcdVideo_Start(devices->video);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LCD
    return AppLcdTest_Start(devices->lcd, DevRuntime_TickMs(devices->runtime));
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_SDRAM
    return AppSdramDiag_Run(devices->sdram) && AppSdramTest_Run(devices->sdram);
#endif
    return true;
}

/**
 * @brief 执行一轮应用调度，并使用板级注入的空闲策略。
 * @param devices 启动时使用的能力集合。
 * @return 所选业务正常运行时为 true。
 */
bool AppVideo_Poll(const VideoDevices *devices)
{
#if VIDEO_STARTUP_TEST == VIDEO_TEST_BOOT_AUDIO
    AppBootAudio_Poll();
    AppMicTest_Poll();
    DevRuntime_Idle(devices->runtime);
#elif VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    AppSdPlayback_PollIndicator(DevRuntime_TickMs(devices->runtime));
#if defined(VIDEO_BOOT_APPLICATION)
    AppSdPlayback_PollReturn(DevRuntime_TickMs(devices->runtime));
#endif
    DevRuntime_Idle(devices->runtime);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_RGB
    if (!AppRgbTest_Poll(DevRuntime_TickMs(devices->runtime)))
        return false;
    DevRuntime_Idle(devices->runtime);
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL
    (void)devices;
    return AppLvgl_Poll();
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_DMA2D
    return AppLcdVideo_Poll(DevRuntime_TickMs(devices->runtime));
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LCD
    return AppLcdTest_Poll(DevRuntime_TickMs(devices->runtime));
#else
    (void)devices;
#endif
    return true;
}
