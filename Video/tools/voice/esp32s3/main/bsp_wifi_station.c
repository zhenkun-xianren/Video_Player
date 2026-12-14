#include "bsp_wifi_station.h"

#include "esp_event.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "nvs_flash.h"
#include "sdkconfig.h"
#include <string.h>

#define STATION_CONNECTED BIT0

static EventGroupHandle_t s_events;

/** @brief 更新地址状态并触发重连。@param context 注册参数。@param base 事件组。
 *  @param event 事件编号。@param data ESP-IDF 事件参数。 */
static void WifiEvent(void *context, esp_event_base_t base, int32_t event, void *data)
{
    (void)context;
    (void)data;
    if (base == IP_EVENT && event == IP_EVENT_STA_GOT_IP)
        xEventGroupSetBits(s_events, STATION_CONNECTED);
    else if (base == WIFI_EVENT && (event == WIFI_EVENT_STA_START || event == WIFI_EVENT_STA_DISCONNECTED))
    {
        xEventGroupClearBits(s_events, STATION_CONNECTED);
        (void)esp_wifi_connect();
    }
}

/** @copydoc BspWifiStation_Start */
esp_err_t BspWifiStation_Start(void)
{
    const char ssid[] = CONFIG_VOICE_WIFI_SSID;
    const char password[] = CONFIG_VOICE_WIFI_PASSWORD;
    wifi_config_t config = {0};
    if (sizeof(ssid) <= 1U || sizeof(ssid) - 1U > sizeof(config.sta.ssid) ||
        sizeof(password) - 1U > sizeof(config.sta.password))
        return ESP_ERR_INVALID_ARG;
    memcpy(config.sta.ssid, ssid, sizeof(ssid) - 1U);
    memcpy(config.sta.password, password, sizeof(password) - 1U);

    esp_err_t result = nvs_flash_init();
    if (result != ESP_OK)
        return result;
    s_events = xEventGroupCreate();
    if (s_events == NULL)
        return ESP_ERR_NO_MEM;

    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    if (esp_netif_create_default_wifi_sta() == NULL)
        return ESP_ERR_NO_MEM;
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, WifiEvent, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, WifiEvent, NULL));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &config));
    ESP_ERROR_CHECK(esp_wifi_start());
    return esp_wifi_set_ps(WIFI_PS_NONE);
}

/** @copydoc BspWifiStation_Connected */
bool BspWifiStation_Connected(void)
{
    return s_events != NULL && (xEventGroupGetBits(s_events) & STATION_CONNECTED) != 0;
}

/** @copydoc BspWifiStation_PreviewPower */
bool BspWifiStation_PreviewPower(bool enable)
{
    /* IDF 6.1 规定 S3 的参数 8 对应最大发射功率 2 dBm。 */
    static int8_t saved;
    static bool limited;
    if (!enable && !limited)
        return true;
    if (enable && !limited && esp_wifi_get_max_tx_power(&saved) != ESP_OK)
        return false;
    const int8_t target = enable ? 8 : saved;
    if (esp_wifi_set_max_tx_power(target) != ESP_OK)
        return false;
    limited = true;
    int8_t actual = 0;
    if (esp_wifi_get_max_tx_power(&actual) != ESP_OK || actual != target)
        return false;
    limited = enable;
    return true;
}
