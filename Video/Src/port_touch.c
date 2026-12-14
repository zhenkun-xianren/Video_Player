#include "device_touch_impl.h"
#include "port_video_devices.h"
#include <stddef.h>
#include <string.h>

#define GOODIX_NORMAL_ADDRESS 0x5DU
#define GOODIX_ALT_ADDRESS    0x14U
#define GOODIX_PRODUCT_ID     0x8140U
#define GOODIX_RESOLUTION     0x8048U
#define GOODIX_STATUS         0x814EU
#define GOODIX_FIRST_X        0x8150U
#define GOODIX_READY          0x80U
#define GOODIX_COUNT          0x0FU
#define GOODIX_MAX_POINTS     5U
#define TOUCH_MISSED_POLLS    4U

__attribute__((section(".bss.touch_report"))) volatile TouchReport g_touch_report;

typedef struct
{
    TouchDevice device;
    TouchPoint point;
    uint16_t width;
    uint16_t height;
    uint8_t missed;
    uint8_t address;
    const PortTouchBus *bus;
    volatile TouchReport *report;
} PortTouch;

static PortTouch s_port_touch;

/** @brief 读取 Goodix 的连续寄存器。 @param port 端口实例。 @param address 7 位设备地址。
 *  @param reg 首个 16 位寄存器地址。 @param data 目标字节缓冲。
 *  @param count 所需字节数。 @return 成功时返回 true。 */
static bool Read(PortTouch *port, uint8_t address, uint16_t reg, uint8_t *data, uint8_t count)
{
    uint8_t index[] = {(uint8_t)(reg >> 8U), (uint8_t)reg};
    return port->bus->transfer(address, index, sizeof(index), data, count);
}

/** @brief 解码低字节在前的坐标或分辨率。 @param bytes 两字节数据。
 *  @return 解码后的 16 位值。 */
static uint16_t Decode(const uint8_t *bytes)
{
    return (uint16_t)((uint16_t)bytes[1] << 8U) | bytes[0];
}

/** @brief 识别 800×480 模组的 Goodix 控制器。 @param self 板载触摸设备。
 *  @param width 屏幕宽度。 @param height 屏幕高度。 @return 初始化状态。 */
static TouchStatus PortTouch_Init(TouchDevice *self, uint16_t width, uint16_t height)
{
    PortTouch *port = (PortTouch *)self;
    port->width = width;
    port->height = height;
    *port->report = (TouchReport){.status = TOUCH_BUS_ERROR};
    port->point = (TouchPoint){.x = 0U, .y = 0U, .down = false};
    port->missed = 0U;

    for (unsigned alternate = 0U; alternate < 2U; ++alternate)
    {
        uint8_t id[sizeof(port->report->product_id)] = {0};
        uint8_t address = alternate != 0U ? GOODIX_ALT_ADDRESS : GOODIX_NORMAL_ADDRESS;
        if (!port->bus->initialize(alternate != 0U) || !Read(port, address, GOODIX_PRODUCT_ID, id, sizeof(id)))
        {
            continue;
        }
        port->report->address = address;
        for (size_t i = 0U; i < sizeof(id); ++i)
        {
            port->report->product_id[i] = (char)id[i];
        }
        if (memcmp(id, "9147", 4U) != 0 && memcmp(id, "911", 3U) != 0)
        {
            port->report->status = TOUCH_UNKNOWN_ID;
            break;
        }

        uint8_t resolution[4] = {0};
        if (Read(port, address, GOODIX_RESOLUTION, resolution, sizeof(resolution)))
        {
            port->report->sensor_width = Decode(resolution);
            port->report->sensor_height = Decode(&resolution[2]);
        }
        port->address = address;
        port->report->status = TOUCH_ONLINE;
        break;
    }
    return (TouchStatus)port->report->status;
}

/** @brief 更新坐标和按下/松开次数。 @param port 端口实例。 @param point 本次输入状态。 */
static void Publish(PortTouch *port, TouchPoint point)
{
    if (point.down != port->point.down)
    {
        if (point.down)
        {
            ++port->report->presses;
        }
        else
        {
            ++port->report->releases;
        }
    }
    port->point = point;
    port->report->x = point.x;
    port->report->y = point.y;
    port->report->pressed = point.down;
}

/** @brief 从控制器读取一帧，把首个触点作为 LVGL 指针。
 *  @param self 已初始化的设备。 @return 当前触点状态。 */
static TouchPoint PortTouch_Read(TouchDevice *self)
{
    PortTouch *port = (PortTouch *)self;
    if (port->report->status != TOUCH_ONLINE)
    {
        return port->point;
    }

    uint8_t status = 0U;
    uint8_t point[4];
    ++port->report->polls;
    bool ok = Read(port, port->address, GOODIX_STATUS, &status, 1U);
    if (ok && (status & GOODIX_READY) != 0U)
    {
        uint8_t count = status & GOODIX_COUNT;
        bool have_point = count != 0U && count <= GOODIX_MAX_POINTS;
        bool valid = count == 0U || (have_point && Read(port, port->address, GOODIX_FIRST_X, point, sizeof(point)));
        const uint8_t acknowledge[] = {(uint8_t)(GOODIX_STATUS >> 8U), (uint8_t)GOODIX_STATUS, 0U};
        ok = port->bus->transfer(port->address, acknowledge, sizeof(acknowledge), NULL, 0U) && valid;
        if (ok)
        {
            TouchPoint next = port->point;
            if (have_point)
            {
                uint16_t x = Decode(point);
                uint16_t y = Decode(&point[2]);
                if (port->report->sensor_width == port->height && port->report->sensor_height == port->width)
                {
                    /* 原始竖屏坐标转换为本项目的横屏坐标。 */
                    uint16_t raw_x = x;
                    x = y < port->width ? (uint16_t)(port->width - 1U - y) : 0U;
                    y = raw_x;
                }
                next.x = x < port->width ? x : (uint16_t)(port->width - 1U);
                next.y = y < port->height ? y : (uint16_t)(port->height - 1U);
            }
            next.down = have_point;
            ++port->report->reports;
            port->missed = 0U;
            Publish(port, next);
            return port->point;
        }
    }

    if (!ok)
    {
        ++port->report->errors;
        if (port->point.down && ++port->missed >= TOUCH_MISSED_POLLS)
        {
            Publish(port, (TouchPoint){.x = port->point.x, .y = port->point.y, .down = false});
        }
    }
    else
    {
        port->missed = 0U;
    }
    return port->point;
}

static const TouchDeviceOps touch_ops = {.init = PortTouch_Init, .read = PortTouch_Read};

/**
 * @brief 绑定已确认的 Goodix I²C 接口和调试报告。
 * @param bus 持久总线函数表。
 * @return 板载触摸设备句柄。
 */
TouchDevice *PortTouch_Bind(const PortTouchBus *bus)
{
    s_port_touch = (PortTouch){.bus = bus, .report = &g_touch_report};
    DevTouch_BindBase(&s_port_touch.device, &touch_ops);
    return &s_port_touch.device;
}
