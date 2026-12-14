#include "app_nor_full_test.h"

static NorDevice *s_nor;
static RuntimeDevice *s_runtime;

#define WORD_BYTES         2U
#define PAGE_BYTES         (DEV_NOR_BUFFER_WORDS * WORD_BYTES)
#define SECTOR_WORDS       (DEV_NOR_SECTOR_BYTES / WORD_BYTES)
#define CRC32_POLYNOMIAL   0xEDB88320UL

typedef enum
{
    DATA_BLANK,
    DATA_PATTERN,
    DATA_ORIGINAL
} NorData;

volatile NorFullReport g_nor_full_report;
volatile uint32_t g_nor_full_crc[NOR_FULL_SECTORS];
volatile uint32_t g_nor_full_request;

static uint16_t s_backup[SECTOR_WORDS];
static uint16_t s_head[NOR_FULL_SECTORS];
static bool s_writable[NOR_FULL_SECTORS];
static uint32_t s_crc_table[256];

static void PrepareCrc(void)
{
    for (uint32_t index = 0U; index < 256U; ++index)
    {
        uint32_t crc = index;
        for (unsigned bit = 0U; bit < 8U; ++bit)
        {
            crc = (crc >> 1U) ^ ((crc & 1U) != 0U ? CRC32_POLYNOMIAL : 0U);
        }
        s_crc_table[index] = crc;
    }
}

static uint32_t AddWord(uint32_t crc, uint16_t word)
{
    crc = (crc >> 8U) ^ s_crc_table[(crc ^ word) & 0xFFU];
    return (crc >> 8U) ^ s_crc_table[(crc ^ (word >> 8U)) & 0xFFU];
}

/**
 * @brief 计算当前扇区的内容校验值。
 * @param base 扇区起始字节偏移。
 * @return 当前扇区的 CRC 值。
 */

static uint32_t SectorCrc(uint32_t base)
{
    uint32_t crc = UINT32_MAX;
    for (uint32_t pos = 0U; pos < DEV_NOR_SECTOR_BYTES; pos += WORD_BYTES)
    {
        crc = AddWord(crc, DevNor_ReadWord(s_nor, base + pos));
    }
    return ~crc;
}

/**
 * @brief 记录诊断中的第一个错误。
 * @param issue 用于记录失败细节的报告。
 * @param error 诊断报告中的错误类别。
 * @param offset 相对介质起始地址的字节偏移。
 * @param expected 预期读回值。
 * @param actual 实际读到的值。
 * @param result NOR 设备操作结果。
 * @param status 介质返回的原始状态字。
 * @return 返回 false 以向调用方传递失败。
 */

static bool RecordIssue(volatile NorFullIssue *issue, NorFullError error, uint32_t offset,
                        uint32_t expected, uint32_t actual, NorResult result, uint32_t status)
{
    if (issue->error == NOR_FULL_NO_ERROR)
    {
        *issue = (NorFullIssue){
            .stage = g_nor_full_report.stage, .error = error,
            .address = DEV_NOR_BASE_ADDRESS + offset, .expected = expected, .actual = actual,
            .operation_result = result, .flash_status = status
        };
    }
    return false;
}

/* The first word always changes so another sector aliased to this one can be detected. */
static uint16_t Pattern(uint32_t base, uint32_t pos)
{
    uint32_t word = (base + pos) / WORD_BYTES;
    return pos == 0U ? (uint16_t)~s_backup[0] :
                     (uint16_t)(word ^ ((word >> 16U) * 0x1327U) ^ 0xA55AU);
}

/**
 * @brief 读出并缓存扇区原始内容，同时判断扇区是否为空。
 * @param sector 扇区编号，从零开始。
 * @param empty 输出扇区是否全为擦除态。
 * @return 该扇区已成功备份时为 true。
 */

static bool SaveSector(uint32_t sector, bool *empty)
{
    uint32_t base = sector * DEV_NOR_SECTOR_BYTES;
    uint32_t crc = UINT32_MAX;
    uint16_t combined = UINT16_MAX;
    g_nor_full_report.stage = NOR_FULL_SAVE_SECTOR;
    for (uint32_t i = 0U; i < SECTOR_WORDS; ++i)
    {
        uint16_t value = DevNor_ReadWord(s_nor, base + i * WORD_BYTES);
        s_backup[i] = value;
        crc = AddWord(crc, value);
        combined &= value;
    }
    *empty = combined == UINT16_MAX;
    return ~crc == g_nor_full_crc[sector] ||
           RecordIssue(&g_nor_full_report.test_issue, NOR_FULL_CHECKSUM_CHANGED, base,
                       g_nor_full_crc[sector], ~crc, DEV_NOR_OK, 0U);
}

/**
 * @brief 按期望的数据类型逐字验证指定扇区。
 * @param base 扇区起始字节偏移。
 * @param data 待比较或写入的数据类别。
 * @param issue 用于记录失败细节的报告。
 * @return 数据完全匹配时为 true。
 */

