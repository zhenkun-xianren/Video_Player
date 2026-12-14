
#include "boot_menu.h"

#define CUBE_COLORS 216U

/** @brief 找到六级颜色立方体内最接近的一级。@param value 8 位通道。@return 级别 0 至 5。 */
static uint8_t Level(uint8_t value)
{
    if (value < 52U)
        return value < 16U ? 0U : 1U;
    if (value < 160U)
        return value < 100U ? 2U : 3U;
    return value < 224U ? 4U : 5U;
}

/** @copydoc BootColor_Index */
uint8_t BootColor_Index(uint16_t pixel)
{
    uint8_t r = (uint8_t)((pixel >> 8) & 0xf8U);
    uint8_t g = (uint8_t)((pixel >> 3) & 0xfcU);
    uint8_t b = (uint8_t)((pixel << 3) & 0xf8U);
    r |= r >> 5;
    g |= g >> 6;
    b |= b >> 5;
    /* 灰阶单独留出 40 个表项，保留深色背景和文字边缘。 */
    uint8_t high = r > g ? r : g;
    uint8_t low = r < g ? r : g;
    if (b > high)
        high = b;
    if (b < low)
        low = b;
    if ((uint32_t)high - low <= 12U)
    {
        uint32_t gray = (r + 2U * g + b + 2U) / 4U;
        return (uint8_t)(CUBE_COLORS + (gray * 39U + 127U) / 255U);
    }
    return (uint8_t)(36U * Level(r) + 6U * Level(g) + Level(b));
}

/** @copydoc BootColor_Rgb */
uint32_t BootColor_Rgb(uint8_t index)
{
    static const uint8_t levels[] = {0U, 32U, 72U, 128U, 192U, 255U};
    if (index >= CUBE_COLORS)
        return ((uint32_t)(index - CUBE_COLORS) * 255U / 39U) * 0x010101U;
    return ((uint32_t)levels[index / 36U] << 16) |
           ((uint32_t)levels[(index / 6U) % 6U] << 8) | levels[index % 6U];
}
