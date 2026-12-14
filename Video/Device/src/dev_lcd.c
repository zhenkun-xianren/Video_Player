#include "device_lcd_impl.h"

#include <stddef.h>

/**
 * @brief 按能力类型初始化实例。
 * @param base 设备对象的生命周期成员。
 * @return 零表示成功，其余值表示初始化错误。
 */
static int DevLcd_Initialize(DevDevice *base)
{
    LcdDevice *self = (LcdDevice *)base;
    return self->ops->init(self, self->pixels, self->palette, self->palette_count);
}

/**
 * @brief 在板级装配阶段绑定能力对象。
 * @param self 持久设备存储。
 * @param ops 具体实现的只读方法表。
 * @param width 屏幕像素数。
 * @param height 屏幕像素数。
 */
void DevLcd_BindBase(LcdDevice *self, const LcdDeviceOps *ops, uint16_t width, uint16_t height)
{
    static const DevLifecycle lifecycle = {.initialize = DevLcd_Initialize};
    *self = (LcdDevice){
        .base = {.lifecycle = &lifecycle},
        .ops = ops,
        .width = width,
        .height = height,
    };
}

/**
 * @brief 初始化设备并提交本实例的就绪状态。
 * @param self 已装配的设备句柄。
 * @param pixels 按行排列的像素或索引缓冲区，DMA 异步使用时保持有效至传输完成。
 * @param palette 按索引排列的 0xRRGGBB 调色板。
 * @param palette_count 调色板条数，范围 1 至 256。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcd_Init(LcdDevice *self, const uint8_t *pixels, const uint32_t *palette, uint16_t palette_count)
{
    if (self == NULL)
        return LCD_RESULT_ARGUMENT;
    if (pixels == NULL || palette == NULL || palette_count == 0U || palette_count > 256U)
    {
        self->base.ready = false;
        return LCD_RESULT_ARGUMENT;
    }
    self->pixels = pixels;
    self->palette = palette;
    self->palette_count = palette_count;
    const int status = DevDevice_Init(&self->base);
    return status == DEV_DEVICE_INVALID ? LCD_RESULT_ARGUMENT : (LcdResult)status;
}

/**
 * @brief 在垂直消隐期间提交调色板。
 * @param self 已装配的设备句柄。
 * @param palette 按索引排列的 0xRRGGBB 调色板。
 * @param palette_count 调色板条数，范围 1 至 256。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcd_SetPalette(LcdDevice *self, const uint32_t *palette, uint16_t palette_count)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->set_palette != NULL &&
        palette != NULL &&
        palette_count != 0U &&
        palette_count <= 256U)
        return self->ops->set_palette(self, palette, palette_count);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 查询显示控制器的扫描状态。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcd_ScanResult(LcdDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->scan_result != NULL)
        return self->ops->scan_result(self);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 取得设备的显示宽度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcd_Width(LcdDevice *self)
{
    return self != NULL ? self->width : 0U;
}

/**
 * @brief 取得设备的显示高度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcd_Height(LcdDevice *self)
{
    return self != NULL ? self->height : 0U;
}

/**
 * @brief 按能力类型初始化实例。
 * @param base 设备对象的生命周期成员。
 * @return 零表示成功，其余值表示初始化错误。
 */
static int DevLcdVideo_Initialize(DevDevice *base)
{
    LcdVideoDevice *self = (LcdVideoDevice *)base;
    return self->ops->init(self);
}

/**
 * @brief 在板级装配阶段绑定能力对象。
 * @param self 持久设备存储。
 * @param ops 具体实现的只读方法表。
 * @param width 屏幕像素数。
 * @param height 屏幕像素数。
 */
void DevLcdVideo_BindBase(LcdVideoDevice *self, const LcdVideoDeviceOps *ops, uint16_t width, uint16_t height)
{
    static const DevLifecycle lifecycle = {.initialize = DevLcdVideo_Initialize};
    *self = (LcdVideoDevice){
        .base = {.lifecycle = &lifecycle},
        .ops = ops,
        .width = width,
        .height = height,
    };
}

/** @copydoc DevLcdVideo_OverlayStorage */
uint16_t *DevLcdVideo_OverlayStorage(LcdVideoDevice *self, uint32_t bytes)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->overlay_storage != NULL)
        return self->ops->overlay_storage(self, bytes);
    return NULL;
}

/** @copydoc DevLcdVideo_Overlay */
LcdResult DevLcdVideo_Overlay(LcdVideoDevice *self, const LcdVideoRect *rect,
                              const uint16_t *pixels, uint16_t stride)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->overlay != NULL &&
        (rect == NULL) == (pixels == NULL))
        return self->ops->overlay(self, rect, pixels, stride);
    return LCD_RESULT_ARGUMENT;
}

