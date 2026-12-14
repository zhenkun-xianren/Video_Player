#include "bsp_sdram.h"
#include "bsp_gpio.h"
#include "bsp_video.h"
#include "stm32h7xx.h"
#include <stddef.h>

/* 基础诊断使用 HSI 64 MHz，视频用独立 PLL2R 驱动 FMC。 */
#define DIAGNOSTIC_HCLK_HZ     64000000UL
#define SDRAM_REFRESH_ROWS     8192UL
#define SDRAM_REFRESH_PERIOD_MS 64UL
#define FMC_REFRESH_MARGIN      20UL
#define FMC_MPU_REGION          1UL
#define FMC_MPU_SIZE_32M        24UL
#define MPU_PRIVILEGED_RW       1UL
#define STARTUP_WAIT_US      1000U
#define COMMAND_WAIT_US        10U
#define MAX_WAIT_US        100000U
#define DWT_UNLOCK_KEY     0xC5ACCE55UL
#define FMC_HCLK_SELECT         0UL
#define FMC_SDRAM_BANK_INDEX    0U
#define SDRAM_NORMAL_MODE       0UL
#define SDRAM_START_REFRESHES   8UL
#define GPIO_PULL_FIELD        3UL
#define GPIO_PULL_SETTLE_US  100U
/* DQ0–3、DQ13–15 在 PD0/1/8/9/10/14/15，DQ4–12 在 PE7–15。 */
#define DQ_PD_FIELDS  ((GPIO_PULL_FIELD << 0U) | (GPIO_PULL_FIELD << 2U) | \
                       (GPIO_PULL_FIELD << 16U) | (GPIO_PULL_FIELD << 18U) | \
                       (GPIO_PULL_FIELD << 20U) | (GPIO_PULL_FIELD << 28U) | \
                       (GPIO_PULL_FIELD << 30U))
#define DQ_PE_FIELDS  (0x3FFFFUL << 14U)
#define DQ_PULL_REPLICATE 0x55555555UL

/* SDRAM 器件模式：顺序突发长度 1、标准模式、单次写突发。 */
#define SDRAM_MR_CAS_POS       4U
#define SDRAM_CAS_BASELINE    2UL
#define SDRAM_CAS_REFERENCE   3UL
#define SDRAM_MR_SINGLE_WRITE  (1UL << 9U)

/** @brief RM0433 定义的 SDRAM 初始化命令模式。 */
typedef enum
{
    FMC_CMD_CLOCK_ENABLE = 1,
    FMC_CMD_PRECHARGE_ALL = 2,
    FMC_CMD_AUTO_REFRESH = 3,
    FMC_CMD_LOAD_MODE = 4
} SdramCommand;

/** @brief 引脚表中一个 FMC 复用脚。 */
typedef struct
{
    BspGpioPortId port; /**< GPIO 端口编号。 */
    unsigned pin;      /**< 端口内脚号。 */
} SdramPin;

