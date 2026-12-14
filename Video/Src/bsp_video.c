#include "bsp_video.h"
#include "lvgl_widgets_trace.h"
#include "bsp_lcd.h"
#include "lvgl_lcd_tuning.h"
#include "stm32h7xx_hal.h"

#define VIDEO_WAIT_LIMIT       12000000UL
#define VIDEO_PLL_INPUT_DIV          6UL
#define VIDEO_PLL_N (BSP_VIDEO_CPU_HZ / 2000000UL)
#define VIDEO_PLL2_N                99UL
#define VIDEO_PLL2_FRAC           6881UL
#define VIDEO_PLL2_R                 2UL
#define VIDEO_PLL_P                  2UL
#define VIDEO_PLL1_Q                15UL
#define VIDEO_PLL2_P                13UL
#ifndef VIDEO_FLASH_LATENCY
#define VIDEO_FLASH_LATENCY FLASH_LATENCY_4
#endif
#define VIDEO_DMA_TIMEOUT_MS        50U
#define VIDEO_DMA2D_RGB565                 2UL
#define VIDEO_DMA2D_R2M                    3UL
#define VIDEO_DMA2D_M2M                    0UL
#define VIDEO_RGB565_BYTES                 2UL

typedef struct
{
    uint32_t source;
    uint32_t destination;
    uint16_t source_pitch;
    uint16_t destination_pitch;
    uint16_t width;
    uint16_t height;
#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER
    uint16_t color;
    uint8_t opacity;
    bool blend;
#endif
} Dma2dCopy;

#if LVGL_FRAME_PIPELINE
typedef enum
{
    COPY_IDLE,
    COPY_ACTIVE,
    COPY_RETRYING
} Dma2dCopyState;

static Dma2dCopy s_copy;
static Dma2dCopyState s_copy_state;
static uint32_t s_copy_started_ms;
volatile uint32_t g_lvgl_dma2d_copy_retries;
#endif

#if LVGL_DMA2D_RASTER
#define DMA2D_FG_FMT_A8 9U
#define DMA2D_FG_FMT_A4 10U
#define DMA2D_ALPHA_REPLACE 1U

static void Dma2dSetConstantForeground(uint32_t source, uint32_t pitch_bytes, uint32_t width,
                                       uint32_t color, uint32_t alpha)
{
    const uint32_t red = color >> 11U;
    const uint32_t green = (color >> 5U) & 63U;
    const uint32_t blue = color & 31U;
    DMA2D->FGCOLR = ((red * 255U / 31U) << 16U) |
                    ((green * 255U / 63U) << 8U) | (blue * 255U / 31U);
    /* Replace alpha for every pixel. A4 needs half the dummy input bandwidth
       and has an even-width and even-offset requirement. */
    const bool packed = (width & 1U) == 0U && pitch_bytes <= (DMA2D_FGOR_LO_Msk + width) / 2U;
    DMA2D->FGMAR = source;
    DMA2D->FGOR = (packed ? 2U * pitch_bytes : pitch_bytes) - width;
    DMA2D->FGPFCCR = (packed ? DMA2D_FG_FMT_A4 : DMA2D_FG_FMT_A8) | alpha |
                      (DMA2D_ALPHA_REPLACE << DMA2D_FGPFCCR_AM_Pos);
}

#if LVGL_FRAME_PIPELINE
static const void *s_blend_strip[2];
static struct
{
    const void *pixels;
    uint16_t width;
    uint16_t height;
    uint16_t color;
    uint8_t opacity;
} s_strip_blend;
volatile uint32_t g_lvgl_strip_blends;

void BspVideo_EnableStripBlend(const void *first, const void *second)
{
    s_blend_strip[0] = first;
    s_blend_strip[1] = second;
    s_strip_blend.pixels = NULL;
}

bool BspVideo_IsBlendStrip(const void *pixels)
{
    return pixels != NULL && (pixels == s_blend_strip[0] || pixels == s_blend_strip[1]);
}

bool BspVideo_DeferStripBlend(const void *pixels, uint16_t width, uint16_t height,
                             uint16_t color, uint8_t opacity)
{
    if (s_strip_blend.pixels != NULL || !BspVideo_IsBlendStrip(pixels))
    {
        return false;
    }

    s_strip_blend.pixels = pixels;
    s_strip_blend.width = width;
    s_strip_blend.height = height;
    s_strip_blend.color = color;
    s_strip_blend.opacity = opacity;
    return true;
}
#endif
#endif

