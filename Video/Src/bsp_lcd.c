#include "bsp_lcd.h"
#include "bsp_gpio.h"
#include "bsp_sdram.h"
#include "stm32h7xx_hal.h"
#include <stddef.h>

/* ATK-4384（ATK-MD0430R-800480）有效区域及消隐时序。 */
#define LCD_HSYNC_PIXELS     48UL
#define LCD_HBACK_PIXELS     88UL
#define LCD_HFRONT_PIXELS    40UL
#define LCD_VSYNC_LINES       3UL
#define LCD_VBACK_LINES      32UL
#define LCD_VFRONT_LINES     13UL
#define LCD_ACTIVE_X         (LCD_HSYNC_PIXELS + LCD_HBACK_PIXELS)
#define LCD_ACTIVE_Y         (LCD_VSYNC_LINES + LCD_VBACK_LINES)
#define LCD_ACTIVE_END_X     (LCD_ACTIVE_X + BSP_LCD_WIDTH - 1UL)
#define LCD_ACTIVE_END_Y     (LCD_ACTIVE_Y + BSP_LCD_HEIGHT - 1UL)
#define LCD_TOTAL_WIDTH      (LCD_ACTIVE_X + BSP_LCD_WIDTH + LCD_HFRONT_PIXELS)
#define LCD_TOTAL_HEIGHT     (LCD_ACTIVE_Y + BSP_LCD_HEIGHT + LCD_VFRONT_LINES)

/* HSI 64 MHz ÷ 20 × 75 ÷ 8 = 30 MHz。PLL3 独立供 LTDC。 */
#define LCD_PLL_M                  20UL
#define LCD_PLL_N                  75UL
#define LCD_PLL_R                   8UL
/* RGB565 uses the board-tested 944 x 523 total timing at 90 Hz. */
#define VIDEO_HFRONT_PIXELS          8UL
#define VIDEO_VFRONT_LINES           8UL
#define VIDEO_TOTAL_WIDTH    (LCD_ACTIVE_X + BSP_LCD_WIDTH + VIDEO_HFRONT_PIXELS)
#define VIDEO_TOTAL_HEIGHT   (LCD_ACTIVE_Y + BSP_LCD_HEIGHT + VIDEO_VFRONT_LINES)
#define VIDEO_PLL_M                  6UL
#if defined(VIDEO_BOOT_APPLICATION) && LVGL_FRAME_PIPELINE
/* 24 MHz / 6 × 74 / 8 = 37 MHz，944 × 523 总时序约为 75 Hz。 */
#define VIDEO_PLL_N                 74UL
#define VIDEO_PLL_FRAC               0UL
#else
/* 24 MHz / 6 × (88 + 7112 / 8192) / 8 = 44.434082 MHz。 */
#define VIDEO_PLL_N                 88UL
#define VIDEO_PLL_FRAC            7112UL
#endif
#define LCD_PLL_TIMEOUT_MS         20U
#define LCD_FRAME_TIMEOUT_MS      100U
#define LCD_RESET_HOLD_MS          20U
#define LCD_RESET_RELEASE_MS       50U

#define LCD_AF_NORMAL              14U
#define LCD_AF_SECONDARY            9U
#define LCD_RESET_PORT             BSP_GPIO_PORT_H
#define LCD_RESET_PIN              13U
#define LCD_BACKLIGHT_PORT         BSP_GPIO_PORT_I
#define LCD_BACKLIGHT_PIN           6U
#define LCD_VSYNC_PORT             BSP_GPIO_PORT_I
#define LCD_VSYNC_PIN               9U

#define LCD_FB_RAM_BASE       0x24000000UL
#define LCD_FB_RAM_SIZE       (512UL * 1024UL)
#define LCD_FB_ALIGNMENT           64UL
#define LCD_FB_BYTES            (BSP_LCD_WIDTH * BSP_LCD_HEIGHT)
#define LCD_CLUT_CAPACITY         256U
#define LCD_RGB_MASK         0x00FFFFFFUL
#define LCD_PIXEL_FORMAT_L8         5UL
#define LCD_PIXEL_FORMAT_RGB565     2UL
#define LCD_PIXEL_FORMAT_ARGB4444   4UL
#define LCD_RGB565_PIXEL_BYTES      2UL
#define LCD_FRAME_LENGTH_BIAS       7UL /* RM0433：CFBLL = 每行字节数 + 7。 */
#define LCD_ALPHA_OPAQUE          255UL
#define LCD_BLEND_CONSTANT          4UL
#define LCD_BLEND_ONE_MINUS_ALPHA   5UL
#define LCD_BLEND_PIXEL_ALPHA      6UL
#define LCD_BLEND_ONE_MINUS_PIXEL  7UL