static const SdramPin s_bus_pins[] =
{
    {BSP_GPIO_PORT_F, 0U}, /* FMC_A0 */
    {BSP_GPIO_PORT_F, 1U}, /* FMC_A1 */
    {BSP_GPIO_PORT_F, 2U}, /* FMC_A2 */
    {BSP_GPIO_PORT_F, 3U}, /* FMC_A3 */
    {BSP_GPIO_PORT_F, 4U}, /* FMC_A4 */
    {BSP_GPIO_PORT_F, 5U}, /* FMC_A5 */
    {BSP_GPIO_PORT_F, 12U}, /* FMC_A6 */
    {BSP_GPIO_PORT_F, 13U}, /* FMC_A7 */
    {BSP_GPIO_PORT_F, 14U}, /* FMC_A8 */
    {BSP_GPIO_PORT_F, 15U}, /* FMC_A9 */
    {BSP_GPIO_PORT_G, 0U}, /* FMC_A10 */
    {BSP_GPIO_PORT_G, 1U}, /* FMC_A11 */
    {BSP_GPIO_PORT_G, 2U}, /* FMC_A12 */
    {BSP_GPIO_PORT_G, 4U}, /* FMC_BA0 */
    {BSP_GPIO_PORT_G, 5U}, /* FMC_BA1 */
    {BSP_GPIO_PORT_D, 14U}, /* FMC_D0 */
    {BSP_GPIO_PORT_D, 15U}, /* FMC_D1 */
    {BSP_GPIO_PORT_D, 0U}, /* FMC_D2 */
    {BSP_GPIO_PORT_D, 1U}, /* FMC_D3 */
    {BSP_GPIO_PORT_E, 7U}, /* FMC_D4 */
    {BSP_GPIO_PORT_E, 8U}, /* FMC_D5 */
    {BSP_GPIO_PORT_E, 9U}, /* FMC_D6 */
    {BSP_GPIO_PORT_E, 10U}, /* FMC_D7 */
    {BSP_GPIO_PORT_E, 11U}, /* FMC_D8 */
    {BSP_GPIO_PORT_E, 12U}, /* FMC_D9 */
    {BSP_GPIO_PORT_E, 13U}, /* FMC_D10 */
    {BSP_GPIO_PORT_E, 14U}, /* FMC_D11 */
    {BSP_GPIO_PORT_E, 15U}, /* FMC_D12 */
    {BSP_GPIO_PORT_D, 8U}, /* FMC_D13 */
    {BSP_GPIO_PORT_D, 9U}, /* FMC_D14 */
    {BSP_GPIO_PORT_D, 10U}, /* FMC_D15 */
    {BSP_GPIO_PORT_G, 8U}, /* FMC_SDCLK */
    {BSP_GPIO_PORT_F, 11U}, /* FMC_SDNRAS */
    {BSP_GPIO_PORT_G, 15U}, /* FMC_SDNCAS */
    {BSP_GPIO_PORT_C, 0U}, /* FMC_SDNWE */
};

static const SdramPin s_select = {BSP_GPIO_PORT_C, 2U};   /* PC2_C / SDNE0 */
static const SdramPin s_cke    = {BSP_GPIO_PORT_H, 2U};   /* SDCKE0 */
static const SdramPin s_ldqm   = {BSP_GPIO_PORT_E, 0U};   /* NBL0 */
static const SdramPin s_udqm   = {BSP_GPIO_PORT_E, 1U};   /* NBL1 */
static const SdramPin s_nor_cs = {BSP_GPIO_PORT_D, 7U};   /* NOR FLASH_CS_N */

/** @brief 核实时序表所对应的 CPU 和 HCLK。
 *  @return 当前使用 64 MHz HSI 或已配置的 200 MHz PLL1 时钟时返回 true。 */
static bool CheckClock(void)
{
    uint32_t prescalers = RCC->D1CFGR & (RCC_D1CFGR_D1CPRE | RCC_D1CFGR_HPRE);
    uint32_t source = RCC->CFGR & RCC_CFGR_SWS;
    if (SystemD2Clock == BSP_VIDEO_HCLK_HZ)
    {
        return source == RCC_CFGR_SWS_PLL1 &&
               prescalers == (RCC_D1CFGR_D1CPRE_DIV1 | RCC_D1CFGR_HPRE_DIV2) &&
               (RCC->CR & RCC_CR_PLL2RDY) != 0U;
    }
    return SystemD2Clock == DIAGNOSTIC_HCLK_HZ && source == RCC_CFGR_SWS_HSI &&
           prescalers == (RCC_D1CFGR_D1CPRE_DIV1 | RCC_D1CFGR_HPRE_DIV1) &&
           (RCC->CR & RCC_CR_HSIDIV) == RCC_CR_HSIDIV_1;
}

/** @brief 预置引脚为高电平输出。 @param pin 板级脚。 @return 配置成功返回 true。 */
static bool HoldHigh(SdramPin pin)
{
    return BspGpio_InitPin(pin.port, pin.pin, BSP_GPIO_MODE_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_HIGH);
}

/** @brief 诊断时临时解除指定 DQM 的屏蔽。 @param pin 板级脚。
 *  @return 读回 GPIO 配置一致时返回 true。 */
