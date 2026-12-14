#include "port_voice_tcp.h"
#ifdef VOICE_PAIRED_LAN
#include "voice_discovery.h"
#endif

#include "lwip/inet.h"
#include "lwip/sockets.h"
#include "sdkconfig.h"
#include "voice_wire.h"
#include "voice_adpcm.h"
#include "esp_log.h"
#include <errno.h>
#include <fcntl.h>
#include <string.h>

typedef struct
{
    int socket;
    uint32_t session;
    uint32_t response_sequence;
    TickType_t last_input;
    bool released, chat;
    uint8_t rx[VOICE_FRAME_BYTES];
    size_t used;
    bool preview;
    VoiceDraft draft;
    uint32_t sent, pauses, deadlines, failed;
    uint8_t burst[(VOICE_ADPCM_HOLD / DRAFT_PER_PACKET) * VOICE_FRAME_BYTES];
} VoiceTcp;

/** @brief 为一次录音连电脑。@param preview 草稿使用较短的超时。@return socket 描述符，失败为 -1。 */
static int Connect(bool preview)
{
    struct sockaddr_in address = {.sin_family = AF_INET, .sin_port = htons(CONFIG_VOICE_HOST_PORT)};
#ifdef VOICE_PAIRED_LAN
    uint32_t peer;
    if (!VoiceDiscovery_Find(&peer, preview))
        return -1;
    address.sin_addr.s_addr=peer;
#else
    if (inet_pton(AF_INET, CONFIG_VOICE_HOST_IP, &address.sin_addr) != 1)
        return -1;
#endif
    int fd = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (fd < 0)
        return -1;

    const int enabled = 1;
    const struct timeval send_timeout = {.tv_sec = preview ? 0 : 1, .tv_usec = preview ? 120000 : 0};
    bool ok = fcntl(fd, F_SETFL, O_NONBLOCK) == 0;
    if (ok && connect(fd, (const struct sockaddr *)&address, sizeof(address)) < 0)
    {
        ok = false;
        if (errno == EINPROGRESS)
        {
            fd_set writable;
            FD_ZERO(&writable);
            FD_SET(fd, &writable);
            struct timeval wait = {.tv_sec = preview ? 0 : 2, .tv_usec = preview ? 200000 : 0};
            int error = 0;
            socklen_t size = sizeof(error);
            ok = select(fd + 1, NULL, &writable, NULL, &wait) > 0 &&
                 getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &size) == 0 && error == 0;
        }
    }
    if (!ok || fcntl(fd, F_SETFL, 0) != 0 ||
        setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &enabled, sizeof(enabled)) != 0 ||
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &send_timeout, sizeof(send_timeout)) != 0)
    {
        close(fd);
        return -1;
    }
    return fd;
}

/** @brief 关闭当前 TCP 会话。@param tcp 会话状态。 */
static void Close(VoiceTcp *tcp)
{
    if (tcp->socket >= 0)
        close(tcp->socket);
    tcp->socket = -1;
    tcp->session = 0U;
    tcp->chat = false;
}

/** @brief 把本地通信故障返回给 STM32。@param queue 结果槽。@param session 会话编号。
 *  @param code 语音错误码。 */
static void Error(QueueHandle_t queue, uint32_t session, VoiceError code)
{
    VoiceMessage message = {.session = session, .kind = VOICE_ERROR, .code = (uint8_t)code};
    xQueueOverwrite(queue, &message);
}

/** @brief 处理 TCP 短写。@param fd 套接字。@param wire 线上字节。@param length 字节数。
 *  @return 全部交给网络栈时为 true。 */
static bool SendAll(int fd, const uint8_t *wire, size_t length)
{
    for (size_t sent = 0U; sent < length;)
    {
        int result = send(fd, wire + sent, length - sent, 0);
        if (result < 0 && errno == EINTR)
            continue;
        if (result <= 0)
            return false;
        sent += (size_t)result;
    }
    return length > 0U;
}

/** @brief 终止当前草稿并释放编码器。@param tcp 活动会话。@param q 端口依赖。
 *  @param reason 失败原因，0 为正常结束。失效后仍接受正式的 BEGIN。 */
static void StopDraft(VoiceTcp *tcp, const VoicePeerQueues *q, uint32_t reason)
{
    if (!tcp->preview)
        return;
    tcp->preview = false;
    tcp->failed = reason;
    VoiceDraft_Stop(&tcp->draft);
    Close(tcp);
    (void)q->preview_power(false);
}

/** @brief 将一批 ADPCM 数据合并写入，逐帧保留 CRC 和时间顺序。
 *  @param tcp 草稿会话。@param reason 缓存上限。@return 发送成功为 true。 */
