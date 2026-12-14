#ifndef DEV_BOARD_IO_IMPL_H
#define DEV_BOARD_IO_IMPL_H

#include "dev_board_io.h"
#include "dev_device_impl.h"

/** @brief 板级装配注入的 Audio 只读操作。 */
typedef struct
{
    AudioResult (*play)(const int8_t *pcm, uint32_t count, const volatile uint32_t *repeat_request, AudioPlayback *playback);
    AudioResult (*play_pcm16)(const int16_t *pcm, uint32_t count, AudioPlayback *playback);
    AudioResult (*stream_start)(void);
    void (*stream_begin)(void);
    uint32_t (*stream_free)(void);
    uint32_t (*stream_buffered)(void);
    void (*stream_write)(const int16_t *pcm, uint32_t frames);
    void (*stream_end)(void);
    uint32_t (*stream_frames)(void);
    uint32_t (*stream_underruns)(void);
    uint32_t (*stream_error)(void);
    void (*stream_stop)(void);
} PortAudioOps;

struct AudioDevice
{
    DevDevice base;
    const PortAudioOps *ops;
};

AudioDevice *PortAudio_Bind(const PortAudioOps *ops);

/** @brief 板级装配注入的 Mic 只读操作。 */
typedef struct
{
    MicResult (*initialize)(void);
    MicResult (*capture)(uint16_t *samples, uint32_t count);
} PortMicOps;

struct MicDevice
{
    DevDevice base;
    const PortMicOps *ops;
};

MicDevice *PortMic_Bind(const PortMicOps *ops);

/** @brief 板级装配注入的 Nor 只读操作。 */
typedef struct
{
    bool (*initialize)(void);
    bool (*identify)(NorInfo *info);
    bool (*is_sector_writable)(uint32_t byte_offset);
    uint16_t (*read_word)(uint32_t byte_offset);
    NorResult (*program_page)(uint32_t byte_offset, const uint16_t *words, uint32_t *status);
    NorResult (*erase_sector)(uint32_t byte_offset, uint32_t *status);
} PortNorOps;

struct NorDevice
{
    DevDevice base;
    const PortNorOps *ops;
};

NorDevice *PortNor_Bind(const PortNorOps *ops);

/** @brief 板级装配注入的 Jpeg 只读操作。 */
typedef struct
{
    bool (*initialize)(void);
    bool (*start)(uint8_t *input, uint32_t padded_bytes);
    int (*poll)(void);
    const void * (*pixels)(void);
    uint16_t (*available_rows)(void);
    uint32_t (*error)(void);
    void (*abort)(void);
} PortJpegOps;

struct JpegDevice
{
    DevDevice base;
    const PortJpegOps *ops;
};

JpegDevice *PortJpeg_Bind(const PortJpegOps *ops);

/** @brief 板级装配注入的 Rgb 只读操作。 */
typedef struct
{
    bool (*initialize)(RgbMode mode);
    bool (*set)(bool red, uint16_t green, bool blue);
} PortRgbOps;

struct RgbDevice
{
    DevDevice base;
    const PortRgbOps *ops;
    RgbMode mode;
};

RgbDevice *PortRgb_Bind(const PortRgbOps *ops);

/** @brief 板级装配注入的 Runtime 只读操作。 */
typedef struct
{
    uint32_t (*tick_ms)(void);
    void (*idle)(void);
    uint32_t (*cycles_per_us)(void);
    void (*clean_data)(void *address, uint32_t bytes);
    void (*set_cache)(bool instruction, bool data);
    void (*return_to_menu)(void);
} PortRuntimeOps;

struct RuntimeDevice
{
    DevDevice base;
    const PortRuntimeOps *ops;
};

RuntimeDevice *PortRuntime_Bind(const PortRuntimeOps *ops);

#endif
