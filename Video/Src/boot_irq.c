
#include "stm32h7xx_hal.h"

/** @brief 为裸机 Bootloader 提供系统毫秒节拍。 */
void SysTick_Handler(void)
{
    HAL_IncTick();
}
