#include "mic_test_app.h"
#include "boot_image.h"

#include <stddef.h>

#define PLAY_DRAIN_FRAMES 64U
#define PLAY_TIMEOUT_MARGIN_MS 1500U
#define PLAY_PROGRESS_STEP (MIC_TEST_RATE / 20U)

/** @brief 停止采集并在验证完整后发布新录音。@param app 正在录音的实例。 */
static void FinishCapture(MicTestApp *app)
{
    uint32_t samples;
    bool complete = MicStream_Stop(app->mic, &samples);
    app->status.state = MIC_TEST_IDLE;
    app->status.progress = 0U;
    if (!complete || samples > MIC_TEST_CAPACITY)
    {
        app->status.error = MIC_TEST_CAPTURE;
        return;
    }
    if (samples == 0U)
    {
        app->status.error = MIC_TEST_EMPTY;
        return;
    }
    if (samples > MIC_TEST_MAX_SAMPLES)
        samples = MIC_TEST_MAX_SAMPLES;

    uint8_t slot = app->committed_slot ^ 1U;
    uint16_t *pcm = app->slots[slot];
    app->status.crc32 = BootImage_Crc32(0U, pcm, (size_t)samples * sizeof(*pcm));
    app->status.pcm_address = (uint32_t)(uintptr_t)pcm;
    app->status.samples = samples;
    app->status.recording_id = app->capture_request;
    app->committed_slot = slot;
    app->status.error = MIC_TEST_OK;
}

/** @brief 从最近一次录音向 DAC 队列送入原始样本。@param app 正在回放的实例。 */
static void SupplySpeaker(MicTestApp *app)
{
    uint32_t remaining = app->status.samples - app->playback_next;
    uint32_t free_frames = DevAudio_StreamFree(app->speaker);
    uint32_t count = remaining < free_frames ? remaining : free_frames;
    if (count == 0U)
        return;

    const int16_t *pcm = (const int16_t *)app->slots[app->committed_slot];
    DevAudio_StreamWrite(app->speaker, pcm + app->playback_next, count);
    app->playback_next += count;
    if (app->playback_next == app->status.samples)
        DevAudio_StreamEnd(app->speaker);
}

/** @brief 预约另一个缓冲用于 ADC DMA。@param app 测试实例。@param request 本段录音编号。 */
static void BeginCapture(MicTestApp *app, uint32_t request)
{
    if (!MicStream_Start(app->mic, app->slots[app->committed_slot ^ 1U], MIC_TEST_CAPACITY))
    {
        app->status.error = MIC_TEST_CAPTURE;
        return;
    }
    app->capture_request = request;
    app->started_ms = DevRuntime_TickMs(app->runtime);
    app->status.progress = 0U;
    app->status.state = MIC_TEST_RECORDING;
}

/** @brief 从板载已提交录音启动喇叭。@param app 测试实例。 */
static void BeginPlayback(MicTestApp *app)
{
    if (app->status.samples == 0U)
    {
        app->status.error = MIC_TEST_NO_RECORDING;
        return;
    }
    if (DevAudio_StreamStart(app->speaker) != DEV_AUDIO_OK)
    {
        app->status.error = MIC_TEST_SPEAKER;
        return;
    }
    app->playback_next = 0U;
    app->status.progress = 0U;
    SupplySpeaker(app);
    DevAudio_StreamBegin(app->speaker);
    app->started_ms = DevRuntime_TickMs(app->runtime);
    app->status.state = MIC_TEST_PLAYING;
}

/** @copydoc MicTestApp_Init */
void MicTestApp_Init(MicTestApp *app, MicStream *mic, AudioDevice *speaker,
                     RuntimeDevice *runtime, uint16_t *first, uint16_t *second, MicTestError error)
{
    *app = (MicTestApp){
        .mic = mic, .speaker = speaker, .runtime = runtime, .slots = {first, second}, .committed_slot = 1U,
        .status = {.magic = MIC_TEST_MAGIC, .abi = MIC_TEST_ABI, .rate = MIC_TEST_RATE,
                   .limit = MIC_TEST_MAX_SAMPLES, .state = error == MIC_TEST_OK ? MIC_TEST_IDLE : MIC_TEST_UNAVAILABLE,
                   .error = error}
    };
}

/** @copydoc MicTestApp_Command */
void MicTestApp_Command(MicTestApp *app, uint32_t request)
{
    if (request == 0U || request == app->status.ack)
        return;
    app->status.ack = request;
    if (app->status.state == MIC_TEST_UNAVAILABLE)
        return;

    uint32_t action = request & MIC_TEST_COMMAND_MASK;
    if ((request & ~MIC_TEST_COMMAND_MASK) == 0U || action < MIC_TEST_START || action > MIC_TEST_PLAY)
    {
        app->status.error = MIC_TEST_BAD_COMMAND;
        return;
    }
    if (action == MIC_TEST_STOP && app->status.state == MIC_TEST_RECORDING)
    {
        FinishCapture(app);
        return;
    }
    if (app->status.state != MIC_TEST_IDLE)
    {
        app->status.error = MIC_TEST_BUSY;
        return;
    }
    if (action == MIC_TEST_STOP)
        return; /* 自动停止后收到的停止命令保持原结果。 */

    app->status.error = MIC_TEST_OK;
    if (action == MIC_TEST_START)
        BeginCapture(app, request);
    else
        BeginPlayback(app);
}

/** @brief 检查回放进度并在最后一帧离开 I2S 后关闭功放。@param app 正在播放的实例。 */
static void PollPlayback(MicTestApp *app)
{
    uint32_t frames = DevAudio_StreamFrames(app->speaker);
    uint32_t samples = app->status.samples;
    uint32_t deadline = samples / (MIC_TEST_RATE / 1000U) + PLAY_TIMEOUT_MARGIN_MS;
    uint32_t progress = frames < samples ? frames : samples;
    if (progress - app->status.progress >= PLAY_PROGRESS_STEP)
        app->status.progress = progress;
    if (DevAudio_StreamError(app->speaker) != 0U)
        app->status.error = MIC_TEST_SPEAKER;
    else if (DevAudio_StreamUnderruns(app->speaker) != 0U)
        app->status.error = MIC_TEST_UNDERRUN;
    else if (DevRuntime_TickMs(app->runtime) - app->started_ms >= deadline)
        app->status.error = MIC_TEST_PLAY_TIMEOUT;
    else if (frames < samples + PLAY_DRAIN_FRAMES)
    {
        SupplySpeaker(app);
        return;
    }

    DevAudio_StreamStop(app->speaker);
    app->status.progress = 0U;
    app->status.state = MIC_TEST_IDLE;
}

/** @copydoc MicTestApp_Poll */
void MicTestApp_Poll(MicTestApp *app)
{
    if (app->status.state == MIC_TEST_RECORDING)
    {
        uint32_t samples;
        if (!MicStream_Available(app->mic, &samples) || samples >= MIC_TEST_MAX_SAMPLES ||
            DevRuntime_TickMs(app->runtime) - app->started_ms >= MIC_TEST_LIMIT_MS)
            FinishCapture(app);
        else
            app->status.progress = samples;
    }
    else if (app->status.state == MIC_TEST_PLAYING)
    {
        PollPlayback(app);
    }
}
