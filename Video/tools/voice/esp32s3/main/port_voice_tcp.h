#ifndef PORT_VOICE_TCP_H
#define PORT_VOICE_TCP_H

#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"

/** @brief 放置完整语音消息的有界队列，接收结果为覆盖式单槽。 */
typedef struct
{
    QueueHandle_t requests;
    QueueHandle_t results;
    QueueHandle_t chat; /* 逐帧可靠队列，音频不可覆盖。 */
    bool (*online)(void);
    bool (*preview_power)(bool enable);
} VoicePeerQueues;

/** @brief 电脑 TCP 端口任务。@param context 整个任务周期有效的 VoicePeerQueues。 */
void PortVoiceTcp_Run(void *context);

#endif
