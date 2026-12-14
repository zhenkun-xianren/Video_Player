#ifndef APP_LCD_TEST_H
#define APP_LCD_TEST_H

#include "device_lcd.h"

/** @brief 屏幕测试程序的运行状态。 */
typedef enum
{
    LCD_TEST_IDLE,    /**< 尚未启动。 */
    LCD_TEST_STARTUP, /**< 正在生成彩条和配置屏幕。 */
    LCD_TEST_RUNNING, /**< 正在循环显示图样。 */
    LCD_TEST_FAILED   /**< 发生软件可检测的错误。 */
} LcdTestStatus;

/** @brief 测试画面轮播顺序。 */
typedef enum
{
    LCD_PATTERN_BARS,  /**< 带白边框的八色彩条。 */
    LCD_PATTERN_RED,   /**< 红色满屏。 */
    LCD_PATTERN_GREEN, /**< 绿色满屏。 */
    LCD_PATTERN_BLUE,  /**< 蓝色满屏。 */
    LCD_PATTERN_WHITE, /**< 白色满屏。 */
    LCD_PATTERN_BLACK, /**< 黑色满屏，背光仍开启。 */
    LCD_PATTERN_COUNT  /**< 图样总数。 */
} LcdTestPattern;

/** @brief 供 SWD 读取的屏幕测试运行报告。 */
typedef struct
{
    LcdTestStatus status;     /**< 程序状态。 */
    LcdResult result;         /**< 最近一次显示操作的结果。 */
    uint16_t pattern;         /**< 最近一次完成提交的 LcdTestPattern 编号。 */
    uint32_t patterns_shown;  /**< 自彩条开始的成功提交次数。 */
} LcdTestReport;

extern volatile LcdTestReport g_lcd_test;

/** @brief 生成彩条并启动显示。 @param now_ms 当前系统时间，单位毫秒。
 *  @return 启动成功返回 true。 */
bool AppLcdTest_Start(LcdDevice *lcd, uint32_t now_ms);

/** @brief 轮询扫描错误并按间隔切换图样。 @param now_ms 当前系统时间，单位毫秒。
 *  @return 运行正常返回 true。 */
bool AppLcdTest_Poll(uint32_t now_ms);

#endif