static bool VerifySector(uint32_t base, NorData data, volatile NorFullIssue *issue)
{
    for (uint32_t pos = 0U; pos < DEV_NOR_SECTOR_BYTES; pos += WORD_BYTES)
    {
        uint16_t expected = UINT16_MAX;
        if (data == DATA_ORIGINAL)
        {
            expected = s_backup[pos / WORD_BYTES];
        }
        else if (data == DATA_PATTERN)
        {
            expected = Pattern(base, pos);
        }
        uint16_t actual = DevNor_ReadWord(s_nor, base + pos);
        if (expected != actual)
        {
            return RecordIssue(issue, NOR_FULL_DATA_MISMATCH, base + pos,
                               expected, actual, DEV_NOR_OK, 0U);
        }
    }
    return true;
}

/**
 * @brief 擦除并核对一个对齐扇区。
 * @param base 扇区起始字节偏移。
 * @param issue 用于记录失败细节的报告。
 * @return 扇区已完成擦除和校验时为 true。
 */

static bool EraseSector(uint32_t base, volatile NorFullIssue *issue)
{
    uint32_t status = 0U;
    NorResult result = DevNor_EraseSector(s_nor, base, &status);
    if (result != DEV_NOR_OK)
    {
        return RecordIssue(issue, NOR_FULL_FMC_OPERATION_FAILED, base, 0U, 0U, result, status);
    }
    return VerifySector(base, DATA_BLANK, issue);
}

/**
 * @brief 写入并验证一个扇区的页数据。
 * @param base 扇区起始字节偏移。
 * @param data 待比较或写入的数据类别。
 * @param issue 用于记录失败细节的报告。
 * @return 页写入和数据核对均通过时为 true。
 */

static bool ProgramSector(uint32_t base, NorData data, volatile NorFullIssue *issue)
{
    uint16_t page[DEV_NOR_BUFFER_WORDS];
    for (uint32_t pos = 0U; pos < DEV_NOR_SECTOR_BYTES; pos += PAGE_BYTES)
    {
        uint16_t combined = UINT16_MAX;
        for (uint32_t i = 0U; i < DEV_NOR_BUFFER_WORDS; ++i)
        {
            uint32_t word_pos = pos + i * WORD_BYTES;
            uint16_t value = data == DATA_ORIGINAL ? s_backup[word_pos / WORD_BYTES] :
                                                    Pattern(base, word_pos);
            page[i] = value;
            combined &= value;
        }
        if (combined == UINT16_MAX)
        {
            continue;
        }
        uint32_t status = 0U;
        NorResult result = DevNor_ProgramPage(s_nor, base + pos, page, &status);
        if (result != DEV_NOR_OK)
        {
            return RecordIssue(issue, NOR_FULL_FMC_OPERATION_FAILED, base + pos,
                               0U, 0U, result, status);
        }
    }
    return true;
}

/**
 * @brief 运行指定扇区的检查并在需要时恢复原始数据。
 * @param sector 扇区编号，从零开始。
 * @param empty 输出扇区是否全为擦除态。
 * @return 测试及数据恢复均通过时为 true。
 */

static bool TestSector(uint32_t sector, bool empty)
{
    uint32_t base = sector * DEV_NOR_SECTOR_BYTES;
    volatile NorFullIssue *issue = &g_nor_full_report.test_issue;
    if (!empty)
    {
        g_nor_full_report.stage = NOR_FULL_TEST_ERASE;
        if (!EraseSector(base, issue))
        {
            return false;
        }
    }
    g_nor_full_report.stage = NOR_FULL_TEST_PROGRAM;
    if (!ProgramSector(base, DATA_PATTERN, issue))
    {
        return false;
    }
    g_nor_full_report.stage = NOR_FULL_TEST_VERIFY;
    if (!VerifySector(base, DATA_PATTERN, issue))
    {
        return false;
    }
    g_nor_full_report.stage = NOR_FULL_CHECK_ALIAS;
    for (uint32_t other = 0U; other < NOR_FULL_SECTORS; ++other)
    {
        uint32_t offset = other * DEV_NOR_SECTOR_BYTES;
        if (other != sector)
        {
            uint16_t actual = DevNor_ReadWord(s_nor, offset);
            if (actual != s_head[other])
            {
                return RecordIssue(issue, NOR_FULL_ADDRESS_ALIAS, offset, s_head[other],
                                   actual, DEV_NOR_OK, 0U);
            }
        }
    }
    return true;
}

static bool RestoreSector(uint32_t base, bool empty)
{
    volatile NorFullIssue *issue = &g_nor_full_report.restore_issue;
    g_nor_full_report.stage = NOR_FULL_RESTORE_ERASE;
    if (!EraseSector(base, issue))
    {
        return false;
    }
    if (!empty)
    {
        g_nor_full_report.stage = NOR_FULL_RESTORE_PROGRAM;
        if (!ProgramSector(base, DATA_ORIGINAL, issue))
        {
            return false;
        }
    }
    g_nor_full_report.stage = NOR_FULL_RESTORE_VERIFY;
    return VerifySector(base, DATA_ORIGINAL, issue);
}