/** @copydoc DevLcdVideo_Init */
LcdResult DevLcdVideo_Init(LcdVideoDevice *self)
{
    if (self == NULL)
        return LCD_RESULT_ARGUMENT;
    const int status = DevDevice_Init(&self->base);
    return status == DEV_DEVICE_INVALID ? LCD_RESULT_ARGUMENT : (LcdResult)status;
}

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
LcdResult DevLcdVideo_Fill(LcdVideoDevice *self, bool second, uint16_t x, uint16_t y, uint16_t width, uint16_t height, uint16_t color)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->fill != NULL)
        return self->ops->fill(self, second, x, y, width, height, color);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 启动指定帧缓冲的全宽扫描。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Scan(LcdVideoDevice *self, bool second)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->scan != NULL)
        return self->ops->scan(self, second);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 在垂直消隐期间切换显示缓冲。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Present(LcdVideoDevice *self, bool second)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->present != NULL)
        return self->ops->present(self, second);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 查询显示控制器的扫描状态。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_ScanResult(LcdVideoDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->scan_result != NULL)
        return self->ops->scan_result(self);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 拷贝指定矩形到显示缓冲。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @param rect 帧缓冲中的目标矩形，坐标与尺寸以像素计。
 * @param pixels 按行排列的像素或索引缓冲区，DMA 异步使用时保持有效至传输完成。
 * @param pitch 源缓冲每行步长，单位像素。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Copy(LcdVideoDevice *self, bool second, const LcdVideoRect *rect, const void *pixels, uint16_t pitch)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->copy != NULL &&
        rect != NULL)
        return self->ops->copy(self, second, rect, pixels, pitch);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 等待显示搬运完成。
 * @param self 已装配的设备句柄。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_WaitCopy(LcdVideoDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->wait_copy != NULL)
        return self->ops->wait_copy(self);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 启动 JPEG MCU 行到 RGB565 帧缓冲的转换。
 * @param self 已装配的设备句柄。
 * @param buffer 帧缓冲编号，从零开始。
 * @param rect 帧缓冲中的目标矩形，坐标与尺寸以像素计。
 * @param mcu JPEG 解码后的 MCU 行缓冲，传输完成前保持有效。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_JpegToBack(LcdVideoDevice *self, uint8_t buffer, const LcdVideoRect *rect, const void *mcu)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->jpeg_to_back != NULL &&
        rect != NULL)
        return self->ops->jpeg_to_back(self, buffer, rect, mcu);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 提交下一次垂直消隐要扫描的帧缓冲。
 * @param self 已装配的设备句柄。
 * @param buffer 帧缓冲编号，从零开始。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_Queue(LcdVideoDevice *self, uint8_t buffer)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->queue != NULL)
        return self->ops->queue(self, buffer);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 查询排队的帧缓冲是否已经生效。
 * @param self 已装配的设备句柄。
 * @return 已提交的帧缓冲生效时为 true。
 */
bool DevLcdVideo_Latched(LcdVideoDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->latched != NULL)
        return self->ops->latched(self);
    return false;
}

/**
 * @brief 启动指定帧缓冲的窗口扫描。
 * @param self 已装配的设备句柄。
 * @param second 为 true 选择第二块帧缓冲。
 * @param width 宽度，单位像素。
 * @return 显示结果，LCD_RESULT_OK 表示成功。
 */
LcdResult DevLcdVideo_ScanWindow(LcdVideoDevice *self, bool second, uint16_t width)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->scan_window != NULL)
        return self->ops->scan_window(self, second, width);
    return LCD_RESULT_ARGUMENT;
}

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
LcdResult DevLcdVideo_CopyTo(LcdVideoDevice *self, uint8_t target, uint8_t source, const LcdVideoRect *rect, const void *pixels, uint16_t pitch)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->copy_to != NULL &&
        rect != NULL)
        return self->ops->copy_to(self, target, source, rect, pixels, pitch);
    return LCD_RESULT_ARGUMENT;
}

/**
 * @brief 查询异步搬运状态。
 * @param self 已装配的设备句柄。
 * @return 0 表示忙，1 表示完成，负值表示失败。
 */
int DevLcdVideo_PollCopy(LcdVideoDevice *self)
{
    if (self != NULL &&
        DevDevice_IsReady(&self->base) &&
        self->ops->poll_copy != NULL)
        return self->ops->poll_copy(self);
    return -1;
}

/**
 * @brief 取得设备的显示宽度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcdVideo_Width(LcdVideoDevice *self)
{
    return self != NULL ? self->width : 0U;
}

/**
 * @brief 取得设备的显示高度。
 * @param self 已装配的设备句柄。
 * @return 有效像素数，句柄无效时为零。
 */
uint16_t DevLcdVideo_Height(LcdVideoDevice *self)
{
    return self != NULL ? self->height : 0U;
}
