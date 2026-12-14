#include "player_file_impl.h"
#include "ff.h"
#include "diskio.h"
#include <string.h>

#define SD_READ_CLOCK 12000000U
#define READ_AHEAD_BYTES (8U * 1024U)

typedef struct
{
    PlayerFile device;
    SdCard *card;
    SdCardInfo info;
    DSTATUS status;
    FATFS volume;
    FIL file;
    FRESULT result;
    uint32_t read_base;
    uint32_t read_size;
    bool open;
    _Alignas(32) uint8_t read_ahead[READ_AHEAD_BYTES];
    _Alignas(32) uint8_t sector[SD_SECTOR_BYTES];
} PortPlayerFile;

/* FatFs 的逻辑盘 0 只映射到板载一个物理卡槽。 */
static PortPlayerFile s_drive0;

/** @brief 初始化 FatFs 的逻辑盘。 @param drive 逻辑盘号。 @return 磁盘状态。 */
DSTATUS disk_initialize(BYTE drive)
{
    PortPlayerFile *port = &s_drive0;
    if (drive != 0U)
        return STA_NOINIT;
    if ((port->status & STA_NOINIT) != 0U)
    {
        if (DevSdCard_Init(port->card, &port->info) && DevSdCard_EnableFourBit(port->card, SD_READ_CLOCK))
            port->status = STA_PROTECT;
    }
    return port->status;
}

/** @brief 查询逻辑盘状态。 @param drive 逻辑盘号。 @return 磁盘状态。 */
DSTATUS disk_status(BYTE drive)
{
    PortPlayerFile *port = &s_drive0;
    return drive == 0U ? port->status : STA_NOINIT;
}

/** @brief 从板载介质完整读取若干扇区。 @param drive 逻辑盘号。 @param data 目的缓冲。 @param sector 首个逻辑扇区。 @param count 扇区数量。 @return FatFs I/O 结果。 */
DRESULT disk_read(BYTE drive, BYTE *data, LBA_t sector, UINT count)
{
    PortPlayerFile *port = &s_drive0;
    if (drive != 0U || count == 0U || sector >= port->info.sectors ||
        count > port->info.sectors - sector)
        return RES_PARERR;
    if ((port->status & STA_NOINIT) != 0U)
        return RES_NOTRDY;
    if (((uintptr_t)data & 3U) == 0U)
        return DevSdCard_ReadDma(port->card, sector, count, data) ? RES_OK : RES_ERROR;

    for (UINT n = 0U; n < count; ++n)
    {
        if (!DevSdCard_ReadDma(port->card, sector + n, 1U, port->sector))
            return RES_ERROR;
        memcpy(data + n * SD_SECTOR_BYTES, port->sector, SD_SECTOR_BYTES);
    }
    return RES_OK;
}

/** @brief 执行 FatFs 的介质查询。 @param drive 逻辑盘号。 @param command 查询命令。 @param arg 查询输出。 @return FatFs I/O 结果。 */
DRESULT disk_ioctl(BYTE drive, BYTE command, void *arg)
{
    PortPlayerFile *port = &s_drive0;
    if (drive != 0U || (port->status & STA_NOINIT) != 0U)
        return RES_NOTRDY;
    if (command == GET_SECTOR_COUNT)
        *(LBA_t *)arg = port->info.sectors;
    else if (command == GET_SECTOR_SIZE)
        *(WORD *)arg = SD_SECTOR_BYTES;
    else if (command != CTRL_SYNC)
        return RES_PARERR;
    return RES_OK;
}

/** @brief 挂载指定介质。 @param base 文件设备的生命周期成员。 @return FatFs 挂载结果，零表示成功。 */
static int Mount(DevDevice *base)
{
    PlayerFile *device = (PlayerFile *)base;
    PortPlayerFile *port = (PortPlayerFile *)device;
    if (port->open)
        (void)f_close(&port->file);
    port->open = false;
    port->status = STA_NOINIT;
    port->result = f_mount(&port->volume, "0:", 1);
    return (int)port->result;
}

/** @copydoc DevPlayerFile_Open */
static uint32_t Open(PlayerFile *self, const char *path, uint32_t *size)
{
    PortPlayerFile *port = (PortPlayerFile *)self;
    if (port->open)
        (void)f_close(&port->file);
    port->read_size = 0U;
    port->result = f_open(&port->file, path, FA_READ);
    port->open = port->result == FR_OK;
    if (port->open)
        *size = f_size(&port->file);
    return (uint32_t)port->result;
}

