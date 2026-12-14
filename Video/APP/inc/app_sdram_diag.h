#ifndef APP_SDRAM_DIAG_H
#define APP_SDRAM_DIAG_H

#include "device_sdram.h"

#define SDRAM_DIAG_DATA_BITS 16U
#define SDRAM_DIAG_SAMPLES   8U

typedef enum
{
    SDRAM_DIAG_NOT_RUN,
    SDRAM_DIAG_RUNNING,
    SDRAM_DIAG_DONE
} SdramDiagStatus;

/** @brief 一种 FMC 条件下的可读故障记录，数据位 bit n 对应 DQn。 */
typedef struct
{
    uint32_t init_result; /**< SdramInitResult 状态编码。 */
    uint32_t word_errors; /**< 固定图样及 walking 检测的读值错误次数。 */
    uint32_t word_checks; /**< 读值比较总次数。 */
    uint32_t address_alias; /**< 已复现双向串扰的 CPU 字节地址位。 */
    uint16_t stuck_high; /**< 有效图样中从未读到低电平的位。 */
    uint16_t stuck_low; /**< 有效图样中从未读到高电平的位。 */
    uint16_t unstable; /**< 对同一位置连续读回时变化的位。 */
    uint16_t bias_follow; /**< 所有采样地址均随弱上下拉翻转的位。 */
    uint16_t bias_any; /**< 至少一个采样地址随弱上下拉翻转的位。 */
    uint16_t bias_ok; /**< 为真表示弱偏置试验完成。 */
    uint16_t byte_errors; /**< 字节写入后读错的位。 */
    uint16_t address_checked; /**< 为真表示有效完成地址串扰测试。 */
    uint16_t zero_reads[SDRAM_DIAG_SAMPLES]; /**< 全零图样的首个读值。 */
    uint16_t ones_reads[SDRAM_DIAG_SAMPLES]; /**< 全一图样的首个读值。 */
    uint16_t up_reads[SDRAM_DIAG_SAMPLES]; /**< 加弱上拉时的读回值。 */
    uint16_t down_reads[SDRAM_DIAG_SAMPLES]; /**< 加弱下拉时的读回值。 */
    uint16_t low_to_high[SDRAM_DIAG_DATA_BITS]; /**< 每位期望 0 实测 1 的次数。 */
    uint16_t high_to_low[SDRAM_DIAG_DATA_BITS]; /**< 每位期望 1 实测 0 的次数。 */
} SdramDiagTrial;

/** @brief 片内 RAM 报告，可在 Keil Watch 展开。 */
typedef struct
{
    uint32_t signature; /**< 固定为 0x53445244，表明读到本版本诊断结构。 */
    uint32_t status; /**< SdramDiagStatus，完成后为 SDRAM_DIAG_DONE。 */
    uint32_t trials_done; /**< 已记录条件数。 */
    uint32_t baseline_pass; /**< 默认条件下小范围检测通过时为 1。 */
    SdramDiagTrial trial[SDRAM_TRIAL_COUNT]; /**< 顺序与 SdramTrial 一致。 */
} SdramDiagReport;

extern volatile SdramDiagReport g_sdram_diag;

/** @brief 独占 SDRAM 执行快速诊断。 @return 默认条件无数据错误时返回 true。 */
bool AppSdramDiag_Run(SdramDevice *dev);

#endif