static bool FlushDraft(VoiceTcp *tcp, uint8_t reason)
{
    if (tcp->socket < 0)
        tcp->socket = Connect(true);
    if (tcp->socket < 0)
        return false;
    VoiceDraft *d = &tcp->draft;
    size_t used = 0U;
    for (unsigned at = 0U; at < d->pending;)
    {
        unsigned n = d->pending - at;
        if (n > DRAFT_PER_PACKET)
            n = DRAFT_PER_PACKET;
        VoiceMessage frame = {.kind = VOICE_PREVIEW_ADPCM, .session = tcp->session,
            .sequence = tcp->sent + at, .code = reason, .size = (uint16_t)(n * VOICE_ADPCM_BYTES)};
        memcpy(frame.payload, &d->packets[at], frame.size);
        if (used + VOICE_FRAME_BYTES > sizeof(tcp->burst))
            return false;
        size_t bytes = VoiceWire_Encode(tcp->burst + used, &frame);
        if (bytes == 0U)
            return false;
        used += bytes;
        at += n;
    }
    if (!SendAll(tcp->socket, tcp->burst, used))
        return false;
    tcp->sent += d->pending;
    ++tcp->deadlines;
    VoiceDraft_Sent(d);
    return true;
}

/** @brief 仅处理录音时的 20 ms 只读副本，功率未核实不得发出无线预览。
 *  @param tcp 会话。@param q 板级依赖。@param m STM32 草稿块。 */
static void Draft(VoiceTcp *tcp, const VoicePeerQueues *q, const VoiceMessage *m)
{
    if (m->sequence == 0U)
    {
        StopDraft(tcp, q, 0U);
        Close(tcp);
        tcp->session = m->session;
        tcp->preview = true;
        tcp->response_sequence = tcp->sent = tcp->pauses = tcp->deadlines = tcp->failed = 0U;
        tcp->used = 0U;
        if (!q->online() || !q->preview_power(true) || !VoiceDraft_Start(&tcp->draft))
        {
            StopDraft(tcp, q, 1U);
            return;
        }
    }
    if (!tcp->preview || tcp->session != m->session)
        return;
    tcp->last_input = xTaskGetTickCount();
    if (m->sequence != tcp->draft.encoded || m->size != VOICE_PREVIEW_SAMPLES * 2U ||
        uxQueueMessagesWaiting(q->requests) > 16U)
    {
        StopDraft(tcp, q, 2U);
        return;
    }
    int reason = VoiceDraft_Push(&tcp->draft, m->payload);
    if (reason < 0 || (reason && !FlushDraft(tcp, (uint8_t)reason)))
        StopDraft(tcp, q, 3U);
}

/** @brief 转发请求。松手后建立独立正式连接，从原声第一个样本重新开始。
 *  @param tcp 会话。@param queues 队列。@param message 通过 QSPI 帧 CRC 的消息。 */
static void Request(VoiceTcp *tcp, const VoicePeerQueues *queues, VoiceMessage *message)
{
    if (message->kind == VOICE_PREVIEW_PCM)
    {
        Draft(tcp, queues, message);
        return;
    }
    if (message->kind == VOICE_BEGIN)
    {
        StopDraft(tcp, queues, 0U);
        Close(tcp);
        (void)queues->preview_power(false);
        if (message->code == VOICE_HYBRID)
        {
            /* ESP32-S3 与 STM32 均为小端。计数仅用于诊断，不进入音频。 */
            const uint32_t stats[4] = {tcp->sent, tcp->pauses, tcp->deadlines, tcp->failed};
            message->code = VOICE_ADPCM_HYBRID;
            message->size = sizeof(stats);
            memcpy(message->payload, stats, sizeof(stats));
        }
        tcp->sent = tcp->pauses = tcp->deadlines = tcp->failed = 0U;
        tcp->socket = queues->online() ? Connect(false) : -1;
        if (tcp->socket < 0)
        {
            Error(queues->results, message->session, VOICE_LINK);
            return;
        }
        tcp->session = message->session;
        tcp->chat = message->code == VOICE_CHAT_MODE;
        tcp->released = false;
        tcp->response_sequence = 0U;
        tcp->used = 0U;
    }
    if (tcp->preview)
    {
        if (message->kind == VOICE_CANCEL && message->session == tcp->session)
            StopDraft(tcp, queues, 0U);
        return;
    }
    if (tcp->socket < 0 || message->session != tcp->session)
        return;
    size_t bytes = VoiceWire_Encode(tcp->burst, message);
    if (!SendAll(tcp->socket, tcp->burst, bytes))
    {
        Error(queues->results, tcp->session, VOICE_LINK);
        Close(tcp);
        return;
    }
    tcp->last_input = xTaskGetTickCount();
    if (message->kind == VOICE_END)
        tcp->released = true;
    if (message->kind == VOICE_CANCEL)
        Close(tcp);
}

/** @brief 读取并转发可用的电脑转写更新。@param tcp 电脑会话。@param results 结果槽。
 *  @return 正常或暂时无数据时为 true。 */
