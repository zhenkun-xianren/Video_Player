#ifndef MIC_TEST_APP_H
#define MIC_TEST_APP_H

#include "dev_board_io.h"
#include "mic_stream.h"
#include "mic_test_protocol.h"

typedef struct
{
    MicStream *mic;
    AudioDevice *speaker;
    RuntimeDevice *runtime;
    uint16_t *slots[2];
    MicTestStatus status;
    uint32_t capture_request;
    uint32_t started_ms;
    uint32_t playback_next;
    uint8_t committed_slot;
} MicTestApp;

/** @brief 初始化录音测试状态。@param app 实例存储。@param mic 板载采集设备。
 *  @param speaker 板载扬声器。@param runtime 毫秒时基。@param first 第一个整段缓冲。
 *  @param second 第二个整段缓冲。@param error 板级启动结果。 */
void MicTestApp_Init(MicTestApp *app, MicStream *mic, AudioDevice *speaker,
                     RuntimeDevice *runtime, uint16_t *first, uint16_t *second, MicTestError error);

/** @brief 受理一条命令。@param app 测试实例。@param request 低 8 位为操作，其他位为请求编号。 */
void MicTestApp_Command(MicTestApp *app, uint32_t request);

/** @brief 检查录音上限并补充回放队列。@param app 测试实例，在主循环调用。 */
void MicTestApp_Poll(MicTestApp *app);

#endif
