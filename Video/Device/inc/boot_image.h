
#ifndef VIDEO_BOOT_IMAGE_H
#define VIDEO_BOOT_IMAGE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define BOOT_FLASH_BASE       UINT32_C(0x08000000)
#define BOOT_APP_BASE         UINT32_C(0x08080000)
#define BOOT_FLASH_END        UINT32_C(0x08200000)
#define BOOT_FLASH_SECTOR     UINT32_C(0x00020000)
#define BOOT_FLASH_WORD       32U
#define BOOT_APP_RECEIPT      (BOOT_FLASH_END - BOOT_FLASH_WORD)
#define BOOT_APP_MAX_BYTES    (BOOT_APP_RECEIPT - BOOT_APP_BASE)

#define BOOT_NOR_OFFSET       UINT32_C(0x01960000)
#define BOOT_NOR_END          UINT32_C(0x01AC0000)
#define BOOT_PACKAGE_HEADER   512U
#define BOOT_APP_NAME_BYTES   64U
#define BOOT_BOARD_ID         UINT32_C(0x74310001)
#define BOOT_VOICE_ID         UINT32_C(0x564F4943)
#define BOOT_CHAT_ID          UINT32_C(0x43484154)
#define BOOT_CHAT_MAGIC       UINT32_C(0x354E5552)
#define BOOT_CHAT_CHECK       UINT32_C(0x354B4843)
#define BOOT_CHAT_EXPORT      UINT32_C(0x35504453)
#define BOOT_CHAT_VERSION     18U
#define BOOT_MIC_TEST_ID      UINT32_C(0x4D494354)

typedef enum
{
    BOOT_OK,
    BOOT_IO,
    BOOT_NO_NOR,
    BOOT_NOR_UNAVAILABLE,
    BOOT_SPACE,
    BOOT_PACKAGE,
    BOOT_CHECKSUM,
    BOOT_VERSION,
    BOOT_FLASH_ERROR,
    BOOT_NO_SD,
    BOOT_NO_PACKAGE
} BootResult;

typedef enum
{
    BOOT_VERIFY,
    BOOT_IMPORT,
    BOOT_ERASE,
    BOOT_PROGRAM,
    BOOT_READBACK
} BootPhase;

typedef struct
{
    uint32_t id;
    uint32_t version;
    uint32_t length;
    uint32_t crc;
    char name[BOOT_APP_NAME_BYTES];
} BootImage;

/** @brief 读取指定偏移。@param context 存储上下文。@param offset 字节偏移。
 *  @param buffer 输出缓冲。@param bytes 长度，字节。@return 完整读出为 true。 */
typedef bool (*BootRead)(void *context, uint32_t offset, void *buffer, uint32_t bytes);

typedef struct
{
    BootRead read;
    void *context;
    uint32_t offset;
} BootSource;

/** @brief 报告一段操作的完成量。@param context 界面上下文。@param phase 操作阶段。
 *  @param done 已处理字节。@param total 总字节。 */
typedef void (*BootProgress)(void *context, BootPhase phase, uint32_t done, uint32_t total);

/** @brief 计算增量 CRC32。@param crc 前一段结果，首段为 0。@param data 输入。
 *  @param size 字节数。@return IEEE CRC32。 */
uint32_t BootImage_Crc32(uint32_t crc, const void *data, size_t size);

/** @brief 解码固件包头并校验目标板和链接地址。@param header 512 字节包头。
 *  @param image 校验通过后的描述。@return 合法时为 true。 */
bool BootImage_Decode(const uint8_t header[BOOT_PACKAGE_HEADER], BootImage *image);

/** @brief 比较两个程序版本对应的二进制内容。@param a 第一份描述。@param b 第二份描述。
 *  @return 程序号、版本、长度和 CRC 一致时为 true。 */
bool BootImage_Same(const BootImage *a, const BootImage *b);

/** @brief 校验应用向量表的初始栈和入口。@param first 向量表头 8 字节。
 *  @param length 应用长度，字节。@return 两个地址合法时为 true。 */
bool BootImage_Vectors(const uint8_t first[8], uint32_t length);

/** @brief 顺序校验应用向量表和 CRC。@param source 镜像读取端。
 *  @param image 期望描述。@param phase 用于进度的阶段。
 *  @param progress 可选进度回调。@param context 回调上下文。@return 校验结果。 */
BootResult BootImage_Verify(const BootSource *source, const BootImage *image, BootPhase phase,
                            BootProgress progress, void *context);

#endif