/** @brief 用有界循环核对启动寄存器。 @param reg 寄存器。
 *  @param mask 检查位。 @param value 期望值。 @return 读到指定状态时返回 true。 */
static bool WaitRegister(volatile uint32_t *reg, uint32_t mask, uint32_t value)
{
    for (uint32_t remaining = VIDEO_WAIT_LIMIT; remaining != 0U; --remaining)
    {
        if ((*reg & mask) == value)
        {
            return true;
        }
    }
    return false;
}

/** @brief 使用 24 MHz HSE 和 PLL1P 建立视频内核、AXI 和独立 FMC 时钟。
 *  @return 时钟、补偿单元和系统节拍正常时返回 true。 */
bool BspVideo_StartClock(void)
{
    if ((RCC->CFGR & (RCC_CFGR_SW | RCC_CFGR_SWS)) ==
        (RCC_CFGR_SW_PLL1 | RCC_CFGR_SWS_PLL1) && SystemCoreClock == BSP_VIDEO_CPU_HZ)
    {
        return (SYSCFG->CCCSR & SYSCFG_CCCSR_READY) != 0U;
    }

    if ((RCC->CFGR & RCC_CFGR_SWS) != RCC_CFGR_SWS_HSI ||
        (RCC->CR & (RCC_CR_HSEBYP | RCC_CR_PLL1ON | RCC_CR_PLL2ON | RCC_CR_PLL3ON)) != 0U ||
        (DBGMCU->IDCODE >> 16) != 0x1003UL)
    {
        return false;
    }

    RCC->CR |= RCC_CR_HSEON | RCC_CR_CSION;
    if (!WaitRegister(&RCC->CR, RCC_CR_HSERDY | RCC_CR_CSIRDY, RCC_CR_HSERDY | RCC_CR_CSIRDY))
    {
        return false;
    }
    PWR->D3CR = (PWR->D3CR & ~PWR_D3CR_VOS) | PWR_D3CR_VOS;
    if (!WaitRegister(&PWR->D3CR, PWR_D3CR_VOS | PWR_D3CR_VOSRDY, PWR_D3CR_VOS | PWR_D3CR_VOSRDY) ||
        !WaitRegister(&PWR->CSR1, PWR_CSR1_ACTVOS | PWR_CSR1_ACTVOSRDY,
                      PWR_CSR1_ACTVOS | PWR_CSR1_ACTVOSRDY))
    {
        return false;
    }

    FLASH->ACR = (FLASH->ACR & ~(FLASH_ACR_LATENCY | FLASH_ACR_WRHIGHFREQ)) |
                 VIDEO_FLASH_LATENCY | FLASH_ACR_WRHIGHFREQ_1;
    if (!WaitRegister(&FLASH->ACR, FLASH_ACR_LATENCY | FLASH_ACR_WRHIGHFREQ,
                      VIDEO_FLASH_LATENCY | FLASH_ACR_WRHIGHFREQ_1))
    {
        return false;
    }

    /* CPU 直连 PLL1P，HCLK 与 APB 依次除 2，独立 PLL2R 驱动 FMC。 */
    RCC->D1CFGR = RCC_D1CFGR_HPRE_DIV2 | RCC_D1CFGR_D1PPRE_DIV2;
    RCC->D2CFGR = RCC_D2CFGR_D2PPRE1_DIV2 | RCC_D2CFGR_D2PPRE2_DIV2;
    RCC->D3CFGR = RCC_D3CFGR_D3PPRE_DIV2;
    RCC->PLLCKSELR = RCC_PLLCKSELR_PLLSRC_HSE |
                    (VIDEO_PLL_INPUT_DIV << RCC_PLLCKSELR_DIVM1_Pos) |
                    (VIDEO_PLL_INPUT_DIV << RCC_PLLCKSELR_DIVM2_Pos) |
                    (VIDEO_PLL_INPUT_DIV << RCC_PLLCKSELR_DIVM3_Pos);
    RCC->PLLCFGR = RCC_PLLCFGR_PLL1RGE_2 | RCC_PLLCFGR_DIVP1EN | RCC_PLLCFGR_DIVQ1EN |
                   RCC_PLLCFGR_PLL2RGE_2 | RCC_PLLCFGR_DIVR2EN | RCC_PLLCFGR_DIVP2EN |
                   RCC_PLLCFGR_PLL3RGE_2 | RCC_PLLCFGR_DIVR3EN;
    RCC->PLL1DIVR = ((VIDEO_PLL_N - 1UL) << RCC_PLL1DIVR_N1_Pos) |
                    ((VIDEO_PLL_P - 1UL) << RCC_PLL1DIVR_P1_Pos) |
                    ((VIDEO_PLL1_Q - 1UL) << RCC_PLL1DIVR_Q1_Pos);
    RCC->PLL2DIVR = ((VIDEO_PLL2_N - 1UL) << RCC_PLL2DIVR_N2_Pos) |
                    ((VIDEO_PLL2_R - 1UL) << RCC_PLL2DIVR_R2_Pos) |
                    ((VIDEO_PLL2_P - 1UL) << RCC_PLL2DIVR_P2_Pos);
    /* PLL2P supplies I2S. PLL2R remains approximately 200 MHz for FMC. */
    RCC->PLL2FRACR = VIDEO_PLL2_FRAC << RCC_PLL2FRACR_FRACN2_Pos;
    RCC->PLLCFGR |= RCC_PLLCFGR_PLL2FRACEN;
    RCC->CR |= RCC_CR_PLL1ON | RCC_CR_PLL2ON;
    if (!WaitRegister(&RCC->CR, RCC_CR_PLL1RDY | RCC_CR_PLL2RDY, RCC_CR_PLL1RDY | RCC_CR_PLL2RDY))
    {
        return false;
    }
    RCC->CFGR = (RCC->CFGR & ~RCC_CFGR_SW) | RCC_CFGR_SW_PLL1;
    if (!WaitRegister(&RCC->CFGR, RCC_CFGR_SWS, RCC_CFGR_SWS_PLL1))
    {
        return false;
    }

    SystemCoreClockUpdate();

    /* 第二块条带位于 D2 SRAM1/2，启用 CPU 与 DMA2D 共用的 AHB SRAM。 */
    RCC->AHB2ENR |= RCC_AHB2ENR_D2SRAM1EN | RCC_AHB2ENR_D2SRAM2EN;
#if LVGL_FRAME_PIPELINE
    RCC->AHB2ENR |= RCC_AHB2ENR_D2SRAM3EN;
#endif
    (void)RCC->AHB2ENR;
    if (HAL_InitTick(TICK_INT_PRIORITY) != HAL_OK)
    {
        return false;
    }
    RCC->APB4ENR |= RCC_APB4ENR_SYSCFGEN;
    (void)RCC->APB4ENR;
    SYSCFG->CCCSR |= SYSCFG_CCCSR_EN;
    return WaitRegister(&SYSCFG->CCCSR, SYSCFG_CCCSR_READY, SYSCFG_CCCSR_READY);
}

