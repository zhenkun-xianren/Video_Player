
#ifndef VIDEO_BOOT_RETURN_H
#define VIDEO_BOOT_RETURN_H

#include <stdbool.h>
#include <stdint.h>

#define BOOT_RETURN_SIZE    224U
#define BOOT_RETURN_HOLD_MS 500U

typedef enum
{
    BOOT_RETURN_NONE,
    BOOT_RETURN_MENU,
    BOOT_RETURN_CONTINUE
} BootReturnAction;

typedef enum
{
    BOOT_RETURN_IDLE,
    BOOT_RETURN_HOLDING,
    BOOT_RETURN_MOVED,
    BOOT_RETURN_OPEN
} BootReturnPhase;

typedef struct
{
    BootReturnPhase phase;
    BootReturnAction highlight;
    uint32_t pressed_ms;
    int16_t anchor_x;
    int16_t anchor_y;
    int16_t left;
    int16_t top;
} BootReturn;

typedef struct
{
    BootReturnAction action;
    bool consume;
    bool repaint;
} BootReturnEvent;

/** @brief 处理一次触点采样。@param menu 长按与菜单状态。@param x X 像素。
 *  @param y Y 像素。@param down 是否按下。@param now 毫秒时基。
 *  @param width 屏幕宽，至少 BOOT_RETURN_SIZE。@param height 屏幕高，至少 BOOT_RETURN_SIZE。
 *  @return 是否消费触摸、需要重绘及抬手选中的操作。 */
BootReturnEvent BootReturn_Update(BootReturn *menu, int16_t x, int16_t y, bool down,
                                  uint32_t now, uint16_t width, uint16_t height);

/** @brief 绘制圆形菜单到带透明通道的图层。@param menu 当前手势状态。
 *  @param pixels ARGB4444 画布。@param stride 每行跨度，单位像素，至少 BOOT_RETURN_SIZE。 */
void BootReturn_Draw(const BootReturn *menu, uint16_t *pixels, uint16_t stride);

#endif