static bool Receive(VoiceTcp *tcp, QueueHandle_t results)
{
    /* 聊天模式每次只收一帧，队列满时依靠 TCP 窗口施加背压。 */
    size_t want = sizeof(tcp->rx);
    if (tcp->chat)
    {
        if (uxQueueSpacesAvailable(results) == 0U)
            return true;
        want = tcp->used < VOICE_HEADER_BYTES ? VOICE_HEADER_BYTES : VoiceWire_Size(tcp->rx);
        if (want <= tcp->used)
            return false;
    }
    int n = recv(tcp->socket, tcp->rx + tcp->used, want - tcp->used, MSG_DONTWAIT);
    if (n < 0)
        return errno == EAGAIN || errno == EWOULDBLOCK;
    if (n == 0)
        return false;
    tcp->used += (size_t)n;
    while (tcp->used >= VOICE_HEADER_BYTES)
    {
        size_t length = VoiceWire_Size(tcp->rx);
        if (length == 0U)
            return false;
        if (tcp->used < length)
            return true;
        VoiceMessage response;
        if (!VoiceWire_Decode(tcp->rx, length, &response) || response.session != tcp->session ||
            response.sequence != tcp->response_sequence++ || response.kind < VOICE_PARTIAL ||
            response.kind > (tcp->chat ? VOICE_CHAT_WAIT : VOICE_READY))
            return false;

        tcp->used -= length;
        memmove(tcp->rx, tcp->rx + length, tcp->used);
        if (tcp->preview && response.kind != VOICE_PARTIAL)
            return false;
        if (tcp->chat)
        {
            tcp->last_input = xTaskGetTickCount();
            if (xQueueSend(results, &response, 0U) != pdTRUE)
                return false;
        }
        else
            xQueueOverwrite(results, &response);
        if (response.kind == VOICE_FINAL || response.kind == VOICE_SILENCE || response.kind == VOICE_ERROR)
        {
            Close(tcp);
            break;
        }
    }
    return true;
}

/** @brief 仅在上电联网后空闲时运行一次，检查编码速度、栈余量和限功率回读。
 *  测试字节只在内存运行，不采集、不出声、不连识别服务，也不进入正式会话。
 *  @param tcp 空闲会话。@param q 设备接口。 */
static void TestPreview(VoiceTcp *tcp, const VoicePeerQueues *q)
{
    uint8_t data[VOICE_PREVIEW_SAMPLES * 2U];
    uint32_t prng = 1U;
    bool low = q->preview_power(true);
    bool restored = q->preview_power(false);
    bool ok = VoiceDraft_Start(&tcp->draft);
    TickType_t start = xTaskGetTickCount();
    for (unsigned i = 0; ok && i < VOICE_ADPCM_HOLD; ++i)
    {
        for (unsigned k = 0; k < sizeof(data); k += 2U)
        {
            prng = prng * 1664525U + 1013904223U;
            data[k] = (uint8_t)(prng >> 24U);
            data[k+1U] = (uint8_t)(8U + ((prng >> 16U) & 3U));
        }
        int result = VoiceDraft_Push(&tcp->draft, data);
        ok = result >= 0;
        if (result > 0)
            VoiceDraft_Sent(&tcp->draft);
    }
    unsigned elapsed = (unsigned)pdTICKS_TO_MS(xTaskGetTickCount() - start);
    unsigned frames = (unsigned)tcp->draft.encoded;
    VoiceDraft_Stop(&tcp->draft);
    ESP_LOGI("voice", "CHAT5 selftest online=1 power2=%u restored=%u adpcm=%u frames=%u elapsed_ms=%u stack_free=%u",
             (unsigned)low, (unsigned)restored, (unsigned)ok, frames, elapsed,
             (unsigned)uxTaskGetStackHighWaterMark(NULL));
}

/** @copydoc PortVoiceTcp_Run */
void PortVoiceTcp_Run(void *context)
{
    const VoicePeerQueues *queues = context;
    static VoiceTcp tcp = {.socket = -1};
    bool tested = false;
    for (;;)
    {
        VoiceMessage message;
        if (xQueueReceive(queues->requests, &message, tcp.chat ? 1U : pdMS_TO_TICKS(5U)) == pdTRUE)
            Request(&tcp, queues, &message);
        if (tcp.preview)
        {
            if (xTaskGetTickCount() - tcp.last_input > pdMS_TO_TICKS(1200U) ||
                (tcp.socket >= 0 && !Receive(&tcp, queues->results)))
                StopDraft(&tcp, queues, 4U);
            continue;
        }
        if (tcp.socket < 0)
        {
            if (!tested && queues->online() && uxQueueMessagesWaiting(queues->requests) == 0U)
            {
                tested = true;
                TestPreview(&tcp, queues);
            }
            continue;
        }
        bool ok = true;
        if (tcp.chat)
        {
            for (unsigned i = 0; i < 8U && tcp.socket >= 0; ++i)
            {
                size_t before = tcp.used;
                ok = Receive(&tcp, queues->chat);
                if (!ok || tcp.used == before)
                    break;
            }
        }
        else
            ok = Receive(&tcp, queues->results);
        if (!ok)
        {
            Error(queues->results, tcp.session, VOICE_LINK);
            Close(&tcp);
        }
        else if (tcp.socket >= 0 && xTaskGetTickCount() - tcp.last_input >=
                 pdMS_TO_TICKS(tcp.chat ? VOICE_CHAT_WAIT_MS : (tcp.released ? VOICE_FINAL_WAIT_MS : 4000U)))
        {
            Error(queues->results, tcp.session, VOICE_TIMEOUT);
            Close(&tcp);
        }
    }
}