/* HSYNC、VSYNC 低有效，DEPOL 清零使屏端 DE 高有效，RGB 在 PCLK 下降沿更新。 */
#define LCD_SIGNAL_POLARITY LTDC_GCR_PCPOL

/** @brief J2 上的一路 LTDC 复用引脚。 */
typedef struct
{
    BspGpioPortId port; /**< MCU GPIO 端口。 */
    uint8_t pin;       /**< 端口内脚号。 */
    uint8_t af;        /**< 由 STM32H743 引脚复用表指定的 AF。 */
} LcdPin;

static const LcdPin s_ltdc_pins[] =
{
    {BSP_GPIO_PORT_H,  9U, LCD_AF_NORMAL},    /* R3 */
    {BSP_GPIO_PORT_H, 10U, LCD_AF_NORMAL},    /* R4 */
    {BSP_GPIO_PORT_H, 11U, LCD_AF_NORMAL},    /* R5 */
    {BSP_GPIO_PORT_B,  1U, LCD_AF_SECONDARY}, /* R6 */
    {BSP_GPIO_PORT_G,  6U, LCD_AF_NORMAL},    /* R7 */
    {BSP_GPIO_PORT_A,  6U, LCD_AF_NORMAL},    /* G2 */
    {BSP_GPIO_PORT_H, 14U, LCD_AF_NORMAL},    /* G3 */
    {BSP_GPIO_PORT_H, 15U, LCD_AF_NORMAL},    /* G4 */
    {BSP_GPIO_PORT_I,  0U, LCD_AF_NORMAL},    /* G5 */
    {BSP_GPIO_PORT_I,  1U, LCD_AF_NORMAL},    /* G6 */
    {BSP_GPIO_PORT_I,  2U, LCD_AF_NORMAL},    /* G7 */
    {BSP_GPIO_PORT_G, 11U, LCD_AF_NORMAL},    /* B3 */
    {BSP_GPIO_PORT_G, 12U, LCD_AF_SECONDARY}, /* B4 */
    {BSP_GPIO_PORT_I,  5U, LCD_AF_NORMAL},    /* B5 */
    {BSP_GPIO_PORT_B,  8U, LCD_AF_NORMAL},    /* B6 */
    {BSP_GPIO_PORT_B,  9U, LCD_AF_NORMAL},    /* B7 */
    {BSP_GPIO_PORT_I, 10U, LCD_AF_NORMAL},    /* HSYNC */
    {BSP_GPIO_PORT_F, 10U, LCD_AF_NORMAL},    /* DE */
    {BSP_GPIO_PORT_G,  7U, LCD_AF_NORMAL}     /* PCLK */
};

/** @brief 启用 PLL3R 像素时钟，保留现有 SYSCLK 和 FMC 时钟。
 *  @return 保存 HSI 时钟前提且 PLL3 锁定时返回 true。 */
