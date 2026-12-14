#include "app_return_menu.h"

#include <stddef.h>

/* ARGB4444 的每行首地址按 128 字节对齐，圆环窗口只扫描有效像素。 */
#define OVERLAY_STRIDE 256U
#define OVERLAY_PIXELS (BOOT_RETURN_SIZE * OVERLAY_STRIDE)
#define OVERLAY_STATES (BOOT_RETURN_CONTINUE + 1U)

/** @copydoc AppReturnMenu_Init */
bool AppReturnMenu_Init(AppReturnMenu *menu, LcdVideoDevice *display)
{
    *menu = (AppReturnMenu){
        .display = display,
        .width = DevLcdVideo_Width(display),
        .height = DevLcdVideo_Height(display),
    };
    if (menu->width < BOOT_RETURN_SIZE || menu->height < BOOT_RETURN_SIZE)
        return false;
    menu->storage = DevLcdVideo_OverlayStorage(display, OVERLAY_STATES * OVERLAY_PIXELS * sizeof(uint16_t));
    if (menu->storage == NULL)
        return false;

    /* 所有像素在启动时一次写好，交互时只切换扫描地址。 */
    for (unsigned state = BOOT_RETURN_NONE; state < OVERLAY_STATES; ++state)
    {
        const BootReturn image = {.highlight = (BootReturnAction)state};
        BootReturn_Draw(&image, menu->storage + state * OVERLAY_PIXELS, OVERLAY_STRIDE);
    }
    return true;
}

/** @copydoc AppReturnMenu_Touch */
bool AppReturnMenu_Touch(void *context, TouchPoint point, uint32_t now)
{
    AppReturnMenu *menu = context;
    if (menu->storage == NULL)
        return false;

    const BootReturnEvent event = BootReturn_Update(&menu->gesture, (int16_t)point.x, (int16_t)point.y,
                                                   point.down, now, menu->width, menu->height);
    if (!event.consume)
        return false;

    if (menu->gesture.phase == BOOT_RETURN_OPEN)
    {
        if (event.repaint)
        {
            const uint16_t *pixels = menu->storage + menu->gesture.highlight * OVERLAY_PIXELS;
            const LcdVideoRect rect = {(uint16_t)menu->gesture.left, (uint16_t)menu->gesture.top,
                                       BOOT_RETURN_SIZE, BOOT_RETURN_SIZE};
            (void)DevLcdVideo_Overlay(menu->display, &rect, pixels, OVERLAY_STRIDE);
        }
    }
    else
    {
        (void)DevLcdVideo_Overlay(menu->display, NULL, NULL, 0U);
        menu->return_requested = event.action == BOOT_RETURN_MENU;
    }
    return true;
}

/** @copydoc AppReturnMenu_TakeReturn */
bool AppReturnMenu_TakeReturn(AppReturnMenu *menu)
{
    const bool requested = menu->return_requested;
    menu->return_requested = false;
    return requested;
}
