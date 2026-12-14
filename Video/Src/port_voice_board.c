#include "port_voice_board.h"

#include <string.h>

#define AUDIO_PACKET_MS 30U
#define FRAME_SAMPLES (VOICE_RATE * AUDIO_PACKET_MS / 1000U)
#define BUS_INTERVAL_MS 8U
#define BUS_TIMEOUT_MS 230U
#define SERVICE_START_MS 3500U
#define REPLAY_RATE 48000U
#define REPLAY_RATIO (REPLAY_RATE / VOICE_RATE)
#define REPLAY_BLOCK 256U
#define REPLAY_DRAIN_FRAMES (REPLAY_RATE / 40U) /* 覆盖两个 DMA 半缓冲和 I2S FIFO。 */
#define REPLAY_TIMEOUT_MARGIN_MS 1000U

_Static_assert(FRAME_SAMPLES * sizeof(uint16_t) <= VOICE_PAYLOAD_BYTES, "PCM fits in one QSPI frame");
_Static_assert(REPLAY_RATE % VOICE_RATE == 0U, "Replay uses integer-rate conversion");

/** @brief 停止正在回放的喇叭并归还录音缓冲。@param voice 板级语音实例。 */
static void StopPlayback(PortVoiceBoard *voice)
{
    if (voice->replay_armed)
        DevAudio_StreamStop(voice->speaker);
    voice->replay_armed = false;
    voice->replay = NULL;
}

/** @brief 将一小段 16 kHz 原音线性插值写入喇叭的 48 kHz 队列。
 *  @param voice 持有完整且不再写入的板端录音的语音实例。 */
static void SupplyPlayback(PortVoiceBoard *voice)
{
    uint32_t left = voice->replay_samples - voice->replay_next;
    uint32_t remaining = DevAudio_StreamFree(voice->speaker) / REPLAY_RATIO;
    if (remaining > left)
        remaining = left;
    int16_t pcm[REPLAY_BLOCK * REPLAY_RATIO];
    while (remaining != 0U)
    {
        uint32_t count = remaining < REPLAY_BLOCK ? remaining : REPLAY_BLOCK;
        for (uint32_t i = 0U; i < count; ++i)
        {
            uint32_t source = voice->replay_next + i;
            int32_t sample = voice->replay[source];
            int32_t next = source + 1U < voice->replay_samples ? voice->replay[source + 1U] : sample;
            for (uint32_t phase = 0U; phase < REPLAY_RATIO; ++phase)
                pcm[i * REPLAY_RATIO + phase] = (int16_t)(sample + (next - sample) * (int32_t)phase / (int32_t)REPLAY_RATIO);
        }
        DevAudio_StreamWrite(voice->speaker, pcm, count * REPLAY_RATIO);
        voice->replay_next += count;
        remaining -= count;
    }
    if (left != 0U && voice->replay_next == voice->replay_samples)
        DevAudio_StreamEnd(voice->speaker);
}

/** @copydoc PortVoiceBoard_ServicePlayback */
void PortVoiceBoard_ServicePlayback(PortVoiceBoard *voice)
{
    if (voice->replay == NULL)
        return;

    if (!voice->replay_armed)
    {
        if (DevAudio_StreamStart(voice->speaker) != DEV_AUDIO_OK)
        {
            StopPlayback(voice);
            return;
        }
        SupplyPlayback(voice);
        voice->replay_started = voice->io->tick_ms();
        voice->replay_drain = 0U;
        DevAudio_StreamBegin(voice->speaker);
        voice->replay_armed = true;
        return;
    }

    uint32_t frames = DevAudio_StreamFrames(voice->speaker);
    if (voice->replay_next == voice->replay_samples && voice->replay_drain == 0U &&
        DevAudio_StreamBuffered(voice->speaker) == 0U)
        voice->replay_drain = frames + REPLAY_DRAIN_FRAMES;
    uint32_t deadline = voice->replay_samples / (VOICE_RATE / 1000U) + REPLAY_TIMEOUT_MARGIN_MS;
    if ((voice->replay_drain != 0U && frames >= voice->replay_drain) ||
        DevAudio_StreamError(voice->speaker) != 0U || voice->io->tick_ms() - voice->replay_started >= deadline)
    {
        StopPlayback(voice);
        return;
    }
    SupplyPlayback(voice);
}

/** @brief 初始化既有 QSPI 板级连接。@param base 设备基类。@return 0 为正常。 */
static int Init(DevDevice *base)
{
    PortVoiceBoard *voice = (PortVoiceBoard *)(VoiceDevice *)base;
    return voice->io->bus_init() ? 0 : -1;
}

