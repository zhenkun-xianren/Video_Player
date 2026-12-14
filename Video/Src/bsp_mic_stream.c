#include "bsp_mic_stream.h"

#include "bsp_boot.h"
#include "bsp_mic.h"
#include "stm32h7xx_hal.h"
#include <stddef.h>

#define BLOCK_MS 20U
#define BLOCK_SAMPLES (BSP_MIC_SAMPLE_RATE * BLOCK_MS / 1000U)
#define TIMEOUT_MS 8U
#define DMA_ERRORS (DMA_LISR_TEIF1 | DMA_LISR_DMEIF1 | DMA_LISR_FEIF1)
#define DMA_CLEAR (DMA_LIFCR_CTCIF1 | DMA_LIFCR_CHTIF1 | DMA_LIFCR_CTEIF1 | DMA_LIFCR_CDMEIF1 | DMA_LIFCR_CFEIF1)
#define CHANNEL DMA1_Stream1

_Static_assert(BLOCK_SAMPLES * sizeof(uint16_t) % 32U == 0U, "Separate DMA cache lines");

__attribute__((section(".bss.voice_dma"), aligned(32)))
static volatile uint16_t s_bank[2][BLOCK_SAMPLES];
static uint16_t *s_recording;
static uint32_t s_capacity;
static volatile uint32_t s_written;
static uint32_t s_read;
static uint32_t s_active_bank;
static uint32_t s_completed_ms;
static volatile bool s_active;
static volatile bool s_valid;
#if defined(VIDEO_VOICE_APPLICATION)
static bool s_ring;
static volatile uint32_t s_consumer;
#endif

/** @brief 等待 ADC 或 DMA 的工作位清零。@param reg 外设寄存器地址。@param mask 工作位。
 *  @return 在毫秒时限内清零时为 true。 */
static bool WaitClear(volatile const uint32_t *reg, uint32_t mask)
{
    uint32_t start = BspBoot_TickMs();
    while ((*reg & mask) != 0U)
        if (BspBoot_TickMs() - start >= TIMEOUT_MS)
            return false;
    return true;
}

/** @brief 读取 DMA 正在使用的目标编号。@return 0 对应 M0，1 对应 M1。 */
static uint32_t DmaBank(void)
{
    return (CHANNEL->CR & DMA_SxCR_CT) != 0U ? 1U : 0U;
}

/** @brief 停止 ADC 触发并标记本段数据无效。 */
static void CaptureError(void)
{
    TIM6->CR1 &= ~TIM_CR1_CEN;
    s_valid = false;
}

/** @brief 将已经写完的 DMA 样本连续追加到整段缓冲。@param bank DMA 缓冲编号。
 *  @param samples 已写入的样本数，包括松手时未填满的一块。 */
static void Append(uint32_t bank, uint32_t samples)
{
    if (!s_valid || samples == 0U)
        return;
    uint32_t offset = s_written;
#if defined(VIDEO_VOICE_APPLICATION)
    if (s_ring)
    {
        if (samples != BLOCK_SAMPLES)
            return;
        uint32_t next = (offset + samples == s_capacity) ? 0U : offset + samples;
        if (next == s_consumer)
        {
            CaptureError();
            return;
        }
    }
#endif
    if (samples > s_capacity - offset)
    {
        CaptureError();
        return;
    }
    if ((SCB->CCR & SCB_CCR_DC_Msk) != 0U)
        SCB_InvalidateDCache_by_Addr((void *)(uintptr_t)s_bank[bank], (int32_t)sizeof(s_bank[bank]));
    for (uint32_t i = 0U; i < samples; ++i)
        s_recording[offset + i] = s_bank[bank][i] ^ 0x8000U;
    __DMB();
#if defined(VIDEO_VOICE_APPLICATION)
    if (s_ring && offset + samples == s_capacity)
        s_written = 0U;
    else
#endif
        s_written = offset + samples;
}

