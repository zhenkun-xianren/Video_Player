#include "device_lcd_impl.h"
#include "port_video_devices.h"
#include "bsp_lcd.h"
#include "bsp_sdram.h"
#include "bsp_video.h"
#include <stddef.h>

#define RGB565_PIXEL_BYTES            2UL
#define AXI_SRAM_BASE          0x24000000UL
#define AXI_SRAM_END           0x24080000UL
#define D2_SRAM12_BASE         0x30000000UL
#define D2_SRAM12_END          0x30040000UL

typedef struct
{
    LcdDevice device;
} PortLcd;

typedef struct
{
    LcdVideoDevice device;
    uint32_t frame_base;
    uint32_t frame_spacing;
    bool active;
    bool reload_pending;
    uint8_t front_buffer;
    uint8_t next_buffer;
    uint16_t scan_width;
} PortVideo;

static PortLcd s_lcd;
static PortVideo s_video;

/** @brief 转换板级驱动的错误码。 @param result BSP 层返回的结果。
 *  @return Device 层的显示结果。 */
static LcdResult TranslateResult(BspLcdResult result)
{
    switch (result)
    {
        case BSP_LCD_OK:       return LCD_RESULT_OK;
        case BSP_LCD_ARGUMENT: return LCD_RESULT_ARGUMENT;
        case BSP_LCD_GPIO:     return LCD_RESULT_GPIO;
        case BSP_LCD_CLOCK:    return LCD_RESULT_CLOCK;
        case BSP_LCD_TIMEOUT:  return LCD_RESULT_FRAME_TIMEOUT;
        case BSP_LCD_UNDERRUN: return LCD_RESULT_UNDERRUN;
        case BSP_LCD_TRANSFER: return LCD_RESULT_TRANSFER;
    }
    return LCD_RESULT_TRANSFER;
}

/** @brief 启动板载 LCD。 @param self 板载设备对象。 @param pixels 索引帧缓冲。
 *  @param palette RGB888 调色板。 @param palette_count 调色板条数。 @return 启动结果。 */
static LcdResult PortLcd_Init(LcdDevice *self, const uint8_t *pixels,
                              const uint32_t *palette, uint16_t palette_count)
{
    (void)self;
    return TranslateResult(BspLcd_Init(pixels, palette, palette_count));
}

/** @brief 更新显示调色板。 @param self 已初始化的设备对象。
 *  @param palette RGB888 调色板。 @param palette_count 调色板条数。 @return 提交结果。 */
static LcdResult PortLcd_SetPalette(LcdDevice *self, const uint32_t *palette,
                                   uint16_t palette_count)
{
    (void)self;
    return TranslateResult(BspLcd_SetPalette(palette, palette_count));
}

/** @brief 查询扫描状态。 @param self 已初始化的设备对象。 @return 扫描结果。 */
static LcdResult PortLcd_ScanResult(LcdDevice *self)
{
    (void)self;
    return TranslateResult(BspLcd_ScanResult());
}

static const LcdDeviceOps lcd_ops =
{
    .init = PortLcd_Init,
    .set_palette = PortLcd_SetPalette,
    .scan_result = PortLcd_ScanResult
};

/**
 * @brief 装配索引色 LCD 的物理面板。
 * @param width 面板宽度，单位像素。
 * @param height 面板高度，单位像素。
 * @return 设备生命周期覆盖整个固件。
 */
LcdDevice *PortLcd_Bind(uint16_t width, uint16_t height)
{
    DevLcd_BindBase(&s_lcd.device, &lcd_ops, width, height);
    return &s_lcd.device;
}

/** @brief 查找板载 SDRAM 中的帧缓冲地址。
 *  @param port 已装配的视频端口。 @param buffer 缓冲编号。 @return 帧首字节地址。 */
static uint32_t VideoBufferAddress(const PortVideo *port, uint8_t buffer)
{
    return port->frame_base + buffer * port->frame_spacing;
}

/** @brief 启动视频所需的时钟、SDRAM 与 DMA2D。
 *  @param self 板载视频设备。 @return 初始化结果。 */
