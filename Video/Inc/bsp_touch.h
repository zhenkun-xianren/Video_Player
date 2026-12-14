#ifndef BSP_TOUCH_H
#define BSP_TOUCH_H

#include <stdbool.h>
#include <stdint.h>

/** @brief 初始化板载 I2C1，复位触摸芯片并选择地址。
 *  @param alternate true 选择 0x14，false 选择 0x5D。
 *  @return 总线和复位信号初始化成功时返回 true。 */
bool BspTouch_Init(bool alternate);

/** @brief 发送数据，随后按需以重复起始读取。
 *  @param address 7 位从机地址。 @param tx 待发送的字节。
 *  @param tx_count 发送字节数，至少为 1。 @param rx 接收缓冲，可为 0。
 *  @param rx_count 接收字节数，0 表示只写。 @return 成功时返回 true。 */
bool BspTouch_Transfer(uint8_t address, const uint8_t *tx, uint8_t tx_count,
                       uint8_t *rx, uint8_t rx_count);

#endif
