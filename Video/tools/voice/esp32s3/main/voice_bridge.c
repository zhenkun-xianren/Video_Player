#include "bsp_voice_peer.h"
#include "bsp_wifi_station.h"
#include "port_voice_tcp.h"

#include "esp_log.h"
#include "freertos/task.h"
#include <string.h>

#define REQUEST_CAPACITY 26U

static VoicePeerQueues s_queues = {.online = BspWifiStation_Connected,
                                    .preview_power = BspWifiStation_PreviewPower};
static uint8_t s_tx[VOICE_FRAME_BYTES];
static uint8_t s_rx[VOICE_FRAME_BYTES];

/** @brief 报告 QSPI 帧损坏或音频积压。@param session STM32 会话编号。 */
static void Incomplete(uint32_t session)
{
    if (session != 0U)
    {
        VoiceMessage failure = {.session = session, .kind = VOICE_ERROR, .code = VOICE_INCOMPLETE};
        xQueueOverwrite(s_queues.results, &failure);
    }
}

/** @brief 持续推进板端 DMA 和语音帧队列。@param context 无附加参数。 */
static void QspiTask(void *context)
{
    (void)context;
    ESP_ERROR_CHECK(BspVoicePeer_Init());

    uint32_t session = 0U;
    bool failed = false;
    bool preview = false;
    for (;;)
    {
        VoiceMessage reply = {0};
        if (xQueueReceive(s_queues.results, &reply, 0U) != pdTRUE)
            (void)xQueueReceive(s_queues.chat, &reply, 0U);
        size_t bytes = VoiceWire_Encode(s_tx, &reply);
        memset(s_tx + bytes, 0, sizeof(s_tx) - bytes);
        VoiceMessage request;
        if (BspVoicePeer_Exchange(s_tx, s_rx) != ESP_OK ||
            !VoiceWire_Decode(s_rx, sizeof(s_rx), &request))
        {
            if (!preview)
                Incomplete(session);
            failed = true;
            continue;
        }
        if (request.kind == VOICE_IDLE)
            continue;
        if (request.session != 0U && (request.kind == VOICE_BEGIN ||
            (request.kind == VOICE_PREVIEW_PCM && request.sequence == 0U)))
        {
            /* 松手后的原声可抢占未处理的草稿，不能被草稿积压或损坏阻断。 */
            preview = request.kind == VOICE_PREVIEW_PCM;
            xQueueReset(s_queues.results);
            xQueueReset(s_queues.chat);
            session = request.session;
            failed = false;
            xQueueReset(s_queues.requests);
        }
        if (request.session == 0U || request.session != session || failed)
            continue;
        if (xQueueSend(s_queues.requests, &request, 0U) != pdTRUE)
        {
            if (!preview)
                Incomplete(session);
            failed = true;
        }
    }
}

/** @brief 装配 Wi-Fi、从机 DMA、消息队列及两个桥接任务。 */
void app_main(void)
{
    esp_err_t wifi = BspWifiStation_Start();
    if (wifi != ESP_OK)
        ESP_LOGW("voice", "Wi-Fi configuration unavailable (%s)", esp_err_to_name(wifi));
    s_queues.requests = xQueueCreate(REQUEST_CAPACITY, sizeof(VoiceMessage));
    s_queues.results = xQueueCreate(1, sizeof(VoiceMessage));
    s_queues.chat = xQueueCreate(10U, sizeof(VoiceMessage));
    ESP_ERROR_CHECK(s_queues.requests != NULL && s_queues.results != NULL && s_queues.chat != NULL &&
                    xTaskCreatePinnedToCore(PortVoiceTcp_Run, "voice_tcp", 49152, &s_queues, 6, NULL, 1) == pdPASS &&
                    xTaskCreate(QspiTask, "voice_qspi", 6144, NULL, 9, NULL) == pdPASS ?
                    ESP_OK : ESP_ERR_NO_MEM);
}