/** @brief 处理 DMA1 Stream1 双缓冲切换，保留完整录音的样本顺序。 */
void DMA1_Stream1_IRQHandler(void)
{
    uint32_t status = DMA1->LISR;
    DMA1->LIFCR = DMA_CLEAR;
    if (!s_active)
        return;
    if ((status & DMA_ERRORS) != 0U || (ADC1->ISR & ADC_ISR_OVR) != 0U)
    {
        CaptureError();
        return;
    }
    if ((status & DMA_LISR_TCIF1) == 0U)
        return;

    uint32_t bank = DmaBank();
    uint32_t now = BspBoot_TickMs();
    if (bank == s_active_bank || now - s_completed_ms >= 2U * BLOCK_MS)
    {
        CaptureError();
        return;
    }
    Append(s_active_bank, BLOCK_SAMPLES);
    s_active_bank = bank;
    s_completed_ms = now;
}

/** @copydoc BspMicStream_Bind */
bool BspMicStream_Bind(uint16_t *storage, uint32_t capacity)
{
    if (s_active || storage == NULL || capacity < 2U * BLOCK_SAMPLES)
        return false;
#if defined(VIDEO_VOICE_APPLICATION)
    s_ring = false;
#endif
    s_recording = storage;
    s_capacity = capacity;
    return true;
}

/** @copydoc BspMicStream_Start */
bool BspMicStream_Start(void)
{
    if (s_active || s_recording == NULL || BspMic_Init() != BSP_MIC_OK)
        return false;

    RCC->AHB1ENR |= RCC_AHB1ENR_DMA1EN;
    (void)RCC->AHB1ENR;
    NVIC_DisableIRQ(DMA1_Stream1_IRQn);
    CHANNEL->CR &= ~DMA_SxCR_EN;
    if (!WaitClear(&CHANNEL->CR, DMA_SxCR_EN))
        return false;
    DMA1->LIFCR = DMA_CLEAR;
    NVIC_ClearPendingIRQ(DMA1_Stream1_IRQn);
    NVIC_SetPriority(DMA1_Stream1_IRQn, 6U);
    DMAMUX1_Channel1->CCR = DMA_REQUEST_ADC1;
    CHANNEL->FCR = 0U;
    CHANNEL->PAR = (uint32_t)&ADC1->DR;
    CHANNEL->M0AR = (uint32_t)s_bank[0];
    CHANNEL->M1AR = (uint32_t)s_bank[1];
    CHANNEL->NDTR = BLOCK_SAMPLES;
    CHANNEL->CR = DMA_SxCR_PL_1 | DMA_SxCR_MSIZE_0 | DMA_SxCR_PSIZE_0 |
                  DMA_SxCR_MINC | DMA_SxCR_DBM | DMA_SxCR_CIRC |
                  DMA_SxCR_TCIE | DMA_SxCR_TEIE | DMA_SxCR_DMEIE;

    if ((SCB->CCR & SCB_CCR_DC_Msk) != 0U)
        SCB_CleanInvalidateDCache_by_Addr((uint32_t *)(uintptr_t)s_bank, (int32_t)sizeof(s_bank));
    ADC1->CFGR = (ADC1->CFGR & ~ADC_CFGR_DMNGT) | ADC_CFGR_DMNGT;
    ADC1->ISR = ADC_ISR_EOC | ADC_ISR_EOS | ADC_ISR_OVR;
    TIM6->CNT = 0U;
    s_written = s_read = s_active_bank = 0U;
    s_completed_ms = BspBoot_TickMs();
    s_active = s_valid = true;
    NVIC_EnableIRQ(DMA1_Stream1_IRQn);
    CHANNEL->CR |= DMA_SxCR_EN;
    ADC1->CR |= ADC_CR_ADSTART;
    TIM6->CR1 |= TIM_CR1_CEN;
    return true;
}

