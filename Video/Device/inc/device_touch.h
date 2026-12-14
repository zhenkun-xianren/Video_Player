#ifndef DEVICE_TOUCH_H
#define DEVICE_TOUCH_H

#include <stdbool.h>
#include <stdint.h>

/** @brief 触摸初始化进度。 */
typedef enum
{
    TOUCH_NOT_STARTED,    /**< 尚未初始化。 */
    TOUCH_ONLINE,         /**< 已读到受支持的触摸芯片。 */
    TOUCH_BUS_ERROR,      /**< 无法初始化或联系触摸芯片。 */
    TOUCH_UNKNOWN_ID      /**< 芯片应答，型号不受支持。 */
} TouchStatus;

/** @brief Keil 可读的板载触摸诊断。坐标单位为屏幕像素。 */
typedef struct
{
    uint32_t status;         /**< TouchStatus。 */
    uint32_t address;        /**< 应答的 7 位 I2C 地址。 */
    char product_id[4];      /**< 芯片原始型号字节，可能没有结尾零。 */
    uint32_t sensor_width;   /**< 芯片配置的原始 X 范围。 */
    uint32_t sensor_height;  /**< 芯片配置的原始 Y 范围。 */
    uint32_t polls;          /**< 已执行的触摸状态查询数。 */
    uint32_t reports;        /**< 已读取并确认的有效帧数。 */
    uint32_t errors;         /**< 运行期间的传输或数据错误数。 */
    uint32_t pressed;        /**< 当前是否按下，1 按下，0 松开。 */
    uint32_t x;              /**< 最后的 X 坐标，0 至显示宽度减 1。 */
    uint32_t y;              /**< 最后的 Y 坐标，0 至显示高度减 1。 */
    uint32_t presses;        /**< 按下事件数。 */
    uint32_t releases;       /**< 松开事件数。 */
} TouchReport;

extern volatile TouchReport g_touch_report;

/** @brief LVGL 单指输入使用的触点状态。 */
typedef struct
{
    uint16_t x;   /**< 水平像素位置。 */
    uint16_t y;   /**< 垂直像素位置。 */
    bool down;    /**< 当前是否按下。 */
} TouchPoint;

typedef struct TouchDevice TouchDevice;

/** @brief 单指触摸设备接口。 */
/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @param width 宽度，单位像素。
 * @param height 高度，单位像素。
 * @return 触摸识别状态。
 */
TouchStatus DevTouch_Init(TouchDevice *self, uint16_t width, uint16_t height);

/**
 * @brief 读取当前触点。短暂通信失误时保持上次状态。
 * @param self 已装配的设备句柄。
 * @return 触点状态。设备未就绪时返回未按下。
 */
TouchPoint DevTouch_Read(TouchDevice *self);



#endif
