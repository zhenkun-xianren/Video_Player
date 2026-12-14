#include "app_mic_test.h"
#include "mic_noise.h"
#include <stddef.h>

static MicDevice *s_mic;
static AudioDevice *s_audio;
static RuntimeDevice *s_runtime;

#define MIC_AMBIENT_SAMPLES 128U
#define MIC_NOISE_SAMPLES   (DEV_MIC_SAMPLE_RATE * 400U / 1000U)
#define MIC_REPLAY_PEAK     12000  /* Keep the recording near the speaker cue's level. */
#define MIC_REPLAY_MAX_GAIN 12
#define MIC_REPLAY_GAIN_UNIT 256

_Static_assert(DEV_MIC_SAMPLE_RATE == 16000U, "The denoiser expects 16 kHz PCM");

static const int8_t s_start_cue[] =
{
#include "mic_start_zh_pcm.inc"
};

volatile uint32_t g_mic_test_request;
volatile MicTestReport g_mic_test;
uint16_t g_mic_test_samples[MIC_TEST_SAMPLES];
int16_t g_mic_test_filtered[MIC_TEST_SAMPLES];

/**
 * @brief 绑定录音和回放能力，采样启动时的背景噪声。
 * @param mic 麦克风采样设备句柄。
 * @param audio 板级装配的音频播放句柄。
 * @param runtime 提供毫秒节拍或空闲等待的设备句柄。
 */

void AppMicTest_Init(MicDevice *mic, AudioDevice *audio, RuntimeDevice *runtime)
{
    s_mic = mic;
    s_audio = audio;
    s_runtime = runtime;
    g_mic_test.sample_rate = DEV_MIC_SAMPLE_RATE;
    MicResult result = DevMic_Init(s_mic);
    if (result == DEV_MIC_OK)
    {
        result = DevMic_Capture(s_mic, g_mic_test_samples, MIC_AMBIENT_SAMPLES);
    }
    g_mic_test.mic_result = result;
    if (result != DEV_MIC_OK)
    {
        g_mic_test.stage = MIC_TEST_FAILED;
        return;
    }
    uint32_t sum = 0U;
    for (unsigned i = 0U; i < MIC_AMBIENT_SAMPLES; ++i)
    {
        sum += g_mic_test_samples[i];
    }
    g_mic_test.ambient_bias = sum / MIC_AMBIENT_SAMPLES;
    g_mic_test.stage = MIC_TEST_READY;
}

static void LearnNoise(const uint16_t *quiet)
{
    MicNoise_RemoveDc(quiet, g_mic_test_filtered, MIC_NOISE_SAMPLES);
    (void)MicNoise_Learn(g_mic_test_filtered, MIC_NOISE_SAMPLES);
}

/**
 * @brief 应用噪声滤波并记录执行时间。
 */

static void FilterCapture(void)
{
    g_mic_test.stage = MIC_TEST_FILTERING;
    uint32_t begin = DevRuntime_TickMs(s_runtime);
    MicNoise_RemoveDc(g_mic_test_samples, g_mic_test_filtered, MIC_TEST_SAMPLES);
    MicNoise_Reduce(g_mic_test_filtered, MIC_TEST_SAMPLES);
    g_mic_test.filter_elapsed_ms = DevRuntime_TickMs(s_runtime) - begin;
    g_mic_test.sample_count = MIC_TEST_SAMPLES;
}

static void SetPlaybackLevel(void)
{
    int32_t peak = 0;
    for (uint32_t i = 0U; i < MIC_TEST_SAMPLES; ++i)
    {
        int32_t sample = g_mic_test_filtered[i];
        int32_t magnitude = sample < 0 ? -sample : sample;
        if (magnitude > peak)
        {
            peak = magnitude;
        }
    }
    int32_t gain = MIC_REPLAY_MAX_GAIN * MIC_REPLAY_GAIN_UNIT;
    if (peak > MIC_REPLAY_PEAK / MIC_REPLAY_MAX_GAIN)
    {
        gain = MIC_REPLAY_PEAK * MIC_REPLAY_GAIN_UNIT / peak;
    }
    for (uint32_t i = 0U; i < MIC_TEST_SAMPLES; ++i)
    {
        g_mic_test_filtered[i] = (int16_t)(g_mic_test_filtered[i] * gain / MIC_REPLAY_GAIN_UNIT);
    }
}

