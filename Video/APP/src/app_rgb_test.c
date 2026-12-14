#include "app_rgb_test.h"

/* The assembled board lights blue on PA0 and green on PA2. */
#define RGB_STEP_MS 1000U
#define RGB_YELLOW_GREEN_PERMILLE 800U

typedef struct
{
    bool red;
    bool blue;
    uint16_t green;
} RgbTestColor;

static const RgbTestColor s_colors[] =
{
    { .red = true,  .blue = false, .green = 0U },
    { .red = true,  .blue = false, .green = RGB_YELLOW_GREEN_PERMILLE },
    { .red = false, .blue = true,  .green = 0U }
};

static unsigned s_color_index;
static uint32_t s_step_tick;

static RgbDevice *s_rgb;

/**
 * @brief 提交对应测试步骤的三色亮度。
 * @param index 测试序列中的颜色索引。
 * @return 硬件通道全部更新时为 true。
 */

static bool SetColor(unsigned index)
{
    const RgbTestColor *color = &s_colors[index];
    return DevRgb_Set(s_rgb, color->red, color->green, color->blue);
}

/**
 * @brief 启动原有的三色灯和绿色 PWM 测试。
 * @param rgb 板级装配的三色灯句柄。
 * @param now_ms 系统节拍，单位毫秒。
 * @return 灯光输出和 PWM 启动时为 true。
 */

bool AppRgbTest_Start(RgbDevice *rgb, uint32_t now_ms)
{
    s_color_index = 0U;
    s_step_tick = now_ms;
    s_rgb = rgb;
    return DevRgb_Init(s_rgb, RGB_MODE_GREEN_PWM) && SetColor(s_color_index);
}

bool AppRgbTest_Poll(uint32_t now_ms)
{
    uint32_t steps = (now_ms - s_step_tick) / RGB_STEP_MS;
    if (steps == 0U)
    {
        return true;
    }
    s_step_tick += steps * RGB_STEP_MS;
    s_color_index = (s_color_index + steps) % (sizeof(s_colors) / sizeof(s_colors[0]));
    return SetColor(s_color_index);
}