static bool HoldLow(SdramPin pin)
{
    return BspGpio_InitPin(pin.port, pin.pin, BSP_GPIO_MODE_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_LOW);
}

/** @brief 将管脚转交给 FMC。 @param pin 板级脚。 @return 配置成功返回 true。 */
static bool ConfigureAf(SdramPin pin)
{
    return BspGpio_InitPin(pin.port, pin.pin, BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_KEEP);
}

/** @brief 配置总线和上电期间的控制脚。 @return 配置成功返回 true。 */
static bool ConfigurePins(void)
{
    unsigned i;

    /* 保持共用数据总线的 NOR 未选中，SDRAM 片选、CKE、DQM 预置为高。 */
    if (!HoldHigh(s_nor_cs) || !HoldHigh(s_select) || !HoldHigh(s_cke) ||
        !HoldHigh(s_ldqm) || !HoldHigh(s_udqm))
    {
        return false;
    }

    RCC->APB4ENR |= RCC_APB4ENR_SYSCFGEN;
    (void)RCC->APB4ENR;
    /* PC2_C 是封装焊脚，PC2 的 AF12 经闭合模拟开关输出。 */
    SYSCFG->PMCR &= ~SYSCFG_PMCR_PC2SO;
    if ((SYSCFG->PMCR & SYSCFG_PMCR_PC2SO) != 0U)
    {
        return false;
    }
    for (i = 0U; i < sizeof(s_bus_pins) / sizeof(s_bus_pins[0]); ++i)
    {
        if (!ConfigureAf(s_bus_pins[i]))
        {
            return false;
        }
    }
    return true;
}

/** @brief 等待给定时间，计数器异常时有界返回。 @param us 1 至 100000 微秒。
 *  @return 到达目标周期数时返回 true。 */
bool BspSdram_WaitUs(uint32_t us)
{
    uint32_t start;
    uint32_t cycles;
    uint32_t remaining;
    if (us == 0U || us > MAX_WAIT_US)
    {
        return false;
    }

    __DSB();
    cycles = us * (SystemCoreClock / 1000000UL);
    remaining = cycles;
    start = DWT->CYCCNT;
    do
    {
        if ((uint32_t)(DWT->CYCCNT - start) >= cycles)
        {
            return true;
        }
    } while (remaining-- != 0U);
    return false;
}

/** @brief 启动 Cortex-M7 周期计数器并核实其运行。 @return 计时可用时返回 true。 */
static bool EnableCycleCounter(void)
{
    CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
    DWT->LAR = DWT_UNLOCK_KEY;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
    return BspSdram_WaitUs(COMMAND_WAIT_US);
}

/** @brief 发送 Bank1 SDRAM 命令并留出完成时间。
 *  @param cmd 命令编码。 @param refresh_cycles 自动刷新次数，范围 1 至 16。
 *  @param mode 芯片模式寄存器写值。 @return 完成命令间隔时返回 true。 */
static bool SendCommand(SdramCommand cmd, uint32_t refresh_cycles, uint32_t mode)
{
    FMC_Bank5_6_R->SDCMR = (uint32_t)cmd | FMC_SDCMR_CTB1 |
                          ((refresh_cycles - 1UL) << FMC_SDCMR_NRFS_Pos) |
                          (mode << FMC_SDCMR_MRD_Pos);
    /* STM32H743 的 SDSR bit 5 保留，没有可轮询的 BUSY 状态。 */
    return BspSdram_WaitUs(COMMAND_WAIT_US);
}

/** @brief 允许访问 32 MiB SDRAM，使用不可缓存、强顺序、禁止执行的属性。
 *  @return 当前启动 MPU 已启用且预留区域写回正确时返回 true。 */
