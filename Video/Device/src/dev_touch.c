#include "device_touch_impl.h"

#include <stddef.h>

/**
 * @brief 按能力类型初始化实例。
 * @param base 设备对象的生命周期成员。
 * @return 零表示成功，其余值表示初始化错误。
 */
static int DevTouch_Initialize(DevDevice *base)
{
    TouchDevice *self = (TouchDevice *)base;
    TouchStatus status = self->ops->init(self, self->width, self->height);
    if (status == TOUCH_ONLINE)
        return 0;
    return status == TOUCH_NOT_STARTED ? DEV_DEVICE_INVALID : (int)status;
}

/**
 * @brief 在板级装配阶段绑定能力对象。
 * @param self 持久设备存储。
 * @param ops 具体实现的只读方法表。
 */
void DevTouch_BindBase(TouchDevice *self, const TouchDeviceOps *ops)
{
    static const DevLifecycle lifecycle = {.initialize = DevTouch_Initialize};
    *self = (TouchDevice){
        .base = {.lifecycle = &lifecycle},
        .ops = ops,
    };
}

/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @param width 宽度，单位像素。
 * @param height 高度，单位像素。
 * @return 触摸识别状态。
 */
TouchStatus DevTouch_Init(TouchDevice *self, uint16_t width, uint16_t height)
{
    if (self == NULL)
        return TOUCH_NOT_STARTED;
    if (width == 0U || height == 0U)
    {
        self->base.ready = false;
        return TOUCH_NOT_STARTED;
    }
    self->width = width;
    self->height = height;
    const int status = DevDevice_Init(&self->base);
    if (status == 0)
        return TOUCH_ONLINE;
    return status == DEV_DEVICE_INVALID ? TOUCH_NOT_STARTED : (TouchStatus)status;
}

/**
 * @brief 读取当前触点。短暂通信失误时保持上次状态。
 * @param self 已装配的设备句柄。
 * @return 触点状态。设备未就绪时返回未按下。
 */
TouchPoint DevTouch_Read(TouchDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->read != NULL)
        return self->ops->read(self);
    return (TouchPoint){0};
}