static void Dma2dReset(void)
{
    RCC->AHB3RSTR |= RCC_AHB3RSTR_DMA2DRST;
    (void)RCC->AHB3RSTR;
    RCC->AHB3RSTR &= ~RCC_AHB3RSTR_DMA2DRST;
    (void)RCC->AHB3RSTR;
}

/** @brief 启用并复位 DMA2D，单独管理图形传输状态。 */
void BspVideo_InitDma2d(void)
{
    RCC->AHB3ENR |= RCC_AHB3ENR_DMA2DEN;
    (void)RCC->AHB3ENR;
    Dma2dReset();
#if LVGL_FRAME_PIPELINE
    s_copy_state = COPY_IDLE;
#endif
}

/** @brief 使用 R2M 模式把颜色写入后缓冲。 @param address 矩形首地址。
 *  @param width 宽度，单位像素。 @param height 行数。 @param color RGB565。
 *  @return 传输完成时返回 true。 */
bool BspVideo_FillRgb565(uint32_t address, uint16_t width, uint16_t height, uint16_t color)
{
    if ((DMA2D->CR & DMA2D_CR_START) != 0U || width == 0U || height == 0U ||
        width > BSP_LCD_WIDTH || height > BSP_LCD_HEIGHT || (address & 1U) != 0U)
    {
        return false;
    }

    DMA2D->IFCR = DMA2D_IFCR_CTCIF | DMA2D_IFCR_CTEIF | DMA2D_IFCR_CCEIF;
#if LVGL_FRAME_PIPELINE
    s_copy_state = COPY_IDLE;
#endif
    DMA2D->CR = VIDEO_DMA2D_R2M << DMA2D_CR_MODE_Pos;
    DMA2D->OPFCCR = VIDEO_DMA2D_RGB565;
    DMA2D->OCOLR = color;
    DMA2D->OMAR = address;
    DMA2D->OOR = BSP_LCD_WIDTH - width;
    DMA2D->NLR = ((uint32_t)width << DMA2D_NLR_PL_Pos) | height;
    DMA2D->CR |= DMA2D_CR_START;
    return BspVideo_WaitDma2d();
}


