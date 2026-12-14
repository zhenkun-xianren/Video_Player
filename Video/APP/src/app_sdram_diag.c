#include "app_sdram_diag.h"
#include <stddef.h>

#define DIAG_SIGNATURE       UINT32_C(0x53445244)
#define DIAG_WORD_ZERO       UINT16_C(0x0000)
#define DIAG_WORD_ONES       UINT16_C(0xFFFF)
#define DIAG_TAG_A           UINT16_C(0xA55A)
#define DIAG_TAG_B           UINT16_C(0x5AA5)
#define DIAG_DATA_SETTLE_US  8U

volatile SdramDiagReport g_sdram_diag;

/** @brief 一种试验的当前数据总线观察值。 */
typedef struct
{
    uint16_t seen_high; /**< 曾读到高电平的位。 */
    uint16_t seen_low;  /**< 曾读到低电平的位。 */
} SdramDiagBits;

static const uint32_t s_sample_offsets[SDRAM_DIAG_SAMPLES] =
{
    0U, 2U, 0x3FEU, 0x400U,
    0x00800000U, 0x01000000U, 0x01800000U, 0x01FFFFFEU
};

/** @brief 读回半字并累加 16 位错误方向。
 *  @param dev SDRAM 对象。 @param trial 当前报告。 @param seen 读到的高低电平。
 *  @param offset 对齐字节偏移。 @param expected 期望半字。 @return 实际值。 */
static uint16_t ReadAndRecord(SdramDevice *dev, volatile SdramDiagTrial *trial,
                              SdramDiagBits *seen, uint32_t offset, uint16_t expected)
{
    uint16_t value = DevSdram_Read16(dev, offset);
    uint16_t wrong = (uint16_t)(expected ^ value);
    unsigned bit;
    seen->seen_high |= value;
    seen->seen_low |= (uint16_t)~value;
    ++trial->word_checks;
    if (wrong != 0U)
    {
        ++trial->word_errors;
        for (bit = 0U; bit < SDRAM_DIAG_DATA_BITS; ++bit)
        {
            uint16_t mask = (uint16_t)(1UL << bit);
            if ((wrong & mask) == 0U)
            {
                continue;
            }
            if ((value & mask) != 0U)
            {
                ++trial->low_to_high[bit];
            }
            else
            {
                ++trial->high_to_low[bit];
            }
        }
    }
    return value;
}

/** @brief 写入并连续两次读回，区分稳定读错和随机读错。
 *  @param dev SDRAM 对象。 @param trial 当前报告。 @param seen 高低电平汇总。
 *  @param offset 对齐字节偏移。 @param pattern 欲写入的数据。 @return 首次读值。 */
static uint16_t WriteReadPair(SdramDevice *dev, volatile SdramDiagTrial *trial,
                              SdramDiagBits *seen, uint32_t offset, uint16_t pattern)
{
    uint16_t first;
    uint16_t second;
    DevSdram_Write16(dev, offset, pattern);
    (void)DevSdram_WaitUs(dev, DIAG_DATA_SETTLE_US);
    first = ReadAndRecord(dev, trial, seen, offset, pattern);
    second = ReadAndRecord(dev, trial, seen, offset, pattern);
    trial->unstable |= (uint16_t)(first ^ second);
    return first;
}

/** @brief 在相同数据上对比弱上拉和弱下拉，观察读采样时数据线是否被驱动。
 *  @param dev SDRAM 对象。 @param trial 当前报告。 */
static void CheckBias(SdramDevice *dev, volatile SdramDiagTrial *trial)
{
    unsigned i;
    bool up_ok;
    bool down_ok;
    bool restore_ok;

    for (i = 0U; i < SDRAM_DIAG_SAMPLES; ++i)
    {
        DevSdram_Write16(dev, s_sample_offsets[i], DIAG_TAG_A);
    }
    up_ok = DevSdram_SetBias(dev, SDRAM_BIAS_UP);
    for (i = 0U; i < SDRAM_DIAG_SAMPLES; ++i)
    {
        trial->up_reads[i] = DevSdram_Read16(dev, s_sample_offsets[i]);
    }
    down_ok = DevSdram_SetBias(dev, SDRAM_BIAS_DOWN);
    for (i = 0U; i < SDRAM_DIAG_SAMPLES; ++i)
    {
        trial->down_reads[i] = DevSdram_Read16(dev, s_sample_offsets[i]);
    }
    restore_ok = DevSdram_SetBias(dev, SDRAM_BIAS_NONE);
    if (up_ok && down_ok && restore_ok)
    {
        trial->bias_ok = true;
        trial->bias_follow = DIAG_WORD_ONES;
        for (i = 0U; i < SDRAM_DIAG_SAMPLES; ++i)
        {
            uint16_t changed = (uint16_t)(trial->up_reads[i] & (uint16_t)~trial->down_reads[i]);
            trial->bias_follow &= changed;
            trial->bias_any |= changed;
        }
    }
}

/** @brief 当数据图样通过时，检测两条独立字节通道和双向地址串写。
 *  @param dev SDRAM 对象。 @param trial 当前报告。 @param check_bytes 是否检测字节写入。 */