static bool StartPixelClock(void)
{
    uint32_t select = RCC->PLLCKSELR;
    if ((RCC->CR & (RCC_CR_HSIRDY | RCC_CR_HSIDIV | RCC_CR_PLL3ON | RCC_CR_PLL3RDY)) != RCC_CR_HSIRDY ||
        ((RCC->CR & (RCC_CR_PLL1ON | RCC_CR_PLL2ON)) != 0U &&
         (select & RCC_PLLCKSELR_PLLSRC) != RCC_PLLCKSELR_PLLSRC_HSI))
    {
        return false;
    }

    RCC->PLLCKSELR = (select & ~(RCC_PLLCKSELR_PLLSRC | RCC_PLLCKSELR_DIVM3)) |
                    RCC_PLLCKSELR_PLLSRC_HSI | (LCD_PLL_M << RCC_PLLCKSELR_DIVM3_Pos);
    RCC->PLLCFGR = (RCC->PLLCFGR & ~(RCC_PLLCFGR_PLL3RGE | RCC_PLLCFGR_PLL3FRACEN |
                                     RCC_PLLCFGR_DIVP3EN | RCC_PLLCFGR_DIVQ3EN)) |
                    RCC_PLLCFGR_PLL3VCOSEL | RCC_PLLCFGR_PLL3RGE_1 | RCC_PLLCFGR_DIVR3EN;
    RCC->PLL3DIVR = (RCC->PLL3DIVR & ~(RCC_PLL3DIVR_N3 | RCC_PLL3DIVR_R3)) |
                   ((LCD_PLL_N - 1UL) << RCC_PLL3DIVR_N3_Pos) |
                   ((LCD_PLL_R - 1UL) << RCC_PLL3DIVR_R3_Pos);
    RCC->CR |= RCC_CR_PLL3ON;

    uint32_t start = HAL_GetTick();
    while ((RCC->CR & RCC_CR_PLL3RDY) == 0U)
    {
        if (HAL_GetTick() - start >= LCD_PLL_TIMEOUT_MS)
        {
            RCC->CR &= ~RCC_CR_PLL3ON;
            return false;
        }
    }
    return true;
}

/** @brief 在背光关闭和面板复位状态下配置 LTDC 引脚。 @return 引脚配置结果。 */
static bool ConfigurePins(void)
{
    /* ATK-4384 使用 DE 模式。实板 DE 与 VSYNC 导通，将 PI9 设为高阻以免两个输出对驱。 */
    if (!BspGpio_InitPin(LCD_VSYNC_PORT, LCD_VSYNC_PIN, BSP_GPIO_MODE_FLOATING_INPUT,
                         BSP_GPIO_INITIAL_KEEP) ||
        !BspGpio_InitPin(LCD_BACKLIGHT_PORT, LCD_BACKLIGHT_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                         BSP_GPIO_INITIAL_LOW) ||
        !BspGpio_InitPin(LCD_RESET_PORT, LCD_RESET_PIN, BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
                         BSP_GPIO_INITIAL_LOW))
    {
        return false;
    }

    for (unsigned i = 0U; i < sizeof(s_ltdc_pins) / sizeof(s_ltdc_pins[0]); ++i)
    {
        const LcdPin *pin = &s_ltdc_pins[i];
        if (!BspGpio_InitAlternatePin(pin->port, pin->pin, pin->af))
        {
            return false;
        }
    }
    return true;
}

/** @brief 在图层关闭或垂直消隐期间写入硬件调色板。
 *  @param palette RGB888 调色板。 @param palette_count 调色板条数。 */
static void WritePalette(const uint32_t *palette, uint16_t palette_count)
{
    for (unsigned i = 0U; i < palette_count; ++i)
    {
        LTDC_Layer1->CLUTWR = (i << LTDC_LxCLUTWR_CLUTADD_Pos) | (palette[i] & LCD_RGB_MASK);
    }
}

/** @brief 设置同步时序、全屏图层及可选调色板。
 *  @param address 帧缓冲地址。 @param rgb565 true 使用 RGB565，false 使用 8 位索引。
 *  @param palette RGB888 调色板。 @param palette_count 调色板有效条数。 */
