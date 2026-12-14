#ifndef VIDEO_MIC_TEST_BOARD_H
#define VIDEO_MIC_TEST_BOARD_H

#include <stdbool.h>
#include "mic_test_protocol.h"

/** @brief 装配麦克风、板载原声回放和 SWD 状态区。
 *  @param board_ready 板级时钟和时基已初始化为 true，失败时发布不可用状态。 */
void MicTestBoard_Init(bool board_ready);

/** @brief 执行一轮上位机命令与采集回放维护，更新 SWD 状态。
 *  @return 当前录音测试状态。 */
MicTestState MicTestBoard_Poll(void);

#endif