/**
 * @brief 对涉及的扇区执行完整测试及内容恢复。
 * @return 规定的测试及恢复流程结束时为 true。
 */

static bool TestAndRestore(void)
{
    for (uint32_t sector = 0U; sector < NOR_FULL_SECTORS; ++sector)
    {
        g_nor_full_report.sector = sector;
        if (!s_writable[sector])
        {
            continue;
        }
        bool empty;
        if (!SaveSector(sector, &empty))
        {
            return false;
        }
        bool passed = TestSector(sector, empty);
        if (passed)
        {
            ++g_nor_full_report.tested_sectors;
        }
        else if (g_nor_full_report.test_issue.operation_result == DEV_NOR_TIMEOUT)
        {
            /* A timed-out device may still be busy. Stop with the original sector held in SRAM. */
            return false;
        }
        if (!RestoreSector(sector * DEV_NOR_SECTOR_BYTES, empty))
        {
            return false;
        }
        ++g_nor_full_report.restored_sectors;
        if (!passed)
        {
            return false;
        }
    }
    return true;
}

/**
 * @brief 全片复核原始数据校验值。
 * @return 所有扇区的校验值一致时为 true。
 */

static bool VerifyAllOriginal(void)
{
    g_nor_full_report.stage = NOR_FULL_VERIFY_ORIGINAL;
    for (uint32_t sector = 0U; sector < NOR_FULL_SECTORS; ++sector)
    {
        uint32_t offset = sector * DEV_NOR_SECTOR_BYTES;
        g_nor_full_report.sector = sector;
        uint32_t actual = SectorCrc(offset);
        if (actual != g_nor_full_crc[sector])
        {
            return RecordIssue(&g_nor_full_report.restore_issue, NOR_FULL_CHECKSUM_CHANGED, offset,
                               g_nor_full_crc[sector], actual, DEV_NOR_OK, 0U);
        }
        ++g_nor_full_report.original_verified_sectors;
    }
    return true;
}

/**
 * @brief 绑定诊断所需能力，运行已有的全片 NOR 检测。
 * @param nor 板级装配的 NOR 存储句柄。
 * @param runtime 提供毫秒节拍或空闲等待的设备句柄。
 */

void AppNorFullTest_Run(NorDevice *nor, RuntimeDevice *runtime)
{
    s_nor = nor;
    s_runtime = runtime;
    NorInfo info;
    volatile NorFullIssue *issue = &g_nor_full_report.test_issue;
    if (!DevNor_Init(s_nor))
    {
        (void)RecordIssue(issue, NOR_FULL_INIT_FAILED, 0U, 0U, 0U, DEV_NOR_OK, 0U);
        g_nor_full_report.stage = NOR_FULL_STOPPED;
        return;
    }
    g_nor_full_report.stage = NOR_FULL_IDENTIFY;
    bool supported = DevNor_Identify(s_nor, &info);
    g_nor_full_report.info = info;
    if (!supported)
    {
        (void)RecordIssue(issue, NOR_FULL_WRONG_CHIP, 0U, 0U, 0U, DEV_NOR_OK, 0U);
        g_nor_full_report.stage = NOR_FULL_STOPPED;
        return;
    }

    PrepareCrc();
    g_nor_full_report.stage = NOR_FULL_READ_ORIGINAL;
    for (uint32_t sector = 0U; sector < NOR_FULL_SECTORS; ++sector)
    {
        uint32_t offset = sector * DEV_NOR_SECTOR_BYTES;
        s_writable[sector] = DevNor_IsSectorWritable(s_nor, offset);
        if (!s_writable[sector])
        {
            ++g_nor_full_report.protected_sectors;
        }
        s_head[sector] = DevNor_ReadWord(s_nor, offset);
        g_nor_full_crc[sector] = SectorCrc(offset);
        ++g_nor_full_report.captured_sectors;
    }

    g_nor_full_report.stage = NOR_FULL_WAIT_REQUEST;
    while (g_nor_full_request != NOR_FULL_RUN_KEY)
    {
        DevRuntime_Idle(s_runtime);
    }
    g_nor_full_request = 0U;
    uint32_t started = DevRuntime_TickMs(s_runtime);
    bool completed = TestAndRestore();
    if (completed)
    {
        completed = VerifyAllOriginal();
        if (completed && g_nor_full_report.protected_sectors != 0U)
        {
            (void)RecordIssue(issue, NOR_FULL_PROTECTED_SECTOR, 0U, 0U,
                              g_nor_full_report.protected_sectors, DEV_NOR_OK, 0U);
            completed = false;
        }
    }
    g_nor_full_report.elapsed_ms = DevRuntime_TickMs(s_runtime) - started;
    g_nor_full_report.stage = completed ? NOR_FULL_DONE : NOR_FULL_STOPPED;
}
