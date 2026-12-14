/* 主机回归：用真实语音端口和线上帧编码检查录完再传，不连接板子。 */
#include "port_voice_board.h"
#include "dev_board_io_impl.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static struct
{
    uint32_t tick, count, read, sent, queries, transfers, packets, session, seq;
    uint32_t ready_after, opened, drafts;
    bool preview, fail_draft;
    bool sampling, started, ready, ended, cancelled, stalled, no_ready, busy;
    bool bad_start, bad_stop, bad_sample, premature;
    int16_t pcm[VOICE_LIMIT_MS * VOICE_RATE / 1000U + 640U];
} sim;

/** @brief 返回模拟设备时钟，单位毫秒，允许自然回绕。 */
static uint32_t ClockMs(void) { return sim.tick; }

/** @brief 模拟 ADC 开始，故障注入时返回 false。 */
static bool StartMic(void)
{
    assert(!sim.sampling);
    sim.sampling = !sim.bad_start;
    return sim.sampling;
}

/** @brief 模拟收齐末尾采样，故障注入时返回 false。 */
static bool StopMic(void)
{
    assert(sim.sampling);
    sim.sampling = false;
    return !sim.bad_stop;
}

/** @brief 报告本地录音进度。@param count 剩余样本数。@return 采样正常为 true。 */
static bool Available(uint32_t *count)
{
    *count = sim.count - sim.read;
    return !sim.bad_sample;
}

/** @brief 模拟板载缓冲读取。@param out 目标字节。@param n 样本数。@return 复制完成为 true。 */
static bool ReadMic(uint8_t *out, uint32_t n)
{
    assert(!sim.sampling && sim.ready && !sim.ended && n && n <= 480U);
    assert(sim.read + n <= sim.count);
    memcpy(out, sim.pcm + sim.read, 2U * n);
    sim.read += n;
    return true;
}

/** @brief 返回可回放板载原声。@param n 样本数。@return 模拟板内存首地址。 */
static const int16_t *Recording(uint32_t *n)
{
    assert(!sim.sampling);
    *n = sim.count;
    return sim.pcm;
}

/** @brief 模拟总线初始化，返回成功。 */
static bool InitBus(void) { return true; }

/** @brief 返回下次 DMA 序号，阻塞时返回零。 */
static uint32_t Ready(void)
{
    assert(!sim.sampling || sim.preview);
    ++sim.queries;
    return sim.stalled ? 0U : sim.queries;
}

/** @brief 解码 STM32 发来的真实帧并模拟电脑应答。
 *  @param tx 一帧请求。@param rx 一帧应答。@return 模拟交换成功为 true。 */
static bool Exchange(uint8_t *tx, uint8_t *rx)
{
    VoiceMessage m = {0}, reply = {0};
    assert(VoiceWire_Decode(tx, VOICE_FRAME_BYTES, &m));
    ++sim.transfers;
    if (sim.sampling)
    {
        assert(sim.preview && !sim.read && !sim.started);
        assert(m.kind == VOICE_PREVIEW_PCM && m.sequence == sim.drafts && m.size == 640U);
        assert(memcmp(m.payload, sim.pcm + sim.drafts * 320U, m.size) == 0);
        if (sim.fail_draft && sim.drafts == 3U)
            return false;
        ++sim.drafts;
        reply.kind = VOICE_PARTIAL;
        reply.session = m.session;
        return VoiceWire_Encode(rx, &reply) != 0;
    }
    if (m.kind != VOICE_IDLE)
        assert(m.sequence == sim.seq++);
    if (m.kind == VOICE_BEGIN)
    {
        assert(!sim.started && !sim.read && m.session != 0U);
        assert(m.code == VOICE_HYBRID && !m.size);
        sim.started = true;
        sim.session = m.session;
        sim.opened = sim.tick;
    }
    else if (m.kind == VOICE_CANCEL)
    {
        assert(m.session == sim.session);
        sim.cancelled = true;
    }
    else if (!sim.ready)
    {
        assert(sim.started && !sim.read && m.kind == VOICE_IDLE);
        if (!sim.no_ready && sim.tick - sim.opened >= sim.ready_after)
        {
            reply.session = sim.session;
            reply.kind = sim.busy ? VOICE_ERROR : (sim.premature ? VOICE_FINAL : VOICE_READY);
            reply.code = sim.busy ? VOICE_SERVICE : 0U;
            sim.ready = !sim.busy;
        }
    }
    else if (m.kind == VOICE_PCM)
    {
        assert(m.session == sim.session && !sim.ended && m.size <= 960U && m.size % 2U == 0U);
        assert(memcmp(m.payload, sim.pcm + sim.sent, m.size) == 0);
        sim.sent += m.size / 2U;
        assert(sim.sent == sim.read);
        ++sim.packets;
    }
    else if (m.kind == VOICE_END)
    {
        assert(m.session == sim.session && !sim.ended && sim.sent == sim.count);
        uint32_t summary[3];
        assert(m.size == sizeof(summary));
        memcpy(summary, m.payload, sizeof(summary));
        assert(summary[0] == sim.count && summary[2] == sim.drafts);
        if (sim.count == 320000U)
            assert(summary[1] == 0x3c6ee01fU);
        if (sim.count == 94783U)
            assert(summary[1] == 0xf1dfbcf8U);
        sim.ended = true;
    }
    else
    {
        assert(m.kind == VOICE_IDLE && sim.ended);
        reply.session = sim.session;
        reply.kind = VOICE_FINAL;
        reply.code = VOICE_RECORDING_SAVED;
    }
    assert(VoiceWire_Encode(rx, &reply));
    return true;
}

