#include "dev_voice_impl.h"

#include <stddef.h>

/** @copydoc DevVoice_Begin */
bool DevVoice_Begin(VoiceDevice *device)
{
    return device != NULL && DevDevice_IsReady(&device->base) && device->ops->begin(device);
}

/** @copydoc DevVoice_End */
void DevVoice_End(VoiceDevice *device)
{
    if (device != NULL && DevDevice_IsReady(&device->base))
        device->ops->end(device);
}

/** @copydoc DevVoice_IsUploading */
bool DevVoice_IsUploading(const VoiceDevice *device)
{
    return device != NULL && DevDevice_IsReady(&device->base) && device->ops->uploading != NULL &&
           device->ops->uploading(device);
}

/** @copydoc DevVoice_Cancel */
void DevVoice_Cancel(VoiceDevice *device)
{
    if (device != NULL && DevDevice_IsReady(&device->base))
        device->ops->cancel(device);
}

/** @copydoc DevVoice_Poll */
bool DevVoice_Poll(VoiceDevice *device, VoiceMessage *message)
{
    return device != NULL && message != NULL && DevDevice_IsReady(&device->base) &&
           device->ops->poll(device, message);
}
