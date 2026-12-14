#include "dev_device_impl.h"
#include <stddef.h>

/** @brief 通过具体类型的方法初始化设备并记录结果。
 * @param self 已装配设备。
 * @return 初始化结果，0 为成功。
 */
int DevDevice_Init(DevDevice *self)
{
    int result;
    if (self == NULL) return DEV_DEVICE_INVALID;
    self->ready = false;
    if (self->lifecycle == NULL || self->lifecycle->initialize == NULL)
        return DEV_DEVICE_INVALID;
    result = self->lifecycle->initialize(self);
    self->ready = result == 0;
    return result;
}

/** @brief 读取实例就绪标志。
 * @param self 设备句柄。
 * @return 有效且就绪时为 true。
 */
bool DevDevice_IsReady(const DevDevice *self)
{
    return self != NULL && self->ready;
}
