#ifndef BSP_RGB_H
#define BSP_RGB_H

#include <stdbool.h>
#include "video_io_types.h"

bool BspRgb_Init(RgbMode mode);
bool BspRgb_Set(bool red, uint16_t green, bool blue);

#endif
