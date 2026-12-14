#ifndef DEVICE_TOUCH_IMPL_H
#define DEVICE_TOUCH_IMPL_H

#include "device_touch.h"
#include "dev_device_impl.h"

/** @brief TouchDevice 的只读分派方法，实际状态由具体端口持有。 */
typedef struct
{
    TouchStatus (*init)(TouchDevice *self, uint16_t width, uint16_t height);
    TouchPoint (*read)(TouchDevice *self);
} TouchDeviceOps;

struct TouchDevice
{
    DevDevice base;
    const TouchDeviceOps *ops;
    uint16_t width;
    uint16_t height;
};

void DevTouch_BindBase(TouchDevice *self, const TouchDeviceOps *ops);

#endif
