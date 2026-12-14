#include "bsp_boot.h"

#include "bsp_gpio.h"
#include "lvgl_widgets_trace.h"
#include "main.h"

#include <stddef.h>

#define BOOT_VOS_TIMEOUT_MS 100U

volatile BspBootResult g_board_boot_result;

#if LVGL_WIDGETS_TRACE
LvWidgetsSlice *g_lvgl_widgets_bucket;

/** @brief 读取 LVGL 诊断所用的原始周期计数。 @return 当前 DWT 周期计数。 */
uint32_t LvWidgets_Cycles(void)
{
    return DWT->CYCCNT;
}
#endif

/** @brief 按原工程的保护区设置 MPU。 */
static void ConfigureMpu(void)
{
  MPU_Region_InitTypeDef MPU_InitStruct = {0};

  /* 修改区域前先停止 MPU。 */
  HAL_MPU_Disable();

  /* 复制现有工程的上电访问保护区域。 */
  MPU_InitStruct.Enable = MPU_REGION_ENABLE;
  MPU_InitStruct.Number = MPU_REGION_NUMBER0;
  MPU_InitStruct.BaseAddress = 0x0;
  MPU_InitStruct.Size = MPU_REGION_SIZE_4GB;
  MPU_InitStruct.SubRegionDisable = 0x87;
  MPU_InitStruct.TypeExtField = MPU_TEX_LEVEL0;
  MPU_InitStruct.AccessPermission = MPU_REGION_NO_ACCESS;
  MPU_InitStruct.DisableExec = MPU_INSTRUCTION_ACCESS_DISABLE;
  MPU_InitStruct.IsShareable = MPU_ACCESS_SHAREABLE;
  MPU_InitStruct.IsCacheable = MPU_ACCESS_NOT_CACHEABLE;
  MPU_InitStruct.IsBufferable = MPU_ACCESS_NOT_BUFFERABLE;

  HAL_MPU_ConfigRegion(&MPU_InitStruct);
  /* 恢复特权默认区域设置。 */
  HAL_MPU_Enable(MPU_PRIVILEGED_DEFAULT);

}

/** @brief 建立启用业务前的 HSI 和总线时钟。 @return 时钟配置成功时为 true。 */
static bool ConfigureClock(void)
{
  RCC_OscInitTypeDef RCC_OscInitStruct = {0};
  RCC_ClkInitTypeDef RCC_ClkInitStruct = {0};

  /* 使用原工程的 LDO 电源配置。 */
  if (HAL_PWREx_ConfigSupply(PWR_LDO_SUPPLY) != HAL_OK)
  {
    return false;
  }

  /* 保持原工程 HSI 启动所需的电压档位。 */
  __HAL_PWR_VOLTAGESCALING_CONFIG(PWR_REGULATOR_VOLTAGE_SCALE3);

  const uint32_t start = HAL_GetTick();
  while (!__HAL_PWR_GET_FLAG(PWR_FLAG_VOSRDY))
  {
    if (HAL_GetTick() - start >= BOOT_VOS_TIMEOUT_MS)
    {
      return false;
    }
  }

  /* 保持 HSI 直供时钟和现有校准参数。 */
  RCC_OscInitStruct.OscillatorType = RCC_OSCILLATORTYPE_HSI;
  RCC_OscInitStruct.HSIState = RCC_HSI_DIV1;
  RCC_OscInitStruct.HSICalibrationValue = RCC_HSICALIBRATION_DEFAULT;
  RCC_OscInitStruct.PLL.PLLState = RCC_PLL_NONE;
  if (HAL_RCC_OscConfig(&RCC_OscInitStruct) != HAL_OK)
  {
    return false;
  }

  /* CPU、HCLK 和 APB 使用既有分频。 */
  RCC_ClkInitStruct.ClockType = RCC_CLOCKTYPE_HCLK|RCC_CLOCKTYPE_SYSCLK
                              |RCC_CLOCKTYPE_PCLK1|RCC_CLOCKTYPE_PCLK2
                              |RCC_CLOCKTYPE_D3PCLK1|RCC_CLOCKTYPE_D1PCLK1;
  RCC_ClkInitStruct.SYSCLKSource = RCC_SYSCLKSOURCE_HSI;
  RCC_ClkInitStruct.SYSCLKDivider = RCC_SYSCLK_DIV1;
  RCC_ClkInitStruct.AHBCLKDivider = RCC_HCLK_DIV1;
  RCC_ClkInitStruct.APB3CLKDivider = RCC_APB3_DIV1;
  RCC_ClkInitStruct.APB1CLKDivider = RCC_APB1_DIV1;
  RCC_ClkInitStruct.APB2CLKDivider = RCC_APB2_DIV1;
  RCC_ClkInitStruct.APB4CLKDivider = RCC_APB4_DIV1;

  if (HAL_RCC_ClockConfig(&RCC_ClkInitStruct, FLASH_LATENCY_1) != HAL_OK)
  {
    return false;
  }
  return true;
}

/** @brief 初始化 SWD、MPU、HAL 节拍与基础时钟。 @return 板级启动阶段结果。 */
BspBootResult BspBoot_Init(void)
{
    if (!BspGpio_InitSwd())
        return BSP_BOOT_SWD;
    ConfigureMpu();
    if (HAL_Init() != HAL_OK)
        return BSP_BOOT_HAL;
    return ConfigureClock() ? BSP_BOOT_OK : BSP_BOOT_CLOCK;
}

/** @brief 读取裸机系统节拍。 @return 无符号毫秒计数。 */
uint32_t BspBoot_TickMs(void)
{
    return HAL_GetTick();
}

/** @copydoc BspBoot_ReturnToMenu */
void BspBoot_ReturnToMenu(void)
{
    /* 先停止可能仍从 SDRAM 取数的扫描与搬运，留出最后一次总线访问的时间。 */
    if ((RCC->APB3ENR & RCC_APB3ENR_LTDCEN) != 0U)
        LTDC->GCR &= ~LTDC_GCR_LTDCEN;
    if ((RCC->AHB3ENR & RCC_AHB3ENR_DMA2DEN) != 0U && (DMA2D->CR & DMA2D_CR_START) != 0U)
        DMA2D->CR |= DMA2D_CR_ABORT;
    __DSB();
    HAL_Delay(1U);
    NVIC_SystemReset();
}

/** @brief 等待中断，保留原固件的空闲策略。 */
void BspBoot_Idle(void)
{
    __WFI();
}

/** @brief 将指定范围的脏数据写回内存。 @param address 内存起始地址。
 *  @param bytes 处理字节数，必须可由 int32_t 表示。 */
void BspBoot_CleanData(void *address, uint32_t bytes)
{
    if (address != NULL && bytes != 0U && bytes <= INT32_MAX)
        SCB_CleanDCache_by_Addr(address, (int32_t)bytes);
}

/** @brief 记下故障阶段并在禁用中断后停机。 @param result 发生故障的启动阶段。 */
void BspBoot_Fail(BspBootResult result)
{
    g_board_boot_result = result;
    __disable_irq();
    for (;;) {}
}

/** @brief 为保留的 CubeMX 和 HAL 调用方提供统一故障出口。 */
void Error_Handler(void)
{
    BspBoot_Fail(BSP_BOOT_HAL);
}

#ifdef USE_FULL_ASSERT
/** @brief 保存 HAL 断言出口的调用契约。
 *  @param file 源文件名。 @param line 断言所在行。 */
void assert_failed(uint8_t *file, uint32_t line)
{
    (void)file;
    (void)line;
    BspBoot_Fail(BSP_BOOT_HAL);
}
#endif
