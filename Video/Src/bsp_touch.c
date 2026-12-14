#include "bsp_touch.h"
#include "bsp_gpio.h"
#include "bsp_video.h"
#include "stm32h7xx.h"
#include <stddef.h>

#define TOUCH_RESET_PIN        9U   /* PG9 / J2.35 */
#define TOUCH_INT_PIN          3U   /* PI3 / J2.39 */
#define TOUCH_SCL_PIN          6U   /* PB6 / J2.38 */
#define TOUCH_SDA_PIN          7U   /* PB7 / J2.36 */
#define TOUCH_I2C_AF           4UL

#define TOUCH_RESET_LOW_US     20000U
#define TOUCH_ADDR_SETUP_US     2000U
#define TOUCH_RESET_SETTLE_US   7000U
#define TOUCH_INT_SYNC_US      50000U
#define TOUCH_TRANSFER_US       3000U

/* I2C1 选择 HSI 64 MHz，分频到 250 ns。SCL 低 5 µs，高 4.75 µs，
 * 再加模拟滤波与同步时间，按 100 kHz 标准模式运行。 */
#define TOUCH_TIMING ((15UL << I2C_TIMINGR_PRESC_Pos) | (5UL << I2C_TIMINGR_SCLDEL_Pos) | \
                      (2UL << I2C_TIMINGR_SDADEL_Pos) | (18UL << I2C_TIMINGR_SCLH_Pos) | 19UL)
#define TOUCH_I2C_ERRORS (I2C_ISR_NACKF | I2C_ISR_BERR | I2C_ISR_ARLO | I2C_ISR_OVR | I2C_ISR_TIMEOUT)

/** @brief 使用板级周期计数等待上电时序。 @param us 等待微秒数。 */
static void DelayUs(uint32_t us)
{
    uint32_t start = BspVideo_Cycles();
    uint32_t cycles = us * BspVideo_CyclesPerUs();
    while (BspVideo_Cycles() - start < cycles)
    {
    }
}

/** @brief 配置 PB6/PB7 的 AF4 开漏与弱上拉。 */
static void ConfigureBusPins(void)
{
    const uint32_t pins = (1UL << TOUCH_SCL_PIN) | (1UL << TOUCH_SDA_PIN);
    const uint32_t modes = (3UL << (2U * TOUCH_SCL_PIN)) | (3UL << (2U * TOUCH_SDA_PIN));
    const uint32_t pull = (1UL << (2U * TOUCH_SCL_PIN)) | (1UL << (2U * TOUCH_SDA_PIN));
    const uint32_t af_mask = (15UL << (4U * TOUCH_SCL_PIN)) | (15UL << (4U * TOUCH_SDA_PIN));
    const uint32_t af = (TOUCH_I2C_AF << (4U * TOUCH_SCL_PIN)) | (TOUCH_I2C_AF << (4U * TOUCH_SDA_PIN));

    RCC->AHB4ENR |= RCC_AHB4ENR_GPIOBEN;
    (void)RCC->AHB4ENR;
    GPIOB->OTYPER |= pins;
    GPIOB->PUPDR = (GPIOB->PUPDR & ~modes) | pull;
    GPIOB->AFR[0] = (GPIOB->AFR[0] & ~af_mask) | af;
    GPIOB->MODER = (GPIOB->MODER & ~modes) | (pull << 1U);
}

/** @brief 复位触摸芯片，配置 I2C1 的时钟、引脚与时序。
 *  @param alternate 是否使用高电平选择备用地址。 @return 配置成功标志。 */
