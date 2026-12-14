#ifndef APP_NOR_FLASH_H
#define APP_NOR_FLASH_H

#include "dev_board_io.h"


#define NOR_FLASH_TEST_OFFSET   0x01980000UL
#define NOR_FLASH_TEST_BASE     (DEV_NOR_BASE_ADDRESS + NOR_FLASH_TEST_OFFSET)
#define NOR_FLASH_TEST_BYTES    (1024UL * 1024UL)
#define NOR_FLASH_TEST_RUN_KEY  0x4E4F5231UL

typedef enum
{
    NOR_TEST_INIT,
    NOR_TEST_IDENTIFY,
    NOR_TEST_CHECK_PROTECTION,
    NOR_TEST_CHECK_BLANK,
    NOR_TEST_WAIT_REQUEST,
    NOR_TEST_PROGRAM,
    NOR_TEST_VERIFY_DATA,
    NOR_TEST_ERASE,
    NOR_TEST_VERIFY_ERASE,
    NOR_TEST_DONE
} NorTestStage;

typedef enum
{
    NOR_TEST_NO_ERROR,
    NOR_TEST_INIT_FAILED,
    NOR_TEST_UNSUPPORTED_FLASH,
    NOR_TEST_PROTECTED,
    NOR_TEST_NOT_BLANK,
    NOR_TEST_PROGRAM_FAILED,
    NOR_TEST_DATA_MISMATCH,
    NOR_TEST_ERASE_FAILED,
    NOR_TEST_ERASE_MISMATCH
} NorTestError;

/** @brief 供 Keil Watch/SWD 读取。失败时 stage 保留出错步骤。 */
typedef struct
{
    uint32_t stage;           /**< NorTestStage。 */
    uint32_t error;           /**< NorTestError。 */
    uint32_t base_address;
    uint32_t test_bytes;
    NorInfo flash;
    uint32_t fault_address;
    uint32_t expected;
    uint32_t actual;
    uint32_t operation_result; /**< NorResult。 */
    uint32_t nor_status;
    uint32_t programmed_bytes;
    uint32_t verified_bytes;
    uint32_t erased_sectors;
    uint32_t blank_verified_bytes;
    uint32_t elapsed_ms;
} NorFlashTestReport;

extern volatile NorFlashTestReport g_nor_flash_test;
/** @brief 预检通过后，通过调试器写入 NOR_FLASH_TEST_RUN_KEY 开始一次擦写。 */
extern volatile uint32_t g_nor_flash_test_request;

void AppNorFlash_Run(NorDevice *nor, RuntimeDevice *runtime);

#endif
