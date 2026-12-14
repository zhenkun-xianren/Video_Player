#ifndef DEVICE_LCD_LVGL_IMPL_H
#define DEVICE_LCD_LVGL_IMPL_H

#include "device_lcd_lvgl.h"
#include "dev_device_impl.h"

/** @brief LcdLvglDevice 的只读分派方法，实际状态由具体端口持有。 */
typedef struct
{
    LcdResult (*init)(LcdLvglDevice *self);
    TouchStatus (*init_touch)(LcdLvglDevice *self, const LcdTouchFilter *filter);
    LcdResult (*poll)(LcdLvglDevice *self);
    void (*start_profile)(LcdLvglDevice *self, bool instruction, bool data);
    LcdLvglStats (*stats)(LcdLvglDevice *self);
} LcdLvglDeviceOps;

struct LcdLvglDevice
{
    DevDevice base;
    const LcdLvglDeviceOps *ops;
};

void DevLcdLvgl_BindBase(LcdLvglDevice *self, const LcdLvglDeviceOps *ops);

#endif