static void Dma2dStartCopy(const Dma2dCopy *copy)
{
    DMA2D->IFCR = DMA2D_IFCR_CTCIF | DMA2D_IFCR_CTEIF | DMA2D_IFCR_CCEIF;
#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER
    if (copy->blend)
    {
        DMA2D->CR = 2U << DMA2D_CR_MODE_Pos;
        DMA2D->BGMAR = copy->source;
        DMA2D->BGOR = copy->source_pitch - copy->width;
        DMA2D->BGPFCCR = VIDEO_DMA2D_RGB565;
        Dma2dSetConstantForeground(copy->source, copy->source_pitch * VIDEO_RGB565_BYTES,
                                   copy->width, copy->color, (uint32_t)copy->opacity << DMA2D_FGPFCCR_ALPHA_Pos);
    }
    else
#endif
    {
        DMA2D->CR = VIDEO_DMA2D_M2M << DMA2D_CR_MODE_Pos;
        DMA2D->FGMAR = copy->source;
        DMA2D->FGOR = copy->source_pitch - copy->width;
        DMA2D->FGPFCCR = VIDEO_DMA2D_RGB565;
    }
    DMA2D->OPFCCR = VIDEO_DMA2D_RGB565;
    DMA2D->OMAR = copy->destination;
    DMA2D->OOR = copy->destination_pitch - copy->width;
    DMA2D->NLR = ((uint32_t)copy->width << DMA2D_NLR_PL_Pos) | copy->height;
#if LVGL_FRAME_PIPELINE
    s_copy_started_ms = HAL_GetTick();
#endif
    __DSB();
    DMA2D->CR |= DMA2D_CR_START;
}

bool BspVideo_CopyRgb565(uint32_t source, uint32_t destination, uint16_t source_pitch,
                         uint16_t destination_pitch, uint16_t width, uint16_t height, bool clean_source)
{
    if ((DMA2D->CR & DMA2D_CR_START) != 0U || width == 0U || height == 0U ||
        width > BSP_LCD_WIDTH || height > BSP_LCD_HEIGHT ||
        width > source_pitch || width > destination_pitch || ((source | destination) & 1U) != 0U)
    {
        return false;
    }
#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER
    const bool blend = clean_source && s_strip_blend.pixels == (const void *)(uintptr_t)source;
    if (blend && (width != s_strip_blend.width || height != s_strip_blend.height || source_pitch != width))
    {
        s_strip_blend.pixels = NULL;
        return false;
    }
#endif
    if (clean_source && (SCB->CCR & SCB_CCR_DC_Msk) != 0U)
    {
        /* 源条带按缓存行对齐，清理覆盖最后一行像素的完整范围。 */
        uint32_t length = ((uint32_t)(height - 1U) * source_pitch + width) * VIDEO_RGB565_BYTES;
#if LVGL_FRAME_PIPELINE
        /* Large stripes span more addresses than the data cache can hold. */
        if (length >= 16U * 1024U)
        {
            SCB_CleanDCache();
        }
        else
#endif
        {
            SCB_CleanDCache_by_Addr((void *)(uintptr_t)source, (int32_t)length);
        }
    }


    const Dma2dCopy copy = {
        .source = source, .destination = destination,
        .source_pitch = source_pitch, .destination_pitch = destination_pitch,
        .width = width, .height = height,
#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER
        .color = s_strip_blend.color, .opacity = s_strip_blend.opacity, .blend = blend,
#endif
    };
#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER
    if (blend)
    {
        s_strip_blend.pixels = NULL;
        ++g_lvgl_strip_blends;
    }
#endif
#if LVGL_FRAME_PIPELINE
    s_copy = copy;
    s_copy_state = COPY_ACTIVE;
#endif
    Dma2dStartCopy(&copy);
    return true;
}

