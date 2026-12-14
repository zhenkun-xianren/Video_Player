#include "app_sd_test.h"
#include "device_sd_card.h"

#include <string.h>

#define SD_TEST_MAGIC UINT32_C(0x53445432)
#define SD_TEST_GROUPS 3U
#define SD_TEST_SECTORS_PER_GROUP 8U
#define SD_TEST_GROUP_BYTES (SD_TEST_SECTORS_PER_GROUP * SD_SECTOR_BYTES)
#define SD_TEST_TRIALS 4U
#define SD_TEST_LANES 4U
#define SD_TEST_COMPARE_BYTES 256U
#define SD_TEST_PAYLOAD_MISMATCH UINT32_C(1)
#define FNV1A_INIT UINT32_C(2166136261)
#define FNV1A_PRIME UINT32_C(16777619)

typedef enum
{
    SD_TEST_INITIALIZING = 1,
    SD_TEST_READING_ONE_BIT,
    SD_TEST_SWITCHING_BUS,
    SD_TEST_READING_FOUR_BIT,
    SD_TEST_PASSED,
    SD_TEST_FAILED
} SdTestStage;

typedef struct
{
    uint32_t clock_hz; /**< SDMMC 数据时钟。 */
    uint32_t error; /**< HAL 错误位图，或数据比较不符。 */
    uint32_t failed_stage; /**< 失败所在阶段，0 表示该尝试通过。 */
    uint32_t sectors_read; /**< 完整读取并核对的扇区数。 */
    uint32_t single_block_lane_errors; /**< 分析 CRC 失败时已接收的数据，1 位对应一根 DAT 线。 */
} SdTestTrial;

typedef struct
{
    uint32_t magic;
    uint32_t stage;
    uint32_t failed_stage;
    uint32_t error;
    uint32_t sectors;
    uint32_t card_type;
    uint32_t cid[4];
    uint32_t start_lba[SD_TEST_GROUPS];
    uint32_t one_bit_sectors;
    uint32_t four_bit_sectors;
    uint32_t hash[SD_TEST_GROUPS];
    uint32_t mismatch;
    uint32_t four_bit_clock_hz;
    uint32_t trials_run;
    SdTestTrial trials[SD_TEST_TRIALS];
} SdTestReport;

/* SWD 在 stage 进入最终状态后读取整份报告。 */
volatile SdTestReport g_sd_test;
static uint8_t one_bit_data[SD_TEST_GROUPS][SD_TEST_GROUP_BYTES];
static uint8_t four_bit_data[SD_TEST_GROUP_BYTES];

/**
 * @brief 计算读回数据的指纹，供 SWD 报告复核。
 * @param data 长度固定为 SD_TEST_GROUP_BYTES 的缓冲区。
 * @return 32 位 FNV-1a 指纹。
 */
static uint32_t HashGroup(const uint8_t *data)
{
    uint32_t hash = FNV1A_INIT;
    for (size_t i = 0; i < SD_TEST_GROUP_BYTES; ++i)
    {
        hash = (hash ^ data[i]) * FNV1A_PRIME;
    }
    return hash;
}

/**
 * @brief 在单块 CRC 失败时，对比 FIFO 已接收的数据，定位出现差异的数据线。
 * @return DAT0–3 差异掩码。已知区域没有被完整接收时返回 UINT32_MAX。
 */
static uint32_t CompareLanes(void)
{
    uint32_t lane_errors = 0U;

    for (size_t i = 0; i < SD_TEST_COMPARE_BYTES; ++i)
    {
        uint32_t difference = one_bit_data[0][i] ^ four_bit_data[i];
        lane_errors |= (difference | (difference >> SD_TEST_LANES)) & 0x0FU;
    }
    return lane_errors;
}

/**
 * @brief 报告诊断失败的阶段及驱动错误。
 * @param error 设备返回的错误位图，比较失败时为 0。
 */
static void Fail(uint32_t error)
{
    g_sd_test.error = error;
    g_sd_test.failed_stage = g_sd_test.stage;
    g_sd_test.stage = SD_TEST_FAILED;
}

/**
 * @brief 验证一个 4 位数据时钟，先读单块，再读三组连续扇区。
 * @param sd 卡槽设备。
 * @param trial 当前速度对应的调试记录，含输入时钟和结果字段。
 * @return 所有抽样数据与 1 位模式的读取结果一致时为 true。
 */
