#ifndef BSP_WIFI_STATION_H
#define BSP_WIFI_STATION_H

#include "esp_err.h"
#include <stdbool.h>

/** @brief 启动项目配置中的 Wi-Fi，并在掉线后重连。@return ESP-IDF 错误码。 */
esp_err_t BspWifiStation_Start(void);

/** @brief 查询是否已获得本地 IPv4 地址。@return 有可用连接时为 true。 */
bool BspWifiStation_Connected(void);

/** @brief 只在录音预览期间使用 2 dBm 发射功率上限。
 *  @param enable true 为限功率，false 为恢复原值。@return 设置并回读成功为 true。 */
bool BspWifiStation_PreviewPower(bool enable);

#endif
