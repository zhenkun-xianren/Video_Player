#ifndef APP_LCD_VIDEO_H
#define APP_LCD_VIDEO_H

#include "device_lcd.h"

#include <stdbool.h>
#include <stdint.h>

/** @brief DMA2D/LTDC 测试阶段。 */
typedef enum
{
    LCD_VIDEO_IDLE,
    LCD_VIDEO_BENCHMARK,
    LCD_VIDEO_PANEL,
    LCD_VIDEO_FAILED
} LcdVideoStage;

/** @brief 实板测试报告。字段固定为 32 位，便于 SWD 读取。 */
typedef struct
{
    uint32_t stage;                  /**< LcdVideoStage 阶段编号。 */
    uint32_t result;                 /**< LcdResult 的最近故障编号。 */
    uint32_t benchmark_result;       /**< 满速换帧测试结果，0 为成功。 */
    uint32_t benchmark_frames;       /**< 经 VBlank 确认切换的帧数。 */
    uint32_t benchmark_elapsed_ms;   /**< 从首帧绘制到最后换帧的毫秒数。 */
    uint32_t benchmark_fps_milli;    /**< 实测帧/秒乘以 1000。 */
    uint32_t panel_patterns_shown;   /**< 实体屏已完成的测试图样切换次数。 */
} LcdVideoReport;

extern volatile LcdVideoReport g_lcd_video;

/** @brief 初始化 SDRAM、DMA2D 与 面板扫描。 @return 启动结果。 */
bool AppLcdVideo_Start(LcdVideoDevice *lcd);

/** @brief 推进满速换帧测试或测试图轮播。 @param now_ms 系统毫秒数。
 *  @return 功能正常运行时返回 true。 */
bool AppLcdVideo_Poll(uint32_t now_ms);

#endif
