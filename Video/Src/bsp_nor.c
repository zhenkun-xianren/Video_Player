#include "bsp_nor.h"
#include "boot_image.h"
#include "bsp_gpio.h"
#include "stm32h7xx_hal.h"
#include <stddef.h>

#define NOR_HCLK_HZ           64000000UL
#define NOR_MPU_REGION        1UL
#define NOR_UNLOCK1           0x555UL
#define NOR_UNLOCK2           0x2AAUL
#define NOR_RESET             0xF0U
#define NOR_AUTOSELECT        0x90U
#define NOR_STATUS_READ       0x70U
#define NOR_STATUS_CLEAR      0x71U
#define NOR_STATUS_READY      0x80U
#define NOR_STATUS_ABORT      0x08U
#define NOR_STATUS_ERRORS     0x7EU
#define NOR_PROGRAM_TIMEOUT_MS 10U
#define NOR_ERASE_TIMEOUT_MS  2500U
#define NOR_ADDR_SETUP         15UL
#define NOR_DATA_SETUP        255UL
#define NOR_BUS_TURNAROUND     15UL
#define SDRAM_IDLE_CLOCKS      32U

typedef struct
{
    BspGpioPortId port;
    uint8_t pin;
} NorPin;

static const NorPin s_pins[] =
{
    /* A0–A23 */
    {BSP_GPIO_PORT_F, 0U}, {BSP_GPIO_PORT_F, 1U}, {BSP_GPIO_PORT_F, 2U},
    {BSP_GPIO_PORT_F, 3U}, {BSP_GPIO_PORT_F, 4U}, {BSP_GPIO_PORT_F, 5U},
    {BSP_GPIO_PORT_F, 12U}, {BSP_GPIO_PORT_F, 13U}, {BSP_GPIO_PORT_F, 14U},
    {BSP_GPIO_PORT_F, 15U}, {BSP_GPIO_PORT_G, 0U}, {BSP_GPIO_PORT_G, 1U},
    {BSP_GPIO_PORT_G, 2U}, {BSP_GPIO_PORT_G, 3U}, {BSP_GPIO_PORT_G, 4U},
    {BSP_GPIO_PORT_G, 5U}, {BSP_GPIO_PORT_D, 11U}, {BSP_GPIO_PORT_D, 12U},
    {BSP_GPIO_PORT_D, 13U}, {BSP_GPIO_PORT_E, 3U}, {BSP_GPIO_PORT_E, 4U},
    {BSP_GPIO_PORT_E, 5U}, {BSP_GPIO_PORT_E, 6U}, {BSP_GPIO_PORT_E, 2U},
    /* DQ0–DQ15 */
    {BSP_GPIO_PORT_D, 14U}, {BSP_GPIO_PORT_D, 15U}, {BSP_GPIO_PORT_D, 0U},
    {BSP_GPIO_PORT_D, 1U}, {BSP_GPIO_PORT_E, 7U}, {BSP_GPIO_PORT_E, 8U},
    {BSP_GPIO_PORT_E, 9U}, {BSP_GPIO_PORT_E, 10U}, {BSP_GPIO_PORT_E, 11U},
    {BSP_GPIO_PORT_E, 12U}, {BSP_GPIO_PORT_E, 13U}, {BSP_GPIO_PORT_E, 14U},
    {BSP_GPIO_PORT_E, 15U}, {BSP_GPIO_PORT_D, 8U}, {BSP_GPIO_PORT_D, 9U},
    {BSP_GPIO_PORT_D, 10U},
    /* NOE、NWE。NE1 在控制器配置后单独接管。 */
    {BSP_GPIO_PORT_D, 4U}, {BSP_GPIO_PORT_D, 5U}
};

/* NOR 命令表使用字地址。uint16_t 指针将其转换为 FMC 字节地址。 */
static volatile uint16_t *const s_nor = (volatile uint16_t *)(uintptr_t)BSP_NOR_BASE_ADDRESS;

static void WriteWord(uint32_t word_address, uint16_t value)
{
    s_nor[word_address] = value;
    __DSB();
}

static void Unlock(void)
{
    WriteWord(NOR_UNLOCK1, 0xAAU);
    WriteWord(NOR_UNLOCK2, 0x55U);
}

/** @brief 解除软复位前可能暂停的 SDRAM 读突发，再关闭其时钟使能。
 *  @return SDRAM 片选保持高且总线释放时为 true。 */
static bool ParkSdram(void)
{
    if (!BspGpio_InitPin(BSP_GPIO_PORT_G, 8U, BSP_GPIO_MODE_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_LOW) ||
        !BspGpio_WritePin(BSP_GPIO_PORT_H, 2U, true))
        return false;

    /* CS# 始终为高，时钟只用于完成 SDRAM 上一次读突发。 */
    for (uint32_t i = 0U; i < SDRAM_IDLE_CLOCKS; ++i)
    {
        if (!BspGpio_WritePin(BSP_GPIO_PORT_G, 8U, true) ||
            !BspGpio_WritePin(BSP_GPIO_PORT_G, 8U, false))
            return false;
    }
    return BspGpio_WritePin(BSP_GPIO_PORT_H, 2U, false);
}

