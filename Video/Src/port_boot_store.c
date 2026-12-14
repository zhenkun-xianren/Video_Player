
#include "boot_store.h"

#include <string.h>

#define LIBRARY_MAGIC UINT32_C(0x314C4256) /* VBL1 */
#define FIRST_DATA_OFFSET (BOOT_NOR_OFFSET + DEV_NOR_SECTOR_BYTES)

_Static_assert(BOOT_PACKAGE_HEADER == DEV_NOR_BUFFER_WORDS * sizeof(uint16_t), "NOR page size");
_Static_assert(BOOT_NOR_END <= DEV_NOR_SIZE_BYTES, "NOR library range");
_Static_assert(BOOT_NOR_OFFSET % DEV_NOR_SECTOR_BYTES == 0U, "NOR library alignment");

typedef union
{
    uint8_t bytes[BOOT_PACKAGE_HEADER];
    uint16_t words[DEV_NOR_BUFFER_WORDS];
    uint32_t tags[BOOT_PACKAGE_HEADER / sizeof(uint32_t)];
} NorPage;

/** @brief 由 NOR 半字读取任意字节长度。@param context 程序库。@param offset NOR 相对偏移。
 *  @param buffer 输出缓冲。@param length 请求字节数。@return 范围和读取参数合法为 true。 */
static bool ReadNor(void *context, uint32_t offset, void *buffer, uint32_t length)
{
    BootStore *store = context;
    uint8_t *out = buffer;
    if (!store->online || (offset & 1U) != 0U || offset < BOOT_NOR_OFFSET ||
        offset >= BOOT_NOR_END || length > BOOT_NOR_END - offset)
        return false;

    while (length >= 2U)
    {
        uint16_t word = DevNor_ReadWord(store->nor, offset);
        *out++ = (uint8_t)word;
        *out++ = (uint8_t)(word >> 8);
        offset += 2U;
        length -= 2U;
    }
    if (length != 0U)
        *out = (uint8_t)DevNor_ReadWord(store->nor, offset);
    return true;
}

/** @brief 计算包头和镜像占用的扇区数。@param size 镜像长度，字节。@return 扇区数。 */
static uint32_t SectorsFor(uint32_t size)
{
    return (BOOT_PACKAGE_HEADER + size + DEV_NOR_SECTOR_BYTES - 1U) / DEV_NOR_SECTOR_BYTES;
}

/** @brief 扫描已提交的镜像包头。@param store 已探测的程序库。 */
static void Scan(BootStore *store)
{
    NorPage header;
    store->count = 0U;
    for (uint32_t offset = FIRST_DATA_OFFSET; offset < BOOT_NOR_END;)
    {
        BootImage image;
        ReadNor(store, offset, header.bytes, sizeof(header));
        if (BootImage_Decode(header.bytes, &image))
        {
            uint32_t sectors = SectorsFor(image.length);
            if (sectors <= (BOOT_NOR_END - offset) / DEV_NOR_SECTOR_BYTES)
            {
                store->records[store->count++] = (BootRecord){image, offset, sectors};
                offset += sectors * DEV_NOR_SECTOR_BYTES;
                continue;
            }
        }
        offset += DEV_NOR_SECTOR_BYTES;
    }
}

/** @copydoc BootStore_Init */
BootResult BootStore_Init(BootStore *store, NorDevice *nor)
{
    *store = (BootStore){.nor = nor};
    NorInfo info;
    if (!DevNor_Init(nor) || !DevNor_Identify(nor, &info))
        return BOOT_NO_NOR;

    store->online = true;
    uint32_t tags[3];
    ReadNor(store, BOOT_NOR_OFFSET, tags, sizeof(tags));
    store->formatted = tags[0] == LIBRARY_MAGIC && tags[1] == BOOT_BOARD_ID &&
                       tags[2] == BootImage_Crc32(0U, tags, 2U * sizeof(uint32_t));
    if (store->formatted)
        Scan(store);
    return BOOT_OK;
}

/** @copydoc BootStore_Find */
const BootRecord *BootStore_Find(const BootStore *store, uint32_t id)
{
    const BootRecord *newest = NULL;
    for (uint32_t i = 0U; i < store->count; ++i)
    {
        const BootRecord *record = &store->records[i];
        if (record->image.id == id && (newest == NULL || record->image.version > newest->image.version))
            newest = record;
    }
    return newest;
}

