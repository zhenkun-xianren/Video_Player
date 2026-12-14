#include "device_sdram_impl.h"
#include "port_video_devices.h"
#include "bsp_sdram.h"
#include <stddef.h>

/** @brief 转换 BSP 返回值。 @param status 板级状态。 @return 设备初始化结果。 */
static SdramInitResult MapInitStatus(BspSdramStatus status)
{
    switch (status)
    {
        case BSP_SDRAM_OK: return SDRAM_INIT_OK;
        case BSP_SDRAM_CLOCK_ERROR: return SDRAM_INIT_CLOCK;
        case BSP_SDRAM_GPIO_ERROR: return SDRAM_INIT_GPIO;
        case BSP_SDRAM_TIMER_ERROR: return SDRAM_INIT_TIMER;
        case BSP_SDRAM_CONTROLLER_ERROR: return SDRAM_INIT_CONTROLLER;
    }
    return SDRAM_INIT_CONTROLLER;
}

/** @brief 初始化固定板载 SDRAM。 @param self 板载对象。 @return 设备初始化结果。 */
static SdramInitResult PortSdram_Init(SdramDevice *self)
{
    (void)self;
    return MapInitStatus(BspSdram_Init());
}

/** @brief 初始化诊断配置。 @param self 板载对象。 @param trial 试验编号。
 *  @return 设备初始化结果。 */
static SdramInitResult PortSdram_InitTrial(SdramDevice *self, SdramTrial trial)
{
    static const BspSdramConfig configs[SDRAM_TRIAL_COUNT] =
    {
        {2U, 1U, false, false, false, false}, {2U, 0U, false, false, false, false},
        {2U, 2U, false, false, false, false}, {3U, 1U, false, false, false, false},
        {2U, 1U, true, false, false, false}, {2U, 1U, false, true, false, false},
        {2U, 1U, false, false, true, false}, {2U, 0U, false, false, false, true}
    };
    (void)self;
    return (unsigned)trial < SDRAM_TRIAL_COUNT
           ? MapInitStatus(BspSdram_Configure(&configs[trial])) : SDRAM_INIT_CONTROLLER;
}

/** @brief 切换诊断弱偏置。 @param self 板载对象。 @param bias 偏置方向。
 *  @return 硬件配置并稳定时返回 true。 */
static bool PortSdram_SetBias(SdramDevice *self, SdramBias bias)
{
    enum { GPIO_PULL_NONE, GPIO_PULL_UP, GPIO_PULL_DOWN };
    (void)self;
    switch (bias)
    {
        case SDRAM_BIAS_NONE: return BspSdram_SetDataPulls(GPIO_PULL_NONE);
        case SDRAM_BIAS_UP: return BspSdram_SetDataPulls(GPIO_PULL_UP);
        case SDRAM_BIAS_DOWN: return BspSdram_SetDataPulls(GPIO_PULL_DOWN);
    }
    return false;
}

/** @brief 读取 16 位数据。 @param self 板载对象。 @param offset 对齐字节偏移。
 *  @return 半字读值。 */
static uint16_t PortSdram_Read16(SdramDevice *self, uint32_t offset)
{
    (void)self;
    return BspSdram_Read16(offset);
}

/** @brief 写入 16 位数据。 @param self 板载对象。 @param offset 对齐字节偏移。
 *  @param value 半字写值。 */
static void PortSdram_Write16(SdramDevice *self, uint32_t offset, uint16_t value)
{
    (void)self;
    BspSdram_Write16(offset, value);
}

/** @brief 写入 8 位数据。 @param self 板载对象。 @param offset 字节偏移。
 *  @param value 字节写值。 */
static void PortSdram_Write8(SdramDevice *self, uint32_t offset, uint8_t value)
{
    (void)self;
    BspSdram_Write8(offset, value);
}

/** @brief 等待数据保持时间。 @param self 板载对象。 @param us 微秒数。
 *  @return 成功等待时返回 true。 */
static bool PortSdram_WaitUs(SdramDevice *self, uint32_t us)
{
    (void)self;
    return BspSdram_WaitUs(us);
}

/** @brief 查询刷新错误。 @param self 板载对象。 @return 已检测错误时返回 true。 */
static bool PortSdram_RefreshFailed(SdramDevice *self)
{
    (void)self;
    return BspSdram_RefreshFailed();
}

typedef struct
{
    SdramDevice device;
} PortSdram;

static PortSdram s_port_sdram;

static const SdramDeviceOps s_ops =
{
    .init = PortSdram_Init,
    .read16 = PortSdram_Read16,
    .write16 = PortSdram_Write16,
    .write8 = PortSdram_Write8,
    .wait_us = PortSdram_WaitUs,
    .refresh_failed = PortSdram_RefreshFailed,
    .init_trial = PortSdram_InitTrial,
    .set_bias = PortSdram_SetBias
};

/**
 * @brief 装配 FMC 上的 SDRAM 诊断能力。
 * @param base 板载 SDRAM 的映射字节地址。
 * @param size 可用容量，单位字节。
 * @return 持久 SDRAM 句柄。
 */
SdramDevice *PortSdram_Bind(uint32_t base, uint32_t size)
{
    DevSdram_BindBase(&s_port_sdram.device, &s_ops, base, size);
    return &s_port_sdram.device;
}
