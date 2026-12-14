#ifndef BSP_SD_CARD_H
#define BSP_SD_CARD_H

#include "stm32h7xx_hal.h"

#define SD_KERNEL_HZ 48000000U

/** @brief 配置 SDMMC1 引脚和 48 MHz 内核时钟。 @return HAL 状态码。 */
HAL_StatusTypeDef BspSdCard_Init(void);

#endif
