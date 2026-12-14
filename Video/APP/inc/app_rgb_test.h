#ifndef APP_RGB_TEST_H
#define APP_RGB_TEST_H

#include "dev_board_io.h"

#include <stdbool.h>
#include <stdint.h>

bool AppRgbTest_Start(RgbDevice *rgb, uint32_t now_ms);
bool AppRgbTest_Poll(uint32_t now_ms);

#endif
