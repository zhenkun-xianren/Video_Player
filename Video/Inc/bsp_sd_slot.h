#ifndef BSP_SD_SLOT_H
#define BSP_SD_SLOT_H

#include "port_sd_card.h"

const PortSdBus *BspSdSlot_Bus(void);
#if defined(VIDEO_VOICE_APPLICATION)
bool BspSdSlot_Provision(uint32_t lba, const uint8_t *data, uint32_t count);
void PortPlayerFile_Provision(bool allowed);
#endif

#endif
