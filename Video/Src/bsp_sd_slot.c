#include "bsp_sd_slot.h"
#include "bsp_sd_card.h"

#define SD_BLOCK_TIMEOUT_MS 1000U
#define SD_TRANSFER_DIV 2U
#define SD_PORT_CLOCK_ERROR (UINT32_C(1) << 31)
#define SD_PORT_STATE_ERROR (UINT32_C(1) << 30)

typedef struct
{
    SD_HandleTypeDef card;
    uint32_t last_error;
    volatile bool dma_done;
    volatile bool dma_failed;
} BspSdSlot;

static BspSdSlot s_sdmmc1;

/** @brief 处理板载卡槽唯一的 SDMMC1 中断。 */
void SDMMC1_IRQHandler(void)
{
    BspSdSlot *slot = &s_sdmmc1;
    HAL_SD_IRQHandler(&slot->card);
}

/** @brief 标记 DMA 读取完成。 @param sd 触发回调的 HAL 实例。 */
void HAL_SD_RxCpltCallback(SD_HandleTypeDef *sd)
{
    BspSdSlot *slot = &s_sdmmc1;
    if (sd == &slot->card)
        slot->dma_done = true;
}

/** @brief 记录 DMA 读取错误。 @param sd 触发回调的 HAL 实例。 */
void HAL_SD_ErrorCallback(SD_HandleTypeDef *sd)
{
    BspSdSlot *slot = &s_sdmmc1;
    if (sd == &slot->card)
        slot->dma_failed = true;
}

/**
 * @brief 阻塞等待 DMA 扇区读取完成，超时后中止传输。
 * @param context SDMMC1 后端实例。
 * @param lba 起始扇区。
 * @param count 扇区数量。
 * @param data 四字节对齐且足够大的目标缓冲。
 * @return DMA 完整传输成功时为 true。
 */
static bool ReadDma(void *context, uint32_t lba, uint32_t count, uint8_t *data)
{
    BspSdSlot *slot = context;
    if (((uintptr_t)data & 3U) != 0U || (SCB->CCR & SCB_CCR_DC_Msk))
    {
        slot->last_error = SD_PORT_STATE_ERROR;
        return false;
    }

    slot->dma_done = slot->dma_failed = false;
    HAL_NVIC_SetPriority(SDMMC1_IRQn, 6U, 0U);
    HAL_NVIC_ClearPendingIRQ(SDMMC1_IRQn);
    HAL_NVIC_EnableIRQ(SDMMC1_IRQn);
    bool started = HAL_SD_ReadBlocks_DMA(&slot->card, data, lba, count) == HAL_OK;
    if (started)
    {
        uint32_t start = HAL_GetTick();
        while (!slot->dma_done && !slot->dma_failed && HAL_GetTick() - start < SD_BLOCK_TIMEOUT_MS) {}
    }
    HAL_NVIC_DisableIRQ(SDMMC1_IRQn);

    bool ok = started && slot->dma_done && !slot->dma_failed;
    slot->last_error = ok ? HAL_SD_ERROR_NONE :
                 (slot->card.ErrorCode != HAL_SD_ERROR_NONE ? slot->card.ErrorCode : SD_PORT_STATE_ERROR);
    if (started && !ok)
        (void)HAL_SD_Abort(&slot->card);
    return ok;
}

/**
 * @brief 以 1 位默认速率初始化 SD 卡。
 * @param context SDMMC1 后端实例。
 * @param info 卡容量、类型和 CID 输出。
 * @return 已读取有效的卡信息时为 true。
 */
static bool Init(void *context, SdCardInfo *info)
{
    BspSdSlot *slot = context;
    HAL_SD_CardInfoTypeDef info_hal;
    SD_HandleTypeDef fresh_card = {.Instance = SDMMC1};

    if (BspSdCard_Init() != HAL_OK)
    {
        slot->last_error = SD_PORT_CLOCK_ERROR;
        return false;
    }
    slot->card = fresh_card;
    slot->card.Init.ClockEdge = SDMMC_CLOCK_EDGE_RISING;
    slot->card.Init.ClockPowerSave = SDMMC_CLOCK_POWER_SAVE_DISABLE;
    slot->card.Init.BusWide = SDMMC_BUS_WIDE_1B;
    slot->card.Init.HardwareFlowControl = SDMMC_HARDWARE_FLOW_CONTROL_DISABLE;
    slot->card.Init.ClockDiv = SD_TRANSFER_DIV; /* 48 MHz / (2 × 2) = 12 MHz。 */

    if (HAL_SD_Init(&slot->card) != HAL_OK)
    {
        slot->last_error = slot->card.ErrorCode != HAL_SD_ERROR_NONE ? slot->card.ErrorCode : SD_PORT_STATE_ERROR;
        return false;
    }
    if (HAL_SD_GetCardInfo(&slot->card, &info_hal) != HAL_OK ||
        info_hal.LogBlockSize != SD_SECTOR_BYTES || info_hal.LogBlockNbr == 0U)
    {
        slot->last_error = SD_PORT_STATE_ERROR;
        return false;
    }
    info->sectors = info_hal.LogBlockNbr;
    info->type = info_hal.CardType;
    for (unsigned int i = 0; i < 4U; ++i)
    {
        info->cid[i] = slot->card.CID[i];
    }
    slot->last_error = HAL_SD_ERROR_NONE;
    return true;
}

