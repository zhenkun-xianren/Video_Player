#include "dev_board_io_impl.h"

#include <stddef.h>

/**
 * @brief 准备本实例的设备访问。
 * @param base 能力对象的生命周期成员。
 * @return 成功时为零，其余值表示初始化错误。
 */
static int InitAudio(DevDevice *base)
{
    AudioDevice *self = (AudioDevice *)base;
    return self->ops != NULL ? 0 : DEV_DEVICE_INVALID;
}

typedef struct
{
    AudioDevice device;
} PortAudio;

typedef struct
{
    MicDevice device;
} PortMic;

typedef struct
{
    NorDevice device;
} PortNor;

typedef struct
{
    JpegDevice device;
} PortJpeg;

typedef struct
{
    RgbDevice device;
} PortRgb;

typedef struct
{
    RuntimeDevice device;
} PortRuntime;

/**
 * @brief 装配物理设备的访问入口。
 * @param ops 长期有效的板级操作表。
 * @return 固定硬件通道的能力句柄。
 */
AudioDevice *PortAudio_Bind(const PortAudioOps *ops)
{
    static PortAudio port;
    static const DevLifecycle lifecycle = {.initialize = InitAudio};
    port.device = (AudioDevice){.base = {.lifecycle = &lifecycle}, .ops = ops};
    return &port.device;
}

/**
 * @brief 准备本实例的设备访问。
 * @param base 能力对象的生命周期成员。
 * @return 成功时为零，其余值表示初始化错误。
 */
static int InitMic(DevDevice *base)
{
    MicDevice *self = (MicDevice *)base;
    return self->ops->initialize();
}

/**
 * @brief 装配物理设备的访问入口。
 * @param ops 长期有效的板级操作表。
 * @return 固定硬件通道的能力句柄。
 */
MicDevice *PortMic_Bind(const PortMicOps *ops)
{
    static PortMic port;
    static const DevLifecycle lifecycle = {.initialize = InitMic};
    port.device = (MicDevice){.base = {.lifecycle = &lifecycle}, .ops = ops};
    return &port.device;
}

/**
 * @brief 准备本实例的设备访问。
 * @param base 能力对象的生命周期成员。
 * @return 成功时为零，其余值表示初始化错误。
 */
static int InitNor(DevDevice *base)
{
    NorDevice *self = (NorDevice *)base;
    return self->ops->initialize() ? 0 : DEV_DEVICE_INVALID;
}

/**
 * @brief 装配物理设备的访问入口。
 * @param ops 长期有效的板级操作表。
 * @return 固定硬件通道的能力句柄。
 */
NorDevice *PortNor_Bind(const PortNorOps *ops)
{
    static PortNor port;
    static const DevLifecycle lifecycle = {.initialize = InitNor};
    port.device = (NorDevice){.base = {.lifecycle = &lifecycle}, .ops = ops};
    return &port.device;
}

/**
 * @brief 准备本实例的设备访问。
 * @param base 能力对象的生命周期成员。
 * @return 成功时为零，其余值表示初始化错误。
 */
static int InitJpeg(DevDevice *base)
{
    JpegDevice *self = (JpegDevice *)base;
    return self->ops->initialize() ? 0 : DEV_DEVICE_INVALID;
}

/**
 * @brief 装配物理设备的访问入口。
 * @param ops 长期有效的板级操作表。
 * @return 固定硬件通道的能力句柄。
 */
JpegDevice *PortJpeg_Bind(const PortJpegOps *ops)
{
    static PortJpeg port;
    static const DevLifecycle lifecycle = {.initialize = InitJpeg};
    port.device = (JpegDevice){.base = {.lifecycle = &lifecycle}, .ops = ops};
    return &port.device;
}

/**
 * @brief 准备本实例的设备访问。
 * @param base 能力对象的生命周期成员。
 * @return 成功时为零，其余值表示初始化错误。
 */
static int InitRgb(DevDevice *base)
{
    RgbDevice *self = (RgbDevice *)base;
    return self->ops->initialize(self->mode) ? 0 : DEV_DEVICE_INVALID;
}

/**
 * @brief 装配物理设备的访问入口。
 * @param ops 长期有效的板级操作表。
 * @return 固定硬件通道的能力句柄。
 */
RgbDevice *PortRgb_Bind(const PortRgbOps *ops)
{
    static PortRgb port;
    static const DevLifecycle lifecycle = {.initialize = InitRgb};
    port.device = (RgbDevice){.base = {.lifecycle = &lifecycle}, .ops = ops};
    return &port.device;
}

/**
 * @brief 准备本实例的设备访问。
 * @param base 能力对象的生命周期成员。
 * @return 成功时为零，其余值表示初始化错误。
 */
static int InitRuntime(DevDevice *base)
{
    RuntimeDevice *self = (RuntimeDevice *)base;
    return self->ops != NULL ? 0 : DEV_DEVICE_INVALID;
}

/**
 * @brief 装配物理设备的访问入口。
 * @param ops 长期有效的板级操作表。
 * @return 固定硬件通道的能力句柄。
 */
RuntimeDevice *PortRuntime_Bind(const PortRuntimeOps *ops)
{
    static PortRuntime port;
    static const DevLifecycle lifecycle = {.initialize = InitRuntime};
    port.device = (RuntimeDevice){.base = {.lifecycle = &lifecycle}, .ops = ops};
    return &port.device;
}