#define VOICE_PROBE_ID UINT32_C(0xD16B1600)
#define VOICE_GUARD_VERSION 17U /* 仅自检 READY 返回短峰保护版本，正常录音协议不变。 */

/** @brief 开始仅写入板上 SDRAM 的录音，不建立网络会话。
 *  @param device 已绑定的语音设备。@return 忙时返回 false，采样错误由下一次轮询报告。 */
static bool Begin(VoiceDevice *device)
{
    PortVoiceBoard *voice = (PortVoiceBoard *)device;
    if (voice->active)
        return false;
    StopPlayback(voice);
    if (voice->probe_state < 4U)
        voice->probe_state = 6U; /* 手动录音优先，禁止录完后再自动测试。 */
    if (voice->session == 0U)
        voice->session = voice->io->tick_ms() << 8U;
    if (++voice->session == 0U || voice->session == VOICE_PROBE_ID)
        ++voice->session;
    voice->outgoing = 0U;
    voice->previews = 0U;
    voice->preview_failed = false;
    voice->last_poll = voice->io->tick_ms();
    voice->sent_end = false;
    voice->host_ready = false;
    voice->bad_response = false;
    voice->recording = voice->io->mic_start();
    voice->mic_error = !voice->recording;
    voice->active = true;
    return true;
}

/** @brief 停止 ADC 并收齐 DMA 尾块，之后才开始计算连接和传输超时。
 *  @param device 正在采集的设备。重复调用不重置计时，停止失败由轮询报告。 */
static void End(VoiceDevice *device)
{
    PortVoiceBoard *voice = (PortVoiceBoard *)device;
    if (!voice->recording)
        return;
    voice->mic_error = !voice->io->mic_stop();
    voice->recording = false;
    voice->started = voice->io->tick_ms();
    voice->last_exchange = voice->started;
    voice->last_poll = voice->started - BUS_INTERVAL_MS;
}

/** @brief 查询录音停止后的连接和上传状态。@param device 语音设备。
 *  @return 从成功停止采样到发完结束帧期间返回 true。 */
static bool Uploading(const VoiceDevice *device)
{
    const PortVoiceBoard *voice = (const PortVoiceBoard *)device;
    return voice->active && !voice->recording && !voice->mic_error && !voice->sent_end;
}

/** @brief 写入带填充的完整 QSPI 帧。@param voice 板级语音实例。@param message 要发出的消息。 */
static void Encode(PortVoiceBoard *voice, const VoiceMessage *message)
{
    size_t bytes = VoiceWire_Encode(voice->tx, message);
    memset(voice->tx + bytes, 0, sizeof(voice->tx) - bytes);
}

/** @brief 生成固定的非语音测试字节，正常和空闲事务携带相同负载。
 *  @param m 待发的 QSPI 帧。该数据只用来施加负载，不接触板上录音。 */
static void ProbePattern(VoiceMessage *m)
{
    uint32_t x = 17U;
    m->size = 2U * VOICE_PREVIEW_SAMPLES;
    for (unsigned i = 0U; i < m->size; i += 2U)
    {
        x = x * UINT32_C(1664525) + UINT32_C(1013904223);
        uint16_t value = (uint16_t)(2048U + (x >> 22U));
        m->payload[i] = (uint8_t)value;
        m->payload[i + 1U] = (uint8_t)(value >> 8U);
    }
}

/** @brief 不启用 ADC 的一次启动自检。发送 48 个内存测试块，再发开始和取消。
 *  @param voice 板级端口。握手超时只终止自检，保留后续手动操作能力。 */
