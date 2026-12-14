#ifndef VIDEO_DEVICES_H
#define VIDEO_DEVICES_H

#include "dev_board_io.h"
#include "device_lcd_lvgl.h"
#include "device_sd_card.h"
#include "device_sdram.h"
#include "player_file.h"

/** @brief 同一块板提供给业务启动入口的能力集合。 */
typedef struct
{
    RuntimeDevice *runtime;
    LcdDevice *lcd;
    LcdVideoDevice *video;
    LcdLvglDevice *lvgl;
    TouchDevice *touch;
    SdramDevice *sdram;
    SdCard *card;
    PlayerFile *file;
    AudioDevice *audio;
    MicDevice *mic;
    NorDevice *nor;
    JpegDevice *jpeg;
    RgbDevice *rgb;
} VideoDevices;

#endif