static LcdResult PortVideo_Init(LcdVideoDevice *self)
{
    PortVideo *port = (PortVideo *)self;
    if (port->active)
    {
        return LCD_RESULT_ARGUMENT;
    }
    if (!BspVideo_StartClock())
    {
        return LCD_RESULT_CLOCK;
    }
    if (BspSdram_Init() != BSP_SDRAM_OK)
    {
        return LCD_RESULT_SDRAM;
    }
    BspVideo_InitDma2d();
    return LCD_RESULT_OK;

}

/** @brief 将后缓冲的矩形交给 DMA2D。
 *  @param self 板载视频设备。 @param second 是否选择第二块缓冲。
 *  @param x 起始列。 @param y 起始行。 @param width 矩形宽。 @param height 矩形高。
 *  @param color RGB565 像素值。 @return 完成状态。 */
static LcdResult PortVideo_Fill(LcdVideoDevice *self, bool second, uint16_t x, uint16_t y,
                               uint16_t width, uint16_t height, uint16_t color)
{
    PortVideo *port = (PortVideo *)self;
    if ((port->active && second == port->front_buffer) || width == 0U || height == 0U ||
        x + (uint32_t)width > self->width || y + (uint32_t)height > self->height)
    {
        return LCD_RESULT_ARGUMENT;
    }

    uint32_t address = VideoBufferAddress(port, second) + ((uint32_t)y * self->width + x) * RGB565_PIXEL_BYTES;
    return BspVideo_FillRgb565(address, width, height, color) ? LCD_RESULT_OK : LCD_RESULT_DMA2D;

}

/** @brief 启动 RGB565 面板扫描。 @param self 板载视频设备。
 *  @param second 首帧是否使用第二块缓冲。 @param width 扫描宽度，单位像素。
 *  @return 首帧扫描结果。 */
static LcdResult PortVideo_ScanWindow(LcdVideoDevice *self, bool second, uint16_t width)
{
    PortVideo *port = (PortVideo *)self;
    if (port->active)
    {
        return LCD_RESULT_ARGUMENT;
    }

    LcdResult result = TranslateResult(BspLcd_StartRgb565Window(VideoBufferAddress(port, second), width));
    if (result == LCD_RESULT_OK)
    {
        port->active = true;
        port->front_buffer = second;
        port->scan_width = width;
    }
    return result;

}

/** @brief 提交后缓冲，并在 LTDC 确认切换后更新前缓冲状态。
 *  @param self 板载视频设备。 @param second 是否提交第二块缓冲。
 *  @return 切换结果。 */
static LcdResult PortVideo_Scan(LcdVideoDevice *self, bool second)
{
    return PortVideo_ScanWindow(self, second, self->width);
}

/**
 * @brief 等待垂直消隐并更新行扫描活动缓冲。
 * @param self 已初始化的视频句柄。
 * @param second 选择第二块缓冲。
 * @return 切换确认结果。
 */
static LcdResult PortVideo_Present(LcdVideoDevice *self, bool second)
{
    PortVideo *port = (PortVideo *)self;
    if (!port->active || second == port->front_buffer)
    {
        return LCD_RESULT_ARGUMENT;
    }
    LcdResult result = TranslateResult(BspLcd_PresentRgb565(VideoBufferAddress(port, second)));
    if (result == LCD_RESULT_OK)
    {
        port->front_buffer = second;
    }
    else
    {
        /* 待重载的地址仍可能生效，此时两块缓冲都禁止写入。 */
        self->base.ready = false;
        port->active = false;
    }
    return result;

}

/** @brief 读取扫描错误标志。 @param self 板载视频设备。 @return 扫描状态。 */
static LcdResult PortVideo_ScanResult(LcdVideoDevice *self)
{
    PortVideo *port = (PortVideo *)self;
    return port->active ? TranslateResult(BspLcd_ScanResult()) : LCD_RESULT_ARGUMENT;

}

/** @brief 搬运内部 SRAM 条带或同步前缓冲中的更新区域。
 *  @param self 板载视频设备。 @param target 目标缓冲编号。 @param from 源缓冲编号。
 *  @param rect 目标区域。 @param pixels 源条带；空指针表示前缓冲对应区域。
 *  @param pitch 条带像素步长。 @return 复制启动结果。 */
