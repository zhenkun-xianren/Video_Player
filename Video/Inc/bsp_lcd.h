#ifndef BSP_LCD_H
#define BSP_LCD_H

#include <stdbool.h>
#include <stdint.h>

#define BSP_LCD_WIDTH  800U
#define BSP_LCD_HEIGHT 480U

/** @brief 板级 LTDC 操作结果。 */
typedef enum
{
    BSP_LCD_OK,         /**< 操作成功。 */
    BSP_LCD_ARGUMENT,   /**< 帧缓冲或调色板参数无效。 */
    BSP_LCD_GPIO,       /**< 引脚配置或读回失败。 */
    BSP_LCD_CLOCK,      /**< PLL3 时钟配置或锁定失败。 */
    BSP_LCD_TIMEOUT,    /**< 未等到指定的扫描事件。 */
    BSP_LCD_UNDERRUN,   /**< LTDC FIFO 欠载。 */
    BSP_LCD_TRANSFER    /**< LTDC 帧缓冲传输错误。 */
} BspLcdResult;

/** @brief 配置像素时钟、并行 RGB 和背光。
 *  @param pixels 64 字节对齐的 AXI SRAM 帧缓冲，按 800 字节步长存储。
 *  @param palette RGB888 调色板。 @param palette_count 调色板条数，1 至 256。
 *  @return 板级启动结果。 */
BspLcdResult BspLcd_Init(const uint8_t *pixels, const uint32_t *palette, uint16_t palette_count);

/** @brief 在垂直消隐时更新图层调色板。
 *  @param palette RGB888 调色板。 @param palette_count 调色板条数，1 至 256。
 *  @return 切换结果。 */
BspLcdResult BspLcd_SetPalette(const uint32_t *palette, uint16_t palette_count);

/** @brief 检查 LTDC 扫描错误。 @return 扫描健康状态。 */
BspLcdResult BspLcd_ScanResult(void);

/** @brief 开启 RGB565 面板输出。
 *  @param address 64 字节对齐的 SDRAM 帧缓冲。 @return 首帧扫描结果。 */
BspLcdResult BspLcd_StartRgb565(uint32_t address);
BspLcdResult BspLcd_StartRgb565Window(uint32_t address, uint16_t width);

/** @brief 在下一次垂直消隐叠加或隐藏 ARGB4444 图块。@param x 左列，像素。
 *  @param y 顶行，像素。@param width 图块宽。@param height 图块高。
 *  @param pixels 专用 SDRAM 叠加层缓冲，空指针表示隐藏。
 *  @param stride 行跨度，单位像素，每行需按 128 字节对齐。
 *  @return 图层排队结果。 */
BspLcdResult BspLcd_Overlay(uint16_t x, uint16_t y, uint16_t width, uint16_t height,
                            const uint16_t *pixels, uint16_t stride);

/** @brief 等待垂直消隐并切换至新的 RGB565 帧缓冲。
 *  @param address 64 字节对齐的新帧缓冲。 @return 切换完成时返回扫描状态。 */
BspLcdResult BspLcd_PresentRgb565(uint32_t address);

/* Asynchronous vertical-blank reload for the playback pipeline. */
BspLcdResult BspLcd_QueueRgb565(uint32_t address);
bool BspLcd_Reloaded(void);
#if LVGL_FRAME_PIPELINE
void BspLcd_EnableReloadTiming(void);
uint32_t BspLcd_ReloadCycle(void);
#endif

#endif
