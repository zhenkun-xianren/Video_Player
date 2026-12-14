#ifndef APP_NOR_FULL_TEST_H
#define APP_NOR_FULL_TEST_H

#include "dev_board_io.h"


#define NOR_FULL_SECTORS    (DEV_NOR_SIZE_BYTES / DEV_NOR_SECTOR_BYTES)
#define NOR_FULL_RUN_KEY    0x4E4F5246UL

typedef enum
{
    NOR_FULL_INIT,
    NOR_FULL_IDENTIFY,
    NOR_FULL_READ_ORIGINAL,
    NOR_FULL_WAIT_REQUEST,
    NOR_FULL_SAVE_SECTOR,
    NOR_FULL_TEST_ERASE,
    NOR_FULL_TEST_PROGRAM,
    NOR_FULL_TEST_VERIFY,
    NOR_FULL_CHECK_ALIAS,
    NOR_FULL_RESTORE_ERASE,
    NOR_FULL_RESTORE_PROGRAM,
    NOR_FULL_RESTORE_VERIFY,
    NOR_FULL_VERIFY_ORIGINAL,
    NOR_FULL_DONE,
    NOR_FULL_STOPPED
} NorFullStage;

typedef enum
{
    NOR_FULL_NO_ERROR,
    NOR_FULL_INIT_FAILED,
    NOR_FULL_WRONG_CHIP,
    NOR_FULL_CHECKSUM_CHANGED,
    NOR_FULL_FMC_OPERATION_FAILED,
    NOR_FULL_DATA_MISMATCH,
    NOR_FULL_ADDRESS_ALIAS,
    NOR_FULL_PROTECTED_SECTOR
} NorFullError;

typedef struct
{
    uint32_t stage;
    uint32_t error;
    uint32_t address;
    uint32_t expected;
    uint32_t actual;
    uint32_t operation_result;
    uint32_t flash_status;
} NorFullIssue;

typedef struct
{
    uint32_t stage;
    uint32_t sector;
    uint32_t captured_sectors;
    uint32_t tested_sectors;
    uint32_t restored_sectors;
    uint32_t original_verified_sectors;
    uint32_t protected_sectors;
    uint32_t elapsed_ms;
    NorInfo info;
    NorFullIssue test_issue;
    NorFullIssue restore_issue;
} NorFullReport;

extern volatile NorFullReport g_nor_full_report;
/** @brief CRC-32/ISO-HDLC over each original 128 KiB sector, in sector order. */
extern volatile uint32_t g_nor_full_crc[NOR_FULL_SECTORS];
/** @brief Write NOR_FULL_RUN_KEY after validating the off-board backup against g_nor_full_crc. */
extern volatile uint32_t g_nor_full_request;

void AppNorFullTest_Run(NorDevice *nor, RuntimeDevice *runtime);

#endif
