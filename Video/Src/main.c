/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file           : main.c
  * @brief          : Main program body
  ******************************************************************************
  * @attention
  *
  * Copyright (c) 2026 STMicroelectronics.
  * All rights reserved.
  *
  * This software is licensed under terms that can be found in the LICENSE file
  * in the root directory of this software component.
  * If no LICENSE file comes with this software, it is provided AS-IS.
  *
  ******************************************************************************
  */
/* USER CODE END Header */
/* Includes ------------------------------------------------------------------*/
#include "main.h"
#include "memorymap.h"

/* Private includes ----------------------------------------------------------*/
/* USER CODE BEGIN Includes */
#include "app_boot_audio.h"
#include "app_mic_test.h"
#include "app_lcd_test.h"
#include "app_lcd_video.h"
#include "app_lvgl.h"
#include "app_nor_flash.h"
#include "app_nor_full_test.h"
#include "app_rgb_test.h"
#include "app_sd_test.h"
#include "app_sd_playback.h"
#include "app_sdram_test.h"
#include "app_sdram_diag.h"
#include "bsp_gpio.h"

/* USER CODE END Includes */

/* Private typedef -----------------------------------------------------------*/
/* USER CODE BEGIN PTD */

/* USER CODE END PTD */

/* Private define ------------------------------------------------------------*/
/* USER CODE BEGIN PD */
#define VIDEO_TEST_SDRAM 0
#define VIDEO_TEST_LCD   1
#define VIDEO_TEST_DMA2D 2
#define VIDEO_TEST_LVGL  3
#define VIDEO_TEST_NOR   4
#define VIDEO_TEST_EXTERNAL_MEMORY 5
#define VIDEO_TEST_BOOT_AUDIO 6
#define VIDEO_TEST_RGB 7
#define VIDEO_SD_PLAYBACK 8
/* SD card playback is the default. Other board diagnostics remain selectable. */
#ifndef VIDEO_STARTUP_TEST
#define VIDEO_STARTUP_TEST VIDEO_SD_PLAYBACK
#endif

/* USER CODE END PD */

/* Private macro -------------------------------------------------------------*/
/* USER CODE BEGIN PM */

/* USER CODE END PM */

/* Private variables ---------------------------------------------------------*/

/* USER CODE BEGIN PV */

/* USER CODE END PV */

/* Private function prototypes -----------------------------------------------*/
void SystemClock_Config(void);
static void MPU_Config(void);
/* USER CODE BEGIN PFP */

/* USER CODE END PFP */

/* Private user code ---------------------------------------------------------*/
/* USER CODE BEGIN 0 */

/* USER CODE END 0 */

/**
  * @brief  配置板级调试接口，按启动选项运行显示或存储器测试。
  * @return 固件入口持续运行。
  */
int main(void)
{

  /* USER CODE BEGIN 1 */
  if (!BspGpio_InitSwd())
  {
    Error_Handler();
  }

  /* USER CODE END 1 */

  /* MPU Configuration--------------------------------------------------------*/
  MPU_Config();

  /* MCU Configuration--------------------------------------------------------*/

  /* Reset of all peripherals, Initializes the Flash interface and the Systick. */
  HAL_Init();

  /* USER CODE BEGIN Init */

  /* USER CODE END Init */

  /* Configure the system clock */
  SystemClock_Config();

  /* USER CODE BEGIN SysInit */

  /* USER CODE END SysInit */

  /* Initialize all configured peripherals */
  /* USER CODE BEGIN 2 */
#if VIDEO_STARTUP_TEST != VIDEO_TEST_RGB && VIDEO_STARTUP_TEST != VIDEO_SD_PLAYBACK
  AppBootAudio_Play();
#endif
#if VIDEO_STARTUP_TEST == VIDEO_TEST_BOOT_AUDIO
  AppMicTest_Init();
#elif VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
  AppSdPlayback_Run();
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_RGB
  if (!AppRgbTest_Start(HAL_GetTick()))
  {
    Error_Handler();
  }
  AppSdTest_Run();
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_EXTERNAL_MEMORY
  (void)AppSdramTest_Run();
  AppNorFullTest_Run();
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_NOR
  AppNorFlash_Run();
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL
  if (!AppLvgl_Start())
  {
    Error_Handler();
  }
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_DMA2D
  if (!AppLcdVideo_Start())
  {
    Error_Handler();
  }
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LCD
  if (!AppLcdTest_Start(HAL_GetTick()))
  {
    Error_Handler();
  }
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_SDRAM
  if (!AppSdramDiag_Run() || !AppSdramTest_Run())
  {
    Error_Handler();
  }
#endif

  /* USER CODE END 2 */

  /* Infinite loop */
  /* USER CODE BEGIN WHILE */
  while (1)
  {
    /* USER CODE END WHILE */

    /* USER CODE BEGIN 3 */
#if VIDEO_STARTUP_TEST == VIDEO_TEST_BOOT_AUDIO
    AppBootAudio_Poll();
    AppMicTest_Poll();
    __WFI();
#elif VIDEO_STARTUP_TEST == VIDEO_SD_PLAYBACK
    AppSdPlayback_PollIndicator(HAL_GetTick());
    __WFI();
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_RGB
    if (!AppRgbTest_Poll(HAL_GetTick()))
    {
      Error_Handler();
    }
    __WFI();
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LVGL
    if (!AppLvgl_Poll())
    {
      Error_Handler();
    }
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_DMA2D
    if (!AppLcdVideo_Poll(HAL_GetTick()))
    {
      Error_Handler();
    }
#elif VIDEO_STARTUP_TEST == VIDEO_TEST_LCD
    if (!AppLcdTest_Poll(HAL_GetTick()))
    {
      Error_Handler();
    }
#endif
  }
  /* USER CODE END 3 */
}

