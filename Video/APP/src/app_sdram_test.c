#include "app_sdram_test.h"
#include <stddef.h>

#define TEST_HALFWORD_BYTES  2U
#define TEST_PROGRESS_MASK   0x1FFFU
#define TEST_RETENTION_US    100000U
#define TEST_WORD_ZERO       UINT16_C(0x0000)
#define TEST_WORD_ONES       UINT16_C(0xFFFF)
#define TEST_WORD_ODD        UINT16_C(0xAAAA)
#define TEST_WORD_EVEN       UINT16_C(0x5555)
#define TEST_BYTE_LOW        UINT8_C(0x5A)
#define TEST_BYTE_HIGH       UINT8_C(0xA5)

volatile SdramTestResult g_sdram_test_result;

/** @brief 更新当前扫描位置。 @param dev 设备对象。 @param offset 字节偏移。 */
static void UpdateProgress(SdramDevice *dev, uint32_t offset)
{
    if ((offset & TEST_PROGRESS_MASK) == 0U)
    {
        g_sdram_test_result.current_address = DevSdram_BaseAddress(dev) + offset;
    }
}

/** @brief 比较读值并记录首末错误，遇到错误后继续扫描。
 *  @param dev 设备对象。 @param offset 对齐字节偏移。 @param expected 期望半字。 */
static void CheckHalfword(SdramDevice *dev, uint32_t offset, uint16_t expected)
{
    uint16_t actual = DevSdram_Read16(dev, offset);
    if (actual != expected)
    {
        SdramTestError error = {0};
        error.address = DevSdram_BaseAddress(dev) + offset;
        error.phase = g_sdram_test_result.phase;
        error.expected = expected;
        error.actual = actual;
        error.bit_mask = (uint16_t)(expected ^ actual);
        if (g_sdram_test_result.error_count == 0U)
        {
            g_sdram_test_result.first_error = error;
        }
        g_sdram_test_result.last_error = error;
        ++g_sdram_test_result.error_count;
    }
}

/** @brief 由固定图样或半字索引生成预期值。
 *  @param phase 测试阶段。 @param offset 对齐字节偏移。
 *  @param pattern 固定图样。 @return 该半字的预期值。 */
static uint16_t PatternAt(SdramTestPhase phase, uint32_t offset, uint16_t pattern)
{
    uint32_t index = offset / TEST_HALFWORD_BYTES;
    if (phase == SDRAM_PHASE_ADDRESS_LOW)
    {
        return (uint16_t)index;
    }
    if (phase == SDRAM_PHASE_ADDRESS_HIGH)
    {
        return (uint16_t)(index >> 16U);
    }
    return pattern;
}

/** @brief 整区写入、可选保持等待，再整区读回。
 *  @param dev 设备对象。 @param phase 检查阶段。 @param pattern 固定图样。
 *  @param wait_us 读回前等待的微秒数，0 表示立即读回。 @return 完成时返回 true。 */
static bool FillAndVerify(SdramDevice *dev, SdramTestPhase phase,
                          uint16_t pattern, uint32_t wait_us)
{
    uint32_t offset;
    g_sdram_test_result.phase = phase;
    for (offset = 0U; offset < DevSdram_SizeBytes(dev); offset += TEST_HALFWORD_BYTES)
    {
        DevSdram_Write16(dev, offset, PatternAt(phase, offset, pattern));
        UpdateProgress(dev, offset);
    }
    if (wait_us != 0U && !DevSdram_WaitUs(dev, wait_us))
    {
        return false;
    }
    for (offset = 0U; offset < DevSdram_SizeBytes(dev); offset += TEST_HALFWORD_BYTES)
    {
        CheckHalfword(dev, offset, PatternAt(phase, offset, pattern));
        if (phase == SDRAM_PHASE_FINAL_ZERO)
        {
            g_sdram_test_result.completed_bytes = offset + TEST_HALFWORD_BYTES;
        }
        UpdateProgress(dev, offset);
    }
    return true;
}

/** @brief 按指定方向执行一轮 March 读旧值、写反值。
 *  @param dev 设备对象。 @param reverse 为 true 时从最高地址向下扫描。
 *  @param expected 扫描开始前的期望半字。 */
static void MarchTransition(SdramDevice *dev, bool reverse, uint16_t expected)
{
    uint32_t pos;
    for (pos = 0U; pos < DevSdram_SizeBytes(dev); pos += TEST_HALFWORD_BYTES)
    {
        uint32_t offset = reverse ? DevSdram_SizeBytes(dev) - TEST_HALFWORD_BYTES - pos : pos;
        CheckHalfword(dev, offset, expected);
        DevSdram_Write16(dev, offset, (uint16_t)~expected);
        UpdateProgress(dev, offset);
    }
}

/** @brief 执行半字 March C-，核对双向状态转换。 @param dev 设备对象。 */
static void CheckMarch(SdramDevice *dev)
{
    uint32_t offset;
    g_sdram_test_result.phase = SDRAM_PHASE_MARCH;
    for (offset = 0U; offset < DevSdram_SizeBytes(dev); offset += TEST_HALFWORD_BYTES)
    {
        DevSdram_Write16(dev, offset, TEST_WORD_ZERO);
        UpdateProgress(dev, offset);
    }
    MarchTransition(dev, false, TEST_WORD_ZERO);
    MarchTransition(dev, false, TEST_WORD_ONES);
    MarchTransition(dev, true, TEST_WORD_ZERO);
    MarchTransition(dev, true, TEST_WORD_ONES);
    for (offset = 0U; offset < DevSdram_SizeBytes(dev); offset += TEST_HALFWORD_BYTES)
    {
        CheckHalfword(dev, offset, TEST_WORD_ZERO);
        UpdateProgress(dev, offset);
    }
}