bool BspNor_Init(void)
{
    if (SystemD2Clock != NOR_HCLK_HZ ||
        !BspGpio_InitPin(BSP_GPIO_PORT_D, 7U, BSP_GPIO_MODE_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_HIGH) ||
        !BspGpio_InitPin(BSP_GPIO_PORT_C, 2U, BSP_GPIO_MODE_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_HIGH) ||
        !BspGpio_InitPin(BSP_GPIO_PORT_H, 2U, BSP_GPIO_MODE_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_LOW))
    {
        return false;
    }

    /* PC2_C 是 SDRAM 的 SDNE0。保持片选为高，时钟使能为低。 */
    RCC->APB4ENR |= RCC_APB4ENR_SYSCFGEN;
    (void)RCC->APB4ENR;
    SYSCFG->PMCR &= ~SYSCFG_PMCR_PC2SO;
    if (!ParkSdram())
        return false;
    for (unsigned i = 0U; i < sizeof(s_pins) / sizeof(s_pins[0]); ++i)
    {
        if (!BspGpio_InitPin(s_pins[i].port, s_pins[i].pin,
                            BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_KEEP))
        {
            return false;
        }
    }

    /* 强顺序、禁止执行。每次命令访问必须以一个独立的 16 位周期发出。 */
    const uint32_t previous_region = MPU->RNR;
    MPU->RNR = NOR_MPU_REGION;
    MPU->RBAR = BSP_NOR_BASE_ADDRESS;
    MPU->RASR = MPU_RASR_XN_Msk | (1UL << MPU_RASR_AP_Pos) | MPU_RASR_S_Msk |
                ((uint32_t)MPU_REGION_SIZE_32MB << MPU_RASR_SIZE_Pos) | MPU_RASR_ENABLE_Msk;
    MPU->RNR = previous_region;
    __DSB();
    __ISB();

    RCC->D1CCIPR &= ~RCC_D1CCIPR_FMCSEL;
    RCC->AHB3ENR |= RCC_AHB3ENR_FMCEN;
    (void)RCC->AHB3ENR;
    RCC->AHB3RSTR |= RCC_AHB3RSTR_FMCRST;
    (void)RCC->AHB3RSTR;
    RCC->AHB3RSTR &= ~RCC_AHB3RSTR_FMCRST;

    /* 共用总线在软复位返回后需要额外的驱动建立与释放时间。 */
    const uint32_t bank = FMC_BCR1_WFDIS | FMC_BCRx_WREN | FMC_BCRx_FACCEN |
                          FMC_BCRx_MTYP_1 | FMC_BCRx_MWID_0;
    FMC_Bank1_R->BTCR[0] = bank;
    FMC_Bank1_R->BTCR[1] = (NOR_ADDR_SETUP << FMC_BTRx_ADDSET_Pos) |
                           (NOR_DATA_SETUP << FMC_BTRx_DATAST_Pos) |
                           (NOR_BUS_TURNAROUND << FMC_BTRx_BUSTURN_Pos);
    FMC_Bank1_R->BTCR[0] = bank | FMC_BCRx_MBKEN | FMC_BCR1_FMCEN;
    __DSB();
    return BspGpio_InitPin(BSP_GPIO_PORT_D, 7U, BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT,
                           BSP_GPIO_INITIAL_KEEP);
}

static uint32_t CfiByte(uint32_t address)
{
    return s_nor[address] & 0xFFU;
}

bool BspNor_Identify(BspNorInfo *info)
{
    WriteWord(0U, NOR_RESET);
    Unlock();
    WriteWord(NOR_UNLOCK1, NOR_AUTOSELECT);
    info->manufacturer = s_nor[0U];
    info->device[0] = s_nor[1U];
    info->device[1] = s_nor[0x0EU];
    info->device[2] = s_nor[0x0FU];
    info->features = s_nor[0x0CU];
    info->cfi_signature = (CfiByte(0x10U) << 16U) | (CfiByte(0x11U) << 8U) | CfiByte(0x12U);
    info->cfi_command_set = CfiByte(0x13U) | (CfiByte(0x14U) << 8U);
    info->cfi_size_exp = CfiByte(0x27U);
    info->cfi_interface = CfiByte(0x28U) | (CfiByte(0x29U) << 8U);
    info->cfi_buffer_exp = CfiByte(0x2AU) | (CfiByte(0x2BU) << 8U);
    info->cfi_regions = CfiByte(0x2CU);
    info->cfi_sectors = (CfiByte(0x2DU) | (CfiByte(0x2EU) << 8U)) + 1U;
    info->cfi_sector_bytes = (CfiByte(0x2FU) | (CfiByte(0x30U) << 8U)) * 256U;
    WriteWord(0U, NOR_RESET);

    return info->manufacturer == 0x0001U && info->device[0] == 0x227EU &&
           info->device[1] == 0x2222U && info->device[2] == 0x2201U &&
           info->cfi_signature == 0x515259UL && info->cfi_command_set == 2U &&
           info->cfi_interface == 1U && info->cfi_size_exp == 25U &&
           info->cfi_buffer_exp == 9U && info->cfi_regions == 1U &&
           info->cfi_sectors == BSP_NOR_SIZE_BYTES / BSP_NOR_SECTOR_BYTES &&
           info->cfi_sector_bytes == BSP_NOR_SECTOR_BYTES && (info->features & 1U) != 0U;
}