static void ConfigureScan(uint32_t address, bool rgb565, const uint32_t *palette,
                          uint16_t palette_count, uint16_t width)
{
    uint32_t pitch = width * (rgb565 ? LCD_RGB565_PIXEL_BYTES : 1UL);
    uint32_t window_x = LCD_ACTIVE_X + (BSP_LCD_WIDTH - width) / 2U;
    RCC->APB3ENR |= RCC_APB3ENR_LTDCEN;
    (void)RCC->APB3ENR;
    RCC->APB3RSTR |= RCC_APB3RSTR_LTDCRST;
    (void)RCC->APB3RSTR;
    RCC->APB3RSTR &= ~RCC_APB3RSTR_LTDCRST;

    LTDC->GCR = LCD_SIGNAL_POLARITY;
    LTDC->SSCR = ((LCD_HSYNC_PIXELS - 1UL) << LTDC_SSCR_HSW_Pos) | (LCD_VSYNC_LINES - 1UL);
    LTDC->BPCR = ((LCD_ACTIVE_X - 1UL) << LTDC_BPCR_AHBP_Pos) | (LCD_ACTIVE_Y - 1UL);
    LTDC->AWCR = (LCD_ACTIVE_END_X << LTDC_AWCR_AAW_Pos) | LCD_ACTIVE_END_Y;
    uint32_t total_width = rgb565 ? VIDEO_TOTAL_WIDTH : LCD_TOTAL_WIDTH;
    uint32_t total_height = rgb565 ? VIDEO_TOTAL_HEIGHT : LCD_TOTAL_HEIGHT;
    LTDC->TWCR = ((total_width - 1UL) << LTDC_TWCR_TOTALW_Pos) | (total_height - 1UL);
    LTDC->LIPCR = LCD_ACTIVE_END_Y + 1UL;

    LTDC->BCCR = 0U;
    LTDC_Layer1->WHPCR = ((window_x + width - 1U) << LTDC_LxWHPCR_WHSPPOS_Pos) | window_x;
    LTDC_Layer1->WVPCR = (LCD_ACTIVE_END_Y << LTDC_LxWVPCR_WVSPPOS_Pos) | LCD_ACTIVE_Y;
    LTDC_Layer1->PFCR = rgb565 ? LCD_PIXEL_FORMAT_RGB565 : LCD_PIXEL_FORMAT_L8;
    LTDC_Layer1->CACR = LCD_ALPHA_OPAQUE;
    LTDC_Layer1->BFCR = (LCD_BLEND_CONSTANT << LTDC_LxBFCR_BF1_Pos) | LCD_BLEND_ONE_MINUS_ALPHA;
    LTDC_Layer1->CFBAR = address;
    LTDC_Layer1->CFBLR = (pitch << LTDC_LxCFBLR_CFBP_Pos) | (pitch + LCD_FRAME_LENGTH_BIAS);
    LTDC_Layer1->CFBLNR = BSP_LCD_HEIGHT;
    WritePalette(palette, palette_count);

    LTDC_Layer1->CR = LTDC_LxCR_LEN | (rgb565 ? 0UL : LTDC_LxCR_CLUTEN);
    /* 轮询 LTDC 本地事件标志，NVIC 中的 LTDC 中断保持关闭。 */
    LTDC->IER = LTDC_IER_LIE | LTDC_IER_FUIE | LTDC_IER_TERRIE | LTDC_IER_RRIE;
    LTDC->ICR = LTDC_ICR_CLIF | LTDC_ICR_CFUIF | LTDC_ICR_CTERRIF | LTDC_ICR_CRRIF;
    LTDC->SRCR = LTDC_SRCR_IMR;
}

/** @brief 等待扫描事件。 @param event LTDC_ISR 中的目标标志。
 *  @return 事件到达时返回扫描状态，超时返回 BSP_LCD_TIMEOUT。 */
static BspLcdResult WaitEvent(uint32_t event)
{
    uint32_t start = HAL_GetTick();
    while ((LTDC->ISR & event) == 0U)
    {
        if (HAL_GetTick() - start >= LCD_FRAME_TIMEOUT_MS)
        {
            return BSP_LCD_TIMEOUT;
        }
    }
    return BspLcd_ScanResult();
}

/** @brief 释放面板复位，启动扫描，首帧完成后使能背光。 @return 首帧扫描状态。 */
static BspLcdResult EnableScan(void)
{
    HAL_Delay(LCD_RESET_HOLD_MS);
    if (!BspGpio_WritePin(LCD_RESET_PORT, LCD_RESET_PIN, true))
    {
        return BSP_LCD_GPIO;
    }
    HAL_Delay(LCD_RESET_RELEASE_MS);

    __DSB();
    LTDC->GCR |= LTDC_GCR_LTDCEN;
    BspLcdResult result = WaitEvent(LTDC_ISR_LIF);
    if (result == BSP_LCD_OK && !BspGpio_WritePin(LCD_BACKLIGHT_PORT, LCD_BACKLIGHT_PIN, true))
    {
        return BSP_LCD_GPIO;
    }
    return result;
}