void PortVoiceBoard_Probe(PortVoiceBoard *voice)
{
    if (voice->active || voice->probe_state >= 4U || voice->io == NULL)
        return;
    uint32_t now = voice->io->tick_ms();
    if (voice->probe_state == 0U)
    {
        voice->probe_state = 1U;
        voice->probe_start = now;
        voice->probe_last = now;
        return;
    }
    if (now - voice->probe_start >= 12000U)
    {
        voice->probe_state = 5U;
        return;
    }
    uint32_t period = voice->probe_state == 1U ? 20U :
                      (voice->probe_state == 2U ? 550U : 8U);
    if (now - voice->probe_last < period)
        return;
    uint32_t generation = voice->io->bus_ready();
    if (!generation || generation == voice->generation)
        return;
    voice->generation = generation;
    voice->probe_last = now;
    VoiceMessage packet = {.session = VOICE_PROBE_ID};
    if (voice->probe_state == 1U)
    {
        packet.kind = VOICE_PREVIEW_PCM;
        packet.sequence = voice->probe_frames;
        ProbePattern(&packet);
    }
    else if (voice->probe_state == 2U)
    {
        packet.kind = VOICE_BEGIN;
        packet.code = VOICE_HYBRID;
    }
    else if (voice->probe_ready)
    {
        packet.kind = VOICE_CANCEL;
        packet.sequence = 1U;
    }
    Encode(voice, &packet);
    if (!voice->io->bus_exchange(voice->tx, voice->rx))
    {
        voice->probe_state = 5U;
        return;
    }
    if (voice->probe_state == 1U)
    {
        if (++voice->probe_frames == VOICE_ADPCM_HOLD)
            voice->probe_state = 2U;
    }
    else if (voice->probe_state == 2U)
        voice->probe_state = 3U;
    else if (voice->probe_ready)
        voice->probe_state = voice->probe_ready == VOICE_GUARD_VERSION ? 4U : 5U;
    else if (VoiceWire_Decode(voice->rx, sizeof(voice->rx), &packet) && packet.session == VOICE_PROBE_ID)
    {
        if (packet.kind == VOICE_READY)
            /* 旧服务也要发 CANCEL 释放连接，但不能将它记作 V17 自检成功。 */
            voice->probe_ready = packet.code == VOICE_GUARD_VERSION ? VOICE_GUARD_VERSION : 1U;
        else if (packet.kind == VOICE_ERROR)
            voice->probe_state = 5U;
    }
}

/** @brief 停止采样并尝试取消 ESP32 上的当前会话。@param device 语音设备。 */
static void Cancel(VoiceDevice *device)
{
    PortVoiceBoard *voice = (PortVoiceBoard *)device;
    StopPlayback(voice);
    End(device);
    if (voice->active && (voice->outgoing != 0U || voice->previews != 0U))
    {
        uint32_t ready = voice->io->bus_ready();
        if (ready != 0U && ready != voice->generation)
        {
            VoiceMessage cancel = {.session = voice->session, .sequence = voice->outgoing,
                                   .kind = VOICE_CANCEL};
            Encode(voice, &cancel);
            voice->generation = ready;
            (void)voice->io->bus_exchange(voice->tx, voice->rx);
        }
    }
    voice->active = false;
}

/** @brief 停止当前会话并创建本地错误。@param voice 板级语音实例。
 *  @param message 错误消息输出。@param code 错误类型。@return true 表示有更新。 */
static bool Fail(PortVoiceBoard *voice, VoiceMessage *message, VoiceError code)
{
    Cancel(&voice->device);
    *message = (VoiceMessage){.kind = VOICE_ERROR, .code = (uint8_t)code};
    return true;
}

/** @brief 先建立会话，收到电脑 READY 后才从完整录音中取样，避免连接时塞满桥接队列。
 *  @param voice 已停止采集的实例。@param samples 尚未发送的样本数。
 *  @param message 清零后的待发帧，等待时保持空帧。@return 录音读取失败时为 false。 */
static bool Next(PortVoiceBoard *voice, uint32_t samples, VoiceMessage *message)
{
    if (voice->outgoing == 0U)
    {
        message->kind = VOICE_BEGIN;
        message->code = VOICE_HYBRID;
    }
    else if (!voice->host_ready || voice->sent_end)
        return true;
    else if (samples != 0U)
    {
        if (samples > FRAME_SAMPLES)
            samples = FRAME_SAMPLES;
        message->kind = VOICE_PCM;
        message->size = (uint16_t)(samples * sizeof(uint16_t));
        if (!voice->io->mic_read(message->payload, samples))
            return false;
    }
    else
    {
        uint32_t count = 0U;
        const int16_t *pcm = voice->io->mic_recording(&count);
        if (count != 0U && pcm == NULL)
            return false;
        message->kind = VOICE_END;
        VoiceWire_Summary(message, pcm, count, voice->previews);
        voice->sent_end = true;
    }

    message->session = voice->session;
    message->sequence = voice->outgoing++;
    return true;
}

/** @brief 从已提交的 DMA 块取草稿副本。异常仅关闭本段草稿，ADC 与正式上传继续。
 *  @param voice 当前设备。@param samples 已采集的样本总数。@param message 接收草稿。
 *  @return 仅当收到当前录音的草稿文字时为 true。 */
