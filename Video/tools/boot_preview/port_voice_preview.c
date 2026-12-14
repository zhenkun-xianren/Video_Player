#include <winsock2.h>
#include <ws2tcpip.h>

#include "port_voice_preview.h"
#include "dev_voice_impl.h"

#include <string.h>

typedef struct
{
    VoiceDevice device;
    SOCKET socket;
    uint16_t port;
    bool connecting;
    bool stopped;
    bool end_sent;
    uint32_t session;
    uint32_t start;
    uint32_t outgoing;
    uint32_t incoming;
    uint8_t in[VOICE_FRAME_BYTES];
    uint8_t out[VOICE_FRAME_BYTES];
    size_t received;
    size_t to_send;
    size_t sent;
} PreviewVoice;

static PreviewVoice s_preview = {.socket = INVALID_SOCKET};

/** @brief 初始化 WinSock。@param base 设备基类。@return WSAStartup 错误码，0 为成功。 */
static int Init(DevDevice *base)
{
    (void)base;
    WSADATA data;
    return WSAStartup(MAKEWORD(2, 2), &data);
}

/** @brief 关闭连接，让识别服务停止该次采集。@param device 语音设备。 */
static void Cancel(VoiceDevice *device)
{
    PreviewVoice *voice = (PreviewVoice *)device;
    if (voice->socket != INVALID_SOCKET)
        closesocket(voice->socket);
    voice->socket = INVALID_SOCKET;
}

/** @brief 发起非阻塞本地连接。@param device 语音设备。@return 已创建连接为 true。 */
static bool Begin(VoiceDevice *device)
{
    PreviewVoice *voice = (PreviewVoice *)device;
    Cancel(device);
    voice->socket = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (voice->socket == INVALID_SOCKET)
        return false;

    u_long mode = 1U;
    const int enabled = 1;
    if (ioctlsocket(voice->socket, FIONBIO, &mode) != 0 ||
        setsockopt(voice->socket, IPPROTO_TCP, TCP_NODELAY, (const char *)&enabled, sizeof(enabled)) != 0)
    {
        Cancel(device);
        return false;
    }

    struct sockaddr_in address = {0};
    address.sin_family = AF_INET;
    address.sin_port = htons(voice->port);
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    voice->connecting = connect(voice->socket, (const struct sockaddr *)&address, sizeof(address)) != 0;
    if (voice->connecting && WSAGetLastError() != WSAEWOULDBLOCK)
    {
        Cancel(device);
        return false;
    }
    voice->start = (uint32_t)GetTickCount();
    if (++voice->session == 0U)
        ++voice->session;
    voice->outgoing = 0U;
    voice->incoming = 0U;
    voice->received = 0U;
    voice->to_send = 0U;
    voice->sent = 0U;
    voice->end_sent = false;
    voice->stopped = false;
    return true;
}

/** @brief 请求结束录音。@param device 语音设备。 */
static void End(VoiceDevice *device)
{
    ((PreviewVoice *)device)->stopped = true;
}

/** @brief 关闭连接并提交一次错误。@param voice 端口。@param message 更新输出。
 *  @param code 错误类型。@return true 表示有更新。 */
static bool Fail(PreviewVoice *voice, VoiceMessage *message, VoiceError code)
{
    Cancel(&voice->device);
    *message = (VoiceMessage){.kind = VOICE_ERROR, .code = (uint8_t)code};
    return true;
}

/** @brief 查询非阻塞连接。@param voice 端口。@return 1 已连接，0 等待，-1 出错。 */
static int Connected(PreviewVoice *voice)
{
    if (!voice->connecting)
        return 1;
    fd_set write_set, error_set;
    FD_ZERO(&write_set);
    FD_ZERO(&error_set);
    FD_SET(voice->socket, &write_set);
    FD_SET(voice->socket, &error_set);
    struct timeval wait = {0};
    int result = select(0, NULL, &write_set, &error_set, &wait);
    if (result < 0 || FD_ISSET(voice->socket, &error_set))
        return -1;
    if (result == 0)
        return (uint32_t)GetTickCount() - voice->start < 3000U ? 0 : -1;
    voice->connecting = false;
    return 1;
}

/** @brief 推进待发控制帧。@param voice 端口。@return 没有致命发送错误为 true。 */
static bool SendCommands(PreviewVoice *voice)
{
    if (voice->sent == voice->to_send &&
        (voice->outgoing == 0U || (voice->stopped && !voice->end_sent)))
    {
        VoiceKind kind = voice->outgoing == 0U ? VOICE_MIC_BEGIN : VOICE_END;
        VoiceMessage command = {.session = voice->session, .sequence = voice->outgoing++, .kind = kind};
        voice->end_sent = kind == VOICE_END;
        voice->to_send = VoiceWire_Encode(voice->out, &command);
        voice->sent = 0U;
    }
    if (voice->sent == voice->to_send)
        return true;
    int n = send(voice->socket, (const char *)voice->out + voice->sent,
                 (int)(voice->to_send - voice->sent), 0);
    if (n <= 0)
        return n < 0 && WSAGetLastError() == WSAEWOULDBLOCK;
    voice->sent += (size_t)n;
    return true;
}

/** @brief 接收完整的语音服务响应。@param device 语音设备。@param message 单条返回消息。
 *  @return 有消息或故障时为 true。 */
static bool Poll(VoiceDevice *device, VoiceMessage *message)
{
    PreviewVoice *voice = (PreviewVoice *)device;
    if (voice->socket == INVALID_SOCKET)
        return false;
    const int connected = Connected(voice);
    if (connected < 0 || (connected && !SendCommands(voice)))
        return Fail(voice, message, VOICE_LINK);
    if (!connected)
        return false;

    size_t bytes = voice->received < VOICE_HEADER_BYTES ? 0U : VoiceWire_Size(voice->in);
    if (bytes == 0U || voice->received < bytes)
    {
        int n = recv(voice->socket, (char *)voice->in + voice->received,
                     (int)(sizeof(voice->in) - voice->received), 0);
        if (n > 0)
            voice->received += (size_t)n;
        else if (n == 0 || WSAGetLastError() != WSAEWOULDBLOCK)
            return Fail(voice, message, VOICE_LINK);
    }
    if (voice->incoming == 0U && (uint32_t)GetTickCount() - voice->start >= 5000U)
        return Fail(voice, message, VOICE_TIMEOUT);
    if (voice->received < VOICE_HEADER_BYTES)
        return false;
    bytes = VoiceWire_Size(voice->in);
    if (bytes == 0U)
        return Fail(voice, message, VOICE_INCOMPLETE);
    if (voice->received < bytes)
        return false;
    if (!VoiceWire_Decode(voice->in, bytes, message) || message->session != voice->session ||
        message->sequence != voice->incoming++)
        return Fail(voice, message, VOICE_INCOMPLETE);
    voice->received -= bytes;
    memmove(voice->in, voice->in + bytes, voice->received);
    if (message->kind == VOICE_FINAL || message->kind == VOICE_SILENCE || message->kind == VOICE_ERROR)
        Cancel(device);
    return true;
}

/** @copydoc PortVoicePreview_Bind */
VoiceDevice *PortVoicePreview_Bind(uint16_t port)
{
    static const DevLifecycle lifecycle = {.initialize = Init};
    static const VoiceOps ops = {.begin = Begin, .end = End, .cancel = Cancel, .poll = Poll};
    s_preview.port = port;
    s_preview.device = (VoiceDevice){.base = {.lifecycle = &lifecycle}, .ops = &ops};
    return DevDevice_Init(&s_preview.device.base) == 0 ? &s_preview.device : NULL;
}
