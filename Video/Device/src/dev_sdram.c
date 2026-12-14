#include "device_sdram_impl.h"

#include <stddef.h>

/**
 * @brief 按能力类型初始化实例。
 * @param base 设备对象的生命周期成员。
 * @return 零表示成功，其余值表示初始化错误。
 */
static int DevSdram_Initialize(DevDevice *base)
{
    SdramDevice *self = (SdramDevice *)base;
    if (self->trial_mode)
        return self->ops->init_trial(self, self->trial);
    return self->ops->init(self);
}

/**
 * @brief 在板级装配阶段绑定能力对象。
 * @param self 持久设备存储。
 * @param ops 具体实现的只读方法表。
 * @param base_address 以字节计的映射地址或容量。
 * @param size_bytes 以字节计的映射地址或容量。
 */
void DevSdram_BindBase(SdramDevice *self, const SdramDeviceOps *ops, uint32_t base_address, uint32_t size_bytes)
{
    static const DevLifecycle lifecycle = {.initialize = DevSdram_Initialize};
    *self = (SdramDevice){
        .base = {.lifecycle = &lifecycle},
        .ops = ops,
        .base_address = base_address,
        .size_bytes = size_bytes,
    };
}

/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @return 初始化结果，SDRAM_INIT_OK 表示成功。
 */
SdramInitResult DevSdram_Init(SdramDevice *self)
{
    if (self == NULL)
        return SDRAM_INIT_CONTROLLER;
    self->trial_mode = false;
    const int status = DevDevice_Init(&self->base);
    return status == DEV_DEVICE_INVALID ? SDRAM_INIT_CONTROLLER : (SdramInitResult)status;
}

/**
 * @brief 读取 SDRAM 中的一个半字。
 * @param self 已装配的设备句柄。
 * @param offset 相对存储起始地址的偏移，单位字节，半字访问要求偶数偏移。
 * @return 半字读值。越界、未对齐或未就绪时为零。
 */
uint16_t DevSdram_Read16(SdramDevice *self, uint32_t offset)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->read16 != NULL &&
        (offset & 1U) == 0U &&
        offset < self->size_bytes &&
        self->size_bytes - offset >= 2U)
        return self->ops->read16(self, offset);
    return 0U;
}

/**
 * @brief 向 SDRAM 写入一个半字。
 * @param self 已装配的设备句柄。
 * @param offset 相对存储起始地址的偏移，单位字节，半字访问要求偶数偏移。
 * @param value 写入存储器的值。
 */
void DevSdram_Write16(SdramDevice *self, uint32_t offset, uint16_t value)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->write16 != NULL &&
        (offset & 1U) == 0U &&
        offset < self->size_bytes &&
        self->size_bytes - offset >= 2U)
        self->ops->write16(self, offset, value);
}

/**
 * @brief 向 SDRAM 写入一个字节。
 * @param self 已装配的设备句柄。
 * @param offset 相对存储起始地址的偏移，单位字节，半字访问要求偶数偏移。
 * @param value 写入存储器的值。
 */
void DevSdram_Write8(SdramDevice *self, uint32_t offset, uint8_t value)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->write8 != NULL &&
        offset < self->size_bytes)
        self->ops->write8(self, offset, value);
}

/**
 * @brief 等待指定时长并保持 SDRAM 刷新。
 * @param self 已装配的设备句柄。
 * @param us 等待时间，单位微秒。
 * @return 操作成功时为 true。
 */
bool DevSdram_WaitUs(SdramDevice *self, uint32_t us)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->wait_us != NULL)
        return self->ops->wait_us(self, us);
    return false;
}

/**
 * @brief 检查 SDRAM 的刷新故障。
 * @param self 已装配的设备句柄。
 * @return 检测到刷新故障或设备无效时为 true。
 */
bool DevSdram_RefreshFailed(SdramDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->refresh_failed != NULL)
        return self->ops->refresh_failed(self);
    return true;
}

/**
 * @brief 按指定试验重新初始化 SDRAM。
 * @param self 已装配的设备句柄。
 * @param trial 诊断试验编号。
 * @return 初始化结果，SDRAM_INIT_OK 表示成功。
 */
SdramInitResult DevSdram_InitTrial(SdramDevice *self, SdramTrial trial)
{
    if (self == NULL)
        return SDRAM_INIT_CONTROLLER;
    if ((unsigned)trial >= SDRAM_TRIAL_COUNT)
    {
        self->base.ready = false;
        return SDRAM_INIT_CONTROLLER;
    }
    self->trial = trial;
    self->trial_mode = true;
    const int status = DevDevice_Init(&self->base);
    return status == DEV_DEVICE_INVALID ? SDRAM_INIT_CONTROLLER : (SdramInitResult)status;
}

/**
 * @brief 设置 SDRAM 数据线的诊断偏置。
 * @param self 已装配的设备句柄。
 * @param bias 数据线的弱偏置。
 * @return 操作成功时为 true。
 */
bool DevSdram_SetBias(SdramDevice *self, SdramBias bias)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->set_bias != NULL)
        return self->ops->set_bias(self, bias);
    return false;
}

/**
 * @brief 取得用于诊断记录的存储映射起始地址。
 * @param self 已装配的设备句柄。
 * @return 以字节计的地址或容量。句柄无效时为零。
 */
uint32_t DevSdram_BaseAddress(SdramDevice *self)
{
    return self != NULL ? self->base_address : 0U;
}

/**
 * @brief 取得可访问的存储器容量。
 * @param self 已装配的设备句柄。
 * @return 以字节计的地址或容量。句柄无效时为零。
 */
uint32_t DevSdram_SizeBytes(SdramDevice *self)
{
    return self != NULL ? self->size_bytes : 0U;
}
