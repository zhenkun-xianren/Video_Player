
#include "boot_return.h"

#include "boot_return_bitmap.inc"

#define CENTER          ((int32_t)BOOT_RETURN_SIZE / 2)
#define RADIUS          104
#define DEAD_RADIUS      41
#define HOLD_SLOP        14
#define SELECT_SLOP      18
#define SECTOR_GAP       10

#define SHADOW           0x3000U
#define EDGE_FADE        0x7123U
#define SECTOR_EDGE      0xc456U
#define SECTOR_BASE      0xe123U
#define SECTOR_ACTIVE    0xf145U
#define ACTIVE_EDGE      0xf4ccU
#define ICON_DISK        0xf245U
#define ICON_DISK_ACTIVE 0xf477U
#define ICON_COLOR       0xfaeeU
#define CENTER_RING      0xd488U
#define CENTER_DOT       0xfaddU

/** @brief 对触点距离使用平方比较。@param x X 方向距离。@param y Y 方向距离。
 *  @return 距离平方。 */
static int32_t Distance(int32_t x, int32_t y)
{
    return x * x + y * y;
}

/** @brief 让屏幕边缘的菜单完整可见。@param anchor 按下位置，像素。
 *  @param dimension 该轴的屏幕尺寸。@return 菜单矩形起点。 */
static int16_t Place(int16_t anchor, uint16_t dimension)
{
    int32_t start = anchor - CENTER;
    int32_t end = (int32_t)dimension - (int32_t)BOOT_RETURN_SIZE;
    if (start < 0)
        start = 0;
    if (start > end)
        start = end;
    return (int16_t)start;
}

/** @brief 依据实际绘制的扇区计算当前选项。@param menu 菜单。@param x X 像素。
 *  @param y Y 像素。@return 当前选中项，进入内圈或超出圆盘时为空。 */
static BootReturnAction Select(const BootReturn *menu, int16_t x, int16_t y)
{
    if (Distance(x - menu->anchor_x, y - menu->anchor_y) < SELECT_SLOP * SELECT_SLOP)
        return BOOT_RETURN_NONE;
    int32_t dx = x - menu->left - CENTER;
    int32_t dy = y - menu->top - CENTER;
    int32_t distance = Distance(dx, dy);
    if (distance <= DEAD_RADIUS * DEAD_RADIUS || distance >= RADIUS * RADIUS)
        return BOOT_RETURN_NONE;
    if (dy < -SECTOR_GAP)
        return BOOT_RETURN_MENU;
    if (dy > SECTOR_GAP)
        return BOOT_RETURN_CONTINUE;
    return BOOT_RETURN_NONE;
}

/** @copydoc BootReturn_Update */
BootReturnEvent BootReturn_Update(BootReturn *menu, int16_t x, int16_t y, bool down,
                                  uint32_t now, uint16_t width, uint16_t height)
{
    if (!down)
    {
        bool was_open = menu->phase == BOOT_RETURN_OPEN;
        BootReturnAction action = was_open ? menu->highlight : BOOT_RETURN_NONE;
        menu->phase = BOOT_RETURN_IDLE;
        menu->highlight = BOOT_RETURN_NONE;
        return (BootReturnEvent){action, was_open, was_open};
    }

    if (menu->phase == BOOT_RETURN_IDLE)
    {
        menu->phase = BOOT_RETURN_HOLDING;
        menu->anchor_x = x;
        menu->anchor_y = y;
        menu->pressed_ms = now;
    }
    if (menu->phase == BOOT_RETURN_HOLDING)
    {
        if (Distance(x - menu->anchor_x, y - menu->anchor_y) > HOLD_SLOP * HOLD_SLOP)
            menu->phase = BOOT_RETURN_MOVED;
        else if (now - menu->pressed_ms >= BOOT_RETURN_HOLD_MS)
        {
            menu->left = Place(menu->anchor_x, width);
            menu->top = Place(menu->anchor_y, height);
            menu->phase = BOOT_RETURN_OPEN;
            return (BootReturnEvent){BOOT_RETURN_NONE, true, true};
        }
    }
    if (menu->phase == BOOT_RETURN_OPEN)
    {
        BootReturnAction next = Select(menu, x, y);
        bool changed = next != menu->highlight;
        menu->highlight = next;
        return (BootReturnEvent){BOOT_RETURN_NONE, true, changed};
    }
    return (BootReturnEvent){0};
}


/** @brief 用字形覆盖率混合文字颜色和圆环底色。@param base 圆环像素。
 *  @param coverage 字形覆盖率，0 至 15。@return ARGB4444 像素。 */
