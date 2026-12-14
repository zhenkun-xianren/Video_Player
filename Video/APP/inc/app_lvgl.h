#ifndef APP_LVGL_H
#define APP_LVGL_H

#include "video_devices.h"

#include <stdbool.h>
#include <stdint.h>

/** @brief 官方 Benchmark 的三组缓存对照。 */
typedef enum
{
    LVGL_BENCH_CACHE_OFF, /**< 两种缓存均关闭。 */
    LVGL_BENCH_ICACHE,    /**< 仅启用 I-Cache。 */
    LVGL_BENCH_BOTH,      /**< I-Cache 和 D-Cache 均启用。 */
    LVGL_BENCH_PROFILES
} LvglBenchProfile;

/** @brief 一组官方场景和实际换帧的结果。定点帧率单位为千分之一帧/秒。 */
typedef struct
{
    uint32_t elapsed_ms;            /**< 全套官方测试耗时，单位毫秒。 */
    uint32_t present_frames;        /**< 硬件完成的换帧数。 */
    uint32_t present_avg_milli;     /**< 全程实际平均帧率，含静止场景。 */
    uint32_t present_peak_milli;    /**< 至少一秒窗口的最高实际帧率。 */
    uint32_t prepare_avg_us;        /**< 平均绘制、同步和搬运时间，单位微秒。 */
    uint32_t prepare_max_us;        /**< 最大绘制、同步和搬运时间，单位微秒。 */
    uint32_t official_avg_fps;      /**< 官方 Benchmark 的各场景平均值。 */
    uint32_t official_peak_fps;     /**< 官方 Benchmark 最高场景平均帧率。 */
    uint32_t valid_scenes;          /**< 官方采样有效的场景数。 */
} LvglBenchResult;

#define LVGL_BENCH_SCENES 16U
typedef struct
{
    uint32_t elapsed_ms;
    uint32_t frames;
    uint32_t min_fps_milli;
    uint32_t longest_gap_us;
    uint32_t prepare_total_us;
    uint32_t prepare_max_us;
} LvglBenchScene;

/** @brief Keil 可读的 LVGL 测试结果。 */
typedef struct
{
    uint32_t status;                 /**< 0 尚未开始，1 测试中，2 完成，3 出错。 */
    uint32_t error;                  /**< LcdResult 错误码，0 表示无错。 */
    uint32_t active_profile;         /**< 当前测试的 LvglBenchProfile。 */
    uint32_t profiles_completed;     /**< 已完成的缓存配置数量。 */
    uint32_t current_frames;         /**< 当前配置已经提交的实际帧数。 */
    uint32_t current_peak_milli;     /**< 当前配置峰值实际帧率。 */
    LvglBenchResult profiles[LVGL_BENCH_PROFILES]; /**< 每组完整结果。 */
    LvglBenchScene scenes[LVGL_BENCH_PROFILES][LVGL_BENCH_SCENES];
} LvglBenchReport;

extern volatile LvglBenchReport g_lvgl_report;

/** @brief 初始化显示并打开触摸测试页。 @return 启动成功标志。 */
bool AppLvgl_Start(LcdLvglDevice *display, RuntimeDevice *runtime, LcdVideoDevice *video);

/** @brief 处理触摸输入及官方测试。 @return 显示正常时返回 true。 */
bool AppLvgl_Poll(void);

#endif
