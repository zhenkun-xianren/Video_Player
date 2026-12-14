#include "voice_wire.h"

#include <string.h>

#define VOICE_MAGIC UINT32_C(0x31545356)

/** @brief 读取四个小端字节。@param data 源字节。@return 无符号整数。 */
static uint32_t Read32(const uint8_t *data)
{
    return (uint32_t)data[0] | ((uint32_t)data[1] << 8U) |
           ((uint32_t)data[2] << 16U) | ((uint32_t)data[3] << 24U);
}

/** @brief 写出四个小端字节。@param data 输出缓冲。@param value 无符号整数。 */
static void Write32(uint8_t *data, uint32_t value)
{
    for (unsigned i = 0U; i < 4U; ++i)
        data[i] = (uint8_t)(value >> (8U * i));
}

/** @brief 累计未取反的 CRC32。@param crc 当前校验值。@param data 源数据。
 *  @param bytes 数据字节数。@return 累计值。 */
static uint32_t UpdateCrc(uint32_t crc, const uint8_t *data, size_t bytes)
{
    while (bytes-- != 0U)
    {
        crc ^= *data++;
        for (unsigned bit = 0U; bit < 8U; ++bit)
            crc = (crc >> 1U) ^ ((crc & 1U) ? UINT32_C(0xEDB88320) : 0U);
    }
    return crc;
}

/** @copydoc VoiceWire_Summary */
void VoiceWire_Summary(VoiceMessage *message, const int16_t *pcm, uint32_t count, uint32_t previews)
{
    const uint32_t crc = ~UpdateCrc(UINT32_MAX, (const uint8_t *)pcm, (size_t)count * sizeof(*pcm));
    Write32(message->payload, count);
    Write32(message->payload + 4, crc);
    Write32(message->payload + 8, previews);
    message->size = VOICE_SUMMARY_BYTES;
}

/** @copydoc VoiceWire_Size */
size_t VoiceWire_Size(const uint8_t header[VOICE_HEADER_BYTES])
{
    size_t size = (size_t)header[14] | ((size_t)header[15] << 8U);
    if (Read32(header) != VOICE_MAGIC || size > VOICE_PAYLOAD_BYTES)
        return 0U;
    return VOICE_HEADER_BYTES + size;
}

/** @copydoc VoiceWire_Encode */
size_t VoiceWire_Encode(uint8_t out[VOICE_FRAME_BYTES], const VoiceMessage *message)
{
    if (message->size > VOICE_PAYLOAD_BYTES)
        return 0U;
    Write32(out, VOICE_MAGIC);
    Write32(out + 4, message->session);
    Write32(out + 8, message->sequence);
    out[12] = (uint8_t)message->kind;
    out[13] = message->code;
    out[14] = (uint8_t)message->size;
    out[15] = (uint8_t)(message->size >> 8U);
    memcpy(out + VOICE_HEADER_BYTES, message->payload, message->size);
    uint32_t crc = UpdateCrc(UINT32_MAX, out, 16U);
    crc = UpdateCrc(crc, out + VOICE_HEADER_BYTES, message->size);
    Write32(out + 16U, ~crc);
    return VOICE_HEADER_BYTES + message->size;
}

/** @copydoc VoiceWire_Decode */
bool VoiceWire_Decode(const uint8_t *data, size_t length, VoiceMessage *out)
{
    if (length < VOICE_HEADER_BYTES)
        return false;
    size_t bytes = VoiceWire_Size(data);
    if (bytes == 0U || bytes > length)
        return false;
    uint16_t size = (uint16_t)(bytes - VOICE_HEADER_BYTES);
    uint32_t crc = UpdateCrc(UINT32_MAX, data, 16U);
    crc = UpdateCrc(crc, data + VOICE_HEADER_BYTES, size);
    if (~crc != Read32(data + 16U))
        return false;
    out->session = Read32(data + 4);
    out->sequence = Read32(data + 8);
    out->kind = (VoiceKind)data[12];
    out->code = data[13];
    out->size = size;
    memcpy(out->payload, data + VOICE_HEADER_BYTES, size);
    return true;
}
