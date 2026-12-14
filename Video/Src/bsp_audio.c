#include "bsp_audio.h"
#include "bsp_gpio.h"
#include "stm32h7xx_hal.h"
#include <stddef.h>

#define AUDIO_DAC_UNMUTE_PIN       4U   /* PC4 → PCM5102A XSMT */
#define AUDIO_AMP_ENABLE_PIN       5U   /* PC5 → PAM8406 SHDN# */
#define AUDIO_WS_PIN               4U   /* PA4 → LRCK */
#define AUDIO_BCK_PIN              5U   /* PA5 → BCK */
#define AUDIO_SDO_PIN              7U   /* PA7 → DIN */
#define AUDIO_I2S_AF               5U
#define AUDIO_HSI_HZ        64000000UL
#define AUDIO_I2S_DIV             31UL
#define AUDIO_FRAME_BITS          32UL
/* BCK = HSI / (2 × I2SDIV) ≈ 1.032 MHz. LRCK ≈ 32.258 kHz. */
#define AUDIO_RATE_HZ (AUDIO_HSI_HZ / (2UL * AUDIO_I2S_DIV * AUDIO_FRAME_BITS))
#define AUDIO_RECORD_RATE_HZ     16000UL
/* Advance by 62/125 of a 16 kHz sample per output frame at the existing I²S clock. */
#define AUDIO_PHASE_PERIOD       125
#define AUDIO_PHASE_STEP          62
_Static_assert((uint64_t)AUDIO_RECORD_RATE_HZ * 2U * AUDIO_I2S_DIV * AUDIO_FRAME_BITS * AUDIO_PHASE_PERIOD ==
               (uint64_t)AUDIO_HSI_HZ * AUDIO_PHASE_STEP, "Update the 16 kHz resampling ratio");
#define AUDIO_TX_TIMEOUT_MS        5U
#define AUDIO_DAC_WARMUP_MS      100U
#define AUDIO_DAC_UNMUTE_MS       30U
#define AUDIO_AMP_WARMUP_MS      180U
#define AUDIO_TAIL_MS             45U
#define AUDIO_DAC_MUTE_MS         10U
#define AUDIO_PCM_GAIN            96    /* ±120 in the asset becomes at most ±11520, about -9 dBFS. */
#define AUDIO_TX_ERRORS (SPI_SR_UDR | SPI_SR_OVR | SPI_SR_TIFRE | SPI_SR_SUSP)

static bool PreparePins(void)
{
    return BspGpio_InitPin(BSP_GPIO_PORT_C, AUDIO_AMP_ENABLE_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                           BSP_GPIO_INITIAL_LOW) &&
           BspGpio_InitPin(BSP_GPIO_PORT_C, AUDIO_DAC_UNMUTE_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                           BSP_GPIO_INITIAL_LOW) &&
           BspGpio_InitAlternatePin(BSP_GPIO_PORT_A, AUDIO_WS_PIN, AUDIO_I2S_AF) &&
           BspGpio_InitAlternatePin(BSP_GPIO_PORT_A, AUDIO_BCK_PIN, AUDIO_I2S_AF) &&
           BspGpio_InitAlternatePin(BSP_GPIO_PORT_A, AUDIO_SDO_PIN, AUDIO_I2S_AF);
}

static void ResetI2s(void)
{
    RCC->APB2RSTR |= RCC_APB2RSTR_SPI1RST;
    (void)RCC->APB2RSTR;
    RCC->APB2RSTR &= ~RCC_APB2RSTR_SPI1RST;
    (void)RCC->APB2RSTR;
}

/** @brief 配置 SPI1 的 I2S 时钟和声道槽长。@param source SPI123 时钟选择。
 *  @param divider I2SDIV 分频值。@param slot_bits I2S 声道槽长度寄存器位。 */
