#ifndef APP_RETURN_MENU_H
#define APP_RETURN_MENU_H

#include "boot_return.h"
#include "device_lcd.h"
#include "device_touch.h"

/** @brief 应用内长按菜单及独立显示层的运行状态。 */
typedef struct
{
    BootReturn gesture;
    LcdVideoDevice *display;
    uint16_t *storage;
    uint16_t width;
    uint16_t height;
    bool return_requested;
} AppReturnMenu;

/** @brief 准备三种圆环状态的叠加图。@param menu 菜单状态。
 *  @param display 已初始化的显示设备。@return 显示层可用时返回 true。 */
bool AppReturnMenu_Init(AppReturnMenu *menu, LcdVideoDevice *display);

/** @brief 接收单指采样并更新叠加层。@param context 菜单状态。
 *  @param point 当前触点。@param now 当前毫秒节拍。
 *  @return 接管当前手势时返回 true。 */
bool AppReturnMenu_Touch(void *context, TouchPoint point, uint32_t now);

/** @brief 取走一次返回请求。@param menu 菜单状态。@return 是否有待处理的返回操作。 */
bool AppReturnMenu_TakeReturn(AppReturnMenu *menu);

#endif
