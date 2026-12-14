#ifndef DEVICE_SDRAM_IMPL_H
#define DEVICE_SDRAM_IMPL_H

#include "device_sdram.h"
#include "dev_device_impl.h"

/** @brief SdramDevice 的只读分派方法，实际状态由具体端口持有。 */
typedef struct
{
    SdramInitResult (*init)(SdramDevice *self);
    uint16_t (*read16)(SdramDevice *self, uint32_t offset);
    void (*write16)(SdramDevice *self, uint32_t offset, uint16_t value);
    void (*write8)(SdramDevice *self, uint32_t offset, uint8_t value);
    bool (*wait_us)(SdramDevice *self, uint32_t us);
    bool (*refresh_failed)(SdramDevice *self);
    SdramInitResult (*init_trial)(SdramDevice *self, SdramTrial trial);
    bool (*set_bias)(SdramDevice *self, SdramBias bias);
} SdramDeviceOps;

struct SdramDevice
{
    DevDevice base;
    const SdramDeviceOps *ops;
    uint32_t base_address;
    uint32_t size_bytes;
    bool trial_mode;
    SdramTrial trial;
};

void DevSdram_BindBase(SdramDevice *self, const SdramDeviceOps *ops, uint32_t base_address, uint32_t size_bytes);

#endif