/** @brief 检查每次单字节写入是否只改变目标通道。 @param dev 设备对象。 */
static void CheckByteLanes(SdramDevice *dev)
{
    uint32_t offset;
    g_sdram_test_result.phase = SDRAM_PHASE_BYTE_LANES;
    for (offset = 0U; offset < DevSdram_SizeBytes(dev); offset += TEST_HALFWORD_BYTES)
    {
        DevSdram_Write8(dev, offset, TEST_BYTE_LOW);
        CheckHalfword(dev, offset, TEST_BYTE_LOW);
        DevSdram_Write8(dev, offset + 1U, TEST_BYTE_HIGH);
        CheckHalfword(dev, offset, (TEST_BYTE_HIGH << 8U) | TEST_BYTE_LOW);
        DevSdram_Write8(dev, offset, TEST_BYTE_HIGH);
        CheckHalfword(dev, offset, (TEST_BYTE_HIGH << 8U) | TEST_BYTE_HIGH);
        DevSdram_Write8(dev, offset + 1U, TEST_BYTE_LOW);
        CheckHalfword(dev, offset, (TEST_BYTE_LOW << 8U) | TEST_BYTE_HIGH);
        UpdateProgress(dev, offset);
    }
}

/** @brief 对首地址执行 16 位行走 1/0。 @param dev 设备对象。 */
static void CheckDataBus(SdramDevice *dev)
{
    uint32_t bit;
    g_sdram_test_result.phase = SDRAM_PHASE_DATA_BUS;
    for (bit = 0U; bit < 16U; ++bit)
    {
        uint16_t one = (uint16_t)(1UL << bit);
        uint16_t zero = (uint16_t)~one;
        DevSdram_Write16(dev, 0U, one);
        CheckHalfword(dev, 0U, one);
        DevSdram_Write16(dev, 0U, zero);
        CheckHalfword(dev, 0U, zero);
    }
}

/** @brief 初始化并对板载 SDRAM 执行全区测试。 @return 全部通过时返回 true。
 * @param dev 板级装配的 SDRAM 句柄。
 */

bool AppSdramTest_Run(SdramDevice *dev)
{
    static const uint16_t patterns[] =
    {
        TEST_WORD_ZERO, TEST_WORD_ONES, TEST_WORD_ODD, TEST_WORD_EVEN
    };
    SdramTestResult empty = {.status = SDRAM_TEST_NOT_RUN};
    uint32_t i;

    g_sdram_test_result = empty;
    g_sdram_test_result.status = SDRAM_TEST_INITIALIZING;
    if (dev == NULL)
    {
        g_sdram_test_result.status = SDRAM_TEST_INIT_FAILED;
        return false;
    }
    g_sdram_test_result.start_address = DevSdram_BaseAddress(dev);
    g_sdram_test_result.end_address = DevSdram_BaseAddress(dev) + DevSdram_SizeBytes(dev) - 1U;
    g_sdram_test_result.current_address = DevSdram_BaseAddress(dev);
    g_sdram_test_result.total_bytes = DevSdram_SizeBytes(dev);
    g_sdram_test_result.init_result = DevSdram_Init(dev);
    if (g_sdram_test_result.init_result != SDRAM_INIT_OK)
    {
        g_sdram_test_result.status = SDRAM_TEST_INIT_FAILED;
        return false;
    }

    g_sdram_test_result.status = SDRAM_TEST_RUNNING;
    CheckDataBus(dev);
    for (i = 0U; i < sizeof(patterns) / sizeof(patterns[0]); ++i)
    {
        (void)FillAndVerify(dev, SDRAM_PHASE_PATTERN, patterns[i], 0U);
    }
    /* 两轮索引图样合并区分 32 MiB 中全部 24 位半字地址。 */
    (void)FillAndVerify(dev, SDRAM_PHASE_ADDRESS_LOW, TEST_WORD_ZERO, 0U);
    (void)FillAndVerify(dev, SDRAM_PHASE_ADDRESS_HIGH, TEST_WORD_ZERO, 0U);
    CheckMarch(dev);
    CheckByteLanes(dev);
    if (!FillAndVerify(dev, SDRAM_PHASE_RETENTION, TEST_WORD_ODD, TEST_RETENTION_US) ||
        !FillAndVerify(dev, SDRAM_PHASE_RETENTION, TEST_WORD_EVEN, TEST_RETENTION_US))
    {
        g_sdram_test_result.status = SDRAM_TEST_WAIT_FAILED;
        return false;
    }
    (void)FillAndVerify(dev, SDRAM_PHASE_FINAL_ZERO, TEST_WORD_ZERO, 0U);
    g_sdram_test_result.current_address = DevSdram_BaseAddress(dev) + DevSdram_SizeBytes(dev) - TEST_HALFWORD_BYTES;
    g_sdram_test_result.refresh_error = DevSdram_RefreshFailed(dev);
    g_sdram_test_result.status = (g_sdram_test_result.error_count == 0U &&
                                  !g_sdram_test_result.refresh_error)
                                 ? SDRAM_TEST_PASS : SDRAM_TEST_FAIL;
    return g_sdram_test_result.status == SDRAM_TEST_PASS;
}
