#include "app_nor_flash.h"

static NorDevice *s_nor;
static RuntimeDevice *s_runtime;

_Static_assert(NOR_FLASH_TEST_BYTES % DEV_NOR_SECTOR_BYTES == 0U, "Test range must use whole sectors");
_Static_assert(NOR_FLASH_TEST_OFFSET % DEV_NOR_SECTOR_BYTES == 0U, "Test base must be sector-aligned");
_Static_assert(NOR_FLASH_TEST_OFFSET + NOR_FLASH_TEST_BYTES <= DEV_NOR_SIZE_BYTES,
               "Test range exceeds NOR capacity");

volatile NorFlashTestReport g_nor_flash_test;
volatile uint32_t g_nor_flash_test_request;

static uint16_t Pattern(uint32_t offset)
{
    uint32_t word = offset / 2U;
    return (uint16_t)(word ^ ((word >> 16U) * 0x1327U) ^ 0xA55AU);
}

/**
 * @brief 核对 NOR 内容与期望数据，并在不匹配时记录首个位置。
 * @param blank 为 true 时核对擦除态，为 false 时核对测试数据。
 * @param error 诊断报告中的错误类别。
 * @param verified_bytes 已核对的字节数输出。
 * @return 数据匹配时为 true。
 */

static bool VerifyArray(bool blank, NorTestError error, volatile uint32_t *verified_bytes)
{
    for (uint32_t offset = 0U; offset < NOR_FLASH_TEST_BYTES; offset += 2U)
    {
        uint16_t expected = blank ? UINT16_MAX : Pattern(offset);
        uint16_t actual = DevNor_ReadWord(s_nor, NOR_FLASH_TEST_OFFSET + offset);
        if (actual != expected)
        {
            *verified_bytes = offset;
            g_nor_flash_test.fault_address = NOR_FLASH_TEST_BASE + offset;
            g_nor_flash_test.expected = expected;
            g_nor_flash_test.actual = actual;
            g_nor_flash_test.error = error;
            return false;
        }
    }
    *verified_bytes = NOR_FLASH_TEST_BYTES;
    return true;
}

/**
 * @brief 确认目标扇区的擦写条件。
 * @return 目标可擦写时为 true。
 */

static bool CheckWritable(void)
{
    g_nor_flash_test.stage = NOR_TEST_CHECK_PROTECTION;
    for (uint32_t offset = 0U; offset < NOR_FLASH_TEST_BYTES; offset += DEV_NOR_SECTOR_BYTES)
    {
        if (!DevNor_IsSectorWritable(s_nor, NOR_FLASH_TEST_OFFSET + offset))
        {
            g_nor_flash_test.fault_address = NOR_FLASH_TEST_BASE + offset;
            g_nor_flash_test.error = NOR_TEST_PROTECTED;
            return false;
        }
    }
    g_nor_flash_test.stage = NOR_TEST_CHECK_BLANK;
    return VerifyArray(true, NOR_TEST_NOT_BLANK, &g_nor_flash_test.blank_verified_bytes);
}

/**
 * @brief 记录 NOR 操作的结果和底层状态。
 * @param result NOR 设备操作结果。
 * @param status 介质返回的原始状态字。
 * @param offset 相对介质起始地址的字节偏移。
 * @param error 诊断报告中的错误类别。
 * @return 设备操作成功时为 true。
 */

static bool CheckOperation(NorResult result, uint32_t status, uint32_t offset, NorTestError error)
{
    g_nor_flash_test.nor_status = status;
    g_nor_flash_test.operation_result = result;
    if (result == DEV_NOR_OK)
    {
        return true;
    }
    g_nor_flash_test.fault_address = NOR_FLASH_TEST_BASE + offset;
    g_nor_flash_test.error = error;
    return false;
}

/**
 * @brief 写入测试数据并核对完整读回结果。
 * @return 编程和读回核对均成功时为 true。
 */

