#include "bsp_voice_bus.h"

#include "bsp_boot.h"
#include "bsp_gpio.h"
#include "stm32h7xx.h"

#define CS_PIN 14U
#define DIVIDER 8U
#define TIMEOUT_MS 4U
#define RD_BUFFER 0xA2U
#define WR_DMA 0xA3U
#define RD_DMA 0xA4U
#define WR_DONE 0x07U
#define RD_DONE 0x08U

/** @brief 等待 QUADSPI 状态，受单次事务的总时限约束。@param mask 状态掩码。
 *  @param set 等待任意位置位或所有位清零。@param start 事务起点，毫秒。
 *  @return 超时或传输故障时为 false。 */
static bool Wait(uint32_t mask, bool set, uint32_t start)
{
    for (;;)
    {
        uint32_t status = QUADSPI->SR;
        if ((status & QUADSPI_SR_TEF) != 0U)
            return false;
        if (((status & mask) != 0U) == set)
            return true;
        if (BspBoot_TickMs() - start >= TIMEOUT_MS)
            return false;
    }
}

/** @brief 执行时钟线和片选的最小间隔。@param cycles HSI 内核周期数。 */
static void Delay(unsigned cycles)
{
    uint32_t start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < cycles)
        __NOP();
}

/** @brief 按 ESP32-S3 半双工时序发命令或收发数据。@param command 8 位指令。
 *  @param data 读写缓冲，纯命令为 NULL。@param length 字节数。
 *  @param reading true 表示 STM32 接收。@return 硬件完成时为 true。 */
static bool Transfer(uint8_t command, uint8_t *data, uint32_t length, bool reading)
{
    uint32_t start = BspBoot_TickMs();
    QUADSPI->FCR = QUADSPI_FCR_CTCF | QUADSPI_FCR_CTEF;
    if (!Wait(QUADSPI_SR_BUSY, false, start))
        return false;

    uint32_t config = command | (1U << QUADSPI_CCR_IMODE_Pos);
    if (length != 0U)
    {
        QUADSPI->DLR = length - 1U;
        config |= (3U << QUADSPI_CCR_ADMODE_Pos) | (3U << QUADSPI_CCR_DMODE_Pos);
        if (reading)
            config |= (8U << QUADSPI_CCR_DCYC_Pos) | (1U << QUADSPI_CCR_FMODE_Pos);
        else
        {
            /* 旧板实测四线写需保持八个过渡时钟的数据线驱动。 */
            QUADSPI->ABR = 0x5ac34e69U;
            config |= (3U << QUADSPI_CCR_ABMODE_Pos) | (3U << QUADSPI_CCR_ABSIZE_Pos);
        }
    }
    else
    {
        /* 结束命令沿用从机的 8 位地址与 8 位等待时钟。 */
        config |= (1U << QUADSPI_CCR_ADMODE_Pos) | (1U << QUADSPI_CCR_ADSIZE_Pos);
    }

    GPIOC->BSRR = 1U << (CS_PIN + 16U);
    Delay(128U);
    QUADSPI->CCR = config;
    QUADSPI->AR = 0U;

    bool ok = true;
    volatile uint8_t *fifo = (volatile uint8_t *)&QUADSPI->DR;
    for (uint32_t i = 0U; i < length; ++i)
    {
        if (reading)
        {
            ok = Wait(QUADSPI_SR_FTF | QUADSPI_SR_TCF, true, start) &&
                 (QUADSPI->SR & QUADSPI_SR_FLEVEL) != 0U;
            if (!ok)
                break;
            data[i] = *fifo;
        }
        else
        {
            ok = Wait(QUADSPI_SR_FTF, true, start);
            if (!ok)
                break;
            *fifo = data[i];
        }
    }
    ok = ok && Wait(QUADSPI_SR_TCF, true, start) && Wait(QUADSPI_SR_BUSY, false, start);
    Delay(128U);
    GPIOC->BSRR = 1U << CS_PIN;
    if (!ok)
        QUADSPI->CR |= QUADSPI_CR_ABORT;
    Delay(256U);
    return ok;
}

/** @copydoc BspVoiceBus_Init */
bool BspVoiceBus_Init(void)
{
    /* 复用 2026-11-26 板级 QSPI 实测接线。PC14 片选与 LSE 互斥。 */
    if ((RCC->BDCR & RCC_BDCR_LSEON) != 0U ||
        !BspGpio_InitPin(BSP_GPIO_PORT_C, CS_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_HIGH) ||
        !BspGpio_InitAlternatePin(BSP_GPIO_PORT_B, 2U, 9U) ||
        !BspGpio_InitAlternatePin(BSP_GPIO_PORT_F, 8U, 10U) ||
        !BspGpio_InitAlternatePin(BSP_GPIO_PORT_F, 9U, 10U) ||
        !BspGpio_InitAlternatePin(BSP_GPIO_PORT_F, 7U, 9U) ||
        !BspGpio_InitAlternatePin(BSP_GPIO_PORT_F, 6U, 9U))
        return false;

    CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
    RCC->AHB3ENR |= RCC_AHB3ENR_QSPIEN;
    (void)RCC->AHB3ENR;
    RCC->AHB3RSTR |= RCC_AHB3RSTR_QSPIRST;
    (void)RCC->AHB3RSTR;
    RCC->AHB3RSTR &= ~RCC_AHB3RSTR_QSPIRST;
    RCC->D1CCIPR &= ~RCC_D1CCIPR_QSPISEL;
    QUADSPI->DCR = (10U << QUADSPI_DCR_FSIZE_Pos) | (5U << QUADSPI_DCR_CSHT_Pos);
    QUADSPI->CR = ((DIVIDER - 1U) << QUADSPI_CR_PRESCALER_Pos) | QUADSPI_CR_EN;
    return true;
}

/** @copydoc BspVoiceBus_Ready */
uint32_t BspVoiceBus_Ready(void)
{
    uint32_t status[8];
    if (!Transfer(RD_BUFFER, (uint8_t *)status, sizeof(status), true) ||
        status[0] != VOICE_MAILBOX_MAGIC || status[1] != ~status[2])
        return 0U;
    return status[1];
}

/** @copydoc BspVoiceBus_Exchange */
bool BspVoiceBus_Exchange(uint8_t tx[VOICE_FRAME_BYTES], uint8_t rx[VOICE_FRAME_BYTES])
{
    bool rx_ok = Transfer(RD_DMA, rx, VOICE_FRAME_BYTES, true);
    bool rx_end = Transfer(RD_DONE, NULL, 0U, false);
    bool tx_ok = Transfer(WR_DMA, tx, VOICE_FRAME_BYTES, false);
    bool tx_end = Transfer(WR_DONE, NULL, 0U, false);
    return rx_ok && rx_end && tx_ok && tx_end;
}