bool BspVideo_WaitDma2d(void)
{
    const uint32_t start = HAL_GetTick();
    do
    {
        const int result = BspVideo_PollDma2d();
        if (result != 0)
        {
            return result > 0;
        }
    } while (
#if LVGL_FRAME_PIPELINE
        s_copy_state != COPY_IDLE ||
#endif
        HAL_GetTick() - start < VIDEO_DMA_TIMEOUT_MS);
    return false;
}

void BspVideo_SetCache(bool instruction, bool data)
{
    if (instruction)
    {
        SCB_EnableICache();
    }
    else if ((SCB->CCR & SCB_CCR_IC_Msk) != 0U)
    {
        SCB_DisableICache();
    }

    if (data)
    {
        SCB_EnableDCache();
    }
    else if ((SCB->CCR & SCB_CCR_DC_Msk) != 0U)
    {
        SCB_DisableDCache();
    }
}

uint32_t BspVideo_Cycles(void)
{
    return DWT->CYCCNT;
}

uint32_t BspVideo_CyclesPerUs(void)
{
    return SystemCoreClock / 1000000UL;
}

/* Convert JPEG 4:2:0 MCU blocks directly into the RGB565 back buffer. */
bool BspVideo_StartJpeg420(uint32_t source, uint32_t destination, uint16_t pitch,
                             uint16_t width, uint16_t height)
{
    if ((DMA2D->CR & DMA2D_CR_START) != 0U || width == 0U || height == 0U ||
        (width & 15U) || (height & 15U) || pitch < width)
        return false;

    DMA2D->IFCR = DMA2D_IFCR_CTCIF | DMA2D_IFCR_CTEIF | DMA2D_IFCR_CCEIF;
    DMA2D->CR = DMA2D_CR_MODE_0;
    DMA2D->FGMAR = source;
    DMA2D->FGOR = 0U;
#if LVGL_FRAME_PIPELINE
    s_copy_state = COPY_IDLE;
#endif
    DMA2D->FGPFCCR = 11U | DMA2D_FGPFCCR_CSS_1; /* YCbCr 4:2:0. */
    DMA2D->OPFCCR = VIDEO_DMA2D_RGB565;
    DMA2D->OMAR = destination;
    DMA2D->OOR = pitch - width;
    DMA2D->NLR = ((uint32_t)width << DMA2D_NLR_PL_Pos) | height;
    DMA2D->CR |= DMA2D_CR_START;
    return true;
}

#if LVGL_DMA2D_RASTER
#define DMA2D_MIN_RASTER_PIXELS 4096U
#define DMA2D_FG_FMT_ARGB8888 0U
#define DMA2D_ALPHA_MULTIPLY 2U

static bool s_raster_failed;
volatile uint32_t g_lvgl_raster_draws[3];

static bool Dma2dInternalRam(uint32_t address, uint32_t bytes)
{
    return (address >= 0x24000000UL && address < 0x24080000UL && bytes <= 0x24080000UL - address) ||
           (address >= 0x30000000UL && address < 0x30040000UL && bytes <= 0x30040000UL - address);
}

#if LVGL_FRAME_PIPELINE
#define DMA2D_CACHE_LINE_BYTES 32U

/* Only touch lines intersecting an output row. The software renderer may
   still have dirty pixels beside the DMA2D rectangle. */
static void Dma2dPrepareOutput(uint32_t address, uint32_t stride, uint32_t bytes,
                               uint32_t height, bool overwrite)
{
    if (bytes == stride)
    {
        bytes *= height;
        height = 1U;
    }

    __DSB();
    for (uint32_t row = 0; row < height; ++row, address += stride)
    {
        uint32_t first = address & ~(DMA2D_CACHE_LINE_BYTES - 1U);
        const uint32_t end = address + bytes;
        uint32_t limit = (end + DMA2D_CACHE_LINE_BYTES - 1U) & ~(DMA2D_CACHE_LINE_BYTES - 1U);
        if (!overwrite)
        {
            for (; first < limit; first += DMA2D_CACHE_LINE_BYTES)
            {
                SCB->DCCIMVAC = first;
            }
            continue;
        }

        /* Discard fully overwritten lines. Preserve unrelated edge pixels. */
        if (first != address)
        {
            SCB->DCCIMVAC = first;
            first += DMA2D_CACHE_LINE_BYTES;
        }
        if (limit != end && first < limit)
        {
            limit -= DMA2D_CACHE_LINE_BYTES;
            SCB->DCCIMVAC = limit;
        }
        for (; first < limit; first += DMA2D_CACHE_LINE_BYTES)
        {
            SCB->DCIMVAC = first;
        }
    }
    __DSB();
    __ISB();
}