static bool ConfigureMpu(void)
{
    const uint32_t config = MPU_RASR_XN_Msk | (MPU_PRIVILEGED_RW << MPU_RASR_AP_Pos) |
                            MPU_RASR_S_Msk | (FMC_MPU_SIZE_32M << MPU_RASR_SIZE_Pos) |
                            MPU_RASR_ENABLE_Msk;
    uint32_t previous = MPU->RNR;
    bool ok;

    if ((MPU->CTRL & MPU_CTRL_ENABLE_Msk) == 0U)
    {
        return false;
    }
    __DSB();
    MPU->RNR = FMC_MPU_REGION;
    if ((MPU->RASR & MPU_RASR_ENABLE_Msk) != 0U)
    {
        ok = (MPU->RBAR & MPU_RBAR_ADDR_Msk) == BSP_SDRAM_BASE_ADDRESS && MPU->RASR == config;
        MPU->RNR = previous;
        return ok;
    }
    MPU->RBAR = BSP_SDRAM_BASE_ADDRESS;
    MPU->RASR = config;
    ok = (MPU->RBAR & MPU_RBAR_ADDR_Msk) == BSP_SDRAM_BASE_ADDRESS && MPU->RASR == config;
    MPU->RNR = previous;
    __DSB();
    __ISB();
    return ok;
}


#if LVGL_ARC_MASK_CACHE
bool BspSdram_EnableArcCache(void)
{
    const uint32_t previous = MPU->RNR;
    __DSB();
    MPU->RNR = 3U;
    if ((MPU->RASR & MPU_RASR_ENABLE_Msk) != 0U)
    {
        MPU->RNR = previous;
        return false;
    }
    MPU->RBAR = LVGL_ARC_CACHE_ADDRESS;
    MPU->RASR = MPU_RASR_XN_Msk | (MPU_PRIVILEGED_RW << MPU_RASR_AP_Pos) |
                (1UL << MPU_RASR_TEX_Pos) | MPU_RASR_C_Msk | MPU_RASR_B_Msk |
                (19U << MPU_RASR_SIZE_Pos) | MPU_RASR_ENABLE_Msk;
    MPU->RNR = previous;
    __DSB();
    __ISB();
    return true;
}
#endif

/** @brief 初始化 FMC Bank1 和 W9825G6KH-6。
 *  @param config 分频、读管线和 DQM 试验参数。 @return 控制器和访问区均就绪时成功。 */
