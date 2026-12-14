#ifndef APP_BOOT_AUDIO_H
#define APP_BOOT_AUDIO_H

#include "dev_board_io.h"


typedef struct
{
    uint32_t status; /**< 0 not started, 1 playing, 2 complete, 3 failed. */
    uint32_t result; /**< AudioResult. */
    uint32_t elapsed_ms;
    AudioPlayback playback;
} BootAudioReport;

extern volatile BootAudioReport g_boot_audio;

#define BOOT_AUDIO_TONE_REQUEST 0x544F4E45UL
/** @brief Write BOOT_AUDIO_TONE_REQUEST through SWD to start the tone, or zero to stop it. */
extern volatile uint32_t g_boot_audio_request;

/** @brief Play the startup greeting once, then release the audio output. */
void AppBootAudio_Play(AudioDevice *audio, RuntimeDevice *runtime);
/** @brief Service the optional SWD test tone request. */
void AppBootAudio_Poll(void);

#endif