static void Dma2dInvalidateOutput(uint32_t address, uint32_t stride, uint32_t bytes, uint32_t height)
{
    if (bytes == stride)
    {
        SCB_InvalidateDCache_by_Addr((void *)(uintptr_t)address, (int32_t)(bytes * height));
        return;
    }

    __DSB();
    for (uint32_t row = 0; row < height; ++row, address += stride)
    {
        const uint32_t end = address + bytes;
        for (uint32_t line = address & ~(DMA2D_CACHE_LINE_BYTES - 1U); line < end; line += DMA2D_CACHE_LINE_BYTES)
        {
            SCB->DCIMVAC = line;
        }
    }
    __DSB();
    __ISB();
}
#endif

bool BspVideo_TryRaster(const BspVideoRaster *draw)
{
    const uint32_t width = draw->width;
    const uint32_t height = draw->height;
    const uint32_t dst = (uint32_t)(uintptr_t)draw->destination;
    const uint32_t src = (uint32_t)(uintptr_t)draw->source;
    const uint32_t src_bpp = draw->source_bytes;
    const uint32_t dst_stride = draw->destination_stride;
    const uint32_t src_stride = draw->source_stride;
    const bool constant = src_bpp == 0U;
    const bool fill = constant && draw->opacity == UINT8_MAX;
    const bool image_copy = src_bpp == 2U && draw->opacity == UINT8_MAX;

#if LVGL_FRAME_PIPELINE
    /* Fill plain RGB565 rectangles without a DMA transfer or a cache sweep. */
    if (fill)
    {
        return false;
    }
#endif

    if (s_raster_failed || width < 32U || width * height < DMA2D_MIN_RASTER_PIXELS ||
        width > BSP_LCD_WIDTH || height > BSP_LCD_HEIGHT ||
        dst_stride < width * 2U || ((dst | dst_stride) & 1U) != 0U ||
        (DMA2D->CR & DMA2D_CR_START) != 0U ||
        (DMA2D->ISR & (DMA2D_ISR_TEIF | DMA2D_ISR_CEIF)) != 0U)
    {
        return false;
    }
    const uint32_t dst_bytes = (height - 1U) * dst_stride + width * 2U;
    if (!Dma2dInternalRam(dst, dst_bytes))
    {
        return false;
    }
    const uint32_t src_bytes = (height - 1U) * src_stride + width * src_bpp;
    if (!constant &&
        ((src_bpp != 2U && src_bpp != 4U) || src_stride < width * src_bpp ||
         ((src | src_stride) & (src_bpp - 1U)) != 0U ||
         (!Dma2dInternalRam(src, src_bytes) &&
          !(src >= 0x08000000UL && src < 0x08200000UL && src_bytes <= 0x08200000UL - src)) ||
         (src < dst + dst_bytes && dst < src + src_bytes)))
    {
        return false;
    }

    LVW_BEGIN(raster);
    const bool cache = (SCB->CCR & SCB_CCR_DC_Msk) != 0U;
    if (cache)
    {
#if LVGL_FRAME_PIPELINE
        /* Keep raster maintenance local to the DMA inputs and output. A
           whole-cache sweep here also writes unrelated drawing data to SDRAM. */
        if (!constant && Dma2dInternalRam(src, src_bytes))
        {
            SCB_CleanDCache_by_Addr((void *)(uintptr_t)src, (int32_t)src_bytes);
        }
        Dma2dPrepareOutput(dst, dst_stride, width * VIDEO_RGB565_BYTES, height,
                           LVGL_DMA2D_DISCARD_OVERWRITE && (fill || image_copy));
#else
        if (!constant && Dma2dInternalRam(src, src_bytes))
        {
            SCB_CleanDCache_by_Addr((void *)(uintptr_t)src, (int32_t)src_bytes);
        }
#if LVGL_DMA2D_DISCARD_OVERWRITE
        if ((fill || image_copy) && dst_stride == width * 2U && ((dst | dst_bytes) & 31U) == 0U)
        {
            /* The transfer overwrites every byte in these cache lines. */
            SCB_InvalidateDCache_by_Addr((void *)(uintptr_t)dst, (int32_t)dst_bytes);
        }
        else
#endif
        {
            SCB_CleanInvalidateDCache_by_Addr((void *)(uintptr_t)dst, (int32_t)dst_bytes);
        }
#endif
    }

#if LVGL_FRAME_PIPELINE
    /* A finished strip can be followed by synchronous raster work before the next flush. */
    s_copy_state = COPY_IDLE;
#endif
    const uint32_t dst_offset = dst_stride / 2U - width;
    DMA2D->IFCR = DMA2D_IFCR_CTCIF | DMA2D_IFCR_CTEIF | DMA2D_IFCR_CCEIF;
    DMA2D->OPFCCR = VIDEO_DMA2D_RGB565;
    DMA2D->OMAR = dst;
    DMA2D->OOR = dst_offset;
    DMA2D->NLR = (width << DMA2D_NLR_PL_Pos) | height;
    if (fill)
    {
        DMA2D->CR = VIDEO_DMA2D_R2M << DMA2D_CR_MODE_Pos;
        DMA2D->OCOLR = draw->color565;
    }
    else if (image_copy)
    {
        DMA2D->CR = VIDEO_DMA2D_M2M << DMA2D_CR_MODE_Pos;
        DMA2D->FGPFCCR = VIDEO_DMA2D_RGB565;
        DMA2D->FGMAR = src;
        DMA2D->FGOR = src_stride / 2U - width;
    }
    else
    {
        DMA2D->CR = 2U << DMA2D_CR_MODE_Pos;
        DMA2D->BGMAR = dst;
        DMA2D->BGOR = dst_offset;
        DMA2D->BGPFCCR = VIDEO_DMA2D_RGB565;

        const uint32_t alpha = (uint32_t)draw->opacity << DMA2D_FGPFCCR_ALPHA_Pos;
        if (constant)
        {
            /* A8 takes RGB from FGCOLR. A solid color uses constant alpha. */
            Dma2dSetConstantForeground(dst, dst_stride, width, draw->color565, alpha);
        }
        else
        {
            DMA2D->FGMAR = src;
            DMA2D->FGOR = src_stride / src_bpp - width;
            DMA2D->FGPFCCR = alpha | (src_bpp == 2U ?
                VIDEO_DMA2D_RGB565 | (DMA2D_ALPHA_REPLACE << DMA2D_FGPFCCR_AM_Pos) :
                DMA2D_FG_FMT_ARGB8888 | (DMA2D_ALPHA_MULTIPLY << DMA2D_FGPFCCR_AM_Pos));
        }
    }
    __DSB();
    DMA2D->CR |= DMA2D_CR_START;
    s_raster_failed = !BspVideo_WaitDma2d();
    if (cache)
    {
#if LVGL_FRAME_PIPELINE
        Dma2dInvalidateOutput(dst, dst_stride, width * VIDEO_RGB565_BYTES, height);
#else
        SCB_InvalidateDCache_by_Addr((void *)(uintptr_t)dst, (int32_t)dst_bytes);
#endif
    }
    if (!s_raster_failed)
    {
        ++g_lvgl_raster_draws[fill ? 0U : image_copy ? 1U : 2U];
    }
    LVW_END(raster, LVW_RASTER);
    return true;
}