static LcdResult PortVideo_CopyTo(LcdVideoDevice *self, uint8_t target, uint8_t from,
                                 const LcdVideoRect *rect, const void *pixels, uint16_t pitch)
{
    PortVideo *port = (PortVideo *)self;
    if (!port->active || target >= LCD_PLAYBACK_BUFFERS || from >= LCD_PLAYBACK_BUFFERS ||
        target == port->front_buffer || (port->reload_pending && target == port->next_buffer) ||
        (pixels == NULL && target == from) || rect == NULL ||
        rect->width == 0U || rect->height == 0U ||
        rect->x + (uint32_t)rect->width > self->width ||
        rect->y + (uint32_t)rect->height > self->height)
    {
        return LCD_RESULT_ARGUMENT;
    }

    uint32_t offset = ((uint32_t)rect->y * self->width + rect->x) * RGB565_PIXEL_BYTES;
    uint32_t source = VideoBufferAddress(port, from) + offset;
    bool stripe = pixels != NULL;
    if (stripe)
    {
        source = (uint32_t)(uintptr_t)pixels;
        uint32_t bytes = ((uint32_t)(rect->height - 1U) * pitch + rect->width) * RGB565_PIXEL_BYTES;
        const bool axi = source >= AXI_SRAM_BASE && source < AXI_SRAM_END &&
                         bytes <= AXI_SRAM_END - source;
        const bool d2 = source >= D2_SRAM12_BASE && source < D2_SRAM12_END &&
                        bytes <= D2_SRAM12_END - source;
        if (pitch < rect->width || (!axi && !d2))
        {
            return LCD_RESULT_ARGUMENT;
        }
    }
    else
    {
        pitch = self->width;
    }

    return BspVideo_CopyRgb565(source, VideoBufferAddress(port, target) + offset, pitch, self->width,
                               rect->width, rect->height, stripe) ? LCD_RESULT_OK : LCD_RESULT_DMA2D;

}

/**
 * @brief 拷贝像素或前缓冲同坐标范围。
 * @param self 已初始化的视频句柄。
 * @param second 选择第二块目标缓冲。
 * @param rect 矩形，单位像素。
 * @param pixels 源像素条带，空指针时复制前缓冲。
 * @param pitch 像素步长。
 * @return DMA 启动结果。
 */
static LcdResult PortVideo_Copy(LcdVideoDevice *self, bool second, const LcdVideoRect *rect,
                               const void *pixels, uint16_t pitch)
{
    PortVideo *port = (PortVideo *)self;
    return PortVideo_CopyTo(self, second, port->front_buffer, rect, pixels, pitch);

}

/** @brief 等待 DMA2D 搬运完成。 @param self 板载视频设备。 @return 完成结果。 */
static LcdResult PortVideo_WaitCopy(LcdVideoDevice *self)
{
    (void)self;
    return BspVideo_WaitDma2d() ? LCD_RESULT_OK : LCD_RESULT_DMA2D;
}

/**
 * @brief 把 JPEG MCU 行转换到指定 RGB565 后缓冲。
 * @param self 已初始化的视频句柄。
 * @param buffer 目标缓冲编号。
 * @param rect 目标区域，单位像素。
 * @param mcu 解码行数据，传输完成前保持有效。
 * @return DMA 启动结果。
 */
static LcdResult PortVideo_ConvertJpeg(LcdVideoDevice *self, uint8_t buffer,
                                       const LcdVideoRect *rect, const void *mcu)
{
    PortVideo *port = (PortVideo *)self;
    uint32_t left = (self->width - port->scan_width) / 2U;
    if (!port->active || buffer >= LCD_PLAYBACK_BUFFERS || buffer == port->front_buffer ||
        (port->reload_pending && buffer == port->next_buffer) ||
        rect->x < left || rect->x + (uint32_t)rect->width > left + port->scan_width ||
        rect->y + (uint32_t)rect->height > self->height)
        return LCD_RESULT_ARGUMENT;
    uint32_t dest = VideoBufferAddress(port, buffer) +
                    ((uint32_t)rect->y * port->scan_width + rect->x - left) * RGB565_PIXEL_BYTES;
    return BspVideo_StartJpeg420((uint32_t)mcu, dest, port->scan_width, rect->width, rect->height) ?
           LCD_RESULT_OK : LCD_RESULT_DMA2D;

}