bool BspTouch_Init(bool alternate)
{
    CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
    if (!BspGpio_InitPin(BSP_GPIO_PORT_G, TOUCH_RESET_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                         BSP_GPIO_INITIAL_LOW))
    {
        return false;
    }
    DelayUs(TOUCH_RESET_LOW_US);
    if (!BspGpio_InitPin(BSP_GPIO_PORT_I, TOUCH_INT_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                         alternate ? BSP_GPIO_INITIAL_HIGH : BSP_GPIO_INITIAL_LOW))
    {
        return false;
    }
    DelayUs(TOUCH_ADDR_SETUP_US);
    if (!BspGpio_WritePin(BSP_GPIO_PORT_G, TOUCH_RESET_PIN, true))
    {
        return false;
    }
    DelayUs(TOUCH_RESET_SETTLE_US);
    if (!BspGpio_WritePin(BSP_GPIO_PORT_I, TOUCH_INT_PIN, false))
    {
        return false;
    }
    DelayUs(TOUCH_INT_SYNC_US);
    if (!BspGpio_InitPin(BSP_GPIO_PORT_I, TOUCH_INT_PIN, BSP_GPIO_MODE_FLOATING_INPUT,
                         BSP_GPIO_INITIAL_KEEP) || (RCC->CR & RCC_CR_HSIRDY) == 0U)
    {
        return false;
    }

    RCC->D2CCIP2R = (RCC->D2CCIP2R & ~RCC_D2CCIP2R_I2C123SEL) | RCC_D2CCIP2R_I2C123SEL_1;
    RCC->APB1LENR |= RCC_APB1LENR_I2C1EN;
    (void)RCC->APB1LENR;
    I2C1->CR1 = 0U;
    I2C1->CR2 = 0U;
    I2C1->TIMINGR = TOUCH_TIMING;
    ConfigureBusPins();
    I2C1->CR1 = I2C_CR1_PE;
    return true;
}

/** @brief 检测所需状态，同时处理 NACK、总线错误和交易超时。
 *  @param mask 期待变化的 ISR 位。 @param set true 等待置位，false 等待清零。
 *  @param start 事务开始的 DWT 时间戳。 @return 事务可以继续时返回 true。 */
static bool WaitBus(uint32_t mask, bool set, uint32_t start)
{
    const uint32_t limit = TOUCH_TRANSFER_US * BspVideo_CyclesPerUs();
    do
    {
        uint32_t status = I2C1->ISR;
        if ((status & TOUCH_I2C_ERRORS) != 0U)
        {
            break;
        }
        if (((status & mask) != 0U) == set)
        {
            return true;
        }
    } while (BspVideo_Cycles() - start < limit);

    /* 释放主机驱动并复位传输状态，让下一次轮询可以重试。 */
    I2C1->CR1 = 0U;
    (void)I2C1->CR1;
    I2C1->CR2 = 0U;
    I2C1->CR1 = I2C_CR1_PE;
    return false;
}

/** @brief 轮询 I2C1 的发送、重复起始、接收和停止状态。
 *  @param address 7 位从机地址。 @param tx 发送缓冲。 @param tx_count 发送字节数。
 *  @param rx 接收缓冲。 @param rx_count 接收字节数。 @return 事务正常结束时返回 true。 */
bool BspTouch_Transfer(uint8_t address, const uint8_t *tx, uint8_t tx_count,
                       uint8_t *rx, uint8_t rx_count)
{
    if (address > 0x7FU || tx == NULL || tx_count == 0U || (rx_count != 0U && rx == NULL))
    {
        return false;
    }

    uint32_t start = BspVideo_Cycles();
    if (!WaitBus(I2C_ISR_BUSY, false, start))
    {
        return false;
    }
    uint32_t target = (uint32_t)address << 1U;
    I2C1->CR2 = target | ((uint32_t)tx_count << I2C_CR2_NBYTES_Pos) | I2C_CR2_START |
                (rx_count == 0U ? I2C_CR2_AUTOEND : 0U);
    for (uint8_t i = 0U; i < tx_count; ++i)
    {
        if (!WaitBus(I2C_ISR_TXIS, true, start))
        {
            return false;
        }
        I2C1->TXDR = tx[i];
    }

    if (rx_count != 0U)
    {
        if (!WaitBus(I2C_ISR_TC, true, start))
        {
            return false;
        }
        I2C1->CR2 = target | ((uint32_t)rx_count << I2C_CR2_NBYTES_Pos) |
                    I2C_CR2_START | I2C_CR2_RD_WRN | I2C_CR2_AUTOEND;
        for (uint8_t i = 0U; i < rx_count; ++i)
        {
            if (!WaitBus(I2C_ISR_RXNE, true, start))
            {
                return false;
            }
            rx[i] = (uint8_t)I2C1->RXDR;
        }
    }

    if (!WaitBus(I2C_ISR_STOPF, true, start))
    {
        return false;
    }
    I2C1->ICR = I2C_ICR_STOPCF;
    return true;
}