/** @brief 启动 RGB 显示并在首帧扫完后打开背光。
 *  @param pixels 64 字节对齐的 AXI SRAM 帧缓冲。 @param palette RGB888 调色板。
 *  @param palette_count 调色板有效条数。 @return 初始化结果。 */
BspLcdResult BspLcd_Init(const uint8_t *pixels, const uint32_t *palette, uint16_t palette_count)
{
    uintptr_t address = (uintptr_t)pixels;
    if (address < LCD_FB_RAM_BASE || address > LCD_FB_RAM_BASE + LCD_FB_RAM_SIZE - LCD_FB_BYTES ||
        (address % LCD_FB_ALIGNMENT) != 0U || palette == NULL ||
        palette_count == 0U || palette_count > LCD_CLUT_CAPACITY)
    {
        return BSP_LCD_ARGUMENT;
    }
    if (!ConfigurePins())
    {
        return BSP_LCD_GPIO;
    }
    if (!StartPixelClock())
    {
        return BSP_LCD_CLOCK;
    }

    ConfigureScan((uint32_t)address, false, palette, palette_count, BSP_LCD_WIDTH);
    return EnableScan();
}

/** @brief 检查帧缓冲是否完整落在 SDRAM 地址范围内。
 *  @param address 帧首地址。 @return 地址和对齐检查结果。 */
static bool IsRgb565Address(uint32_t address)
{
    return address >= BSP_SDRAM_BASE_ADDRESS &&
           address <= BSP_SDRAM_BASE_ADDRESS + BSP_SDRAM_SIZE_BYTES -
                      LCD_FB_BYTES * LCD_RGB565_PIXEL_BYTES &&
           (address % LCD_FB_ALIGNMENT) == 0U;
}

/** @brief 从 24 MHz HSE 生成应用配置对应的 RGB565 像素时钟。
 *  @return PLL3 就绪时返回 true。 */
static bool StartVideoPixelClock(void)
{
    if ((RCC->PLLCKSELR & RCC_PLLCKSELR_PLLSRC) != RCC_PLLCKSELR_PLLSRC_HSE ||
        (RCC->CR & (RCC_CR_PLL3ON | RCC_CR_PLL3RDY)) != 0U)
    {
        return false;
    }

    RCC->PLLCKSELR = (RCC->PLLCKSELR & ~RCC_PLLCKSELR_DIVM3) |
                    (VIDEO_PLL_M << RCC_PLLCKSELR_DIVM3_Pos);
    RCC->PLLCFGR = (RCC->PLLCFGR & ~(RCC_PLLCFGR_PLL3RGE | RCC_PLLCFGR_PLL3VCOSEL |
                                     RCC_PLLCFGR_PLL3FRACEN | RCC_PLLCFGR_DIVP3EN |
                                     RCC_PLLCFGR_DIVQ3EN)) |
                    RCC_PLLCFGR_PLL3RGE_2 | RCC_PLLCFGR_DIVR3EN;
    RCC->PLL3DIVR = (RCC->PLL3DIVR & ~(RCC_PLL3DIVR_N3 | RCC_PLL3DIVR_R3)) |
                   ((VIDEO_PLL_N - 1UL) << RCC_PLL3DIVR_N3_Pos) |
                   ((LCD_PLL_R - 1UL) << RCC_PLL3DIVR_R3_Pos);
    RCC->PLL3FRACR = VIDEO_PLL_FRAC << RCC_PLL3FRACR_FRACN3_Pos;
    if (VIDEO_PLL_FRAC != 0U)
        RCC->PLLCFGR |= RCC_PLLCFGR_PLL3FRACEN;
    RCC->CR |= RCC_CR_PLL3ON;

    uint32_t start = HAL_GetTick();
    while ((RCC->CR & RCC_CR_PLL3RDY) == 0U)
    {
        if (HAL_GetTick() - start >= LCD_PLL_TIMEOUT_MS)
        {
            RCC->CR &= ~RCC_CR_PLL3ON;
            return false;
        }
    }
    return true;
}

