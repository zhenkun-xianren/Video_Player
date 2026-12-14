#ifndef APP_CHAT_H
#define APP_CHAT_H
#include "lvgl/lvgl.h"
#include "boot_image.h"
void AppChat_Run(uint8_t *pixels, bool *enabled, uint32_t mode);
void AppChat_Flush(const lv_area_t *area,const uint8_t *buf);
#endif