/** @brief 判断构建目标是否拥有该 NOR 扇区。@param offset 相对偏移。
 *  @return 本目标可以擦写时为 true。 */
static bool WriteAllowed(uint32_t offset)
{
#if defined(VIDEO_BOOTLOADER)
    return offset >= BOOT_NOR_OFFSET && offset < BOOT_NOR_END;
#else
    return offset < BOOT_NOR_OFFSET || offset >= BOOT_NOR_END;
#endif
}

bool BspNor_IsSectorWritable(uint32_t byte_offset)
{
    if (!WriteAllowed(byte_offset) || byte_offset >= BSP_NOR_SIZE_BYTES ||
        (byte_offset % BSP_NOR_SECTOR_BYTES) != 0U)
    {
        return false;
    }
    uint32_t sector = byte_offset / 2U;
    Unlock();
    WriteWord(sector + NOR_UNLOCK1, NOR_AUTOSELECT);
    uint16_t protection = s_nor[sector + 2U];
    WriteWord(0U, NOR_RESET);
    return (protection & 0xFFU) == 0U;
}

uint16_t BspNor_ReadWord(uint32_t byte_offset)
{
    return s_nor[byte_offset / 2U];
}

static BspNorResult WaitReady(uint32_t timeout_ms, uint32_t *status)
{
    uint32_t begin = HAL_GetTick();
    do
    {
        WriteWord(NOR_UNLOCK1, NOR_STATUS_READ);
        *status = s_nor[0U] & 0xFFU;
        if ((*status & NOR_STATUS_READY) != 0U)
        {
            if ((*status & NOR_STATUS_ERRORS) == 0U)
            {
                return BSP_NOR_OK;
            }
            if ((*status & NOR_STATUS_ABORT) != 0U)
            {
                Unlock();
                WriteWord(NOR_UNLOCK1, NOR_RESET);
            }
            else
            {
                WriteWord(NOR_UNLOCK1, NOR_STATUS_CLEAR);
            }
            return BSP_NOR_STATUS_ERROR;
        }
    } while (HAL_GetTick() - begin < timeout_ms);
    return BSP_NOR_TIMEOUT;
}

BspNorResult BspNor_ProgramPage(uint32_t byte_offset, const uint16_t words[BSP_NOR_BUFFER_WORDS],
                                uint32_t *status)
{
    const uint32_t page_bytes = BSP_NOR_BUFFER_WORDS * 2U;
    if (words == NULL || status == NULL || !WriteAllowed(byte_offset) || byte_offset >= BSP_NOR_SIZE_BYTES ||
        (byte_offset % page_bytes) != 0U)
    {
        return BSP_NOR_ARGUMENT;
    }

    uint32_t start = byte_offset / 2U;
    uint32_t sector = (byte_offset / BSP_NOR_SECTOR_BYTES) * (BSP_NOR_SECTOR_BYTES / 2U);
    Unlock();
    WriteWord(sector, 0x25U);
    WriteWord(sector, BSP_NOR_BUFFER_WORDS - 1U);
    for (uint32_t i = 0U; i < BSP_NOR_BUFFER_WORDS; ++i)
    {
        WriteWord(start + i, words[i]);
    }
    WriteWord(sector, 0x29U);
    return WaitReady(NOR_PROGRAM_TIMEOUT_MS, status);
}

BspNorResult BspNor_EraseSector(uint32_t byte_offset, uint32_t *status)
{
    if (status == NULL || !WriteAllowed(byte_offset) || byte_offset >= BSP_NOR_SIZE_BYTES ||
        (byte_offset % BSP_NOR_SECTOR_BYTES) != 0U)
    {
        return BSP_NOR_ARGUMENT;
    }
    Unlock();
    WriteWord(NOR_UNLOCK1, 0x80U);
    Unlock();
    WriteWord(byte_offset / 2U, 0x30U);
    return WaitReady(NOR_ERASE_TIMEOUT_MS, status);
}
