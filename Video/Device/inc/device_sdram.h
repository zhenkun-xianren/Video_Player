#ifndef DEVICE_SDRAM_H
#define DEVICE_SDRAM_H

#include <stdbool.h>
#include <stdint.h>

/** @brief SDRAM 初始化结果。 */
typedef enum
{
    SDRAM_INIT_OK = 0,       /**< 控制器和芯片已就绪。 */
    SDRAM_INIT_CLOCK,        /**< 当前时钟与板级时序不兼容。 */
    SDRAM_INIT_GPIO,         /**< GPIO 或片选模拟开关配置失败。 */
    SDRAM_INIT_TIMER,        /**< 初始化延时未完成。 */
    SDRAM_INIT_CONTROLLER   /**< 控制器或访问权限配置失败。 */
} SdramInitResult;

typedef struct SdramDevice SdramDevice;

/** @brief 启动诊断的 SDRAM 访问条件。 */
typedef enum
{
    SDRAM_TRIAL_BASELINE, /**< 32 MHz，读管线 1。 */
    SDRAM_TRIAL_PIPE_0,   /**< 32 MHz，读管线 0。 */
    SDRAM_TRIAL_PIPE_2,   /**< 32 MHz，读管线 2。 */
    SDRAM_TRIAL_SLOW,     /**< 约 21.3 MHz，读管线 1。 */
    SDRAM_TRIAL_DQM_LOW,  /**< 32 MHz，DQM 强制解除两通道屏蔽，仅限半字访问。 */
    SDRAM_TRIAL_CKE_HIGH, /**< 32 MHz，CKE 固定高电平。 */
    SDRAM_TRIAL_CS_OFF,   /**< 32 MHz，初始化后禁止片选，取得未驱动的参考值。 */
    SDRAM_TRIAL_ST_REFERENCE, /**< ST 例程的 CAS 3、读突发开启和零读管线配置。 */
    SDRAM_TRIAL_COUNT
} SdramTrial;

/** @brief FMC 数据线内部弱偏置，仅用于判断读出是否受偏置影响。 */
typedef enum
{
    SDRAM_BIAS_NONE, /**< 无上下拉。 */
    SDRAM_BIAS_UP,   /**< 内部弱上拉。 */
    SDRAM_BIAS_DOWN  /**< 内部弱下拉。 */
} SdramBias;

/** @brief 内存映射 SDRAM 接口，仅用于独占访问的启动阶段。 */
/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @return 初始化结果，SDRAM_INIT_OK 表示成功。
 */
SdramInitResult DevSdram_Init(SdramDevice *self);

/**
 * @brief 读取 SDRAM 中的一个半字。
 * @param self 已装配的设备句柄。
 * @param offset 相对存储起始地址的偏移，单位字节，半字访问要求偶数偏移。
 * @return 半字读值。越界、未对齐或未就绪时为零。
 */
uint16_t DevSdram_Read16(SdramDevice *self, uint32_t offset);

/**
 * @brief 向 SDRAM 写入一个半字。
 * @param self 已装配的设备句柄。
 * @param offset 相对存储起始地址的偏移，单位字节，半字访问要求偶数偏移。
 * @param value 写入存储器的值。
 */
void DevSdram_Write16(SdramDevice *self, uint32_t offset, uint16_t value);

/**
 * @brief 向 SDRAM 写入一个字节。
 * @param self 已装配的设备句柄。
 * @param offset 相对存储起始地址的偏移，单位字节，半字访问要求偶数偏移。
 * @param value 写入存储器的值。
 */
void DevSdram_Write8(SdramDevice *self, uint32_t offset, uint8_t value);

/**
 * @brief 等待指定时长并保持 SDRAM 刷新。
 * @param self 已装配的设备句柄。
 * @param us 等待时间，单位微秒。
 * @return 操作成功时为 true。
 */
bool DevSdram_WaitUs(SdramDevice *self, uint32_t us);

/**
 * @brief 检查 SDRAM 的刷新故障。
 * @param self 已装配的设备句柄。
 * @return 检测到刷新故障或设备无效时为 true。
 */
bool DevSdram_RefreshFailed(SdramDevice *self);

/**
 * @brief 按指定试验重新初始化 SDRAM。
 * @param self 已装配的设备句柄。
 * @param trial 诊断试验编号。
 * @return 初始化结果，SDRAM_INIT_OK 表示成功。
 */
SdramInitResult DevSdram_InitTrial(SdramDevice *self, SdramTrial trial);

/**
 * @brief 设置 SDRAM 数据线的诊断偏置。
 * @param self 已装配的设备句柄。
 * @param bias 数据线的弱偏置。
 * @return 操作成功时为 true。
 */
bool DevSdram_SetBias(SdramDevice *self, SdramBias bias);

/**
 * @brief 取得用于诊断记录的存储映射起始地址。
 * @param self 已装配的设备句柄。
 * @return 以字节计的地址或容量。句柄无效时为零。
 */
uint32_t DevSdram_BaseAddress(SdramDevice *self);

/**
 * @brief 取得可访问的存储器容量。
 * @param self 已装配的设备句柄。
 * @return 以字节计的地址或容量。句柄无效时为零。
 */
uint32_t DevSdram_SizeBytes(SdramDevice *self);



#endif