static void ConfigureI2s(uint32_t source, uint32_t divider, uint32_t slot_bits)
{
    RCC->D2CCIP1R = (RCC->D2CCIP1R & ~RCC_D2CCIP1R_SPI123SEL) | source;
    RCC->APB2ENR |= RCC_APB2ENR_SPI1EN;
    (void)RCC->APB2ENR;
    ResetI2s();

    /* Philips I²S master TX, 16-bit stereo, no MCLK. TXP requires two half-word slots. */
    SPI1->CFG1 = SPI_CFG1_FTHLV_0;
    SPI1->CFG2 = SPI_CFG2_AFCNTR;
    SPI1->I2SCFGR = SPI_I2SCFGR_I2SMOD | SPI_I2SCFGR_I2SCFG_1 |
                    (divider << SPI_I2SCFGR_I2SDIV_Pos) | slot_bits;
    SPI1->IFCR = SPI_IFCR_UDRC | SPI_IFCR_OVRC | SPI_IFCR_TIFREC | SPI_IFCR_SUSPC;
}

static void EnableI2s(void)
{
    SPI1->CR1 = SPI_CR1_SPE;
    SPI1->TXDR = 0U;  /* Preload one stereo frame before starting WS/BCK. */
    SPI1->CR1 |= SPI_CR1_CSTART;
}

static void StartI2s(void)
{
    RCC->D1CCIPR &= ~RCC_D1CCIPR_CKPERSEL;
    ConfigureI2s(RCC_SPI123CLKSOURCE_CLKP, AUDIO_I2S_DIV, 0U);
    EnableI2s();
}

static BspAudioResult SendStereo(int16_t sample)
{
    uint32_t begin = HAL_GetTick();
    for (;;)
    {
        uint32_t status = SPI1->SR;
        if ((status & AUDIO_TX_ERRORS) != 0U)
        {
            return BSP_AUDIO_TX_ERROR;
        }
        if ((status & SPI_SR_TXP) != 0U)
        {
            uint32_t channel = (uint16_t)sample;
            SPI1->TXDR = (channel << 16U) | channel;
            return BSP_AUDIO_OK;
        }
        if (HAL_GetTick() - begin >= AUDIO_TX_TIMEOUT_MS)
        {
            return BSP_AUDIO_TX_TIMEOUT;
        }
    }
}

static BspAudioResult SendSilence(uint32_t ms)
{
    uint32_t frames = (AUDIO_RATE_HZ * ms + 999UL) / 1000UL;
    for (uint32_t i = 0U; i < frames; ++i)
    {
        BspAudioResult result = SendStereo(0);
        if (result != BSP_AUDIO_OK)
        {
            return result;
        }
    }
    return BSP_AUDIO_OK;
}

static BspAudioResult EnableSpeaker(void)
{
    BspAudioResult result = SendSilence(AUDIO_DAC_WARMUP_MS);
    if (result == BSP_AUDIO_OK)
    {
        if (!BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_DAC_UNMUTE_PIN, true))
        {
            return BSP_AUDIO_GPIO;
        }
        result = SendSilence(AUDIO_DAC_UNMUTE_MS);
    }
    if (result == BSP_AUDIO_OK)
    {
        if (!BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_AMP_ENABLE_PIN, true))
        {
            return BSP_AUDIO_GPIO;
        }
        result = SendSilence(AUDIO_AMP_WARMUP_MS);
    }
    return result;
}

typedef BspAudioResult (*AudioSend)(const void *pcm, uint32_t count, BspAudioPlayback *playback);

static BspAudioResult SendPcm8(const void *data, uint32_t count, BspAudioPlayback *playback)
{
    const int8_t *pcm = data;
    for (uint32_t i = 0U; i < count; ++i)
    {
        BspAudioResult result = SendStereo((int16_t)((int)pcm[i] * AUDIO_PCM_GAIN));
        if (result != BSP_AUDIO_OK)
        {
            return result;
        }
        ++playback->speech_frames;
    }
    return BSP_AUDIO_OK;
}