BspLcdResult BspLcd_StartRgb565Window(uint32_t address, uint16_t width)
{
    if (!IsRgb565Address(address) || width == 0U || width > BSP_LCD_WIDTH || width % 32U != 0U)
    {
        return BSP_LCD_ARGUMENT;
    }
    if (!ConfigurePins())
    {
        return BSP_LCD_GPIO;
    }
    if (!StartVideoPixelClock())
    {
        return BSP_LCD_CLOCK;
    }
    ConfigureScan(address, true, NULL, 0U, width);
    return EnableScan();
}

BspLcdResult BspLcd_StartRgb565(uint32_t address)
{
    return BspLcd_StartRgb565Window(address, BSP_LCD_WIDTH);
}

/** @copydoc BspLcd_Overlay */
BspLcdResult BspLcd_Overlay(uint16_t x, uint16_t y, uint16_t width, uint16_t height,
                            const uint16_t *pixels, uint16_t stride)
{
    if ((LTDC->GCR & LTDC_GCR_LTDCEN) == 0U)
        return BSP_LCD_ARGUMENT;
    if (pixels == NULL)
    {
        LTDC_Layer2->CR = 0U;
        LTDC->SRCR = LTDC_SRCR_VBR;
        return BSP_LCD_OK;
    }

    const uintptr_t address = (uintptr_t)pixels;
    const uint32_t line_bytes = (uint32_t)width * sizeof(uint16_t);
    const uint32_t pitch = (uint32_t)stride * sizeof(uint16_t);
    const uint32_t bytes = pitch * height;
    if (width == 0U || height == 0U || x + width > BSP_LCD_WIDTH || y + height > BSP_LCD_HEIGHT ||
        stride < width || pitch > (LTDC_LxCFBLR_CFBP_Msk >> LTDC_LxCFBLR_CFBP_Pos) ||
        address % 128U != 0U || pitch % 128U != 0U || bytes > BSP_SDRAM_OVERLAY_BYTES ||
        address < BSP_SDRAM_OVERLAY_ADDRESS ||
        address > BSP_SDRAM_OVERLAY_ADDRESS + BSP_SDRAM_OVERLAY_BYTES - bytes)
        return BSP_LCD_ARGUMENT;

    const uint32_t left = LCD_ACTIVE_X + x;
    const uint32_t top = LCD_ACTIVE_Y + y;
    LTDC_Layer2->WHPCR = ((left + width - 1U) << LTDC_LxWHPCR_WHSPPOS_Pos) | left;
    LTDC_Layer2->WVPCR = ((top + height - 1U) << LTDC_LxWVPCR_WVSPPOS_Pos) | top;
    LTDC_Layer2->PFCR = LCD_PIXEL_FORMAT_ARGB4444;
    LTDC_Layer2->CACR = LCD_ALPHA_OPAQUE;
    /* 透明像素和窗口外的默认色均透出视频。 */
    LTDC_Layer2->DCCR = 0U;
    LTDC_Layer2->BFCR = (LCD_BLEND_PIXEL_ALPHA << LTDC_LxBFCR_BF1_Pos) | LCD_BLEND_ONE_MINUS_PIXEL;
    LTDC_Layer2->CFBAR = (uint32_t)address;
    LTDC_Layer2->CFBLR = (pitch << LTDC_LxCFBLR_CFBP_Pos) | (line_bytes + LCD_FRAME_LENGTH_BIAS);
    LTDC_Layer2->CFBLNR = height;
    LTDC_Layer2->CR = LTDC_LxCR_LEN;
    __DSB();
    LTDC->SRCR = LTDC_SRCR_VBR;
    return BSP_LCD_OK;
}

#if LVGL_FRAME_PIPELINE
static bool s_timed_reload;
static volatile bool s_reload_latched;
static volatile uint32_t s_reload_cycle;
#if defined(VIDEO_BOOT_APPLICATION)
__attribute__((section(".bss.ltdc_status"))) static volatile uint32_t s_ltdc_fifo_underruns;
__attribute__((section(".bss.ltdc_status")))
#endif
static volatile uint32_t s_ltdc_irq_errors;