/** @copydoc BootStore_Source */
BootSource BootStore_Source(BootStore *store, const BootRecord *record)
{
    return (BootSource){ReadNor, store, record->offset + BOOT_PACKAGE_HEADER};
}

/** @brief 写入 NOR 页并立即读回。@param store 程序库。@param offset 对齐偏移。
 *  @param page 512 字节输入。@return 校验成功为 true。 */
static bool WritePage(BootStore *store, uint32_t offset, const NorPage *page)
{
    uint32_t status;
    if (DevNor_ProgramPage(store->nor, offset, page->words, &status) != DEV_NOR_OK)
        return false;
    for (uint32_t i = 0U; i < DEV_NOR_BUFFER_WORDS; ++i)
        if (DevNor_ReadWord(store->nor, offset + i * 2U) != page->words[i])
            return false;
    return true;
}

/** @brief 读取扇区是否为擦除态。@param store 程序库。@param offset 扇区首偏移。
 *  @return 全扇区为 0xff 时为 true。 */
static bool BlankSector(const BootStore *store, uint32_t offset)
{
    uint32_t end = offset + DEV_NOR_SECTOR_BYTES;
    for (; offset < end; offset += 2U)
        if (DevNor_ReadWord(store->nor, offset) != UINT16_MAX)
            return false;
    return true;
}

/** @brief 首次建立库之前检查每个预留扇区。@param store 程序库。
 *  @param progress 可选进度回调。@param context 回调上下文。@return 格式化结果。 */
static BootResult FormatIfBlank(BootStore *store, BootProgress progress, void *context)
{
    if (store->formatted)
        return BOOT_OK;
    for (uint32_t offset = BOOT_NOR_OFFSET; offset < BOOT_NOR_END; offset += DEV_NOR_SECTOR_BYTES)
    {
        if (!DevNor_IsSectorWritable(store->nor, offset) || !BlankSector(store, offset))
            return BOOT_NOR_UNAVAILABLE;
        if (progress != NULL)
            progress(context, BOOT_VERIFY, offset - BOOT_NOR_OFFSET + DEV_NOR_SECTOR_BYTES,
                     BOOT_NOR_END - BOOT_NOR_OFFSET);
    }

    NorPage marker;
    memset(&marker, 0xff, sizeof(marker));
    marker.tags[0] = LIBRARY_MAGIC;
    marker.tags[1] = BOOT_BOARD_ID;
    marker.tags[2] = BootImage_Crc32(0U, marker.tags, 2U * sizeof(uint32_t));
    if (!WritePage(store, BOOT_NOR_OFFSET, &marker))
        return BOOT_IO;
    store->formatted = true;
    return BOOT_OK;
}

/** @brief 判断候选跨度是否与现存记录相交。@param store 程序库。
 *  @param offset 扇区起点。@param sectors 扇区数。@param replace 允许覆盖的记录或 NULL。
 *  @return 可安全分配时为 true。 */
static bool RangeFree(const BootStore *store, uint32_t offset, uint32_t sectors, const BootRecord *replace)
{
    uint32_t end = offset + sectors * DEV_NOR_SECTOR_BYTES;
    if (end > BOOT_NOR_END)
        return false;
    for (uint32_t i = 0U; i < store->count; ++i)
    {
        const BootRecord *record = &store->records[i];
        uint32_t record_end = record->offset + record->sectors * DEV_NOR_SECTOR_BYTES;
        if (record != replace && offset < record_end && end > record->offset)
            return false;
    }
    return true;
}

/** @brief 查找连续空间，必要时在旧记录起点就地更新。@param store 程序库。
 *  @param sectors 所需扇区数。@param old 同程序旧记录。@return 起始偏移或 0。 */
static uint32_t Allocate(const BootStore *store, uint32_t sectors, const BootRecord *old)
{
    for (uint32_t offset = FIRST_DATA_OFFSET; offset < BOOT_NOR_END; offset += DEV_NOR_SECTOR_BYTES)
        if (RangeFree(store, offset, sectors, NULL))
            return offset;
    return old != NULL && RangeFree(store, old->offset, sectors, old) ? old->offset : 0U;
}

/** @brief 在所有目标扇区均可写之后擦除非空扇区。@param store 程序库。
 *  @param offset 首扇区偏移。@param sectors 扇区数。@param progress 可选回调。
 *  @param context 回调上下文。@return 准备结果。 */
