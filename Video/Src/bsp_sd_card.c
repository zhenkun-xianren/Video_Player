#include "bsp_sd_card.h"
#include "bsp_gpio.h"

#define SD_PLL2_M 10U
#define SD_PLL2_N 30U
#define SD_PLL2_R 4U
#define SD_PLL2_UNUSED_DIV 2U

/**
 * @brief 按板级引脚表配置 SDMMC1 时钟与信号引脚。
 * @return HAL_OK 表示内核时钟和 GPIO 已就绪。
 */
HAL_StatusTypeDef BspSdCard_Init(void)
{
    if ((RCC->CFGR & RCC_CFGR_SWS) == RCC_CFGR_SWS_PLL1)
    {
        /* The video clock supplies 48 MHz from PLL1Q. Leave the FMC's PLL2 alone. */
        __HAL_RCC_SDMMC_CONFIG(RCC_SDMMCCLKSOURCE_PLL);
    }
    else
    {
        RCC_PeriphCLKInitTypeDef clock = {.PeriphClockSelection = RCC_PERIPHCLK_SDMMC};
        if ((RCC->CR & (RCC_CR_PLL1ON | RCC_CR_PLL2ON | RCC_CR_PLL3ON)) == 0U)
            __HAL_RCC_PLL_PLLSOURCE_CONFIG(RCC_PLLSOURCE_HSI);
        clock.SdmmcClockSelection = RCC_SDMMCCLKSOURCE_PLL2;
        clock.PLL2.PLL2M = SD_PLL2_M;
        clock.PLL2.PLL2N = SD_PLL2_N;
        clock.PLL2.PLL2P = SD_PLL2_UNUSED_DIV;
        clock.PLL2.PLL2Q = SD_PLL2_UNUSED_DIV;
        clock.PLL2.PLL2R = SD_PLL2_R;
        clock.PLL2.PLL2RGE = RCC_PLL2VCIRANGE_2;
        clock.PLL2.PLL2VCOSEL = RCC_PLL2VCOMEDIUM;
        if (HAL_RCCEx_PeriphCLKConfig(&clock) != HAL_OK)
            return HAL_ERROR;
    }
    if (HAL_RCCEx_GetPeriphCLKFreq(RCC_PERIPHCLK_SDMMC) != SD_KERNEL_HZ)
        return HAL_ERROR;

    /* PC8–11 是 DAT0–3，PC12 是 CLK。PD2 是 CMD。DAT0–3 和 CMD 已在板上上拉。 */
    for (unsigned pin = 8U; pin <= 12U; ++pin)
    {
        if (!BspGpio_InitAlternatePin(BSP_GPIO_PORT_C, pin, GPIO_AF12_SDMMC1))
        {
            return HAL_ERROR;
        }
    }
    if (!BspGpio_InitAlternatePin(BSP_GPIO_PORT_D, 2U, GPIO_AF12_SDMMC1))
    {
        return HAL_ERROR;
    }

    __HAL_RCC_SDMMC1_CLK_ENABLE();
    __HAL_RCC_SDMMC1_FORCE_RESET();
    __HAL_RCC_SDMMC1_RELEASE_RESET();
    return HAL_OK;
}
