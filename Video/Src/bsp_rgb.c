#include "bsp_rgb.h"

#include "bsp_gpio.h"
#include "stm32h7xx_hal.h"

/* 沿用现有固件已经使用的 LED1 映射及低有效驱动。 */
#define RGB_BLUE_PIN  0U
#define RGB_RED_PIN   1U
#define RGB_GREEN_PIN 2U
#define RGB_PWM_COUNTER_HZ 1000000U
#define RGB_PWM_HZ 1000U
#define RGB_PWM_PERIOD (RGB_PWM_COUNTER_HZ / RGB_PWM_HZ)

static RgbMode s_mode;

/** @brief 按既有 TIM2 时钟配置启动绿色通道 PWM。
 *  @return 分频和复用均成功时为 true。 */
static bool StartGreenPwm(void)
{
    uint32_t clock_hz = HAL_RCC_GetPCLK1Freq();
    /* RGB test mode uses an undivided APB1 clock, so TIM2 runs at PCLK1. */
    if ((RCC->D2CFGR & RCC_D2CFGR_D2PPRE1) != 0U ||
        clock_hz < RGB_PWM_COUNTER_HZ || clock_hz % RGB_PWM_COUNTER_HZ != 0U)
    {
        return false;
    }

    __HAL_RCC_TIM2_CLK_ENABLE();
    __HAL_RCC_TIM2_CLK_SLEEP_ENABLE();
    __HAL_RCC_TIM2_FORCE_RESET();
    __HAL_RCC_TIM2_RELEASE_RESET();
    TIM2->PSC = clock_hz / RGB_PWM_COUNTER_HZ - 1U;
    TIM2->ARR = RGB_PWM_PERIOD - 1U;
    TIM2->CCR3 = 0U;
    TIM2->CCMR2 = TIM_CCMR2_OC3M_2 | TIM_CCMR2_OC3M_1 | TIM_CCMR2_OC3PE;
    /* PA2 uses TIM2_CH3 in PWM mode 1. Inverted polarity lights the cathode while active. */
    TIM2->CCER = TIM_CCER_CC3P | TIM_CCER_CC3E;
    TIM2->EGR = TIM_EGR_UG;
    TIM2->CR1 = TIM_CR1_CEN;
    return BspGpio_InitAlternatePin(BSP_GPIO_PORT_A, RGB_GREEN_PIN, GPIO_AF1_TIM2);
}

/** @brief 配置板载低有效三色灯。 @param mode 输出模式。
 *  @return 所需通道初始化成功时为 true。 */
bool BspRgb_Init(RgbMode mode)
{
    if (mode == RGB_MODE_GREEN_PWM)
    {
        if (!BspGpio_InitPin(BSP_GPIO_PORT_A, RGB_RED_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                            BSP_GPIO_INITIAL_HIGH) ||
            !BspGpio_InitPin(BSP_GPIO_PORT_A, RGB_BLUE_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                            BSP_GPIO_INITIAL_HIGH) || !StartGreenPwm())
            return false;
    }
    else if (mode == RGB_MODE_INDICATOR)
    {
        const unsigned pins[] = {RGB_BLUE_PIN, RGB_RED_PIN, RGB_GREEN_PIN};
        bool ok = true;
        for (unsigned i = 0U; i < sizeof(pins) / sizeof(pins[0]); ++i)
            ok &= BspGpio_InitPin(BSP_GPIO_PORT_A, pins[i], BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                                  BSP_GPIO_INITIAL_HIGH);
        if (!ok)
            return false;
    }
    else
    {
        return false;
    }
    s_mode = mode;
    return true;
}

/** @brief 设置三色灯的逻辑亮度。 @param red 红灯是否点亮。
 *  @param green 绿色亮度，范围 0 至 1000。 @param blue 蓝灯是否点亮。
 *  @return 通道全部更新时为 true。 */
bool BspRgb_Set(bool red, uint16_t green, bool blue)
{
    if (s_mode == RGB_MODE_GREEN_PWM)
    {
        TIM2->CCR3 = (uint32_t)green * RGB_PWM_PERIOD / RGB_FULL_SCALE;
        return BspGpio_WritePin(BSP_GPIO_PORT_A, RGB_RED_PIN, !red) &&
               BspGpio_WritePin(BSP_GPIO_PORT_A, RGB_BLUE_PIN, !blue);
    }
    bool ok = BspGpio_WritePin(BSP_GPIO_PORT_A, RGB_BLUE_PIN, !blue);
    ok &= BspGpio_WritePin(BSP_GPIO_PORT_A, RGB_RED_PIN, !red);
    ok &= BspGpio_WritePin(BSP_GPIO_PORT_A, RGB_GREEN_PIN, green == 0U);
    return ok;
}