/**
 * @brief 发送总线切换命令并验证 SDMMC1 的位宽。
 * @param context SDMMC1 后端实例。
 * @param clock_hz 请求的时钟频率，单位 Hz。
 * @return 卡接受命令且主机寄存器为 4 位时为 true。
 */
static bool EnableFourBit(void *context, uint32_t clock_hz)
{
    BspSdSlot *slot = context;
    uint32_t divider = clock_hz != 0U ? (SD_KERNEL_HZ / 2U) / clock_hz : 0U;
    if (divider == 0U || divider > SDMMC_CLKCR_CLKDIV_Msk)
    {
        slot->last_error = SD_PORT_CLOCK_ERROR;
        return false;
    }
    slot->card.Init.ClockDiv = divider;
    bool ok = HAL_SD_ConfigWideBusOperation(&slot->card, SDMMC_BUS_WIDE_4B) == HAL_OK &&
              (slot->card.Instance->CLKCR & SDMMC_CLKCR_WIDBUS) == SDMMC_BUS_WIDE_4B;
    slot->last_error = ok ? HAL_SD_ERROR_NONE :
                 (slot->card.ErrorCode != HAL_SD_ERROR_NONE ? slot->card.ErrorCode : SD_PORT_STATE_ERROR);
    return ok;
}

/**
 * @brief 轮询读取卡上的一个或多个逻辑扇区。
 * @param context SDMMC1 后端实例。
 * @param lba 起始逻辑扇区号。
 * @param count 扇区数量，至少为 1。
 * @param data 至少能容纳 count × 512 字节的目标缓冲区。
 * @return 数据读取成功时为 true。
 */
static bool Read(void *context, uint32_t lba, uint32_t count, uint8_t *data)
{
    BspSdSlot *slot = context;
    bool ok = HAL_SD_ReadBlocks(&slot->card, data, lba, count, SD_BLOCK_TIMEOUT_MS) == HAL_OK;
    slot->last_error = ok ? HAL_SD_ERROR_NONE :
                 (slot->card.ErrorCode != HAL_SD_ERROR_NONE ? slot->card.ErrorCode : SD_PORT_STATE_ERROR);
    return ok;
}

/**
 * @brief 返回最近一次 SD 操作的错误状态。
 * @param context SDMMC1 后端实例。
 * @return 0 表示成功，非 0 表示 HAL 或板级错误。
 */
static uint32_t LastError(void *context)
{
    BspSdSlot *slot = context;
    return slot->last_error;
}

/** @brief 提供板载 SDMMC1 的长期总线配置。 @return 板级操作及其私有状态。 */
const PortSdBus *BspSdSlot_Bus(void)
{
    static const PortSdBus bus = {
        .context = &s_sdmmc1, .initialize = Init, .enable_four_bit = EnableFourBit,
        .read = Read, .read_dma = ReadDma, .last_error = LastError
    };
    return &bus;
}

#if defined(VIDEO_VOICE_APPLICATION)
/* 仅在一次性安装请求下由 FatFs 调用。轮询写，等卡退出忙状态后才完成。 */
bool BspSdSlot_Provision(uint32_t lba, const uint8_t *data, uint32_t count)
{
    SD_HandleTypeDef *sd = &s_sdmmc1.card;
    if (HAL_SD_WriteBlocks(sd, (uint8_t *)data, lba, count, 3000U) != HAL_OK)
        return false;
    uint32_t start = HAL_GetTick();
    do
    {
        if (HAL_SD_GetCardState(sd) == HAL_SD_CARD_TRANSFER)
            return true;
    } while (HAL_GetTick() - start < 3000U);
    return false;
}
#endif