static bool TryFourBit(SdCard *sd, volatile SdTestTrial *trial)
{
    g_sd_test.stage = SD_TEST_SWITCHING_BUS;
    if (!DevSdCard_EnableFourBit(sd, trial->clock_hz))
    {
        trial->failed_stage = g_sd_test.stage;
        trial->error = DevSdCard_LastError(sd);
        return false;
    }

    g_sd_test.stage = SD_TEST_READING_FOUR_BIT;
    memset(four_bit_data, 0xA5, SD_SECTOR_BYTES);
    if (!DevSdCard_Read(sd, g_sd_test.start_lba[0], 1U, four_bit_data))
    {
        trial->failed_stage = g_sd_test.stage;
        trial->error = DevSdCard_LastError(sd);
        /* HAL 在报 CRC 前已轮询读取 FIFO。末个监视字节仍为填充值时，不报告线路差异。 */
        trial->single_block_lane_errors = four_bit_data[SD_TEST_COMPARE_BYTES - 1U] != 0xA5U ?
                                          CompareLanes() : UINT32_MAX;
        return false;
    }

    for (unsigned int i = 0; i < SD_TEST_GROUPS; ++i)
    {
        if (!DevSdCard_Read(sd, g_sd_test.start_lba[i], SD_TEST_SECTORS_PER_GROUP, four_bit_data))
        {
            trial->failed_stage = g_sd_test.stage;
            trial->error = DevSdCard_LastError(sd);
            return false;
        }
        if (memcmp(one_bit_data[i], four_bit_data, SD_TEST_GROUP_BYTES) != 0)
        {
            trial->failed_stage = g_sd_test.stage;
            trial->error = SD_TEST_PAYLOAD_MISMATCH;
            g_sd_test.mismatch = 1U;
            return false;
        }
        trial->sectors_read += SD_TEST_SECTORS_PER_GROUP;
    }
    return true;
}

/**
 * @brief 读取卡头、中段和末尾扇区，逐字节比较 1 位和 4 位模式结果。
 * @param sd 板级装配的 SD 卡槽句柄。
 */

void AppSdTest_Run(SdCard *sd)
{
    static const uint32_t clock_hz[SD_TEST_TRIALS] = {12000000U, 6000000U, 3000000U, 400000U};
    SdCardInfo info;

    g_sd_test.magic = SD_TEST_MAGIC;
    g_sd_test.stage = SD_TEST_INITIALIZING;
    if (!DevSdCard_Init(sd, &info) || info.sectors < SD_TEST_GROUPS * SD_TEST_SECTORS_PER_GROUP)
    {
        Fail(DevSdCard_LastError(sd));
        return;
    }

    g_sd_test.sectors = info.sectors;
    g_sd_test.card_type = info.type;
    for (unsigned int i = 0; i < 4U; ++i)
    {
        g_sd_test.cid[i] = info.cid[i];
    }
    g_sd_test.start_lba[0] = 0U;
    g_sd_test.start_lba[1] = info.sectors / 2U;
    g_sd_test.start_lba[2] = info.sectors - SD_TEST_SECTORS_PER_GROUP;

    g_sd_test.stage = SD_TEST_READING_ONE_BIT;
    for (unsigned int i = 0; i < SD_TEST_GROUPS; ++i)
    {
        if (!DevSdCard_Read(sd, g_sd_test.start_lba[i], SD_TEST_SECTORS_PER_GROUP, one_bit_data[i]))
        {
            Fail(DevSdCard_LastError(sd));
            return;
        }
        g_sd_test.one_bit_sectors += SD_TEST_SECTORS_PER_GROUP;
        g_sd_test.hash[i] = HashGroup(one_bit_data[i]);
    }

    for (unsigned int i = 0; i < SD_TEST_TRIALS; ++i)
    {
        volatile SdTestTrial *trial = &g_sd_test.trials[i];
        trial->clock_hz = clock_hz[i];
        g_sd_test.trials_run++;
        if (i != 0U && !DevSdCard_Init(sd, &info))
        {
            trial->failed_stage = SD_TEST_INITIALIZING;
            trial->error = DevSdCard_LastError(sd);
        }
        else if (TryFourBit(sd, trial))
        {
            g_sd_test.four_bit_clock_hz = trial->clock_hz;
            g_sd_test.four_bit_sectors = trial->sectors_read;
            g_sd_test.stage = SD_TEST_PASSED;
            return;
        }
        g_sd_test.four_bit_sectors = trial->sectors_read;
        g_sd_test.stage = trial->failed_stage;
        g_sd_test.error = trial->error;
    }

    Fail(g_sd_test.error);
}
