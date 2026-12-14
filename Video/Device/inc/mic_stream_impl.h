#ifndef MIC_TEST_STREAM_IMPL_H
#define MIC_TEST_STREAM_IMPL_H

#include "dev_device_impl.h"
#include "mic_stream.h"

typedef struct
{
    bool (*start)(MicStream *self, uint16_t *pcm, uint32_t capacity);
    bool (*available)(MicStream *self, uint32_t *samples);
    bool (*stop)(MicStream *self, uint32_t *samples);
} MicStreamOps;

struct MicStream
{
    DevDevice base;
    const MicStreamOps *ops;
};

#endif
