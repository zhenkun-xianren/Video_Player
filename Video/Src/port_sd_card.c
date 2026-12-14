#include "port_sd_card.h"

/**
 * @brief 初始化注入的 SD 总线后端。
 * @param base 卡槽的生命周期成员。
 * @return 就绪时为零。
 */
static int Initialize(DevDevice *base)
{
    SdCard *self = (SdCard *)base;
    SdCardInfo info = {0};
    if (!self->bus->initialize(self->bus->context, &info) || info.sectors == 0U)
        return DEV_DEVICE_INVALID;
    self->info = info;
    return 0;
}

/**
 * @brief 将卡槽能力绑定到具有独立状态的物理总线后端。
 * @param port 长期有效的实例存储。
 * @param bus 长期有效的 SD 总线资源和方法。
 * @return 卡槽能力句柄。
 */
SdCard *PortSdCard_Bind(PortSdCard *port, const PortSdBus *bus)
{
    static const DevLifecycle lifecycle = {.initialize = Initialize};
    *port = (PortSdCard){.device = {.base = {.lifecycle = &lifecycle}, .bus = bus}};
    return &port->device;
}