/** @copydoc DevPlayerFile_Close */
static void Close(PlayerFile *self)
{
    PortPlayerFile *port = (PortPlayerFile *)self;
    if (port->open)
    {
        (void)f_close(&port->file);
        port->open = false;
    }
}

/** @brief 读取持久文件实例。 @param self 已打开文件的设备。 @param offset 文件偏移。 @param buffer 输出缓冲。 @param bytes 读取字节数。 @return 完整成功时为 true。 */
static bool ReadAt(PlayerFile *self, uint32_t offset, void *buffer, uint32_t bytes)
{
    PortPlayerFile *port = (PortPlayerFile *)self;
    if (!port->open)
        return false;
    uint8_t *data = buffer;
    while (bytes != 0U)
    {
        if (offset < port->read_base || offset - port->read_base >= port->read_size)
        {
            UINT count;
            port->read_base = offset & ~(SD_SECTOR_BYTES - 1U);
            port->read_size = 0U;
            if (f_tell(&port->file) != port->read_base)
                port->result = f_lseek(&port->file, port->read_base);
            if (port->result == FR_OK)
                port->result = f_read(&port->file, port->read_ahead, sizeof(port->read_ahead), &count);
            if (port->result != FR_OK)
                return false;
            port->read_size = count;
            if (offset - port->read_base >= port->read_size)
                return false;
        }

        uint32_t start = offset - port->read_base;
        uint32_t count = port->read_size - start;
        if (count > bytes)
            count = bytes;
        memcpy(data, port->read_ahead + start, count);
        data += count;
        offset += count;
        bytes -= count;
    }
    return true;
}

/** @copydoc DevPlayerFile_NotFound */
static bool NotFound(PlayerFile *self)
{
    PortPlayerFile *port = (PortPlayerFile *)self;
    return port->result == FR_NO_FILE || port->result == FR_NO_PATH;
}

/** @copydoc DevPlayerFile_Error */
static uint32_t Error(PlayerFile *self)
{
    PortPlayerFile *port = (PortPlayerFile *)self;
    uint32_t error = port->card != NULL ? DevSdCard_LastError(port->card) : 0U;
    return (uint32_t)port->result | (error << 8) | (error & 0xC0000000U);
}

/**
 * @brief 将 FatFs 的逻辑盘 0 装配到板载 SD 设备。
 * @param card 装配完成且整个固件生命周期有效的卡槽句柄。
 * @return 逻辑盘 0 的文件设备句柄。
 */
PlayerFile *PortPlayerFile_Bind(SdCard *card)
{
    static const DevLifecycle lifecycle = {.initialize = Mount};
    static const PlayerFileOps ops = {
        .open = Open, .close = Close, .read = ReadAt, .not_found = NotFound, .error = Error
    };
    s_drive0.device = (PlayerFile){.base = {.lifecycle = &lifecycle}, .ops = &ops};
    s_drive0.card = card;
    s_drive0.status = STA_NOINIT;
    return &s_drive0.device;
}

#if defined(VIDEO_VOICE_APPLICATION)
#include "bsp_sd_slot.h"
void PortPlayerFile_Provision(bool allowed)
{
    if (!(s_drive0.status & STA_NOINIT))
        s_drive0.status = allowed ? 0U : STA_PROTECT;
}

DRESULT disk_write(BYTE drive, const BYTE *data, LBA_t sector, UINT count)
{
    if (drive != 0U || !count || sector >= s_drive0.info.sectors || count > s_drive0.info.sectors-sector)
        return RES_PARERR;
    if (s_drive0.status)
        return RES_WRPRT;
    if (((uintptr_t)data & 3U) == 0U)
        return BspSdSlot_Provision(sector, data, count) ? RES_OK : RES_ERROR;
    for (unsigned i=0U; i<count; i++)
    {
        memcpy(s_drive0.sector,data+i*SD_SECTOR_BYTES,SD_SECTOR_BYTES);
        if (!BspSdSlot_Provision(sector+i,s_drive0.sector,1U))
            return RES_ERROR;
    }
    return RES_OK;
}
#endif