static BspAudioResult SendPcm16(const void *data, uint32_t count, BspAudioPlayback *playback)
{
    const int16_t *pcm = data;
    int32_t phase = 0;
    for (uint32_t i = 0U; i < count;)
    {
        int32_t sample = pcm[i];
        int32_t next = (i + 1U < count) ? pcm[i + 1U] : sample;
        sample += (next - sample) * phase / AUDIO_PHASE_PERIOD;
        BspAudioResult result = SendStereo((int16_t)sample);
        if (result != BSP_AUDIO_OK)
        {
            return result;
        }
        ++playback->speech_frames;
        phase += AUDIO_PHASE_STEP;
        if (phase >= AUDIO_PHASE_PERIOD)
        {
            phase -= AUDIO_PHASE_PERIOD;
            ++i;
        }
    }
    return BSP_AUDIO_OK;
}

static BspAudioResult Play(const void *pcm, uint32_t count, AudioSend send,
                           const volatile uint32_t *repeat_request, BspAudioPlayback *playback)
{
    if (pcm == NULL || count == 0U || playback == NULL)
    {
        return BSP_AUDIO_ARGUMENT;
    }
    *playback = (BspAudioPlayback){.speech_frames = 0U};
    if (SystemCoreClock != AUDIO_HSI_HZ || (RCC->CR & RCC_CR_HSIRDY) == 0U)
    {
        return BSP_AUDIO_CLOCK;
    }
    if (!PreparePins())
    {
        return BSP_AUDIO_GPIO;
    }

    uint32_t previous_per = RCC->D1CCIPR & RCC_D1CCIPR_CKPERSEL;
    uint32_t previous_spi = RCC->D2CCIP1R & RCC_D2CCIP1R_SPI123SEL;
    StartI2s();
    playback->sample_rate_hz = AUDIO_RATE_HZ;
    BspAudioResult result = EnableSpeaker();
    if (result == BSP_AUDIO_OK)
    {
        do
        {
            result = send(pcm, count, playback);
        } while (result == BSP_AUDIO_OK && repeat_request != NULL && *repeat_request != 0U);
    }
    if (result == BSP_AUDIO_OK)
    {
        result = SendSilence(AUDIO_TAIL_MS);
    }
    if (!BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_DAC_UNMUTE_PIN, false) && result == BSP_AUDIO_OK)
    {
        result = BSP_AUDIO_GPIO;
    }
    if (result == BSP_AUDIO_OK)
    {
        result = SendSilence(AUDIO_DAC_MUTE_MS);
    }
    if (!BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_AMP_ENABLE_PIN, false) && result == BSP_AUDIO_OK)
    {
        result = BSP_AUDIO_GPIO;
    }

    playback->spi_status = SPI1->SR;
    ResetI2s();
    RCC->APB2ENR &= ~RCC_APB2ENR_SPI1EN;
    RCC->D2CCIP1R = (RCC->D2CCIP1R & ~RCC_D2CCIP1R_SPI123SEL) | previous_spi;
    RCC->D1CCIPR = (RCC->D1CCIPR & ~RCC_D1CCIPR_CKPERSEL) | previous_per;
    return result;
}

BspAudioResult BspAudio_Play(const int8_t *pcm, uint32_t count,
                             const volatile uint32_t *repeat_request,
                             BspAudioPlayback *playback)
{
    return Play(pcm, count, SendPcm8, repeat_request, playback);
}

BspAudioResult BspAudio_PlayPcm16(const int16_t *pcm, uint32_t count, BspAudioPlayback *playback)
{
    return Play(pcm, count, SendPcm16, NULL, playback);
}

#define MEDIA_QUEUE_FRAMES 8192U
#define MEDIA_HALF_FRAMES 512U
#define MEDIA_DMA_FRAMES (2U * MEDIA_HALF_FRAMES)
#if defined(VIDEO_MIC_TEST_APPLICATION)
/* 51.2 MHz / 50 / 64 = 16 kHz. PCM5102A needs 64 BCK per frame at this rate. */
#define MEDIA_I2S_DIV 25U
#define MEDIA_I2S_SLOT_BITS SPI_I2SCFGR_CHLEN
#define MEDIA_PCM_DIVISOR 1
#else
#define MEDIA_I2S_DIV 10U
#define MEDIA_I2S_SLOT_BITS 0U
#define MEDIA_PCM_DIVISOR 2
#endif

