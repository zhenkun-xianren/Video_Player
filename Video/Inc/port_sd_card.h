#ifndef PORT_SD_CARD_H
#define PORT_SD_CARD_H

#include "device_sd_card.h"
#include "dev_device_impl.h"

/** @brief 同一物理卡槽的注入资源和操作。 */
typedef struct
{
    void *context;
    bool (*initialize)(void *context, SdCardInfo *info);
    bool (*enable_four_bit)(void *context, uint32_t clock_hz);
    bool (*read)(void *context, uint32_t lba, uint32_t count, uint8_t *data);
    bool (*read_dma)(void *context, uint32_t lba, uint32_t count, uint8_t *data);
    uint32_t (*last_error)(void *context);
} PortSdBus;

typedef struct PortSdCard PortSdCard;

struct SdCard
{
    DevDevice base;
    const PortSdBus *bus;
    SdCardInfo info;
};

/** @brief 装配层为每一个物理卡槽分配此实例。 */
struct PortSdCard
{
    SdCard device;
};

SdCard *PortSdCard_Bind(PortSdCard *port, const PortSdBus *bus);

#endif
