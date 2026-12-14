#ifndef VIDEO_DEV_VOICE_IMPL_H
#define VIDEO_DEV_VOICE_IMPL_H

#include "dev_device_impl.h"
#include "dev_voice.h"

/** @brief 语音设备的非阻塞操作表。 */
typedef struct
{
    bool (*begin)(VoiceDevice *device);
    void (*end)(VoiceDevice *device);
    void (*cancel)(VoiceDevice *device);
    bool (*poll)(VoiceDevice *device, VoiceMessage *message);
    bool (*uploading)(const VoiceDevice *device); /* 录完再传的端口提供，流式端口可空。 */
} VoiceOps;

struct VoiceDevice
{
    DevDevice base;
    const VoiceOps *ops;
};

#endif