void BspLcd_EnableReloadTiming(void)
{
    LTDC->IER = 0U;
    LTDC->ICR = LTDC_ICR_CLIF | LTDC_ICR_CRRIF;
    s_timed_reload = true;
    HAL_NVIC_SetPriority(LTDC_IRQn, 5U, 0U);
    HAL_NVIC_ClearPendingIRQ(LTDC_IRQn);
    HAL_NVIC_EnableIRQ(LTDC_IRQn);
    LTDC->IER = LTDC_IER_RRIE | LTDC_IER_FUIE | LTDC_IER_TERRIE;
}

void LTDC_IRQHandler(void)
{
    const uint32_t flags = LTDC->ISR;
    if ((flags & LTDC_ISR_RRIF) != 0U)
    {
        s_reload_cycle = DWT->CYCCNT;
        s_reload_latched = true;
    }
#if defined(VIDEO_BOOT_APPLICATION)
    if ((flags & LTDC_ISR_FUIF) != 0U)
        ++s_ltdc_fifo_underruns;
#endif
    s_ltdc_irq_errors |= flags & (LTDC_ISR_FUIF | LTDC_ISR_TERRIF);
    /* ISR and ICR define their four LTDC event bits at the same positions. */
    LTDC->ICR = flags & (LTDC_ISR_LIF | LTDC_ISR_RRIF | LTDC_ISR_FUIF | LTDC_ISR_TERRIF);
    __DSB();
}

uint32_t BspLcd_ReloadCycle(void)
{
    return s_reload_cycle;
}
#endif

BspLcdResult BspLcd_QueueRgb565(uint32_t address)
{
    if (!IsRgb565Address(address))
    {
        return BSP_LCD_ARGUMENT;
    }
    /* 先写主层地址，保证重叠的叠加层重载也会提交该帧。 */
    LTDC_Layer1->CFBAR = address;
    __DSB();
#if LVGL_FRAME_PIPELINE
    s_reload_latched = false;
#endif
    LTDC->ICR = LTDC_ICR_CRRIF;
    LTDC->SRCR = LTDC_SRCR_VBR;
    return BSP_LCD_OK;
}

bool BspLcd_Reloaded(void)
{
#if LVGL_FRAME_PIPELINE
    if (s_timed_reload)
    {
        return s_reload_latched;
    }
#endif
    return (LTDC->ISR & LTDC_ISR_RRIF) != 0U;
}

BspLcdResult BspLcd_PresentRgb565(uint32_t address)
{
    BspLcdResult result = BspLcd_QueueRgb565(address);
    return result == BSP_LCD_OK ? WaitEvent(LTDC_ISR_RRIF) : result;
}

/** @brief 保持图层开启，在下一次垂直消隐时更新调色板。
 *  @param palette RGB888 调色板。 @param palette_count 调色板有效条数。 @return 切换结果。 */
BspLcdResult BspLcd_SetPalette(const uint32_t *palette, uint16_t palette_count)
{
    if (palette == NULL || palette_count == 0U || palette_count > LCD_CLUT_CAPACITY)
    {
        return BSP_LCD_ARGUMENT;
    }

    /* 先清除上一帧的行标志，再等到本帧有效画面后的第一行。 */
    LTDC->ICR = LTDC_ICR_CLIF;
    BspLcdResult result = WaitEvent(LTDC_ISR_LIF);
    if (result == BSP_LCD_OK)
    {
        WritePalette(palette, palette_count);
    }
    return result;
}

/** @brief 读取 LTDC 的 FIFO 和总线错误标志。 @return 扫描健康状态。 */
BspLcdResult BspLcd_ScanResult(void)
{
    uint32_t status = LTDC->ISR;
#if LVGL_FRAME_PIPELINE
    status |= s_ltdc_irq_errors;
#endif
    if ((status & LTDC_ISR_TERRIF) != 0U)
    {
        return BSP_LCD_TRANSFER;
    }
    return (status & LTDC_ISR_FUIF) != 0U ? BSP_LCD_UNDERRUN : BSP_LCD_OK;
}