static BootResult PrepareSectors(BootStore *store, uint32_t offset, uint32_t sectors,
                                 BootProgress progress, void *context)
{
    for (uint32_t i = 0U; i < sectors; ++i)
        if (!DevNor_IsSectorWritable(store->nor, offset + i * DEV_NOR_SECTOR_BYTES))
            return BOOT_NOR_UNAVAILABLE;
    for (uint32_t i = 0U; i < sectors; ++i)
    {
        uint32_t address = offset + i * DEV_NOR_SECTOR_BYTES;
        uint32_t status;
        if (!BlankSector(store, address) && DevNor_EraseSector(store->nor, address, &status) != DEV_NOR_OK)
            return BOOT_IO;
        if (progress != NULL)
            progress(context, BOOT_IMPORT, (i + 1U) * DEV_NOR_SECTOR_BYTES, sectors * DEV_NOR_SECTOR_BYTES);
    }
    return BOOT_OK;
}

/** @brief 复制 NOR 载荷，留出最后提交的包头页。@param store 程序库。
 *  @param offset 记录首偏移。@param payload 源载荷。@param size 源长度，字节。
 *  @param progress 可选回调。@param context 回调上下文。@return 复制结果。 */
static BootResult CopyPayload(BootStore *store, uint32_t offset, const BootSource *payload, uint32_t size,
                              BootProgress progress, void *context)
{
    NorPage page;
    for (uint32_t done = 0U; done < size;)
    {
        uint32_t bytes = size - done;
        if (bytes > sizeof(page))
            bytes = sizeof(page);
        memset(&page, 0xff, sizeof(page));
        if (!payload->read(payload->context, payload->offset + done, page.bytes, bytes) ||
            !WritePage(store, offset + BOOT_PACKAGE_HEADER + done, &page))
            return BOOT_IO;
        done += bytes;
        if (progress != NULL && ((done % (16U * 1024U)) == 0U || done == size))
            progress(context, BOOT_IMPORT, done, size);
    }
    return BOOT_OK;
}

/** @copydoc BootStore_Import */
BootResult BootStore_Import(BootStore *store, const BootSource *file, uint32_t file_size,
                            BootProgress progress, void *context)
{
    if (!store->online)
        return BOOT_NO_NOR;
    NorPage header;
    BootImage image;
    if (file_size < sizeof(header) || !file->read(file->context, file->offset, header.bytes, sizeof(header)) ||
        !BootImage_Decode(header.bytes, &image) || image.length != file_size - sizeof(header))
        return BOOT_PACKAGE;

    BootSource payload = *file;
    payload.offset += sizeof(header);
    BootResult result = BootImage_Verify(&payload, &image, BOOT_VERIFY, progress, context);
    if (result != BOOT_OK)
        return result;
    uint32_t sectors = SectorsFor(image.length);
    if (sectors > BOOT_LIBRARY_ENTRIES)
        return BOOT_SPACE;
    result = FormatIfBlank(store, progress, context);
    if (result != BOOT_OK)
        return result;

    const BootRecord *old = BootStore_Find(store, image.id);
    const uint32_t old_offset = old != NULL ? old->offset : 0U;
    if (old != NULL && image.version <= old->image.version)
    {
        if (!BootImage_Same(&old->image, &image))
            return BOOT_VERSION;
        BootSource existing = BootStore_Source(store, old);
        if (BootImage_Verify(&existing, &image, BOOT_VERIFY, progress, context) == BOOT_OK)
            return BOOT_OK;
    }
    uint32_t offset = Allocate(store, sectors, old);
    if (offset == 0U)
        return BOOT_SPACE;

    result = PrepareSectors(store, offset, sectors, progress, context);
    if (result == BOOT_OK)
        result = CopyPayload(store, offset, &payload, image.length, progress, context);
    if (result == BOOT_OK)
    {
        BootSource written = {ReadNor, store, offset + BOOT_PACKAGE_HEADER};
        result = BootImage_Verify(&written, &image, BOOT_READBACK, progress, context);
    }
    if (result == BOOT_OK && !WritePage(store, offset, &header))
        result = BOOT_IO;
    if (result == BOOT_OK && old_offset != 0U && old_offset != offset)
    {
        uint32_t status;
        if (DevNor_IsSectorWritable(store->nor, old_offset))
            (void)DevNor_EraseSector(store->nor, old_offset, &status);
    }

    Scan(store);
    return result;
}