static bool Preview(PortVoiceBoard *voice, uint32_t samples, VoiceMessage *message)
{
    const uint32_t offset = voice->previews * VOICE_PREVIEW_SAMPLES;
    uint32_t now = voice->io->tick_ms();
    if (voice->preview_failed || voice->io->mic_peek == NULL || samples < offset + VOICE_PREVIEW_SAMPLES ||
        now - voice->last_poll < 4U)
        return false;
    voice->last_poll = now;
    uint32_t generation = voice->io->bus_ready();
    if (generation == 0U || generation == voice->generation)
        return false;
    VoiceMessage copy = {.session = voice->session, .sequence = voice->previews,
                         .kind = VOICE_PREVIEW_PCM, .size = 2U * VOICE_PREVIEW_SAMPLES};
    if (!voice->io->mic_peek(offset, copy.payload, VOICE_PREVIEW_SAMPLES))
    {
        voice->preview_failed = true;
        return false;
    }
    Encode(voice, &copy);
    voice->generation = generation;
    if (!voice->io->bus_exchange(voice->tx, voice->rx))
    {
        voice->preview_failed = true;
        return false;
    }
    ++voice->previews;
    return VoiceWire_Decode(voice->rx, sizeof(voice->rx), message) &&
           message->session == voice->session && message->kind == VOICE_PARTIAL;
}

/** @brief 采集中只发草稿副本，松手后从头传输完整原声。
 *  @param device 语音设备。@param message 接收当前会话的应答或本地错误。
 *  @return 有更新时为 true，等待或无应答时为 false。 */
static bool Poll(VoiceDevice *device, VoiceMessage *message)
{
    PortVoiceBoard *voice = (PortVoiceBoard *)device;
    if (!voice->active)
        return false;
    uint32_t samples;
    if (voice->mic_error || !voice->io->mic_available(&samples))
        return Fail(voice, message, voice->outgoing == 0U ? VOICE_INPUT : VOICE_INCOMPLETE);
    if (voice->recording)
        return Preview(voice, samples, message);

    uint32_t now = voice->io->tick_ms();
    if (now - voice->last_exchange >= BUS_TIMEOUT_MS)
        return Fail(voice, message, VOICE_LINK);
    if (!voice->host_ready && now - voice->started >= SERVICE_START_MS)
        return Fail(voice, message, VOICE_LINK);
    if (now - voice->last_poll < BUS_INTERVAL_MS)
        return false;
    voice->last_poll = now;

    uint32_t generation = voice->io->bus_ready();
    if (generation == 0U || generation == voice->generation)
        return false;

    VoiceMessage next = {0};
    if (!Next(voice, samples, &next))
        return Fail(voice, message, VOICE_INCOMPLETE);
    Encode(voice, &next);
    voice->generation = generation;
    if (!voice->io->bus_exchange(voice->tx, voice->rx))
        return Fail(voice, message, VOICE_LINK);
    voice->last_exchange = voice->io->tick_ms();

    if (!VoiceWire_Decode(voice->rx, sizeof(voice->rx), message))
    {
        /* 单帧应答损坏时允许后续草稿覆盖，连续失败则终止上传。 */
        if (voice->bad_response)
            return Fail(voice, message, VOICE_INCOMPLETE);
        voice->bad_response = true;
        return false;
    }
    voice->bad_response = false;
    if (message->kind == VOICE_IDLE || message->session != voice->session)
        return false;
    if (message->kind == VOICE_ERROR)
        return Fail(voice, message, message->code != 0U ? (VoiceError)message->code : VOICE_SERVICE);
    if (message->kind == VOICE_READY)
        voice->host_ready = true;
    if (message->kind == VOICE_FINAL || message->kind == VOICE_SILENCE)
    {
        if (!voice->sent_end)
            return Fail(voice, message, VOICE_INCOMPLETE);
        voice->active = false;
        if (message->code == VOICE_RECORDING_SAVED && voice->speaker != NULL)
        {
            voice->replay = voice->io->mic_recording(&voice->replay_samples);
            voice->replay_next = 0U;
        }
    }
    return true;
}

/** @copydoc PortVoiceBoard_Bind */
VoiceDevice *PortVoiceBoard_Bind(PortVoiceBoard *port, const VoiceBoardOps *io, AudioDevice *speaker)
{
    static const DevLifecycle lifecycle = {.initialize = Init};
    static const VoiceOps ops = {
        .begin = Begin, .end = End, .cancel = Cancel, .poll = Poll, .uploading = Uploading
    };
    if (port == NULL || io == NULL || io->tick_ms == NULL || io->mic_start == NULL ||
        io->mic_stop == NULL || io->mic_available == NULL || io->mic_read == NULL ||
        io->bus_init == NULL || io->bus_ready == NULL || io->bus_exchange == NULL ||
        io->mic_recording == NULL)
        return NULL;
    *port = (PortVoiceBoard){.device = {.base = {.lifecycle = &lifecycle}, .ops = &ops}, .io = io, .speaker = speaker};
    return DevDevice_Init(&port->device.base) == 0 ? &port->device : NULL;
}
