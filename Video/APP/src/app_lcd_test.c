#include "app_lcd_test.h"
#include <stddef.h>

#define TEST_WIDTH             800U
#define TEST_HEIGHT            480U
#define TEST_BORDER_PIXELS       4U
#define TEST_FRAME_ALIGNMENT    64U
#define TEST_HOLD_MS          2000U
#define TEST_COLOR_COUNT        8U

#define RGB_BLACK  0x000000UL
#define RGB_BLUE   0x0000FFUL
#define RGB_RED    0xFF0000UL
#define RGB_GREEN  0x00FF00UL
#define RGB_WHITE  0xFFFFFFUL

/** @brief 彩条调色板索引按屏幕从左到右排序。 */
typedef enum
{
    BAR_WHITE, BAR_YELLOW, BAR_CYAN, BAR_GREEN, BAR_MAGENTA, BAR_RED, BAR_BLUE, BAR_BLACK
} ColorBar;

volatile LcdTestReport g_lcd_test;

/* 索引色帧缓冲为 384000 字节，由链接器放入 512 KiB AXI SRAM。 */
_Alignas(TEST_FRAME_ALIGNMENT) static uint8_t s_color_bars[TEST_WIDTH * TEST_HEIGHT];
static LcdDevice *s_lcd;
static uint32_t s_last_pattern_ms;

static const uint32_t s_bar_palette[TEST_COLOR_COUNT] =
{
    [BAR_WHITE] = RGB_WHITE, [BAR_YELLOW] = 0xFFFF00UL, [BAR_CYAN] = 0x00FFFFUL,
    [BAR_GREEN] = RGB_GREEN, [BAR_MAGENTA] = 0xFF00FFUL, [BAR_RED] = RGB_RED,
    [BAR_BLUE] = RGB_BLUE, [BAR_BLACK] = RGB_BLACK
};

static const uint32_t s_pattern_colors[LCD_PATTERN_COUNT] =
{
    [LCD_PATTERN_BARS] = RGB_BLACK, [LCD_PATTERN_RED] = RGB_RED,
    [LCD_PATTERN_GREEN] = RGB_GREEN, [LCD_PATTERN_BLUE] = RGB_BLUE,
    [LCD_PATTERN_WHITE] = RGB_WHITE, [LCD_PATTERN_BLACK] = RGB_BLACK
};

/** @brief 在连续帧缓冲中生成八色彩条和用于检查裁切的白色边框。 */
static void DrawColorBars(void)
{
    const unsigned bar_width = TEST_WIDTH / TEST_COLOR_COUNT;
    for (unsigned y = 0U; y < TEST_HEIGHT; ++y)
    {
        uint8_t *line = &s_color_bars[y * TEST_WIDTH];
        bool horizontal_border = y < TEST_BORDER_PIXELS || y >= TEST_HEIGHT - TEST_BORDER_PIXELS;
        for (unsigned x = 0U; x < TEST_WIDTH; ++x)
        {
            bool vertical_border = x < TEST_BORDER_PIXELS || x >= TEST_WIDTH - TEST_BORDER_PIXELS;
            line[x] = horizontal_border || vertical_border ? BAR_WHITE : (uint8_t)(x / bar_width);
        }
    }
}

/** @brief 切换彩条调色板或把所有索引设成同一种纯色。
 *  @param pattern 目标测试图样。 @return 调色板提交结果。 */
static LcdResult SubmitPattern(LcdTestPattern pattern)
{
    if (pattern == LCD_PATTERN_BARS)
    {
        return DevLcd_SetPalette(s_lcd, s_bar_palette, TEST_COLOR_COUNT);
    }

    uint32_t palette[TEST_COLOR_COUNT];
    for (unsigned i = 0U; i < TEST_COLOR_COUNT; ++i)
    {
        palette[i] = s_pattern_colors[pattern];
    }
    return DevLcd_SetPalette(s_lcd, palette, TEST_COLOR_COUNT);
}

/** @brief 生成首帧、启动 LCD 并更新调试报告。 @param now_ms 当前系统毫秒数。
 *  @return 屏幕驱动启动成功时返回 true。
 * @param lcd 板级配置尺寸的显示设备。
 */

bool AppLcdTest_Start(LcdDevice *lcd, uint32_t now_ms)
{
    g_lcd_test = (LcdTestReport){.status = LCD_TEST_STARTUP};
    s_lcd = lcd;
    if (s_lcd == NULL || DevLcd_Width(s_lcd) != TEST_WIDTH || DevLcd_Height(s_lcd) != TEST_HEIGHT)
    {
        g_lcd_test.result = LCD_RESULT_ARGUMENT;
    }
    else
    {
        DrawColorBars();
        g_lcd_test.result = DevLcd_Init(s_lcd, s_color_bars, s_bar_palette, TEST_COLOR_COUNT);
    }
    if (g_lcd_test.result != LCD_RESULT_OK)
    {
        g_lcd_test.status = LCD_TEST_FAILED;
        return false;
    }

    s_last_pattern_ms = now_ms;
    g_lcd_test.pattern = LCD_PATTERN_BARS;
    g_lcd_test.patterns_shown = 1U;
    g_lcd_test.status = LCD_TEST_RUNNING;
    return true;
}

/** @brief 检测持续扫描并按间隔循环测试画面。 @param now_ms 当前系统毫秒数。
 *  @return 扫描及必要的画面切换均成功时返回 true。 */
bool AppLcdTest_Poll(uint32_t now_ms)
{
    if (g_lcd_test.status != LCD_TEST_RUNNING)
    {
        return false;
    }

    LcdResult result = DevLcd_ScanResult(s_lcd);
    if (result == LCD_RESULT_OK && now_ms - s_last_pattern_ms >= TEST_HOLD_MS)
    {
        LcdTestPattern next = (LcdTestPattern)((g_lcd_test.pattern + 1U) % LCD_PATTERN_COUNT);
        result = SubmitPattern(next);
        if (result == LCD_RESULT_OK)
        {
            s_last_pattern_ms = now_ms;
            g_lcd_test.pattern = next;
            ++g_lcd_test.patterns_shown;
        }
    }
    if (result != LCD_RESULT_OK)
    {
        g_lcd_test.result = result;
        g_lcd_test.status = LCD_TEST_FAILED;
    }
    return result == LCD_RESULT_OK;
}
