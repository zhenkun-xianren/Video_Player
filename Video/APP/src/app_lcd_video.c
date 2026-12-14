#include "app_lcd_video.h"
#include "app_lcd_test.h"
#include "device_lcd.h"
#include <stddef.h>

#define BENCHMARK_FRAMES       300U
#define PATTERN_HOLD_MS       2000U
#define BORDER_PIXELS            4U
#define FPS_MILLI_PER_MS   1000000UL

#define RGB565_WHITE 0xFFFFU
#define RGB565_BLUE  0x001FU
#define RGB565_GREEN 0x07E0U
#define RGB565_RED   0xF800U
#define RGB565_BLACK 0x0000U

volatile LcdVideoReport g_lcd_video;

static LcdVideoDevice *s_video;
static uint32_t s_started_ms;
static uint32_t s_last_pattern_ms;
static LcdTestPattern s_pattern;
static bool s_second;
static bool s_timing_started;

static const uint16_t s_bar_colors[] = {
    RGB565_WHITE, 0xFFE0U, 0x07FFU, RGB565_GREEN,
    0xF81FU, RGB565_RED, RGB565_BLUE, RGB565_BLACK
};
static const uint16_t s_solid_colors[LCD_PATTERN_COUNT] = {
    [LCD_PATTERN_RED] = RGB565_RED, [LCD_PATTERN_GREEN] = RGB565_GREEN,
    [LCD_PATTERN_BLUE] = RGB565_BLUE, [LCD_PATTERN_WHITE] = RGB565_WHITE,
    [LCD_PATTERN_BLACK] = RGB565_BLACK
};

/** @brief 由 DMA2D 在目标缓冲生成彩条或整屏纯色。
 *  @param second true 选择第二帧缓冲。 @param pattern 图样编号。
 *  @param shift 彩条移动量，单位为条。 @param border 彩条是否带白边。
 *  @return 首个绘制错误或成功。 */
static LcdResult Draw(bool second, LcdTestPattern pattern, unsigned shift, bool border)
{
    uint16_t width = DevLcdVideo_Width(s_video);
    uint16_t height = DevLcdVideo_Height(s_video);
    if (pattern != LCD_PATTERN_BARS)
    {
        return DevLcdVideo_Fill(s_video, second, 0U, 0U, width, height, s_solid_colors[pattern]);
    }

    const unsigned count = sizeof(s_bar_colors) / sizeof(s_bar_colors[0]);
    const uint16_t strip = (uint16_t)(width / count);
    for (unsigned bar = 0U; bar < count; ++bar)
    {
        LcdResult result = DevLcdVideo_Fill(s_video, second, (uint16_t)(strip * bar), 0U,
                                        strip, height, s_bar_colors[(bar + shift) % count]);
        if (result != LCD_RESULT_OK)
        {
            return result;
        }
    }
    if (!border)
    {
        return LCD_RESULT_OK;
    }

    const uint16_t edges[4][4] = {
        {0U, 0U, width, BORDER_PIXELS},
        {0U, (uint16_t)(height - BORDER_PIXELS), width, BORDER_PIXELS},
        {0U, 0U, BORDER_PIXELS, height},
        {(uint16_t)(width - BORDER_PIXELS), 0U, BORDER_PIXELS, height}
    };
    for (unsigned i = 0U; i < 4U; ++i)
    {
        LcdResult result = DevLcdVideo_Fill(s_video, second, edges[i][0], edges[i][1],
                                        edges[i][2], edges[i][3], RGB565_WHITE);
        if (result != LCD_RESULT_OK)
        {
            return result;
        }
    }
    return LCD_RESULT_OK;
}

/** @brief 记录失败并让主程序进入错误处理。 @param result 错误编号。
 *  @return 始终返回 false。 */
static bool Fail(LcdResult result)
{
    if (g_lcd_video.stage == LCD_VIDEO_BENCHMARK)
    {
        g_lcd_video.benchmark_result = result;
    }
    g_lcd_video.result = result;
    g_lcd_video.stage = LCD_VIDEO_FAILED;
    return false;
}

/** @brief 完成满速换帧测试并进入测试图轮播。
 *  @param now_ms 当前系统毫秒数。 @return 实体屏启动成功时返回 true。 */
