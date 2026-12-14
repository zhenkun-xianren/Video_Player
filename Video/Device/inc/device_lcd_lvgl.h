#ifndef DEVICE_LCD_LVGL_H
#define DEVICE_LCD_LVGL_H

#include "device_lcd.h"
#include "device_touch.h"

/** @brief DMA2D 条带刷新路径的实际输出统计。 */
typedef struct
{
    uint32_t frames;              /**< LTDC 确认提交的帧数。 */
    uint32_t peak_fps_milli;      /**< 至少 1 秒采样窗口的最高实际帧率乘 1000。 */
    uint32_t prepare_total_us;    /**< 累计重绘、同步和搬运微秒数。 */
    uint32_t present_cycle;       /**< 最近一次实际换帧的 DWT 周期。 */
    uint32_t prepare_max_us;      /**< 单帧准备的最大微秒数。 */
} LcdLvglStats;

typedef struct LcdLvglDevice LcdLvglDevice;

/** @brief 在 LVGL 处理同一触点前，允许应用接管一次手势。 */
typedef struct
{
    bool (*sample)(void *context, TouchPoint point, uint32_t now); /**< 返回 true 时消费当前手势。 */
    void *context;                                                /**< 采样回调的应用状态。 */
} LcdTouchFilter;

/** @brief LVGL 显示端口和性能计数。 */
/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdLvgl_Init(LcdLvglDevice *self);

/**
 * @brief 配置显示端口关联的触摸输入。
 * @param self 已装配的设备句柄。
 * @param filter 可选手势接管回调，生命周期覆盖输入设备。
 * @return 触摸识别状态。
 */
TouchStatus DevLcdLvgl_InitTouch(LcdLvglDevice *self, const LcdTouchFilter *filter);

/**
 * @brief 运行一轮显示和输入任务。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdLvgl_Poll(LcdLvglDevice *self);

/**
 * @brief 切换缓存配置并清零性能计数。
 * @param self 已装配的设备句柄。
 * @param instruction 是否启用指令缓存。
 * @param data 是否启用数据缓存。
 */
void DevLcdLvgl_StartProfile(LcdLvglDevice *self, bool instruction, bool data);

/**
 * @brief 读取显示输出统计快照。
 * @param self 已装配的设备句柄。
 * @return 统计快照。设备未就绪时全部字段为零。
 */
LcdLvglStats DevLcdLvgl_Stats(LcdLvglDevice *self);



#endif