/**
  * @brief System Clock Configuration
  * @retval None
  */
void SystemClock_Config(void)
{
  RCC_OscInitTypeDef RCC_OscInitStruct = {0};
  RCC_ClkInitTypeDef RCC_ClkInitStruct = {0};

  /** Supply configuration update enable
  */
  HAL_PWREx_ConfigSupply(PWR_LDO_SUPPLY);

  /** Configure the main internal regulator output voltage
  */
  __HAL_PWR_VOLTAGESCALING_CONFIG(PWR_REGULATOR_VOLTAGE_SCALE3);

  while(!__HAL_PWR_GET_FLAG(PWR_FLAG_VOSRDY)) {}

  /** Initializes the RCC Oscillators according to the specified parameters
  * in the RCC_OscInitTypeDef structure.
  */
  RCC_OscInitStruct.OscillatorType = RCC_OSCILLATORTYPE_HSI;
  RCC_OscInitStruct.HSIState = RCC_HSI_DIV1;
  RCC_OscInitStruct.HSICalibrationValue = RCC_HSICALIBRATION_DEFAULT;
  RCC_OscInitStruct.PLL.PLLState = RCC_PLL_NONE;
  if (HAL_RCC_OscConfig(&RCC_OscInitStruct) != HAL_OK)
  {
    Error_Handler();
  }

  /** Initializes the CPU, AHB and APB buses clocks
  */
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
    Error_Handler();
  }
}

/* USER CODE BEGIN 4 */

/* USER CODE END 4 */

 /* MPU Configuration */

void MPU_Config(void)
{
  MPU_Region_InitTypeDef MPU_InitStruct = {0};

  /* Disables the MPU */
  HAL_MPU_Disable();

  /** Initializes and configures the Region and the memory to be protected
  */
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
  /* Enables the MPU */
  HAL_MPU_Enable(MPU_PRIVILEGED_DEFAULT);

}

/**
  * @brief  This function is executed in case of error occurrence.
  * @retval None
  */
void Error_Handler(void)
{
  /* USER CODE BEGIN Error_Handler_Debug */
  /* User can add his own implementation to report the HAL error return state */
  __disable_irq();
  while (1)
  {
  }
  /* USER CODE END Error_Handler_Debug */
}

#ifdef  USE_FULL_ASSERT
/**
  * @brief  Reports the name of the source file and the source line number
  *         where the assert_param error has occurred.
  * @param  file: pointer to the source file name
  * @param  line: assert_param error line source number
  * @retval None
  */
void assert_failed(uint8_t *file, uint32_t line)
{
  /* USER CODE BEGIN 6 */
  /* User can add his own implementation to report the file name and line number,
     ex: printf("Wrong parameters value: file %s on line %d\r\n", file, line) */
  /* USER CODE END 6 */
}
#endif /* USE_FULL_ASSERT */