#if defined(VIDEO_VOICE_APPLICATION) || defined(VIDEO_MIC_TEST_APPLICATION)
#define VOICE_AUDIO_PLL_TIMEOUT_MS 20U
#define AUDIO_DMA_STORAGE __attribute__((section(".bss.voice_audio")))
static bool s_voice_pll2;

/** @brief 为 HSI 启动的语音或录音测试程序启用当前目标需要的 PLL2P。
 *  @return PLL2 在 20 ms 内锁定时为 true。 */
static bool EnableVoicePlaybackClock(void)
{
    if ((RCC->CR & (RCC_CR_PLL2ON | RCC_CR_PLL2RDY)) != 0U ||
        (RCC->PLLCKSELR & RCC_PLLCKSELR_PLLSRC) != RCC_PLLSOURCE_HSI)
        return false;

    RCC->PLLCKSELR = (RCC->PLLCKSELR & ~RCC_PLLCKSELR_DIVM2) | (16U << RCC_PLLCKSELR_DIVM2_Pos);
    RCC->PLLCFGR = (RCC->PLLCFGR & ~(RCC_PLLCFGR_PLL2RGE | RCC_PLLCFGR_PLL2VCOSEL |
                                     RCC_PLLCFGR_PLL2FRACEN | RCC_PLLCFGR_DIVQ2EN | RCC_PLLCFGR_DIVR2EN)) |
                   RCC_PLL2VCIRANGE_2 | RCC_PLLCFGR_DIVP2EN;
#if defined(VIDEO_MIC_TEST_APPLICATION)
    /* HSI 64 MHz / 16 × 64 / 5 = 51.2 MHz。 */
    RCC->PLL2DIVR = (63U << RCC_PLL2DIVR_N2_Pos) | (4U << RCC_PLL2DIVR_P2_Pos);
    RCC->PLL2FRACR = 0U;
#else
    /* HSI 64 MHz / 16 × (99 + 6881/8192) / 13 ≈ 30.72 MHz。 */
    RCC->PLL2DIVR = (98U << RCC_PLL2DIVR_N2_Pos) | (12U << RCC_PLL2DIVR_P2_Pos);
    RCC->PLL2FRACR = 6881U << RCC_PLL2FRACR_FRACN2_Pos;
    RCC->PLLCFGR |= RCC_PLLCFGR_PLL2FRACEN;
#endif
    RCC->CR |= RCC_CR_PLL2ON;

    const uint32_t start = HAL_GetTick();
    while ((RCC->CR & RCC_CR_PLL2RDY) == 0U)
    {
        if (HAL_GetTick() - start >= VOICE_AUDIO_PLL_TIMEOUT_MS)
        {
            RCC->CR &= ~RCC_CR_PLL2ON;
            return false;
        }
    }
    s_voice_pll2 = true;
    return true;
}
#else
#define AUDIO_DMA_STORAGE
#endif

static DMA_HandleTypeDef s_audio_dma;
_Alignas(32) static uint32_t s_dma_pcm[MEDIA_DMA_FRAMES] AUDIO_DMA_STORAGE;
static int16_t s_pcm_queue[MEDIA_QUEUE_FRAMES] AUDIO_DMA_STORAGE;
static volatile uint32_t s_pcm_write, s_pcm_read, s_dma_finished, s_media_start;
static volatile uint32_t s_audio_underruns, s_audio_fault;
static volatile bool s_media_armed, s_media_eof;
static bool s_audio_running;
static uint32_t s_old_spi_source;

