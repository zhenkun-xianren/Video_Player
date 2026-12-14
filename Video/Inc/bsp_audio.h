#ifndef BSP_AUDIO_H
#define BSP_AUDIO_H

#include <stdint.h>

#include "video_io_types.h"

typedef AudioResult BspAudioResult;
typedef AudioPlayback BspAudioPlayback;

#define BSP_AUDIO_ARGUMENT DEV_AUDIO_ARGUMENT
#define BSP_AUDIO_CLOCK DEV_AUDIO_CLOCK
#define BSP_AUDIO_GPIO DEV_AUDIO_GPIO
#define BSP_AUDIO_OK DEV_AUDIO_OK
#define BSP_AUDIO_TX_ERROR DEV_AUDIO_TX_ERROR
#define BSP_AUDIO_TX_TIMEOUT DEV_AUDIO_TX_TIMEOUT

/** @brief Play signed 8-bit mono PCM once, or repeat while repeat_request is nonzero. */
BspAudioResult BspAudio_Play(const int8_t *pcm, uint32_t count,
                             const volatile uint32_t *repeat_request,
                             BspAudioPlayback *playback);

/** @brief Play signed 16-bit mono PCM recorded at 16 kHz once. */
BspAudioResult BspAudio_PlayPcm16(const int16_t *pcm, uint32_t count, BspAudioPlayback *playback);


/* Continuous 48 kHz media PCM. Each mono sample is sent to both I2S channels. */
BspAudioResult BspAudio_StreamStart(void);
void BspAudio_StreamBegin(void);
uint32_t BspAudio_StreamFree(void);
uint32_t BspAudio_StreamBuffered(void);
void BspAudio_StreamWrite(const int16_t *pcm, uint32_t frames);
void BspAudio_StreamEnd(void);
uint32_t BspAudio_StreamFrames(void);
uint32_t BspAudio_StreamUnderruns(void);
uint32_t BspAudio_StreamError(void);
void BspAudio_StreamStop(void);

#endif
