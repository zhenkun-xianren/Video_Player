#ifndef DEVICE_LCD_H
#define DEVICE_LCD_H

#include <stdbool.h>
#include <stdint.h>

/** @brief LCD 启动和扫描的结果。 */
typedef enum
{
    LCD_RESULT_OK,            /**< 操作成功。 */
    LCD_RESULT_ARGUMENT,      /**< 缓冲区或调色板参数无效。 */
    LCD_RESULT_GPIO,          /**< 显示引脚或控制电平配置失败。 */
    LCD_RESULT_CLOCK,         /**< 像素时钟未锁定。 */
    LCD_RESULT_FRAME_TIMEOUT, /**< 等待扫描或垂直消隐超时。 */
    LCD_RESULT_UNDERRUN,      /**< 扫描 FIFO 欠载。 */
    LCD_RESULT_TRANSFER,      /**< 帧缓冲访问失败。 */
    LCD_RESULT_SDRAM,          /**< SDRAM 初始化失败。 */
    LCD_RESULT_DMA2D           /**< DMA2D 填充失败。 */
} LcdResult;

typedef struct LcdDevice LcdDevice;

/** @brief 使用 RGB888 调色板的 8 位索引帧缓冲显示接口。 */
/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @param pixels 按行排列的像素或索引缓冲区，DMA 异步使用时保持有效至传输完成。
 * @param palette 按索引排列的 0xRRGGBB 调色板。
 * @param palette_count 调色板条数，范围 1 至 256。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcd_Init(LcdDevice *self, const uint8_t *pixels, const uint32_t *palette, uint16_t palette_count);

/**
 * @brief 在垂直消隐期间提交调色板。
 * @param self 已装配的设备句柄。
 * @param palette 按索引排列的 0xRRGGBB 调色板。
 * @param palette_count 调色板条数，范围 1 至 256。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcd_SetPalette(LcdDevice *self, const uint32_t *palette, uint16_t palette_count);

/**
 * @brief 查询显示控制器的扫描状态。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcd_ScanResult(LcdDevice *self);

/**
 * @brief 取得设备的显示宽度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcd_Width(LcdDevice *self);

/**
 * @brief 取得设备的显示高度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcd_Height(LcdDevice *self);



/** @brief RGB565 矩形在帧缓冲中的像素坐标与尺寸。 */
typedef struct
{
    uint16_t x;      /**< 左侧起始列。 */
    uint16_t y;      /**< 顶部起始行。 */
    uint16_t width;  /**< 每行有效像素数。 */
    uint16_t height; /**< 有效行数。 */
} LcdVideoRect;

#define LCD_PLAYBACK_BUFFERS 4U

typedef struct LcdVideoDevice LcdVideoDevice;

/** @brief 两个 RGB565 帧缓冲的绘制与扫描接口。 */
/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Init(LcdVideoDevice *self);

/**
 * @brief 填充 RGB565 帧缓冲中的矩形。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @param x 以像素计的左侧起始列。
 * @param y 以像素计的顶部起始行。
 * @param width 宽度，单位像素。
 * @param height 高度，单位像素。
 * @param color RGB565 像素编码。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Fill(LcdVideoDevice *self, bool second, uint16_t x, uint16_t y, uint16_t width, uint16_t height, uint16_t color);

/**
 * @brief 启动指定帧缓冲的全宽扫描。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Scan(LcdVideoDevice *self, bool second);

/**
 * @brief 在垂直消隐期间切换显示缓冲。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Present(LcdVideoDevice *self, bool second);

/**
 * @brief 查询显示控制器的扫描状态。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_ScanResult(LcdVideoDevice *self);

/**
 * @brief 拷贝指定矩形到显示缓冲。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @param rect 帧缓冲中的目标矩形，坐标与尺寸以像素计。
 * @param pixels 按行排列的像素或索引缓冲区，DMA 异步使用时保持有效至传输完成。
 * @param pitch 源缓冲每行步长，单位像素。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Copy(LcdVideoDevice *self, bool second, const LcdVideoRect *rect, const void *pixels, uint16_t pitch);

/**
 * @brief 等待显示搬运完成。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_WaitCopy(LcdVideoDevice *self);

/**
 * @brief 启动 JPEG MCU 行到 RGB565 帧缓冲的转换。
 * @param self 已装配的设备句柄。
 * @param buffer 帧缓冲编号，从零开始。
 * @param rect 帧缓冲中的目标矩形，坐标与尺寸以像素计。
 * @param mcu JPEG 解码后的 MCU 行缓冲，传输完成前保持有效。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_JpegToBack(LcdVideoDevice *self, uint8_t buffer, const LcdVideoRect *rect, const void *mcu);

/**
 * @brief 提交下一次垂直消隐要扫描的帧缓冲。
 * @param self 已装配的设备句柄。
 * @param buffer 帧缓冲编号，从零开始。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Queue(LcdVideoDevice *self, uint8_t buffer);

/**
 * @brief 查询排队的帧缓冲是否已经生效。
 * @param self 已装配的设备句柄。
 * @return 已提交的帧缓冲生效时为 true。
 */
bool DevLcdVideo_Latched(LcdVideoDevice *self);

/**
 * @brief 启动指定帧缓冲的窗口扫描。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @param width 宽度，单位像素。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_ScanWindow(LcdVideoDevice *self, bool second, uint16_t width);

/**
 * @brief 异步拷贝像素或同位置矩形到目标缓冲。
 * @param self 已装配的设备句柄。
 * @param target 目标帧缓冲编号，从零开始。
 * @param source 源帧缓冲编号，从零开始。
 * @param rect 帧缓冲中的目标矩形，坐标与尺寸以像素计。
 * @param pixels 按行排列的像素或索引缓冲区，DMA 异步使用时保持有效至传输完成。
 * @param pitch 源缓冲每行步长，单位像素。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_CopyTo(LcdVideoDevice *self, uint8_t target, uint8_t source, const LcdVideoRect *rect, const void *pixels, uint16_t pitch);

/**
 * @brief 查询异步搬运状态。
 * @param self 已装配的设备句柄。
 * @return 0 表示忙，1 表示完成，负值表示失败。
 */
int DevLcdVideo_PollCopy(LcdVideoDevice *self);

/**
 * @brief 取得设备的显示宽度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcdVideo_Width(LcdVideoDevice *self);

/** @brief 借用独立于视频扫描帧的叠加层存储。@param self 显示句柄。
 *  @param bytes 需要的连续字节数。@return 对齐缓冲，空间不足时为空。 */
uint16_t *DevLcdVideo_OverlayStorage(LcdVideoDevice *self, uint32_t bytes);

/** @brief 排队显示或隐藏 ARGB4444 叠加层。@param self 显示句柄。
 *  @param rect 位置和尺寸，隐藏时传空。@param pixels 叠加层缓冲，隐藏时传空。
 *  @param stride 行跨度，单位像素。@return 排队状态。 */
LcdResult DevLcdVideo_Overlay(LcdVideoDevice *self, const LcdVideoRect *rect,
                              const uint16_t *pixels, uint16_t stride);

/**
 * @brief 取得设备的显示高度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcdVideo_Height(LcdVideoDevice *self);



#endif
