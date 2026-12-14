#ifndef PLAYER_FILE_H
#define PLAYER_FILE_H

#include <stdbool.h>
#include <stdint.h>

/** @brief 通过文件系统访问媒体的设备句柄。 */
typedef struct PlayerFile PlayerFile;

/** @brief 挂载板级装配指定的媒体。 @param self 已装配的文件设备。
 *  @return 零表示媒体已挂载，其余值用于诊断。 */
uint32_t DevPlayerFile_Init(PlayerFile *self);

/** @brief 打开单个媒体文件供顺序及随机读。 @param self 已挂载的接口。
 *  @param path 文件路径。 @param size 成功时输出文件字节数。
 *  @return 零表示文件已打开。 */
uint32_t DevPlayerFile_Open(PlayerFile *self, const char *path, uint32_t *size);

/** @brief 关闭当前打开的文件。 @param self 文件设备句柄。 */
void DevPlayerFile_Close(PlayerFile *self);

/**
 * @brief 同步读取指定文件范围。可直接用作 AVI 读取回调。
 * @param context 装配后已经打开文件的 PlayerFile 句柄。
 * @param offset 文件字节偏移。 @param buffer 可容纳 bytes 字节的目的缓冲。
 * @param bytes 请求字节数。 @return 完整读取成功时为 true。
 */
bool DevPlayerFile_ReadAt(void *context, uint32_t offset, void *buffer, uint32_t bytes);

/** @brief 查询最近一次打开失败是否因路径不存在。 @param self 文件设备。
 *  @return 文件或目录不存在时为 true。 */
bool DevPlayerFile_NotFound(PlayerFile *self);

/** @brief 读取最近一次读取或挂载的诊断状态。 @param self 文件设备。
 *  @return 含文件系统和底层介质诊断的状态字。 */
uint32_t DevPlayerFile_Error(PlayerFile *self);

#endif
