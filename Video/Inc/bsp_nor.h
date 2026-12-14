#ifndef BSP_NOR_H
#include <stdbool.h>
#include "video_io_types.h"

typedef NorResult BspNorResult;
typedef NorInfo BspNorInfo;

#define BSP_NOR_ARGUMENT DEV_NOR_ARGUMENT
#define BSP_NOR_BASE_ADDRESS DEV_NOR_BASE_ADDRESS
#define BSP_NOR_BUFFER_WORDS DEV_NOR_BUFFER_WORDS
#define BSP_NOR_H NOR_H
#define BSP_NOR_OK DEV_NOR_OK
#define BSP_NOR_SECTOR_BYTES DEV_NOR_SECTOR_BYTES
#define BSP_NOR_SIZE_BYTES DEV_NOR_SIZE_BYTES
#define BSP_NOR_STATUS_ERROR DEV_NOR_STATUS_ERROR
#define BSP_NOR_TIMEOUT DEV_NOR_TIMEOUT

/** @brief 在 HCLK 64 MHz 下初始化 FMC NE1 的 16 位异步 NOR 接口。 */
bool BspNor_Init(void);
/** @brief 读取 ID/CFI 并返回是否符合本板 S29GL256S 的擦写参数。 */
bool BspNor_Identify(BspNorInfo *info);
/** @brief 读取扇区保护状态，只有明确读到未保护才返回 true。 */
bool BspNor_IsSectorWritable(uint32_t byte_offset);
/** @brief 读取一个半字，偏移必须为偶数且在 NOR 映射区内。 */
uint16_t BspNor_ReadWord(uint32_t byte_offset);
/** @brief 按 512 字节对齐写入一整页缓冲，原始内容必须为空白。 */
BspNorResult BspNor_ProgramPage(uint32_t byte_offset, const uint16_t words[BSP_NOR_BUFFER_WORDS],
                                uint32_t *status);
/** @brief 擦除一个 128 KiB 扇区，偏移必须为扇区首地址。 */
BspNorResult BspNor_EraseSector(uint32_t byte_offset, uint32_t *status);

#endif