/**
 * @brief 排队下一块扫描缓冲。
 * @param self 已初始化的视频句柄。
 * @param buffer 目标缓冲编号。
 * @return 地址排队结果。
 */
static LcdResult PortVideo_Queue(LcdVideoDevice *self, uint8_t buffer)
{
    PortVideo *port = (PortVideo *)self;
    if (!port->active || port->reload_pending ||
        buffer >= LCD_PLAYBACK_BUFFERS || buffer == port->front_buffer)
        return LCD_RESULT_ARGUMENT;
    LcdResult result = TranslateResult(BspLcd_QueueRgb565(VideoBufferAddress(port, buffer)));
    if (result == LCD_RESULT_OK)
    {
        port->next_buffer = buffer;
        port->reload_pending = true;
    }
    return result;

}

/**
 * @brief 提交已由 LTDC 生效的前缓冲状态。
 * @param self 已初始化的视频句柄。
 * @return 正等待的缓冲生效时为 true。
 */
static bool PortVideo_Latched(LcdVideoDevice *self)
{
    PortVideo *port = (PortVideo *)self;
    if (!port->reload_pending || !BspLcd_Reloaded())
        return false;
    port->front_buffer = port->next_buffer;
    port->reload_pending = false;
    return true;

}

/**
 * @brief 查询最近一次 DMA2D 搬运的状态。
 * @param self 已初始化的视频句柄。
 * @return 0 表示忙，1 表示完成，负值表示失败。
 */
static int PortVideo_PollCopy(LcdVideoDevice *self)
{
    (void)self;
    return BspVideo_PollDma2d();
}

/** @copydoc DevLcdVideo_OverlayStorage */
static uint16_t *PortVideo_OverlayStorage(LcdVideoDevice *self, uint32_t bytes)
{
    const PortVideo *port = (const PortVideo *)self;
    if (!port->active || bytes == 0U || bytes > BSP_SDRAM_OVERLAY_BYTES)
        return NULL;
    return (uint16_t *)(uintptr_t)BSP_SDRAM_OVERLAY_ADDRESS;
}

/** @copydoc DevLcdVideo_Overlay */
static LcdResult PortVideo_Overlay(LcdVideoDevice *self, const LcdVideoRect *rect,
                                   const uint16_t *pixels, uint16_t stride)
{
    const PortVideo *port = (const PortVideo *)self;
    if (!port->active)
        return LCD_RESULT_ARGUMENT;
    if (rect == NULL)
        return TranslateResult(BspLcd_Overlay(0U, 0U, 0U, 0U, NULL, 0U));
    return TranslateResult(BspLcd_Overlay(rect->x, rect->y, rect->width, rect->height, pixels, stride));
}

static const LcdVideoDeviceOps video_ops =
{
    .init = PortVideo_Init,
    .fill = PortVideo_Fill,
    .scan = PortVideo_Scan,
    .present = PortVideo_Present,
    .scan_result = PortVideo_ScanResult,
    .copy = PortVideo_Copy,
    .wait_copy = PortVideo_WaitCopy,
    .jpeg_to_back = PortVideo_ConvertJpeg,
    .queue = PortVideo_Queue,
    .latched = PortVideo_Latched,
    .scan_window = PortVideo_ScanWindow,
    .copy_to = PortVideo_CopyTo,
    .poll_copy = PortVideo_PollCopy,
    .overlay_storage = PortVideo_OverlayStorage,
    .overlay = PortVideo_Overlay,
};

/**
 * @brief 注入面板尺寸及 SDRAM 帧缓冲范围。
 * @param width 面板宽度，单位像素。
 * @param height 面板高度，单位像素。
 * @param frame_base 第一块帧缓冲的物理起始地址。
 * @param frame_spacing 相邻帧缓冲首地址间距，单位字节。
 * @return 已装配的视频句柄。
 */
LcdVideoDevice *PortLcdVideo_Bind(uint16_t width, uint16_t height,
                                 uint32_t frame_base, uint32_t frame_spacing)
{
    s_video = (PortVideo){.frame_base = frame_base, .frame_spacing = frame_spacing};
    DevLcdVideo_BindBase(&s_video.device, &video_ops, width, height);
    return &s_video.device;
}
