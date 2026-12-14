#include "mic_stream_impl.h"

#include <stddef.h>

/** @copydoc MicStream_Start */
bool MicStream_Start(MicStream *self, uint16_t *pcm, uint32_t capacity)
{
    return self != NULL && pcm != NULL && capacity != 0U &&
           DevDevice_IsReady(&self->base) && self->ops->start(self, pcm, capacity);
}

/** @copydoc MicStream_Available */
bool MicStream_Available(MicStream *self, uint32_t *samples)
{
    if (samples == NULL)
        return false;
    *samples = 0U;
    return self != NULL && DevDevice_IsReady(&self->base) && self->ops->available(self, samples);
}

/** @copydoc MicStream_Stop */
bool MicStream_Stop(MicStream *self, uint32_t *samples)
{
    if (samples == NULL)
        return false;
    *samples = 0U;
    return self != NULL && DevDevice_IsReady(&self->base) && self->ops->stop(self, samples);
}