bool BspVideo_RasterFailed(void)
{
    return s_raster_failed;
}
#endif

int BspVideo_PollDma2d(void)
{
    uint32_t flags = DMA2D->ISR;
    const bool failed = (flags & (DMA2D_ISR_TEIF | DMA2D_ISR_CEIF)) != 0U;
    const bool finished = (flags & DMA2D_ISR_TCIF) != 0U;
#if LVGL_FRAME_PIPELINE
    if (s_copy_state != COPY_IDLE)
    {
        if (!failed && finished)
        {
            s_copy_state = COPY_IDLE;
            return 1;
        }
        if (!failed && HAL_GetTick() - s_copy_started_ms < VIDEO_DMA_TIMEOUT_MS)
        {
            return 0;
        }

        /* A timed-out transfer can retain START even after ABORT. Reset the
           engine and overwrite the entire rectangle before its buffer can be reused. */
        Dma2dReset();
        if (s_copy_state == COPY_RETRYING || (DMA2D->CR & DMA2D_CR_START) != 0U)
        {
            s_copy_state = COPY_IDLE;
            return -1;
        }
        s_copy_state = COPY_RETRYING;
        ++g_lvgl_dma2d_copy_retries;
        Dma2dStartCopy(&s_copy);
        return 0;
    }
#endif
    return failed ? -1 : (finished ? 1 : 0);
}
