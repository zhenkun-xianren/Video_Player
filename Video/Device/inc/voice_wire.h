#ifndef VIDEO_VOICE_WIRE_H
#define VIDEO_VOICE_WIRE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define VOICE_PORT 8767U
#define VOICE_RATE 16000U
#define VOICE_LIMIT_MS 20000U
#define VOICE_FINAL_WAIT_MS 40000U /* 桥接发完结束帧后等待电脑最终转写的毫秒数。 */
#define VOICE_FRAME_BYTES 1024U
#define VOICE_HEADER_BYTES 20U
#define VOICE_PAYLOAD_BYTES (VOICE_FRAME_BYTES - VOICE_HEADER_BYTES)
#define VOICE_CHAT_MODE 9U /* 程序 5：停采后整段上传，再接收按句播报。 */
#define VOICE_CHAT_SIGNATURE UINT32_C(0x31354743) /* CG51 */
#define VOICE_CHAT_SAMPLES (20U * VOICE_RATE)
#define VOICE_CHAT_WAIT_MS 90000U
#define VOICE_HYBRID 7U /* 正式 BEGIN 的 code，沿用既有 0 至 6 号模式。 */
#define VOICE_PREVIEW_SAMPLES 320U
#define VOICE_OPUS_BYTES 40U /* 16 kbit/s，20 ms，CBR。 */
#define VOICE_ADPCM_HYBRID 8U /* ESP32 向电脑报告的预览格式。 */
#define VOICE_ADPCM_BYTES 164U /* 4 字节头 + 319 个半字节，末尾补零。 */
#define VOICE_ADPCM_HOLD 48U /* 960 ms 一批，尾部不足一批时由完整原声覆盖。 */
#define VOICE_SUMMARY_BYTES 12U
#define VOICE_MAILBOX_MAGIC UINT32_C(0x31515256)
#define VOICE_RECORDING_SAVED UINT8_C(1) /* FINAL 或 SILENCE 的电脑落盘确认。 */

typedef enum
{
    VOICE_IDLE = 0, VOICE_BEGIN, VOICE_PCM, VOICE_END, VOICE_CANCEL, VOICE_MIC_BEGIN,
    VOICE_PREVIEW_PCM = 7, VOICE_PREVIEW_OPUS, VOICE_PREVIEW_ADPCM,
    VOICE_PARTIAL = 16, VOICE_FINAL, VOICE_SILENCE, VOICE_ERROR, VOICE_READY,
    VOICE_CHAT_TEXT = 21, VOICE_CHAT_LINE, VOICE_CHAT_AUDIO, VOICE_CHAT_WAIT
} VoiceKind;

typedef enum
{
    VOICE_LINK = 1, VOICE_INPUT, VOICE_SERVICE, VOICE_INCOMPLETE, VOICE_TIMEOUT
} VoiceError;

typedef struct
{
    uint32_t session;
    uint32_t sequence;
    VoiceKind kind;
    uint8_t code;
    uint16_t size;
    uint8_t payload[VOICE_PAYLOAD_BYTES];
} VoiceMessage;

/** @brief 写入停采后的完整 PCM 采样数、CRC32 和预览分块计数。
 *  @param message END 消息。@param pcm 板上原声。@param count 实际样本数。
 *  @param previews 仅为预览送往 ESP32 的 20 ms 块数。 */
void VoiceWire_Summary(VoiceMessage *message, const int16_t *pcm, uint32_t count, uint32_t previews);

/** @brief 校验固定头部并返回整帧字节数。@param header 20 字节头部。@return 无效时为 0。 */
size_t VoiceWire_Size(const uint8_t header[VOICE_HEADER_BYTES]);

/** @brief 编码小端头部、载荷和 CRC32。@param out 至少 1024 字节的缓冲。
 *  @param message 消息。@return 实际字节数，超限为 0。 */
size_t VoiceWire_Encode(uint8_t out[VOICE_FRAME_BYTES], const VoiceMessage *message);

/** @brief 校验并解码一帧，忽略固定事务的尾部填充字节。@param data 源数据。
 *  @param length 可访问字节数。@param out 成功时提交的消息。@return 校验通过为 true。 */
bool VoiceWire_Decode(const uint8_t *data, size_t length, VoiceMessage *out);

#endif