static void FillDmaHalf(uint32_t offset)
{
    s_dma_finished += MEDIA_HALF_FRAMES;
    if (s_media_armed && s_media_start == UINT32_MAX)
        s_media_start = s_dma_finished + MEDIA_HALF_FRAMES;

    uint32_t read = s_pcm_read;
    uint32_t count = s_media_armed ? s_pcm_write - read : 0U;
    uint32_t copied = count < MEDIA_HALF_FRAMES ? count : MEDIA_HALF_FRAMES;
    for (uint32_t i = 0U; i < copied; ++i)
    {
        uint16_t sample = (uint16_t)(s_pcm_queue[(read + i) & (MEDIA_QUEUE_FRAMES - 1U)] / MEDIA_PCM_DIVISOR);
        s_dma_pcm[offset + i] = ((uint32_t)sample << 16) | sample;
    }
    for (uint32_t i = copied; i < MEDIA_HALF_FRAMES; ++i)
        s_dma_pcm[offset + i] = 0U;
    if (s_media_armed && !s_media_eof && copied < MEDIA_HALF_FRAMES)
        ++s_audio_underruns;

    __DMB();
    s_pcm_read = read + copied;
}

static void AudioHalf(DMA_HandleTypeDef *dma)
{
    (void)dma;
    FillDmaHalf(0U);
}

static void AudioFull(DMA_HandleTypeDef *dma)
{
    (void)dma;
    FillDmaHalf(MEDIA_HALF_FRAMES);
}

static void AudioError(DMA_HandleTypeDef *dma)
{
    s_audio_fault = HAL_DMA_GetError(dma) | 0x80000000U;
}

void DMA1_Stream0_IRQHandler(void)
{
    HAL_DMA_IRQHandler(&s_audio_dma);
}

/** @brief 按当前构建目标的采样率启动 I2S 和喇叭，等待 DAC 与功放稳定。
 *  @return 喇叭载入静音且 DMA 正常时为 BSP_AUDIO_OK。 */
BspAudioResult BspAudio_StreamStart(void)
{
    if (s_audio_running || (SCB->CCR & SCB_CCR_DC_Msk) || !PreparePins())
        return BSP_AUDIO_GPIO;
#if defined(VIDEO_VOICE_APPLICATION) || defined(VIDEO_MIC_TEST_APPLICATION)
    if (!(RCC->CR & RCC_CR_PLL2RDY) && !EnableVoicePlaybackClock())
        return BSP_AUDIO_CLOCK;
#endif
    if (!(RCC->CR & RCC_CR_PLL2RDY) || !(RCC->PLLCFGR & RCC_PLLCFGR_DIVP2EN))
        return BSP_AUDIO_CLOCK;

    s_pcm_read = s_pcm_write = s_dma_finished = s_audio_underruns = s_audio_fault = 0U;
    s_media_start = UINT32_MAX;
    s_media_armed = s_media_eof = false;
    for (uint32_t i = 0U; i < MEDIA_DMA_FRAMES; ++i)
        s_dma_pcm[i] = 0U;

    s_old_spi_source = RCC->D2CCIP1R & RCC_D2CCIP1R_SPI123SEL;
    ConfigureI2s(RCC_SPI123CLKSOURCE_PLL2, MEDIA_I2S_DIV, MEDIA_I2S_SLOT_BITS);
    __HAL_RCC_DMA1_CLK_ENABLE();
    s_audio_dma.Instance = DMA1_Stream0;
    s_audio_dma.Init = (DMA_InitTypeDef){
        .Request = DMA_REQUEST_SPI1_TX,
        .Direction = DMA_MEMORY_TO_PERIPH,
        .PeriphInc = DMA_PINC_DISABLE,
        .MemInc = DMA_MINC_ENABLE,
        .PeriphDataAlignment = DMA_PDATAALIGN_WORD,
        .MemDataAlignment = DMA_MDATAALIGN_WORD,
        .Mode = DMA_CIRCULAR,
        .Priority = DMA_PRIORITY_VERY_HIGH,
        .FIFOMode = DMA_FIFOMODE_DISABLE,
    };
    s_audio_running = true;
    if (HAL_DMA_Init(&s_audio_dma) != HAL_OK)
    {
        BspAudio_StreamStop();
        return BSP_AUDIO_TX_ERROR;
    }
    s_audio_dma.XferHalfCpltCallback = AudioHalf;
    s_audio_dma.XferCpltCallback = AudioFull;
    s_audio_dma.XferErrorCallback = AudioError;

    HAL_NVIC_SetPriority(DMA1_Stream0_IRQn, 5U, 0U);
    HAL_NVIC_ClearPendingIRQ(DMA1_Stream0_IRQn);
    HAL_NVIC_EnableIRQ(DMA1_Stream0_IRQn);
    if (HAL_DMA_Start_IT(&s_audio_dma, (uint32_t)s_dma_pcm, (uint32_t)&SPI1->TXDR,
                         MEDIA_DMA_FRAMES) != HAL_OK)
    {
        BspAudio_StreamStop();
        return BSP_AUDIO_TX_ERROR;
    }
    SPI1->CFG1 |= SPI_CFG1_TXDMAEN;
    EnableI2s();

    HAL_Delay(AUDIO_DAC_WARMUP_MS);
    bool unmuted = BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_DAC_UNMUTE_PIN, true);
    HAL_Delay(AUDIO_DAC_UNMUTE_MS);
    bool amp = BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_AMP_ENABLE_PIN, true);
    HAL_Delay(AUDIO_AMP_WARMUP_MS);
    if (!unmuted || !amp || BspAudio_StreamError() || s_dma_finished == 0U)
    {
        BspAudio_StreamStop();
        return unmuted && amp ? BSP_AUDIO_TX_ERROR : BSP_AUDIO_GPIO;
    }
    return BSP_AUDIO_OK;
}

