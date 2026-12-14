
#ifndef VIDEO_BOOT_STORE_H
#define VIDEO_BOOT_STORE_H

#include "boot_image.h"
#include "dev_board_io.h"

#define BOOT_LIBRARY_ENTRIES ((BOOT_NOR_END - BOOT_NOR_OFFSET) / DEV_NOR_SECTOR_BYTES - 1U)

typedef struct
{
    BootImage image;
    uint32_t offset;
    uint32_t sectors;
} BootRecord;

typedef struct
{
    NorDevice *nor;
    BootRecord records[BOOT_LIBRARY_ENTRIES];
    uint32_t count;
    bool online;
    bool formatted;
} BootStore;

/** @brief 探测板载 NOR 并读取库目录。@param store 程序库状态。@param nor 板级 NOR。
 *  @return 存储和目录状态。 */
BootResult BootStore_Init(BootStore *store, NorDevice *nor);

/** @brief 按应用编号定位最新提交的记录。@param store 程序库。@param id 程序号。
 *  @return 记录或 NULL，目录重新扫描后需重新取得。 */
const BootRecord *BootStore_Find(const BootStore *store, uint32_t id);

/** @brief 生成启动加载器的镜像读取端。@param store 程序库。@param record 有效记录。
 *  @return 指向记录载荷的读取端。 */
BootSource BootStore_Source(BootStore *store, const BootRecord *record);

/** @brief 将完整校验的 SD 程序包导入 NOR。@param store 程序库。
 *  @param file 从包头起始处读取的来源。@param file_size 文件长度，字节。
 *  @param progress 可选进度回调。@param context 回调上下文。@return 导入结果。 */
BootResult BootStore_Import(BootStore *store, const BootSource *file, uint32_t file_size,
                            BootProgress progress, void *context);

#endif
