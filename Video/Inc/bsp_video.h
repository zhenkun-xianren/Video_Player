#ifndef BSP_VIDEO_H
#define BSP_VIDEO_H

#include <stdbool.h>
#include <stdint.h>

#ifndef BSP_VIDEO_CPU_HZ
#define BSP_VIDEO_CPU_HZ 360000000UL
#endif
#define BSP_VIDEO_HCLK_HZ (BSP_VIDEO_CPU_HZ / 2UL)
#define BSP_VIDEO_FMC_HZ  199679931UL

/** @brief 用板载 24 MHz HSE 启动视频总线时钟。
 *  @return 360 MHz 内核、180 MHz 总线、约 200 MHz FMC 核心时钟、SysTick 和 I/O 补偿均就绪时返回 true。 */
bool BspVideo_StartClock(void);

/** @brief 为本板的帧缓冲填充启用 DMA2D。 */
void BspVideo_InitDma2d(void);

/** @brief DMA2D 填充 RGB565 矩形。 @param address 目标首像素的偶数地址。
 *  @param width 矩形宽，单位像素，1 至 800。 @param height 高，1 至 480。
 *  @param color RGB565 颜色。 @return DMA2D 完成且无错误时返回 true。 */
bool BspVideo_FillRgb565(uint32_t address, uint16_t width, uint16_t height, uint16_t color);

/** @brief 启动 RGB565 矩形的异步 DMA2D 搬运。
 *  @param source 源首像素地址。 @param destination 目标首像素地址。
 *  @param source_pitch 源行步长，单位像素。 @param destination_pitch 目标行步长，单位像素。
 *  @param width 每行像素数。 @param height 行数。 @param clean_source 是否清理源缓存行。
 *  @return 传输已经启动时返回 true。 */
bool BspVideo_CopyRgb565(uint32_t source, uint32_t destination, uint16_t source_pitch,
                         uint16_t destination_pitch, uint16_t width, uint16_t height, bool clean_source);

/** @brief 等待当前 DMA2D 操作到达终态。 @return 成功完成时返回 true。 */
bool BspVideo_WaitDma2d(void);

/** @brief 切换 Cortex-M7 的缓存。 @param instruction 指令缓存。 @param data 数据缓存。 */
void BspVideo_SetCache(bool instruction, bool data);

/** @brief 读取 DWT 时间戳。 @return 32 位 CPU 周期计数。 */
uint32_t BspVideo_Cycles(void);

/** @brief 获取计数单位。 @return 每微秒对应的 CPU 周期数。 */
uint32_t BspVideo_CyclesPerUs(void);

/* Convert a full JPEG MCU buffer (4:2:0) into an RGB565 rectangle. */
bool BspVideo_StartJpeg420(uint32_t source, uint32_t destination, uint16_t pitch,
                             uint16_t width, uint16_t height);

#if LVGL_DMA2D_RASTER
typedef struct
{
    void *destination;
    const void *source;
    uint32_t destination_stride;
    uint32_t source_stride;
    uint16_t width;
    uint16_t height;
    uint16_t color565;
    uint8_t opacity;
    uint8_t source_bytes; /* 0 for a constant color, 2 for RGB565, 4 for straight ARGB8888. */
} BspVideoRaster;

/* Returns false only if software must render the untouched destination. */
bool BspVideo_TryRaster(const BspVideoRaster *draw);
bool BspVideo_RasterFailed(void);

#if LVGL_FRAME_PIPELINE
void BspVideo_EnableStripBlend(const void *first, const void *second);
bool BspVideo_IsBlendStrip(const void *pixels);
bool BspVideo_DeferStripBlend(const void *pixels, uint16_t width, uint16_t height,
                              uint16_t color, uint8_t opacity);
#endif
#endif

/* 0 while active, 1 on completion, -1 on failure. A frame-pipeline copy
 * retains its buffers through one bounded restart after a timeout or error. */
int BspVideo_PollDma2d(void);

#endif
