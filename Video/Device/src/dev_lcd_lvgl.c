#include "device_lcd_lvgl_impl.h"

#include <stddef.h>

/**
 * @brief 按能力类型初始化实例。
 * @param base 设备对象的生命周期成员。
 * @return 零表示成功，其余值表示初始化错误。
 */
static int DevLcdLvgl_Initialize(DevDevice *base)
{
    LcdLvglDevice *self = (LcdLvglDevice *)base;
    return self->ops->init(self);
}

/**
 * @brief 在板级装配阶段绑定能力对象。
 * @param self 持久设备存储。
 * @param ops 具体实现的只读方法表。
 */
void DevLcdLvgl_BindBase(LcdLvglDevice *self, const LcdLvglDeviceOps *ops)
{
    static const DevLifecycle lifecycle = {.initialize = DevLcdLvgl_Initialize};
    *self = (LcdLvglDevice){
        .base = {.lifecycle = &lifecycle},
        .ops = ops,
    };
}

/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdLvgl_Init(LcdLvglDevice *self)
{
    if (self == NULL)
        return LCD_RESULT_ARGUMENT;
    const int status = DevDevice_Init(&self->base);
    return status == DEV_DEVICE_INVALID ? LCD_RESULT_ARGUMENT : (LcdResult)status;
}

/** @copydoc DevLcdLvgl_InitTouch */
TouchStatus DevLcdLvgl_InitTouch(LcdLvglDevice *self, const LcdTouchFilter *filter)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->init_touch != NULL)
        return self->ops->init_touch(self, filter);
    return TOUCH_NOT_STARTED;
}

/**
 * @brief 运行一轮显示和输入任务。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdLvgl_Poll(LcdLvglDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->poll != NULL)
        return self->ops->poll(self);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 切换缓存配置并清零性能计数。
 * @param self 已装配的设备句柄。
 * @param instruction 是否启用指令缓存。
 * @param data 是否启用数据缓存。
 */
void DevLcdLvgl_StartProfile(LcdLvglDevice *self, bool instruction, bool data)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->start_profile != NULL)
        self->ops->start_profile(self, instruction, data);
}

/**
 * @brief 读取显示输出统计快照。
 * @param self 已装配的设备句柄。
 * @return 统计快照。设备未就绪时全部字段为零。
 */
LcdLvglStats DevLcdLvgl_Stats(LcdLvglDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->stats != NULL)
        return self->ops->stats(self);
    return (LcdLvglStats){0};
}
