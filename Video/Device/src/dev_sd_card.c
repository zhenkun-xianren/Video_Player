#include "port_sd_card.h"

#include <stddef.h>

/** @copydoc DevSdCard_Init */
bool DevSdCard_Init(SdCard *self, SdCardInfo *info)
{
    if (self == NULL)
        return false;
    if (info == NULL)
    {
        self->base.ready = false;
        return false;
    }
    if (DevDevice_Init(&self->base) != 0)
        return false;
    *info = self->info;
    return true;
}

/** @copydoc DevSdCard_EnableFourBit */
bool DevSdCard_EnableFourBit(SdCard *self, uint32_t clock_hz)
{
    return self != NULL && DevDevice_IsReady(&self->base) &&
           self->bus->enable_four_bit(self->bus->context, clock_hz);
}

/**
 * @brief 校验完整访问范围，防止扇区加法回绕。
 * @param self 卡槽句柄。
 * @param lba 首个扇区。
 * @param count 请求扇区数。
 * @param data 目的缓冲。
 * @return 已初始化且整个范围有效时为 true。
 */
static bool CanRead(const SdCard *self, uint32_t lba, uint32_t count, const uint8_t *data)
{
    return self != NULL && DevDevice_IsReady(&self->base) && data != NULL && count != 0U &&
           lba < self->info.sectors && count <= self->info.sectors - lba;
}

/** @copydoc DevSdCard_Read */
bool DevSdCard_Read(SdCard *self, uint32_t lba, uint32_t count, uint8_t *data)
{
    return CanRead(self, lba, count, data) && self->bus->read(self->bus->context, lba, count, data);
}

/** @copydoc DevSdCard_ReadDma */
bool DevSdCard_ReadDma(SdCard *self, uint32_t lba, uint32_t count, uint8_t *data)
{
    return CanRead(self, lba, count, data) && self->bus->read_dma(self->bus->context, lba, count, data);
}

/** @copydoc DevSdCard_LastError */
uint32_t DevSdCard_LastError(SdCard *self)
{
    return self != NULL ? self->bus->last_error(self->bus->context) : UINT32_MAX;
}
