#ifndef BSP_SDRAM_H
#define BSP_SDRAM_H

#include <stdbool.h>
#include <stdint.h>

#include "lvgl_lcd_tuning.h"

#define BSP_SDRAM_BASE_ADDRESS 0xC0000000UL /**< FMC SDRAM Bank1 默认映射。 */
#define BSP_SDRAM_SIZE_BYTES   (32UL * 1024UL * 1024UL) /**< U5 容量，单位字节。 */
#define BSP_SDRAM_BANK_BYTES   (BSP_SDRAM_SIZE_BYTES / 4UL)
/* 独立于三个 LVGL 帧缓冲，位于第四个 SDRAM Bank 的未缓存区域。 */
#define BSP_SDRAM_OVERLAY_ADDRESS (BSP_SDRAM_BASE_ADDRESS + 3UL * BSP_SDRAM_BANK_BYTES)
#define BSP_SDRAM_OVERLAY_BYTES   0x00080000UL

#ifndef LVGL_ARC_CACHE_ADDRESS
#if LVGL_FRAME_PIPELINE
/* 弧线缓存从第四个 Bank 的 1 MiB 处开始，前面留给独立叠加图。 */
#define LVGL_ARC_CACHE_ADDRESS (BSP_SDRAM_BASE_ADDRESS + 3UL * BSP_SDRAM_BANK_BYTES + 0x00100000UL)
#else
#define LVGL_ARC_CACHE_ADDRESS (BSP_SDRAM_BASE_ADDRESS + 0x00400000UL)
#endif
#endif
#define LVGL_ARC_CACHE_BYTES (1024UL * 1024UL)
#define LVGL_ARC_MASK_BYTES (768UL * 1024UL)
#define LVGL_LONG_GLYPH_ADDRESS (LVGL_ARC_CACHE_ADDRESS + LVGL_ARC_MASK_BYTES)
#define LVGL_LONG_GLYPH_BYTES (64UL * 1024UL)
#define LVGL_RADIUS_TABLE_BYTES (LVGL_ARC_CACHE_BYTES - LVGL_ARC_MASK_BYTES - LVGL_LONG_GLYPH_BYTES)
#ifndef LVGL_RADIUS_TABLE_ADDRESS
#define LVGL_RADIUS_TABLE_ADDRESS (LVGL_LONG_GLYPH_ADDRESS + LVGL_LONG_GLYPH_BYTES)
#endif

/** @brief 板级 SDRAM 初始化状态。 */
typedef enum
{
    BSP_SDRAM_OK = 0,
    BSP_SDRAM_CLOCK_ERROR,
    BSP_SDRAM_GPIO_ERROR,
    BSP_SDRAM_TIMER_ERROR,
    BSP_SDRAM_CONTROLLER_ERROR
} BspSdramStatus;

/** @brief FMC 诊断用配置。 */
typedef struct
{
    uint8_t clock_divider; /**< SDCLK 相对 HCLK 的分频，2 或 3。 */
    uint8_t read_pipe;     /**< FMC 读管线延迟，0 至 2 个周期。 */
    bool unmask_dqm;       /**< 两个 DQM 均固定低电平，仅供半字测试。 */
    bool hold_cke_high;    /**< CKE 保持 GPIO 高电平，禁用 FMC 对 CKE 的控制。 */
    bool deselect;        /**< 完成初始化后 CS 固定高电平，用于采集未选中对照。 */
    bool st_reference;    /**< 诊断使用 CAS 3、启用读突发，并在时钟命令前切换控制复用。 */
} BspSdramConfig;

/** @brief 直接配置 FMC、引脚和 SDRAM 的 MPU 区域。 @return 板级初始化状态。 */
BspSdramStatus BspSdram_Init(void);

#if LVGL_ARC_MASK_CACHE
bool BspSdram_EnableArcCache(void);
#endif
/** @brief 重配并启动 FMC SDRAM。 @param config 经验证的板级配置。
 *  @return 配置和上电命令序列的执行结果。 */
BspSdramStatus BspSdram_Configure(const BspSdramConfig *config);
/** @brief 对全部 16 个数据脚配置弱偏置并等待稳定。
 *  @param pulls PUPDR 编码，0 无、1 上、2 下。 @return 完成时返回 true。 */
bool BspSdram_SetDataPulls(uint32_t pulls);
/** @brief 读取外部半字。 @param offset 合法对齐字节偏移。 @return FMC 读值。 */
uint16_t BspSdram_Read16(uint32_t offset);
/** @brief 写入外部半字。 @param offset 合法对齐字节偏移。 @param value 写值。 */
void BspSdram_Write16(uint32_t offset, uint16_t value);
/** @brief 写入外部字节。 @param offset 合法字节偏移。 @param value 写值。 */
void BspSdram_Write8(uint32_t offset, uint8_t value);
/** @brief 等待自动刷新并完成先前访问。 @param us 微秒数，1 至 100000。
 *  @return 完成等待返回 true。 */
bool BspSdram_WaitUs(uint32_t us);
/** @brief 读取 FMC 刷新错误标志。 @return 硬件已报告故障时返回 true。 */
bool BspSdram_RefreshFailed(void);

#endif