static uint16_t BlendText(uint16_t base, uint32_t coverage)
{
    uint16_t mixed = 0U;
    for (uint32_t shift = 0U; shift <= 12U; shift += 4U)
    {
        uint32_t back = (base >> shift) & 15U;
        mixed |= (uint16_t)(((15U * coverage + back * (15U - coverage) + 7U) / 15U) << shift);
    }
    return mixed;
}

/** @brief 在圆环上绘制居中的 4 位抗锯齿文字。@param pixels 画布。
 *  @param stride 画布行跨度。@param bits 字形覆盖率。@param width 掩码宽。
 *  @param height 掩码高。@param y 文字上缘。 */
static void Text(uint16_t *pixels, uint16_t stride, const uint8_t *bits,
                 uint32_t width, uint32_t height, uint32_t y)
{
    const uint32_t left = (BOOT_RETURN_SIZE - width) / 2U;
    for (uint32_t row = 0; row < height; ++row)
    {
        for (uint32_t col = 0; col < width; ++col)
        {
            const uint8_t pair = bits[row * (width / 2U) + col / 2U];
            const uint32_t coverage = (col & 1U) != 0U ? pair & 15U : pair >> 4;
            if (coverage != 0U)
            {
                const uint32_t index = (y + row) * stride + left + col;
                pixels[index] = BlendText(pixels[index], coverage);
            }
        }
    }
}

/** @brief 绘制小图标的线段。@param pixels 画布。@param stride 画布行跨度。
 *  @param x 起点 X。@param y 起点 Y。@param dx X 步长。@param dy Y 步长。@param steps 步数。 */
static void Stroke(uint16_t *pixels, uint16_t stride, int32_t x, int32_t y,
                   int32_t dx, int32_t dy, uint32_t steps)
{
    for (uint32_t i = 0; i < steps; ++i)
    {
        pixels[y * stride + x] = ICON_COLOR;
        pixels[(y + 1) * stride + x] = ICON_COLOR;
        x += dx;
        y += dy;
    }
}

/** @copydoc BootReturn_Draw */
void BootReturn_Draw(const BootReturn *menu, uint16_t *pixels, uint16_t stride)
{
    for (int32_t y = -CENTER; y < CENTER; ++y)
    {
        uint16_t *row = pixels + (y + CENTER) * stride;
        for (int32_t x = -CENTER; x < CENTER; ++x)
        {
            const int32_t dist = Distance(x, y);
            const bool upper = y < -SECTOR_GAP;
            const bool lower = y > SECTOR_GAP;
            const bool selected = (upper && menu->highlight == BOOT_RETURN_MENU) ||
                                  (lower && menu->highlight == BOOT_RETURN_CONTINUE);
            uint16_t shade = 0U;
            if (dist <= 5 * 5)
                shade = CENTER_DOT;
            else if (dist >= 9 * 9 && dist <= 10 * 10)
                shade = CENTER_RING;
            else if ((upper || lower) && dist > DEAD_RADIUS * DEAD_RADIUS)
            {
                if (dist <= (RADIUS - 1) * (RADIUS - 1))
                {
                    if (dist < (DEAD_RADIUS + 1) * (DEAD_RADIUS + 1) ||
                        dist >= (RADIUS - 2) * (RADIUS - 2) || y == SECTOR_GAP + 1 || y == -SECTOR_GAP - 1)
                        shade = selected ? ACTIVE_EDGE : SECTOR_EDGE;
                    else if (Distance(x, y + (upper ? 77 : -55)) <= 13 * 13)
                        shade = selected ? ICON_DISK_ACTIVE : ICON_DISK;
                    else
                        shade = selected ? SECTOR_ACTIVE : SECTOR_BASE;
                }
                else if (dist <= RADIUS * RADIUS)
                    shade = selected ? ACTIVE_EDGE : EDGE_FADE;
                else if (dist <= (RADIUS + 3) * (RADIUS + 3))
                    shade = SHADOW;
            }
            row[x + CENTER] = shade;
        }
    }

    Stroke(pixels, stride, CENTER - 7, 34, 1, 0, 15);
    Stroke(pixels, stride, CENTER - 7, 34, 1, -1, 5);
    Stroke(pixels, stride, CENTER - 7, 34, 1, 1, 5);
    Text(pixels, stride, &s_return_text[0][0], RETURN_FONT_WIDTH, RETURN_FONT_HEIGHT, 52);
    Stroke(pixels, stride, CENTER - 4, 160, 1, 1, 8);
    Stroke(pixels, stride, CENTER + 3, 167, -1, 1, 8);
    Stroke(pixels, stride, CENTER - 4, 160, 0, 1, 16);
    Text(pixels, stride, &s_continue_text[0][0], CONTINUE_FONT_WIDTH, CONTINUE_FONT_HEIGHT, 184);
}