static void CheckMapping(SdramDevice *dev, volatile SdramDiagTrial *trial, bool check_bytes)
{
    uint32_t offset;
    unsigned bit;

    if (check_bytes)
    {
        DevSdram_Write16(dev, 0U, DIAG_WORD_ZERO);
        DevSdram_Write8(dev, 0U, UINT8_C(0x5A));
        trial->byte_errors = (uint16_t)(DevSdram_Read16(dev, 0U) ^ UINT16_C(0x005A));
        DevSdram_Write8(dev, 1U, UINT8_C(0xA5));
        trial->byte_errors |= (uint16_t)(DevSdram_Read16(dev, 0U) ^ DIAG_TAG_A);
    }
    trial->address_checked = true;
    for (offset = 2U, bit = 1U; offset < DevSdram_SizeBytes(dev); offset <<= 1U, ++bit)
    {
        uint16_t origin;
        uint16_t next;
        DevSdram_Write16(dev, 0U, DIAG_TAG_A);
        DevSdram_Write16(dev, offset, DIAG_TAG_B);
        origin = DevSdram_Read16(dev, 0U);
        DevSdram_Write16(dev, 0U, DIAG_TAG_A);
        next = DevSdram_Read16(dev, offset);
        if (origin == DIAG_TAG_B && next == DIAG_TAG_A)
        {
            trial->address_alias |= 1UL << bit;
        }
        else if (origin != DIAG_TAG_A || next != DIAG_TAG_B)
        {
            /* 与双向地址别名不符，不能把该试验解释为确定的地址映射。 */
            trial->address_checked = false;
        }
    }
}

/** @brief 执行一组时钟、读管线和 DQM 对照试验。
 *  @param dev SDRAM 对象。 @param index 试验编号。 */
static void RunTrial(SdramDevice *dev, SdramTrial index)
{
    volatile SdramDiagTrial *trial = &g_sdram_diag.trial[index];
    SdramDiagBits seen = {0U, 0U};
    unsigned i;
    trial->init_result = DevSdram_InitTrial(dev, index);
    if (trial->init_result != SDRAM_INIT_OK)
    {
        return;
    }
    for (i = 0U; i < SDRAM_DIAG_SAMPLES; ++i)
    {
        uint32_t offset = s_sample_offsets[i];
        trial->zero_reads[i] = WriteReadPair(dev, trial, &seen, offset, DIAG_WORD_ZERO);
        trial->ones_reads[i] = WriteReadPair(dev, trial, &seen, offset, DIAG_WORD_ONES);
        (void)WriteReadPair(dev, trial, &seen, offset, DIAG_TAG_A);
        (void)WriteReadPair(dev, trial, &seen, offset, DIAG_TAG_B);
    }
    for (i = 0U; i < SDRAM_DIAG_DATA_BITS; ++i)
    {
        uint16_t one = (uint16_t)(1UL << i);
        (void)WriteReadPair(dev, trial, &seen, 0U, one);
        (void)WriteReadPair(dev, trial, &seen, 0U, (uint16_t)~one);
    }
    trial->stuck_high = (uint16_t)~seen.seen_low;
    trial->stuck_low = (uint16_t)~seen.seen_high;
    CheckBias(dev, trial);
    /* 高阻对照及跟随弱偏置的响应不能用来证实地址别名或字节故障。 */
    if (index != SDRAM_TRIAL_CS_OFF && trial->word_errors == 0U &&
        trial->bias_ok != 0U && trial->bias_follow == 0U)
    {
        CheckMapping(dev, trial, index != SDRAM_TRIAL_DQM_LOW);
    }
}

/** @brief 启动快速诊断并发布可重复读取的片内 RAM 报告。
 *  @return 默认条件和映射检测均通过时返回 true。
 * @param dev 板级装配的 SDRAM 句柄。
 */

bool AppSdramDiag_Run(SdramDevice *dev)
{
    volatile SdramDiagTrial *baseline = &g_sdram_diag.trial[SDRAM_TRIAL_BASELINE];
    unsigned i;

    g_sdram_diag.signature = DIAG_SIGNATURE;
    g_sdram_diag.status = SDRAM_DIAG_RUNNING;
    if (dev != NULL)
    {
        for (i = 0U; i < SDRAM_TRIAL_COUNT; ++i)
        {
            RunTrial(dev, (SdramTrial)i);
            g_sdram_diag.trials_done = i + 1U;
        }
        g_sdram_diag.baseline_pass = baseline->init_result == SDRAM_INIT_OK &&
                                      baseline->word_errors == 0U &&
                                      baseline->address_checked != 0U &&
                                      baseline->address_alias == 0U &&
                                      baseline->byte_errors == 0U;
        /* 恢复默认 DQM 复用和时钟，允许原来的全区测试继续执行。 */
        (void)DevSdram_Init(dev);
    }
    g_sdram_diag.status = SDRAM_DIAG_DONE;
    return g_sdram_diag.baseline_pass != 0U;
}
