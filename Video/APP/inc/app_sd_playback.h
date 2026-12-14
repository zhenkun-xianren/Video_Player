#ifndef APP_SD_PLAYBACK_H
#define APP_SD_PLAYBACK_H

#include "video_devices.h"

#include <stdint.h>

#define SD_PLAYBACK_TRIALS 14U
#define SD_PLAYBACK_MAGIC UINT32_C(0x41564931)

typedef enum
{
    PLAYBACK_IDLE, PLAYBACK_DISPLAY, PLAYBACK_MOUNT, PLAYBACK_OPEN, PLAYBACK_HEADER,
    PLAYBACK_BUFFERING, PLAYBACK_AUDIO, PLAYBACK_RUNNING, PLAYBACK_COMPLETE,
    PLAYBACK_FAILED
} PlaybackStage;

typedef struct
{
    uint32_t targeted_fps;
    uint32_t source_frames;
    uint32_t scheduled_frames;
    uint32_t presented_frames;
    uint32_t dropped_frames;
    uint32_t late_frames;
    uint32_t worst_interval_ms;
    uint32_t audio_underruns;
    uint32_t elapsed_ms;
    uint32_t measured_fps_milli;
    uint32_t jpeg_peak_ms;
    uint32_t convert_peak_ms;
    uint32_t read_peak_ms;
} SdPlaybackTrial;

typedef struct
{
    uint32_t magic;
    uint32_t stage;
    uint32_t fault_stage;
    uint32_t detail;
    uint32_t active_trial;
    uint32_t completed_trials;
    uint32_t highest_stable_fps;
    SdPlaybackTrial trial[SD_PLAYBACK_TRIALS];
} SdPlaybackReport;

/* Set by the debugger to finish the current 25 fps preview and start the benchmark. */
#define SD_PLAYBACK_NEXT_REQUEST UINT32_C(0x54455354)
extern volatile uint32_t g_sd_playback_command;
extern volatile SdPlaybackReport g_sd_playback;
void AppSdPlayback_Run(const VideoDevices *devices);
void AppSdPlayback_PollIndicator(uint32_t now);

#if defined(VIDEO_BOOT_APPLICATION)
/** @brief 在播放结束或媒体错误后保持返回键可用。@param now 毫秒时基。 */
void AppSdPlayback_PollReturn(uint32_t now);
#endif

#endif
