#ifndef PORT_VIDEO_DEVICES_H
#define PORT_VIDEO_DEVICES_H

#include "device_lcd_lvgl.h"
#include "device_sdram.h"

typedef struct
{
    bool (*initialize)(bool alternate);
    bool (*transfer)(uint8_t address, const uint8_t *tx, uint8_t tx_count,
                     uint8_t *rx, uint8_t rx_count);
} PortTouchBus;

LcdDevice *PortLcd_Bind(uint16_t width, uint16_t height);
LcdVideoDevice *PortLcdVideo_Bind(uint16_t width, uint16_t height,
                                 uint32_t frame_base, uint32_t frame_spacing);
SdramDevice *PortSdram_Bind(uint32_t base, uint32_t size);
TouchDevice *PortTouch_Bind(const PortTouchBus *bus);
LcdLvglDevice *PortLvgl_Bind(LcdVideoDevice *video, TouchDevice *touch);

#endif
