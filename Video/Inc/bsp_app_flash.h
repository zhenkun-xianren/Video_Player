
#ifndef VIDEO_BSP_APP_FLASH_H
#define VIDEO_BSP_APP_FLASH_H

#include "boot_image.h"

/** @brief 允许对共用应用区进行可恢复的读取。 */
void BspAppFlash_Init(void);

/** @brief 从片内应用区读取已提交版本的标识。@param image 输出版本和校验信息。
 *  @return 有效记录为 true。 */
bool BspAppFlash_Installed(BootImage *image);

/** @brief 将已经从 NOR 校验过的镜像写入片内应用区。@param source 镜像读取端。
 *  @param image 镜像描述。@param progress 可选进度回调。@param context 回调上下文。
 *  @return 写入并回读校验的结果。 */
BootResult BspAppFlash_Install(const BootSource *source, const BootImage *image,
                               BootProgress progress, void *context);

/** @brief 以给定描述校验当前片内应用。@param image 期望镜像。
 *  @param progress 可选进度回调。@param context 回调上下文。@return 校验结果。 */
BootResult BspAppFlash_Verify(const BootImage *image, BootProgress progress, void *context);

/** @brief 写入一次性启动请求并复位。@return 无法写入启动请求时为 false。 */
bool BspAppFlash_RequestLaunch(void);
/** @brief 选择下一次语音应用的第五项入口。仅当前启动事务有效。 */
void BspAppFlash_ChatMode(bool chat);

/** @brief 请求软复位后运行启动器内置应用。@return 请求写入失败时为 false。 */
bool BspAppFlash_RequestBuiltin(void);

/** @brief 消费一次软复位启动请求，校验并跳转已安装应用。
 *  @return 请求启动器内置应用时为 true，普通菜单启动或校验失败时为 false。 */
bool BspAppFlash_TryLaunch(void);

/** @brief 从汇编入口处理已探测的 Flash 双位 ECC 读故障。@param frame 异常栈帧。 */
void BspAppFlash_ReadFault(uint32_t *frame);

#endif