BspSdramStatus BspSdram_Configure(const BspSdramConfig *config)
{
    uint32_t control;
    uint32_t refresh_count;
    uint32_t cas;
    /* 32 MHz 下单位为 SDCLK 周期，寄存器存周期数减 1。
       TMRD=2 TXSR=4 TRAS=3 TRC=5 TWR=3 TRP=2 TRCD=3。 */
    uint32_t timing = ((2UL - 1UL) << FMC_SDTRx_TMRD_Pos) |
                            ((4UL - 1UL) << FMC_SDTRx_TXSR_Pos) |
                            ((3UL - 1UL) << FMC_SDTRx_TRAS_Pos) |
                            ((5UL - 1UL) << FMC_SDTRx_TRC_Pos) |
                            ((3UL - 1UL) << FMC_SDTRx_TWR_Pos) |
                            ((2UL - 1UL) << FMC_SDTRx_TRP_Pos) |
                            ((3UL - 1UL) << FMC_SDTRx_TRCD_Pos);

    if (config == NULL ||
        (config->clock_divider != 2U && config->clock_divider != 3U) ||
        config->read_pipe > 2U)
    {
        return BSP_SDRAM_CONTROLLER_ERROR;
    }
    if (!CheckClock())
    {
        return BSP_SDRAM_CLOCK_ERROR;
    }
    const bool video = SystemD2Clock == BSP_VIDEO_HCLK_HZ;
    if (video)
    {
        /* 对 100 MHz SDCLK 预留整周期：TMRD=2 TXSR=8 TRAS=5 TRC=7 TWR=3 TRP=2 TRCD=2。 */
        timing = ((2UL - 1UL) << FMC_SDTRx_TMRD_Pos) |
                 ((8UL - 1UL) << FMC_SDTRx_TXSR_Pos) |
                 ((5UL - 1UL) << FMC_SDTRx_TRAS_Pos) |
                 ((7UL - 1UL) << FMC_SDTRx_TRC_Pos) |
                 ((3UL - 1UL) << FMC_SDTRx_TWR_Pos) |
                 ((2UL - 1UL) << FMC_SDTRx_TRP_Pos) |
                 ((2UL - 1UL) << FMC_SDTRx_TRCD_Pos);
    }
    cas = config->st_reference ? SDRAM_CAS_REFERENCE : SDRAM_CAS_BASELINE;
    control = FMC_SDCRx_NC_0 | FMC_SDCRx_NR_1 | FMC_SDCRx_MWID_0 | FMC_SDCRx_NB |
              (cas << FMC_SDCRx_CAS_Pos) |
              ((uint32_t)config->clock_divider << FMC_SDCRx_SDCLK_Pos) |
              ((uint32_t)config->read_pipe << FMC_SDCRx_RPIPE_Pos);
    if (config->st_reference)
    {
        control |= FMC_SDCRx_RBURST;
    }
    const uint32_t fmc_hz = video ? BSP_VIDEO_FMC_HZ : SystemD2Clock;
    refresh_count = ((fmc_hz / 1000UL / config->clock_divider) * SDRAM_REFRESH_PERIOD_MS) /
                     SDRAM_REFRESH_ROWS - FMC_REFRESH_MARGIN;
    if (!EnableCycleCounter())
    {
        return BSP_SDRAM_TIMER_ERROR;
    }
    /* 先排空前一组访问，再撤销片选并复位 FMC，隔离各组控制器状态。 */
    __DSB();
    if (!ConfigurePins())
    {
        return BSP_SDRAM_GPIO_ERROR;
    }

    RCC->D1CCIPR = (RCC->D1CCIPR & ~RCC_D1CCIPR_FMCSEL) |
                   (video ? RCC_D1CCIPR_FMCSEL_1 : FMC_HCLK_SELECT);
    RCC->AHB3ENR |= RCC_AHB3ENR_FMCEN;
    (void)RCC->AHB3ENR;
    RCC->AHB3RSTR |= RCC_AHB3RSTR_FMCRST;
    (void)RCC->AHB3RSTR;
    RCC->AHB3RSTR &= ~RCC_AHB3RSTR_FMCRST;
    (void)RCC->AHB3RSTR;

    /* 默认地址映射。只启用 FMC 控制器，保持 NOR bank 禁用。 */
    FMC_Bank1_R->BTCR[0] &= ~(FMC_BCR1_FMCEN | FMC_BCR1_BMAP | FMC_BCRx_MBKEN);
    FMC_Bank5_6_R->SDCR[FMC_SDRAM_BANK_INDEX] = control;
    FMC_Bank5_6_R->SDTR[FMC_SDRAM_BANK_INDEX] = timing;
    FMC_Bank1_R->BTCR[0] |= FMC_BCR1_FMCEN;
    if (FMC_Bank5_6_R->SDCR[FMC_SDRAM_BANK_INDEX] != control ||
        FMC_Bank5_6_R->SDTR[FMC_SDRAM_BANK_INDEX] != timing)
    {
        return BSP_SDRAM_CONTROLLER_ERROR;
    }

    /* 片选和 DQM 在启动等待期间保持高，时钟使能后再把 CKE 交给 FMC。 */
    if (config->st_reference && (!ConfigureAf(s_select) || !ConfigureAf(s_cke)))
    {
        return BSP_SDRAM_GPIO_ERROR;
    }
    if (!SendCommand(FMC_CMD_CLOCK_ENABLE, 1U, 0U))
    {
        return BSP_SDRAM_TIMER_ERROR;
    }
    if (!config->st_reference && !config->hold_cke_high && !ConfigureAf(s_cke))
    {
        return BSP_SDRAM_GPIO_ERROR;
    }
    if (!BspSdram_WaitUs(STARTUP_WAIT_US))
    {
        return BSP_SDRAM_TIMER_ERROR;
    }
    if (!config->st_reference && !ConfigureAf(s_select))
    {
        return BSP_SDRAM_GPIO_ERROR;
    }
    if (!SendCommand(FMC_CMD_PRECHARGE_ALL, 1U, 0U) ||
        !SendCommand(FMC_CMD_AUTO_REFRESH, SDRAM_START_REFRESHES, 0U) ||
        !SendCommand(FMC_CMD_LOAD_MODE, 1U,
                     (cas << SDRAM_MR_CAS_POS) | SDRAM_MR_SINGLE_WRITE))
    {
        return BSP_SDRAM_TIMER_ERROR;
    }
    if (config->unmask_dqm)
    {
        if (!HoldLow(s_ldqm) || !HoldLow(s_udqm))
        {
            return BSP_SDRAM_GPIO_ERROR;
        }
    }
    else if (!ConfigureAf(s_ldqm) || !ConfigureAf(s_udqm))
    {
        return BSP_SDRAM_GPIO_ERROR;
    }

    /* 按实际 SDCLK 计算刷新间隔，32 MHz 时为 230。 */
    FMC_Bank5_6_R->SDRTR = (refresh_count << FMC_SDRTR_COUNT_Pos) | FMC_SDRTR_CRE;
    if ((FMC_Bank5_6_R->SDRTR & FMC_SDRTR_COUNT) !=
        (refresh_count << FMC_SDRTR_COUNT_Pos) ||
        (FMC_Bank5_6_R->SDSR & (FMC_SDSR_MODES1 | FMC_SDSR_RE)) != SDRAM_NORMAL_MODE ||
        !ConfigureMpu())
    {
        return BSP_SDRAM_CONTROLLER_ERROR;
    }
    /* 对照组屏蔽片选，FMC 读周期照常完成，U5 不驱动数据总线。 */
    if (config->deselect && !HoldHigh(s_select))
    {
        return BSP_SDRAM_GPIO_ERROR;
    }
    return BSP_SDRAM_OK;
}

