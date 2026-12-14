#ifndef APP_SD_TEST_H
#define APP_SD_TEST_H

#include "device_sd_card.h"

/** @brief 执行一次只读 SD 卡诊断，结果供 SWD 回读。 */
void AppSdTest_Run(SdCard *sd);

#endif
