#ifndef APP_SDRAM_TEST_H
#define APP_SDRAM_TEST_H

#include "device_sdram.h"

typedef enum
{
    SDRAM_TEST_NOT_RUN = 0, /**< 尚未开始。 */
    SDRAM_TEST_INITIALIZING, /**< 初始化设备。 */
    SDRAM_TEST_RUNNING,      /**< 正在检查。 */
    SDRAM_TEST_PASS,         /**< 全容量检查完成，未发现错误。 */
    SDRAM_TEST_FAIL,         /**< 全容量检查完成，发现错误。 */
    SDRAM_TEST_INIT_FAILED,  /**< 初始化失败，未开始访问 SDRAM。 */
    SDRAM_TEST_WAIT_FAILED   /**< 保持阶段计时失败，检查未完成。 */
} SdramTestStatus;

typedef enum
{
    SDRAM_PHASE_NONE = 0,
    SDRAM_PHASE_DATA_BUS,
    SDRAM_PHASE_PATTERN,
    SDRAM_PHASE_ADDRESS_LOW,
    SDRAM_PHASE_ADDRESS_HIGH,
    SDRAM_PHASE_MARCH,
    SDRAM_PHASE_BYTE_LANES,
    SDRAM_PHASE_RETENTION,
    SDRAM_PHASE_FINAL_ZERO
} SdramTestPhase;

/** @brief 一次读回失败的现场信息。 */
typedef struct
{
    uint32_t address;     /**< CPU 字节地址。 */
    SdramTestPhase phase; /**< 出错阶段。 */
    uint16_t expected;    /**< 16 位期望值。 */
    uint16_t actual;      /**< 16 位实际值。 */
    uint16_t bit_mask;    /**< 出错位，expected XOR actual。 */
} SdramTestError;

/** @brief 调试器可观察的全容量检查报告。 */
typedef struct
{
    SdramTestStatus status;    /**< 完成时最后更新的结果。 */
    SdramInitResult init_result; /**< 设备初始化状态。 */
    SdramTestPhase phase;      /**< 当前检查阶段。 */
    uint32_t start_address;    /**< 被测区起始地址。 */
    uint32_t end_address;      /**< 被测区最后一个字节地址。 */
    uint32_t total_bytes;      /**< 计划检测容量，单位字节。 */
    uint32_t completed_bytes;  /**< 最终逐地址校验已扫描的字节数。 */
    uint32_t current_address;  /**< 当前扫描地址，周期性更新。 */
    uint32_t error_count;      /**< 读值不符的次数，允许同址累计。 */
    bool refresh_error;        /**< FMC 捕获到刷新错误。 */
    SdramTestError first_error; /**< 首次读值不符的详情。 */
    SdramTestError last_error;  /**< 末次读值不符的详情。 */
} SdramTestResult;

/** @brief 常驻片内 RAM，供 Keil Watch 观察。 */
extern volatile SdramTestResult g_sdram_test_result;

/** @brief 开机独占并覆盖全部 SDRAM。 @return 全部测试通过时返回 true。 */
bool AppSdramTest_Run(SdramDevice *dev);

#endif