static const VoiceBoardOps io = {
    .tick_ms = ClockMs, .mic_start = StartMic, .mic_stop = StopMic, .mic_available = Available,
    .mic_read = ReadMic, .bus_init = InitBus, .bus_ready = Ready, .bus_exchange = Exchange,
    .mic_recording = Recording
};
static PortVoiceBoard port;
static AudioDevice speaker;

/** @brief 为一次模拟录音生成确定性测试数据。@param samples 样本数量。
 *  @return 初始化过的板级语音设备。 */
static VoiceDevice *Setup(uint32_t samples)
{
    memset(&sim, 0, sizeof(sim));
    sim.tick = UINT32_MAX - 100U;
    sim.count = samples;
    sim.ready_after = 1256U;
    for (uint32_t i = 0; i < samples; ++i)
        sim.pcm[i] = (int16_t)(i * 271U + 13U);
    VoiceDevice *d = PortVoiceBoard_Bind(&port, &io, &speaker);
    assert(d && !DevVoice_IsUploading(d));
    return d;
}

/** @brief 按住时模拟主循环并验证无通信。@param d 当前设备。@param ms 按住毫秒数。 */
static void Hold(VoiceDevice *d, uint32_t ms)
{
    VoiceMessage m;
    assert(DevVoice_Begin(d) && !DevVoice_Begin(d));
    for (uint32_t i = 0; i < ms; ++i)
    {
        ++sim.tick;
        assert(!DevVoice_Poll(d, &m) && !DevVoice_IsUploading(d));
    }
    assert(sim.sampling && !sim.read && !sim.queries && !sim.transfers);
}

/** @brief 等待模拟应答。@param d 当前设备。@return 最终状态或错误。 */
static VoiceMessage Run(VoiceDevice *d)
{
    VoiceMessage m = {0};
    for (uint32_t i = 0; i < 25000U; ++i)
    {
        ++sim.tick;
        if (DevVoice_Poll(d, &m) && m.kind != VOICE_READY)
            return m;
    }
    assert(0);
    return m;
}

/** @brief 检查尾包、顺序、整段数据一致性及原声回放地址。@param samples 测试录音样本数。 */
static void RoundTrip(uint32_t samples)
{
    VoiceDevice *d = Setup(samples);
    Hold(d, samples / 16U + 1U);
    DevVoice_End(d);
    assert(DevVoice_IsUploading(d) && !sim.sampling && !sim.queries && !sim.read);
    assert(!DevVoice_Begin(d));
    assert(Run(d).kind == VOICE_FINAL);
    assert(sim.ended && !sim.cancelled && sim.sent == samples && sim.packets == (samples + 479U) / 480U);
    assert(!DevVoice_IsUploading(d) && port.replay == sim.pcm && port.replay_samples == samples);
    printf("PASS samples=%lu packets=%lu post-stop elapsed=%lu ms; zero recording-time bus reads/writes, PCM exact\n",
           (unsigned long)samples, (unsigned long)sim.packets, (unsigned long)(sim.tick - sim.opened));
}

