#ifndef DEV_DEVICE_H
#define DEV_DEVICE_H
#include <stdbool.h>

/** @brief 所有设备能力的公共生命周期句柄。 */
typedef struct DevDevice DevDevice;
/** @brief 串行初始化实例，失败时撤销就绪状态。
 * @param self 静态装配的设备，必须有效。
 * @return 0 为成功，其余为该能力的结果码；无效基类返回 DEV_DEVICE_INVALID。
 */
int DevDevice_Init(DevDevice *self);
enum { DEV_DEVICE_INVALID = -127 };
/** @brief 查询最近一次初始化结果。
 * @param self 实例，可为空。
 * @return 最近初始化成功且未失效时为 true。
 */
bool DevDevice_IsReady(const DevDevice *self);
#endif
