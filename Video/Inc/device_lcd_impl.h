#ifndef DEVICE_LCD_IMPL_H
#define DEVICE_LCD_IMPL_H

#include "device_lcd.h"
#include "dev_device_impl.h"

/** @brief LcdDevice 的只读分派方法，实际状态由具体端口持有。 */
typedef struct
{
    LcdResult (*init)(LcdDevice *self, const uint8_t *pixels, const uint32_t *palette, uint16_t palette_count);
    LcdResult (*set_palette)(LcdDevice *self, const uint32_t *palette, uint16_t palette_count);
    LcdResult (*scan_result)(LcdDevice *self);
} LcdDeviceOps;

struct LcdDevice
{
    DevDevice base;
    const LcdDeviceOps *ops;
    uint16_t width;
    uint16_t height;
    const uint8_t *pixels;
    const uint32_t *palette;
    uint16_t palette_count;
};

void DevLcd_BindBase(LcdDevice *self, const LcdDeviceOps *ops, uint16_t width, uint16_t height);

/** @brief LcdVideoDevice 的只读分派方法，实际状态由具体端口持有。 */
typedef struct
{
    LcdResult (*init)(LcdVideoDevice *self);
    LcdResult (*fill)(LcdVideoDevice *self, bool second, uint16_t x, uint16_t y, uint16_t width, uint16_t height, uint16_t color);
    LcdResult (*scan)(LcdVideoDevice *self, bool second);
    LcdResult (*present)(LcdVideoDevice *self, bool second);
    LcdResult (*scan_result)(LcdVideoDevice *self);
    LcdResult (*copy)(LcdVideoDevice *self, bool second, const LcdVideoRect *rect, const void *pixels, uint16_t pitch);
    LcdResult (*wait_copy)(LcdVideoDevice *self);
    LcdResult (*jpeg_to_back)(LcdVideoDevice *self, uint8_t buffer, const LcdVideoRect *rect, const void *mcu);
    LcdResult (*queue)(LcdVideoDevice *self, uint8_t buffer);
    bool (*latched)(LcdVideoDevice *self);
    LcdResult (*scan_window)(LcdVideoDevice *self, bool second, uint16_t width);
    LcdResult (*copy_to)(LcdVideoDevice *self, uint8_t target, uint8_t source, const LcdVideoRect *rect, const void *pixels, uint16_t pitch);
    int (*poll_copy)(LcdVideoDevice *self);
    uint16_t *(*overlay_storage)(LcdVideoDevice *self, uint32_t bytes);
    LcdResult (*overlay)(LcdVideoDevice *self, const LcdVideoRect *rect, const uint16_t *pixels, uint16_t stride);
} LcdVideoDeviceOps;

struct LcdVideoDevice
{
    DevDevice base;
    const LcdVideoDeviceOps *ops;
    uint16_t width;
    uint16_t height;
};

void DevLcdVideo_BindBase(LcdVideoDevice *self, const LcdVideoDeviceOps *ops, uint16_t width, uint16_t height);

#endif