/** @brief 模拟草稿从板上非破坏性读取，不能触碰上传游标。 */
static bool Peek(uint32_t at, uint8_t *pcm, uint32_t count)
{
    assert(sim.sampling && !sim.read && at + count <= sim.count && count == 320U);
    memcpy(pcm, sim.pcm + at, count * 2U);
    return true;
}

/** @brief 验证草稿正常或中途故障时，原声均从起点完整上传。 */
static void Hybrid(uint32_t total, bool fault)
{
    VoiceBoardOps hybrid = io;
    hybrid.mic_peek = Peek;
    (void)Setup(total);
    VoiceDevice *d = PortVoiceBoard_Bind(&port, &hybrid, &speaker);
    sim.count = 0;
    sim.preview = true;
    sim.fail_draft = fault;
    assert(DevVoice_Begin(d));
    for (uint32_t i = 1; i <= total / 320U; ++i)
    {
        VoiceMessage m = {0};
        sim.count = i * 320U;
        sim.tick += 20U;
        bool got = DevVoice_Poll(d, &m);
        assert(got == !(fault && i >= 4U));
        assert(!got || m.kind == VOICE_PARTIAL);
        assert(sim.sampling && !sim.read && !DevVoice_IsUploading(d));
    }
    sim.count = total;
    assert(sim.drafts == (fault ? 3U : total / 320U));
    DevVoice_End(d);
    assert(Run(d).kind == VOICE_FINAL && sim.ended && sim.sent == total);
    assert(port.replay == sim.pcm && port.replay_samples == total);
    printf("PASS hybrid samples=%lu draft_frames=%lu fault=%u, CRC32 + PCM + replay exact\n",
           (unsigned long)total, (unsigned long)sim.drafts, (unsigned)fault);
}

/** @brief 运行正常、超时、故障、取消与重试回归。@return 全部通过返回零。 */
int main(void)
{
    Hybrid(320000U, false);
    Hybrid(94783U, false);
    Hybrid(94783U, true);
    RoundTrip(1U);
    RoundTrip(480U);
    RoundTrip(481U);
    RoundTrip(94783U);
    RoundTrip(320000U);
    RoundTrip(320639U);
    VoiceDevice *d = Setup(123U);
    Hold(d, 4000U);
    DevVoice_Cancel(d);
    assert(!sim.sampling && !sim.transfers && !sim.queries && !DevVoice_IsUploading(d));
    Hold(d, 100U);
    DevVoice_End(d);
    sim.stalled = true;
    assert(Run(d).code == VOICE_LINK && !sim.read);
    sim.stalled = false;
    assert(DevVoice_Begin(d));
    DevVoice_End(d);
    assert(Run(d).kind == VOICE_FINAL);
    d = Setup(480U);
    Hold(d, 500U);
    DevVoice_End(d);
    VoiceMessage m;
    assert(!DevVoice_Poll(d, &m) && sim.started);
    DevVoice_Cancel(d);
    assert(sim.cancelled && !sim.read && !DevVoice_IsUploading(d));
    d = Setup(100U);
    sim.no_ready = true;
    Hold(d, 15000U);
    DevVoice_End(d);
    assert(Run(d).code == VOICE_LINK && !sim.read && sim.cancelled);
    d = Setup(100U);
    sim.busy = true;
    Hold(d, 300U);
    DevVoice_End(d);
    assert(Run(d).code == VOICE_SERVICE && !sim.read);
    d = Setup(100U);
    sim.premature = true;
    Hold(d, 300U);
    DevVoice_End(d);
    assert(Run(d).code == VOICE_INCOMPLETE && !sim.read);
    d = Setup(100U);
    sim.bad_start = true;
    assert(DevVoice_Begin(d) && Run(d).code == VOICE_INPUT && !sim.queries);
    d = Setup(100U);
    Hold(d, 1000U);
    sim.bad_sample = true;
    assert(Run(d).code == VOICE_INPUT && !sim.sampling && !sim.queries);
    d = Setup(100U);
    Hold(d, 1000U);
    sim.bad_stop = true;
    DevVoice_End(d);
    assert(Run(d).code == VOICE_INPUT && !sim.queries);
    puts("PASS cancel, retry, service busy, premature final, DMA/start/stop faults, READY and QSPI timeout");
    return 0;
}