static bool ProgramAndVerify(void)
{
    uint16_t page[DEV_NOR_BUFFER_WORDS];
    const uint32_t page_bytes = sizeof(page);
    g_nor_flash_test.stage = NOR_TEST_PROGRAM;
    for (uint32_t offset = 0U; offset < NOR_FLASH_TEST_BYTES; offset += page_bytes)
    {
        for (uint32_t i = 0U; i < DEV_NOR_BUFFER_WORDS; ++i)
        {
            page[i] = Pattern(offset + i * 2U);
        }

        uint32_t status = 0U;
        NorResult result = DevNor_ProgramPage(s_nor, NOR_FLASH_TEST_OFFSET + offset, page, &status);
        if (!CheckOperation(result, status, offset, NOR_TEST_PROGRAM_FAILED))
        {
            return false;
        }
        g_nor_flash_test.programmed_bytes = offset + page_bytes;
    }
    g_nor_flash_test.stage = NOR_TEST_VERIFY_DATA;
    return VerifyArray(false, NOR_TEST_DATA_MISMATCH, &g_nor_flash_test.verified_bytes);
}

/**
 * @brief 擦除测试区域并核对白片内容。
 * @return 擦除和白片校验均通过时为 true。
 */

static bool EraseAndVerify(void)
{
    g_nor_flash_test.stage = NOR_TEST_ERASE;
    for (uint32_t offset = 0U; offset < NOR_FLASH_TEST_BYTES; offset += DEV_NOR_SECTOR_BYTES)
    {
        uint32_t status = 0U;
        NorResult result = DevNor_EraseSector(s_nor, NOR_FLASH_TEST_OFFSET + offset, &status);
        if (!CheckOperation(result, status, offset, NOR_TEST_ERASE_FAILED))
        {
            return false;
        }
        ++g_nor_flash_test.erased_sectors;
    }
    g_nor_flash_test.stage = NOR_TEST_VERIFY_ERASE;
    return VerifyArray(true, NOR_TEST_ERASE_MISMATCH, &g_nor_flash_test.blank_verified_bytes);
}

/**
 * @brief 经板级注入的 NOR 设备运行已设定的擦写诊断。
 * @param nor 板级装配的 NOR 存储句柄。
 * @param runtime 提供毫秒节拍或空闲等待的设备句柄。
 */

void AppNorFlash_Run(NorDevice *nor, RuntimeDevice *runtime)
{
    s_nor = nor;
    s_runtime = runtime;
    g_nor_flash_test.base_address = NOR_FLASH_TEST_BASE;
    g_nor_flash_test.test_bytes = NOR_FLASH_TEST_BYTES;
    if (!DevNor_Init(s_nor))
    {
        g_nor_flash_test.error = NOR_TEST_INIT_FAILED;
        return;
    }
    g_nor_flash_test.stage = NOR_TEST_IDENTIFY;
    NorInfo info;
    bool supported = DevNor_Identify(s_nor, &info);
    g_nor_flash_test.flash = info;
    if (!supported)
    {
        g_nor_flash_test.error = NOR_TEST_UNSUPPORTED_FLASH;
        return;
    }
    if (!CheckWritable())
    {
        return;
    }

    g_nor_flash_test.stage = NOR_TEST_WAIT_REQUEST;
    while (g_nor_flash_test_request != NOR_FLASH_TEST_RUN_KEY)
    {
        DevRuntime_Idle(s_runtime);
    }
    g_nor_flash_test_request = 0U;

    uint32_t begin = DevRuntime_TickMs(s_runtime);
    g_nor_flash_test.blank_verified_bytes = 0U;
    bool passed = CheckWritable() && ProgramAndVerify();
    if (passed)
    {
        g_nor_flash_test.blank_verified_bytes = 0U;
        passed = EraseAndVerify();
    }
    g_nor_flash_test.elapsed_ms = DevRuntime_TickMs(s_runtime) - begin;
    if (passed)
    {
        g_nor_flash_test.stage = NOR_TEST_DONE;
    }
}
