#include "bsp_mic.h"
#include "stm32h7xx_hal.h"
#include <stdbool.h>

#define MIC_CHANNEL             11U   /* PC1, ADC1_INP11 */
#define MIC_TIMER_CLOCK_HZ 64000000UL
#define MIC_TIMEOUT_MS           8U
#define MIC_CALIBRATION_MS      30U   /* 165010 ADC clocks at HCLK / 4. */
#define MIC_ADC_TRIGGER_TIM6    13UL
#define MIC_ADC_SAMPLE_TIME      6UL  /* 387.5 ADC clocks, within a 62.5 us sample period. */

static bool WaitFlag(volatile const uint32_t *reg, uint32_t mask, uint32_t value, uint32_t timeout)
{
    uint32_t begin = HAL_GetTick();
    while ((*reg & mask) != value)
    {
        if (HAL_GetTick() - begin >= timeout)
        {
            return false;
        }
    }
    return true;
}

BspMicResult BspMic_Init(void)
{
    if (SystemCoreClock != MIC_TIMER_CLOCK_HZ || SystemD2Clock != MIC_TIMER_CLOCK_HZ ||
        (RCC->D2CFGR & RCC_D2CFGR_D2PPRE1) != 0U)
    {
        return BSP_MIC_CLOCK;
    }

    RCC->AHB4ENR |= RCC_AHB4ENR_GPIOCEN;
    (void)RCC->AHB4ENR;
    GPIOC->PUPDR &= ~(3UL << 2U);
    GPIOC->MODER |= 3UL << 2U;

    RCC->AHB1ENR |= RCC_AHB1ENR_ADC12EN;
    RCC->APB1LENR |= RCC_APB1LENR_TIM6EN;
    (void)RCC->AHB1ENR;
    (void)RCC->APB1LENR;
    RCC->AHB1RSTR |= RCC_AHB1RSTR_ADC12RST;
    RCC->APB1LRSTR |= RCC_APB1LRSTR_TIM6RST;
    (void)RCC->AHB1RSTR;
    (void)RCC->APB1LRSTR;
    RCC->AHB1RSTR &= ~RCC_AHB1RSTR_ADC12RST;
    RCC->APB1LRSTR &= ~RCC_APB1LRSTR_TIM6RST;
    (void)RCC->APB1LRSTR;

    ADC12_COMMON->CCR = ADC_CCR_CKMODE;  /* Synchronous HCLK / 4. */
    ADC1->CR = ADC_CR_ADVREGEN;
    HAL_Delay(1U);
    /* Calibrate offset and linearity before using 16-bit conversions. */
    ADC1->CR |= ADC_CR_ADCALLIN | ADC_CR_ADCAL;
    if (!WaitFlag(&ADC1->CR, ADC_CR_ADCAL, 0U, MIC_CALIBRATION_MS))
    {
        return BSP_MIC_CALIBRATION;
    }
    HAL_Delay(1U);

    /* One 16-bit, single-ended channel per TIM6 update event. */
    ADC1->PCSEL = 1UL << MIC_CHANNEL;
    ADC1->SMPR2 = MIC_ADC_SAMPLE_TIME << ADC_SMPR2_SMP11_Pos;
    ADC1->SQR1 = MIC_CHANNEL << ADC_SQR1_SQ1_Pos;
    ADC1->CFGR = (MIC_ADC_TRIGGER_TIM6 << ADC_CFGR_EXTSEL_Pos) | ADC_CFGR_EXTEN_0;
    ADC1->ISR = ADC_ISR_ADRDY;
    ADC1->CR |= ADC_CR_ADEN;
    if (!WaitFlag(&ADC1->ISR, ADC_ISR_ADRDY, ADC_ISR_ADRDY, MIC_TIMEOUT_MS))
    {
        return BSP_MIC_READY_TIMEOUT;
    }

    TIM6->PSC = 0U;
    TIM6->ARR = MIC_TIMER_CLOCK_HZ / BSP_MIC_SAMPLE_RATE - 1UL;
    TIM6->EGR = TIM_EGR_UG;
    TIM6->SR = 0U;
    TIM6->CR2 = TIM_CR2_MMS_1;
    return BSP_MIC_OK;
}

BspMicResult BspMic_Capture(uint16_t *samples, uint32_t count)
{
    TIM6->CNT = 0U;
    ADC1->ISR = ADC_ISR_EOC | ADC_ISR_EOS | ADC_ISR_OVR;
    ADC1->CR |= ADC_CR_ADSTART;
    TIM6->CR1 |= TIM_CR1_CEN;

    BspMicResult result = BSP_MIC_OK;
    for (uint32_t i = 0U; i < count; ++i)
    {
        if (!WaitFlag(&ADC1->ISR, ADC_ISR_EOC, ADC_ISR_EOC, MIC_TIMEOUT_MS))
        {
            result = BSP_MIC_SAMPLE_TIMEOUT;
            break;
        }
        if ((ADC1->ISR & ADC_ISR_OVR) != 0U)
        {
            result = BSP_MIC_OVERRUN;
            break;
        }
        samples[i] = (uint16_t)ADC1->DR;
    }

    TIM6->CR1 &= ~TIM_CR1_CEN;
    ADC1->CR |= ADC_CR_ADSTP;
    if (!WaitFlag(&ADC1->CR, ADC_CR_ADSTART | ADC_CR_ADSTP, 0U, MIC_TIMEOUT_MS) && result == BSP_MIC_OK)
    {
        result = BSP_MIC_STOP_TIMEOUT;
    }
    return result;
}
