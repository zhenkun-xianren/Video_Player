#include "app_boot_audio.h"
#include <stddef.h>

static AudioDevice *s_audio;
static RuntimeDevice *s_runtime;

static const int8_t s_hello_world_pcm[] =
{
#include "hello_world_zh_pcm.inc"
};

/* One cycle, about 252 Hz, so the DAC line output can be measured with a multimeter. */
static const int8_t s_tone_pcm[] =
{
       0,    5,   10,   15,   20,   24,   29,   34,   38,   43,   47,   51,   56,   60,   63,   67,
      71,   74,   77,   80,   83,   86,   88,   90,   92,   94,   96,   97,   98,   99,  100,  100,
     100,  100,  100,   99,   98,   97,   96,   94,   92,   90,   88,   86,   83,   80,   77,   74,
      71,   67,   63,   60,   56,   51,   47,   43,   38,   34,   29,   24,   20,   15,   10,    5,
       0,   -5,  -10,  -15,  -20,  -24,  -29,  -34,  -38,  -43,  -47,  -51,  -56,  -60,  -63,  -67,
     -71,  -74,  -77,  -80,  -83,  -86,  -88,  -90,  -92,  -94,  -96,  -97,  -98,  -99, -100, -100,
    -100, -100, -100,  -99,  -98,  -97,  -96,  -94,  -92,  -90,  -88,  -86,  -83,  -80,  -77,  -74,
     -71,  -67,  -63,  -60,  -56,  -51,  -47,  -43,  -38,  -34,  -29,  -24,  -20,  -15,  -10,   -5
};

volatile BootAudioReport g_boot_audio;
volatile uint32_t g_boot_audio_request;

/**
 * @brief 同步播放 PCM 并记录播放和计时结果。
 * @param pcm 有符号单声道样本缓冲。
 * @param count 样本个数。
 * @param repeat_request 可选的重复标志。
 */

static void Play(const int8_t *pcm, uint32_t count, const volatile uint32_t *repeat_request)
{
    uint32_t begin = DevRuntime_TickMs(s_runtime);
    AudioPlayback playback = {.speech_frames = 0U};
    g_boot_audio.status = 1U;
    AudioResult result = DevAudio_Play(s_audio, pcm, count, repeat_request, &playback);
    g_boot_audio.playback = playback;
    g_boot_audio.result = result;
    g_boot_audio.elapsed_ms = DevRuntime_TickMs(s_runtime) - begin;
    g_boot_audio.status = result == DEV_AUDIO_OK ? 2U : 3U;
}

/**
 * @brief 绑定音频与节拍后播放上电语音。
 * @param audio 板级装配的音频播放句柄。
 * @param runtime 提供毫秒节拍或空闲等待的设备句柄。
 */

void AppBootAudio_Play(AudioDevice *audio, RuntimeDevice *runtime)
{
    s_audio = audio;
    s_runtime = runtime;
    Play(s_hello_world_pcm, sizeof(s_hello_world_pcm), NULL);
}

void AppBootAudio_Poll(void)
{
    if (g_boot_audio_request == BOOT_AUDIO_TONE_REQUEST)
    {
        Play(s_tone_pcm, sizeof(s_tone_pcm), &g_boot_audio_request);
        g_boot_audio_request = 0U;
    }
}
