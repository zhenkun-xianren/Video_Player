#ifndef DEVICE_SD_CARD_H
#define DEVICE_SD_CARD_H

#include <stdbool.h>
#include <stdint.h>

#define SD_SECTOR_BYTES 512U

typedef struct
{
    uint32_t sectors; /**< 可读逻辑扇区数，每扇区 512 字节。 */
    uint32_t type; /**< 卡类型：0 为 SDSC，1 为 SDHC/SDXC。 */
    uint32_t cid[4]; /**< 卡标识寄存器原始字，以最高有效字开始。 */
} SdCardInfo;

/** @brief SD 卡槽能力的公开句柄。 */
typedef struct SdCard SdCard;

/**
 * @brief 以 1 位模式初始化卡槽并更新容量。
 * @param self 已装配的卡槽。
 * @param info 成功时写入卡信息，失败时保留调用者的数据。
 * @return 卡已就绪时为 true。
 */
bool DevSdCard_Init(SdCard *self, SdCardInfo *info);

/**
 * @brief 切换到 4 位模式，等待卡和主机完成位宽切换。
 * @param self 已初始化的卡槽。
 * @param clock_hz 目标时钟，单位 Hz。
 * @return 卡与主机都切换成功时为 true。
 */
bool DevSdCard_EnableFourBit(SdCard *self, uint32_t clock_hz);

/**
 * @brief 阻塞读取逻辑扇区。
 * @param self 已初始化的卡槽。
 * @param lba 起始逻辑扇区号。
 * @param count 非零扇区数量。
 * @param data 容量至少为 count × 512 字节。失败时其中数据不可用。
 * @return 完整读取成功时为 true。
 */
bool DevSdCard_Read(SdCard *self, uint32_t lba, uint32_t count, uint8_t *data);

/**
 * @brief 用 DMA 读取逻辑扇区并等待传输完成。
 * @param self 已初始化的卡槽。
 * @param lba 起始逻辑扇区号。
 * @param count 非零扇区数量。
 * @param data 四字节对齐的目的缓冲，容量至少为 count × 512 字节。
 * @return 完整读取成功时为 true。
 */
bool DevSdCard_ReadDma(SdCard *self, uint32_t lba, uint32_t count, uint8_t *data);

/**
 * @brief 查询最近一次总线操作的诊断错误。
 * @param self 卡槽句柄，初始化失败后仍可读取。
 * @return 成功为零，非零为板级错误位图。
 */
uint32_t DevSdCard_LastError(SdCard *self);

#endif
