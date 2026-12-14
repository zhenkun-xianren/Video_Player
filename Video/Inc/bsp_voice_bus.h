#ifndef VIDEO_BSP_VOICE_BUS_H
#define VIDEO_BSP_VOICE_BUS_H

#include "voice_wire.h"

/** @brief 初始化既有 QUADSPI 主机接线。@return 时钟、GPIO 和 QUADSPI 正常时为 true。 */
bool BspVoiceBus_Init(void);

/** @brief 读取 ESP32-S3 当前准备好的 DMA 事务号。@return 0 为未就绪或无效。 */
uint32_t BspVoiceBus_Ready(void);

/** @brief 完成一组收发 DMA 分段。@param tx 固定 1024 字节发送区。@param rx 固定接收区。
 *  @return 各硬件事务均在时限内完成为 true。 */
bool BspVoiceBus_Exchange(uint8_t tx[VOICE_FRAME_BYTES], uint8_t rx[VOICE_FRAME_BYTES]);

#endif
