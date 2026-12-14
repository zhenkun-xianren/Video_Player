#ifndef DEV_DEVICE_IMPL_H
#define DEV_DEVICE_IMPL_H
#include "dev_device.h"
/** @brief 仅供 Port 实现和板级静态装配使用。 */
typedef struct {
    int (*initialize)(DevDevice *self); /**< 初始化具体设备；零代表成功。 */
} DevLifecycle;
struct DevDevice {
    const DevLifecycle *lifecycle; /**< 实现共享的只读方法。 */
    bool ready; /**< 本实例最近一次初始化状态。 */
};
#endif
