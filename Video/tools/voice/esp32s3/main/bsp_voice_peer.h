#ifndef BSP_VOICE_PEER_H
#define BSP_VOICE_PEER_H

#include "esp_err.h"
#include "voice_wire.h"

/** @brief 初始化 SPI2 从机，在固件主任务中独占外设。@return ESP-IDF 错误码。 */
esp_err_t BspVoicePeer_Init(void);

/** @brief 发布一对准备完毕的 DMA 缓冲并等待主机事务。@param tx 待发送的完整帧。
 *  @param rx 接收帧。@return 成功时为 ESP_OK，短帧为 ESP_ERR_INVALID_SIZE。 */
esp_err_t BspVoicePeer_Exchange(const uint8_t tx[VOICE_FRAME_BYTES], uint8_t rx[VOICE_FRAME_BYTES]);

#endif