/** @brief 使用正常时序初始化板载 SDRAM。 @return 初始化结果。 */
BspSdramStatus BspSdram_Init(void)
{
    const BspSdramConfig normal = {
        .clock_divider = 2U,
        .read_pipe = 1U,
        .st_reference = SystemD2Clock == BSP_VIDEO_HCLK_HZ
    };
    return BspSdram_Configure(&normal);
}

/** @brief 切换 SDRAM 数据脚内部弱上下拉。 @param pulls 0 无、1 上、2 下。
 *  @return 完成配置并等待稳定时返回 true。 */
bool BspSdram_SetDataPulls(uint32_t pulls)
{
    uint32_t setting;
    if (pulls > 2U)
    {
        return false;
    }
    setting = pulls * DQ_PULL_REPLICATE;
    __DSB();
    GPIOD->PUPDR = (GPIOD->PUPDR & ~DQ_PD_FIELDS) | (setting & DQ_PD_FIELDS);
    GPIOE->PUPDR = (GPIOE->PUPDR & ~DQ_PE_FIELDS) | (setting & DQ_PE_FIELDS);
    return BspSdram_WaitUs(GPIO_PULL_SETTLE_US);
}

/** @brief 通过 FMC 读半字。 @param offset 对齐字节偏移。 @return 半字读值。 */
uint16_t BspSdram_Read16(uint32_t offset)
{
    return *(volatile const uint16_t *)(BSP_SDRAM_BASE_ADDRESS + offset);
}

/** @brief 通过 FMC 写半字。 @param offset 对齐字节偏移。 @param value 待写值。 */
void BspSdram_Write16(uint32_t offset, uint16_t value)
{
    *(volatile uint16_t *)(BSP_SDRAM_BASE_ADDRESS + offset) = value;
}

/** @brief 通过 FMC 写单字节。 @param offset 字节偏移。 @param value 待写值。 */
void BspSdram_Write8(uint32_t offset, uint8_t value)
{
    *(volatile uint8_t *)(BSP_SDRAM_BASE_ADDRESS + offset) = value;
}

/** @brief 查询刷新状态。 @return 硬件已报告刷新异常时返回 true。 */
bool BspSdram_RefreshFailed(void)
{
    __DSB();
    return (FMC_Bank5_6_R->SDSR & FMC_SDSR_RE) != 0U;
}