/**
 * @brief 检查录音、滤波或回放请求并驱动诊断状态。
 */

void AppMicTest_Poll(void)
{
    uint32_t request = g_mic_test_request;
    if (request != MIC_TEST_REQUEST && request != MIC_TEST_FILTER_REQUEST)
    {
        return;
    }
    g_mic_test_request = 0U;
    if (g_mic_test.stage != MIC_TEST_READY && g_mic_test.stage != MIC_TEST_DONE)
    {
        return;
    }
    g_mic_test.sample_count = 0U;
    g_mic_test.elapsed_ms = 0U;
    g_mic_test.filter_elapsed_ms = 0U;
    g_mic_test.playback_result = DEV_AUDIO_OK;
    g_mic_test.playback_frames = 0U;
    g_mic_test.playback_rate_hz = 0U;
    g_mic_test.playback_elapsed_ms = 0U;
    g_mic_test.stage = MIC_TEST_MEASURING_NOISE;
    if (request == MIC_TEST_FILTER_REQUEST)
    {
        /* The debugger supplies a complete recording with quiet at the end. */
        LearnNoise(g_mic_test_samples + MIC_TEST_SAMPLES - MIC_NOISE_SAMPLES);
        FilterCapture();
        g_mic_test.stage = MIC_TEST_DONE;
        return;
    }
    MicResult noise_result = DevMic_Capture(s_mic, g_mic_test_samples, MIC_NOISE_SAMPLES);
    g_mic_test.mic_result = noise_result;
    if (noise_result != DEV_MIC_OK)
    {
        g_mic_test.stage = MIC_TEST_FAILED;
        return;
    }
    LearnNoise(g_mic_test_samples);

    g_mic_test.stage = MIC_TEST_PLAYING_CUE;
    AudioPlayback cue;
    AudioResult cue_result = DevAudio_Play(s_audio, s_start_cue, sizeof(s_start_cue), NULL, &cue);
    g_mic_test.cue_result = cue_result;
    if (cue_result != DEV_AUDIO_OK)
    {
        g_mic_test.stage = MIC_TEST_FAILED;
        return;
    }

    g_mic_test.stage = MIC_TEST_RECORDING;
    uint32_t begin = DevRuntime_TickMs(s_runtime);
    MicResult result = DevMic_Capture(s_mic, g_mic_test_samples, MIC_TEST_SAMPLES);
    g_mic_test.elapsed_ms = DevRuntime_TickMs(s_runtime) - begin;
    g_mic_test.mic_result = result;
    if (result != DEV_MIC_OK)
    {
        g_mic_test.stage = MIC_TEST_FAILED;
        return;
    }
    FilterCapture();
    SetPlaybackLevel();

    g_mic_test.stage = MIC_TEST_PLAYING_RECORDING;
    AudioPlayback playback;
    begin = DevRuntime_TickMs(s_runtime);
    AudioResult playback_result = DevAudio_PlayPcm16(s_audio, g_mic_test_filtered, MIC_TEST_SAMPLES, &playback);
    g_mic_test.playback_result = playback_result;
    g_mic_test.playback_frames = playback.speech_frames;
    g_mic_test.playback_rate_hz = playback.sample_rate_hz;
    g_mic_test.playback_elapsed_ms = DevRuntime_TickMs(s_runtime) - begin;
    g_mic_test.stage = playback_result == DEV_AUDIO_OK ? MIC_TEST_DONE : MIC_TEST_FAILED;
}
