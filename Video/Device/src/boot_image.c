
#include "boot_image.h"

#include <string.h>

#define IMAGE_MAGIC UINT32_C(0x31504156) /* VAP1 */
#define IMAGE_FORMAT 1U
#define NAME_OFFSET 32U
#define HEADER_CRC_OFFSET (NAME_OFFSET + BOOT_APP_NAME_BYTES)

/** @brief 从包头中取一个小端字。@param p 4 字节输入。@return 解码值。 */
static uint32_t Read32(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

/** @copydoc BootImage_Crc32 */
uint32_t BootImage_Crc32(uint32_t crc, const void *data, size_t size)
{
    static const uint32_t table[16] = {
        0x00000000U, 0x1db71064U, 0x3b6e20c8U, 0x26d930acU,
        0x76dc4190U, 0x6b6b51f4U, 0x4db26158U, 0x5005713cU,
        0xedb88320U, 0xf00f9344U, 0xd6d6a3e8U, 0xcb61b38cU,
        0x9b64c2b0U, 0x86d3d2d4U, 0xa00ae278U, 0xbdbdf21cU
    };
    const uint8_t *bytes = data;
    crc = ~crc;
    while (size-- != 0U)
    {
        crc ^= *bytes++;
        crc = (crc >> 4) ^ table[crc & 15U];
        crc = (crc >> 4) ^ table[crc & 15U];
    }
    return ~crc;
}

/** @brief 识别早期 Windows 打包器生成的两种错误名称。@param image 已解码的程序描述。 */
static void NormalizeLegacyName(BootImage *image)
{
    static const char video_legacy[] = "\xe7\x91\x99\xe5\x97\x9b\xee\x95\xb6\xe9\x8e\xbe\xee\x85\x9f\xe6\x96\x81";
    static const char lvgl_legacy[] = "LVGL \xe5\xa9\x95\xe6\x97\x82\xe3\x81\x9a";
    if (image->id == 1U && strcmp(image->name, video_legacy) == 0)
        memcpy(image->name, "视频播放", sizeof("视频播放"));
    if (image->id == 2U && strcmp(image->name, lvgl_legacy) == 0)
        memcpy(image->name, "LVGL 演示", sizeof("LVGL 演示"));
}

/** @copydoc BootImage_Decode */
bool BootImage_Decode(const uint8_t header[BOOT_PACKAGE_HEADER], BootImage *image)
{
    if (Read32(header) != IMAGE_MAGIC || Read32(header + 4) != IMAGE_FORMAT ||
        Read32(header + 8) != BOOT_BOARD_ID || Read32(header + 20) != BOOT_APP_BASE ||
        Read32(header + HEADER_CRC_OFFSET) != BootImage_Crc32(0U, header, HEADER_CRC_OFFSET))
        return false;

    const uint32_t id = Read32(header + 12);
    const uint32_t version = Read32(header + 16);
    const uint32_t length = Read32(header + 24);
    if (id == 0U || version == 0U || length < 8U || length > BOOT_APP_MAX_BYTES ||
        header[NAME_OFFSET] == 0U || memchr(header + NAME_OFFSET, 0, BOOT_APP_NAME_BYTES) == NULL)
        return false;

    *image = (BootImage){.id = id, .version = version, .length = length, .crc = Read32(header + 28)};
    memcpy(image->name, header + NAME_OFFSET, BOOT_APP_NAME_BYTES);
    NormalizeLegacyName(image);
    return true;
}

/** @copydoc BootImage_Same */
bool BootImage_Same(const BootImage *a, const BootImage *b)
{
    return a->id == b->id && a->version == b->version && a->length == b->length && a->crc == b->crc;
}

/** @copydoc BootImage_Vectors */
bool BootImage_Vectors(const uint8_t first[8], uint32_t length)
{
    const uint32_t stack = Read32(first);
    const uint32_t pc = Read32(first + 4);
    const uint32_t entry = pc & ~UINT32_C(1);
    if ((stack & 7U) != 0U || (pc & 1U) == 0U || entry < BOOT_APP_BASE ||
        entry - BOOT_APP_BASE >= length)
        return false;
    return (stack > 0x20000000U && stack <= 0x20020000U) ||
           (stack > 0x24000000U && stack <= 0x24080000U) ||
           (stack > 0x30000000U && stack <= 0x30048000U) ||
           (stack > 0x38000000U && stack <= 0x38010000U);
}

/** @copydoc BootImage_Verify */
BootResult BootImage_Verify(const BootSource *source, const BootImage *image, BootPhase phase,
                            BootProgress progress, void *context)
{
    uint8_t chunk[BOOT_PACKAGE_HEADER];
    uint32_t crc = 0U;

    if (image->length < 8U || image->length > BOOT_APP_MAX_BYTES ||
        source->offset > UINT32_MAX - image->length)
        return BOOT_PACKAGE;

    for (uint32_t done = 0U; done < image->length;)
    {
        uint32_t bytes = image->length - done;
        if (bytes > sizeof(chunk))
            bytes = sizeof(chunk);
        if (!source->read(source->context, source->offset + done, chunk, bytes))
            return BOOT_IO;
        if (done == 0U && !BootImage_Vectors(chunk, image->length))
            return BOOT_PACKAGE;
        crc = BootImage_Crc32(crc, chunk, bytes);
        done += bytes;
        if (progress != NULL && ((done % (16U * 1024U)) == 0U || done == image->length))
            progress(context, phase, done, image->length);
    }
    return crc == image->crc ? BOOT_OK : BOOT_CHECKSUM;
}
