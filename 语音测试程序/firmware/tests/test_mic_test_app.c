#include "boot_image.h"
#include "dev_board_io_impl.h"
#include "mic_stream_impl.h"
#include "mic_test_app.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

static uint16_t s_slots[2][MIC_TEST_CAPACITY];
static const int16_t s_fixture[] = {-32768, -17, 0, 18, 32767};
static int16_t s_speaker[5];
static uint16_t *s_capture;
static uint32_t s_count, s_tick_ms, s_played, s_queued;
static bool s_capture_ok = true, s_stopped, s_speaker_armed, s_speaker_eof;

/** @brief 用已知半字代替 DMA。@param mic 模拟设备。@param pcm 目标样本。@param cap 容量，单位样本。
 *  @return 备好模拟录音时为 true。 */
static bool FakeStart(MicStream *mic, uint16_t *pcm, uint32_t cap)
{
    (void)mic;
    assert(cap == MIC_TEST_CAPACITY);
    s_capture = pcm;
    memcpy(s_capture, s_fixture, sizeof(s_fixture));
    s_stopped = false;
    return true;
}

/** @brief 返回模拟 DMA 产出的样本数。@param mic 模拟设备。@param samples 样本数输出。
 *  @return 模拟采集无错误时为 true。 */
static bool FakeCount(MicStream *mic, uint32_t *samples)
{
    (void)mic;
    *samples = s_count;
    return s_capture_ok;
}

/** @brief 停止模拟 DMA。@param mic 模拟设备。@param samples 采集样本数输出。
 *  @return 模拟采集无错误时为 true。 */
static bool FakeStop(MicStream *mic, uint32_t *samples)
{
    s_stopped = true;
    return FakeCount(mic, samples);
}

/** @brief 返回模拟毫秒节拍。@return 当前毫秒。 */
static uint32_t FakeTick(void)
{
    return s_tick_ms;
}

/** @brief 初始化模拟播放。@return 模拟扬声器准备就绪。 */
static AudioResult FakeSpeakerStart(void)
{
    s_queued = s_played = 0U;
    s_speaker_eof = s_speaker_armed = false;
    return DEV_AUDIO_OK;
}

/** @brief 模拟开始播放。 */
static void FakeSpeakerBegin(void)
{
    s_speaker_armed = true;
}

/** @brief 提供固定的小队列。@return 每次提交最多两帧。 */
static uint32_t FakeSpace(void)
{
    return 2U;
}

/** @brief 保留收到的样本用于逐样本比较。@param pcm 借用的原始样本。@param count 本次样本数。 */
static void FakeWrite(const int16_t *pcm, uint32_t count)
{
    assert(count <= 2U && count <= 5U - s_queued);
    memcpy(s_speaker + s_queued, pcm, count * sizeof(*pcm));
    s_queued += count;
}

/** @brief 记录最后一批音频送达。 */
static void FakeEnd(void)
{
    s_speaker_eof = true;
}

/** @brief 返回当前输出帧数。@return 已播放帧数。 */
static uint32_t FakeFrames(void)
{
    return s_played;
}

/** @brief 模拟一个无故障的输出通道。@return 零个错误或欠载。 */
static uint32_t FakeNoError(void)
{
    return 0U;
}

/** @brief 停止模拟扬声器。 */
static void FakeSpeakerStop(void)
{
    s_speaker_armed = false;
}

/** @brief 验证录音提交、故障回滚、原样回放和自动停止。@return 全部测试通过时为 0。 */
int main(void)
{
    static const MicStreamOps mic_ops = {.start = FakeStart, .available = FakeCount, .stop = FakeStop};
    static const PortRuntimeOps tick_ops = {.tick_ms = FakeTick};
    static const PortAudioOps audio_ops = {
        .stream_start = FakeSpeakerStart, .stream_begin = FakeSpeakerBegin,
        .stream_free = FakeSpace, .stream_write = FakeWrite, .stream_end = FakeEnd,
        .stream_frames = FakeFrames, .stream_underruns = FakeNoError,
        .stream_error = FakeNoError, .stream_stop = FakeSpeakerStop,
    };
    MicStream mic = {.base = {.ready = true}, .ops = &mic_ops};
    RuntimeDevice *runtime = PortRuntime_Bind(&tick_ops);
    AudioDevice *speaker = PortAudio_Bind(&audio_ops);
    assert(DevRuntime_Init(runtime) && DevAudio_Init(speaker));

    MicTestApp app;
    MicTestApp_Init(&app, &mic, speaker, runtime, s_slots[0], s_slots[1], MIC_TEST_OK);
    s_count = 3U;
    MicTestApp_Command(&app, 0x101U);
    MicTestApp_Poll(&app);
    assert(app.status.state == MIC_TEST_RECORDING && app.status.progress == 3U && !app.status.recording_id);
    s_count = 5U;
    MicTestApp_Command(&app, 0x202U);
    assert(app.status.state == MIC_TEST_IDLE && app.status.samples == 5U && s_stopped);
    assert(app.status.recording_id == 0x101U && app.status.crc32 == BootImage_Crc32(0U, s_fixture, sizeof(s_fixture)));
    uint32_t original_crc = app.status.crc32;

    MicTestApp_Command(&app, 0x301U);
    assert(s_capture == s_slots[1]);
    s_capture[0] = 123U;
    s_capture_ok = false;
    MicTestApp_Poll(&app);
    assert(app.status.error == MIC_TEST_CAPTURE && app.status.recording_id == 0x101U);
    assert(app.status.crc32 == original_crc);
    s_capture_ok = true;

    MicTestApp_Command(&app, 0x403U);
    assert(app.status.state == MIC_TEST_PLAYING && s_speaker_armed);
    MicTestApp_Poll(&app);
    MicTestApp_Poll(&app);
    assert(s_speaker_eof && s_queued == 5U && memcmp(s_speaker, s_fixture, sizeof(s_fixture)) == 0);
    s_played = 100U;
    MicTestApp_Poll(&app);
    assert(app.status.state == MIC_TEST_IDLE && !s_speaker_armed && app.status.error == MIC_TEST_OK);

    MicTestApp_Command(&app, 0x501U);
    s_count = MIC_TEST_MAX_SAMPLES + 1U;
    s_tick_ms = MIC_TEST_LIMIT_MS;
    MicTestApp_Poll(&app);
    assert(app.status.state == MIC_TEST_IDLE && app.status.samples == MIC_TEST_MAX_SAMPLES);
    assert(app.status.recording_id == 0x501U && app.committed_slot == 1U);
    puts("Microphone capture, failure retention, raw speaker samples and automatic limit passed");
    return 0;
}