/** @copydoc BspMicStream_Stop */
bool BspMicStream_Stop(void)
{
    if (!s_active)
        return s_valid;

    /* 先撤掉触发，给最后一次已启动转换留出完成时间。 */
    TIM6->CR1 &= ~TIM_CR1_CEN;
    __DSB();
    HAL_Delay(1U);
    NVIC_DisableIRQ(DMA1_Stream1_IRQn);
    uint32_t status = DMA1->LISR;
    uint32_t bank = DmaBank();
    uint32_t remaining = CHANNEL->NDTR;
    CHANNEL->CR &= ~DMA_SxCR_EN;
    bool dma_stopped = WaitClear(&CHANNEL->CR, DMA_SxCR_EN);
    ADC1->CR |= ADC_CR_ADSTP;
    bool adc_stopped = WaitClear(&ADC1->CR, ADC_CR_ADSTART | ADC_CR_ADSTP);
    DMA1->LIFCR = DMA_CLEAR;
    NVIC_ClearPendingIRQ(DMA1_Stream1_IRQn);
    s_active = false;

    if (!dma_stopped || !adc_stopped || (status & DMA_ERRORS) != 0U ||
        (ADC1->ISR & ADC_ISR_OVR) != 0U || remaining == 0U || remaining > BLOCK_SAMPLES)
    {
        CaptureError();
        return false;
    }
    const bool completed = (status & DMA_LISR_TCIF1) != 0U;
    if (completed != (bank != s_active_bank))
    {
        CaptureError();
        return false;
    }
    if (completed)
        Append(s_active_bank, BLOCK_SAMPLES);
    Append(bank, BLOCK_SAMPLES - remaining);
    return s_valid;
}

/** @copydoc BspMicStream_Available */
bool BspMicStream_Available(uint32_t *available)
{
    uint32_t written = s_written;
    __DMB();
    bool valid = s_valid && (ADC1->ISR & ADC_ISR_OVR) == 0U;
    *available = valid ? written - s_read : 0U;
    return valid;
}

/** @copydoc BspMicStream_Peek */
bool BspMicStream_Peek(uint32_t offset, uint8_t *pcm, uint32_t count)
{
    /* DMA 中断只在下一个未提交的区域追加，屏障之后才访问已提交的数据。 */
    uint32_t written = s_written;
    __DMB();
    if (pcm == NULL || !s_valid || (ADC1->ISR & ADC_ISR_OVR) != 0U ||
        offset > written || count > written - offset)
        return false;
    for (uint32_t i = 0U; i < count; ++i)
    {
        uint16_t sample = s_recording[offset + i];
        *pcm++ = (uint8_t)sample;
        *pcm++ = (uint8_t)(sample >> 8U);
    }
    return true;
}

/** @copydoc BspMicStream_Read */
bool BspMicStream_Read(uint8_t *pcm, uint32_t count)
{
    if (!BspMicStream_Peek(s_read, pcm, count))
        return false;
    s_read += count;
    return true;
}

/** @copydoc BspMicStream_Recording */
const int16_t *BspMicStream_Recording(uint32_t *count)
{
    if (count == NULL)
        return NULL;
    *count = !s_active && s_valid ? s_written : 0U;
    return *count != 0U ? (const int16_t *)s_recording : NULL;
}

#if defined(VIDEO_VOICE_APPLICATION)
bool BspMicStream_StartRing(uint16_t *ring, uint32_t blocks)
{
    if (blocks < 3U || blocks > 1024U || !BspMicStream_Bind(ring, blocks * BLOCK_SAMPLES))
        return false;
    s_consumer = 0U;
    s_ring = true;
    return BspMicStream_Start();
}

int BspMicStream_NextBlock(int16_t *out)
{
    if (!s_active || !s_valid || !s_ring || out == NULL || (ADC1->ISR & ADC_ISR_OVR))
        return -1;
    uint32_t cursor = s_consumer;
    if (s_written == cursor)
        return 0;
    __DMB();
    for (unsigned i=0U; i<BLOCK_SAMPLES; i++)
        out[i] = (int16_t)s_recording[cursor+i];
    __DMB();
    s_consumer = (cursor+BLOCK_SAMPLES == s_capacity) ? 0U : cursor+BLOCK_SAMPLES;
    return 1;
}
#endif