void BspAudio_StreamBegin(void)
{
    s_media_armed = true;
}

uint32_t BspAudio_StreamBuffered(void)
{
    return s_pcm_write - s_pcm_read;
}

uint32_t BspAudio_StreamFree(void)
{
    return MEDIA_QUEUE_FRAMES - BspAudio_StreamBuffered();
}

void BspAudio_StreamWrite(const int16_t *pcm, uint32_t frames)
{
    uint32_t write = s_pcm_write;
    for (uint32_t i = 0U; i < frames; ++i)
        s_pcm_queue[(write + i) & (MEDIA_QUEUE_FRAMES - 1U)] = pcm[i];
    __DMB();
    s_pcm_write = write + frames;
}

void BspAudio_StreamEnd(void)
{
    s_media_eof = true;
}

uint32_t BspAudio_StreamFrames(void)
{
    uint32_t irq = __get_PRIMASK();
    __disable_irq();
    uint32_t completed = s_dma_finished;
    uint32_t current = (MEDIA_DMA_FRAMES - DMA1_Stream0->NDTR) & (MEDIA_DMA_FRAMES - 1U);
    uint32_t start = s_media_start;
    __set_PRIMASK(irq);

    uint32_t position = completed + ((current - completed) & (MEDIA_DMA_FRAMES - 1U));
    return start != UINT32_MAX && position >= start ? position - start : 0U;
}

uint32_t BspAudio_StreamUnderruns(void)
{
    return s_audio_underruns;
}

uint32_t BspAudio_StreamError(void)
{
    return s_audio_fault | (SPI1->SR & AUDIO_TX_ERRORS);
}

/** @brief 关闭功放和 DMA，并归还本次回放所用的时钟。 */
void BspAudio_StreamStop(void)
{
    if (!s_audio_running)
        return;
    (void)BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_DAC_UNMUTE_PIN, false);
    (void)BspGpio_WritePin(BSP_GPIO_PORT_C, AUDIO_AMP_ENABLE_PIN, false);
    HAL_NVIC_DisableIRQ(DMA1_Stream0_IRQn);
    ResetI2s();
    (void)HAL_DMA_Abort(&s_audio_dma);
    (void)HAL_DMA_DeInit(&s_audio_dma);
    RCC->APB2ENR &= ~RCC_APB2ENR_SPI1EN;
    RCC->D2CCIP1R = (RCC->D2CCIP1R & ~RCC_D2CCIP1R_SPI123SEL) | s_old_spi_source;
#if defined(VIDEO_VOICE_APPLICATION) || defined(VIDEO_MIC_TEST_APPLICATION)
    if (s_voice_pll2)
    {
        RCC->CR &= ~RCC_CR_PLL2ON;
        s_voice_pll2 = false;
    }
#endif
    s_audio_running = false;
}