static bool StartPanel(uint32_t now_ms)
{
    g_lcd_video.benchmark_result = LCD_RESULT_OK;
    g_lcd_video.benchmark_elapsed_ms = now_ms - s_started_ms;
    if (g_lcd_video.benchmark_elapsed_ms != 0U)
    {
        g_lcd_video.benchmark_fps_milli = g_lcd_video.benchmark_frames * FPS_MILLI_PER_MS /
                                         g_lcd_video.benchmark_elapsed_ms;
    }

    g_lcd_video.stage = LCD_VIDEO_IDLE;
    bool back = !s_second;
    LcdResult result = Draw(back, LCD_PATTERN_BARS, 0U, true);
    if (result == LCD_RESULT_OK)
    {
        result = DevLcdVideo_Present(s_video, back);
    }
    if (result != LCD_RESULT_OK)
    {
        return Fail(result);
    }
    s_second = back;
    s_pattern = LCD_PATTERN_BARS;
    s_last_pattern_ms = now_ms;
    g_lcd_video.panel_patterns_shown = 1U;
    g_lcd_video.stage = LCD_VIDEO_PANEL;
    return true;
}

/** @brief 生成第一帧并启动面板输出。 @return 启动结果。
 * @param lcd 板级配置尺寸的显示设备。
 */

bool AppLcdVideo_Start(LcdVideoDevice *lcd)
{
    g_lcd_video.stage = LCD_VIDEO_IDLE;
    s_second = false;
    s_video = lcd;
    if (s_video == NULL || DevLcdVideo_Width(s_video) != 800U || DevLcdVideo_Height(s_video) != 480U)
    {
        return Fail(LCD_RESULT_ARGUMENT);
    }

    LcdResult result = DevLcdVideo_Init(s_video);
    if (result == LCD_RESULT_OK)
    {
        result = Draw(false, LCD_PATTERN_BARS, 0U, false);
    }
    if (result == LCD_RESULT_OK)
    {
        result = DevLcdVideo_Scan(s_video, false);
    }
    if (result != LCD_RESULT_OK)
    {
        return Fail(result);
    }
    s_timing_started = false;
    g_lcd_video.stage = LCD_VIDEO_BENCHMARK;
    return true;
}

/** @brief 每帧由 DMA2D 重绘后缓冲，并在消隐期提交。
 *  @param now_ms 系统毫秒数。 @return 测试持续运行时返回 true。 */
bool AppLcdVideo_Poll(uint32_t now_ms)
{
    if (g_lcd_video.stage == LCD_VIDEO_BENCHMARK)
    {
        if (!s_timing_started)
        {
            s_started_ms = now_ms;
            s_timing_started = true;
        }
        if (g_lcd_video.benchmark_frames == BENCHMARK_FRAMES)
        {
            return StartPanel(now_ms);
        }

        bool back = !s_second;
        LcdResult result = Draw(back, LCD_PATTERN_BARS, g_lcd_video.benchmark_frames + 1U, false);
        if (result != LCD_RESULT_OK)
        {
            return Fail(result);
        }
        result = DevLcdVideo_Present(s_video, back);
        if (result != LCD_RESULT_OK)
        {
            return Fail(result);
        }
        s_second = back;
        ++g_lcd_video.benchmark_frames;
        return true;
    }

    LcdResult result = DevLcdVideo_ScanResult(s_video);
    if (result == LCD_RESULT_OK && now_ms - s_last_pattern_ms >= PATTERN_HOLD_MS)
    {
        LcdTestPattern next = (LcdTestPattern)((s_pattern + 1U) % LCD_PATTERN_COUNT);
        bool back = !s_second;
        result = Draw(back, next, 0U, true);
        if (result == LCD_RESULT_OK)
        {
            result = DevLcdVideo_Present(s_video, back);
        }
        if (result == LCD_RESULT_OK)
        {
            s_second = back;
            s_pattern = next;
            s_last_pattern_ms = now_ms;
            ++g_lcd_video.panel_patterns_shown;
        }
    }
    return result == LCD_RESULT_OK ? true : Fail(result);
}
