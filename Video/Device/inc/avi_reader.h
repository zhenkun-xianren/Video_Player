#ifndef AVI_READER_H
#define AVI_READER_H

#include <stdbool.h>
#include <stdint.h>

#define AVI_MAX_FPS 90U

typedef bool (*AviReadAt)(void *context, uint32_t offset, void *buffer, uint32_t bytes);

typedef enum
{
    AVI_OK, AVI_END, AVI_IO_ERROR, AVI_INVALID
} AviResult;

typedef enum
{
    AVI_JPEG, AVI_PCM
} AviPacketType;

typedef struct
{
    uint32_t offset;
    uint32_t size;
    AviPacketType type;
} AviPacket;

typedef struct
{
    AviReadAt read;
    void *context;
    uint32_t rate;
    uint32_t scale;
    uint32_t frame_count;
    uint32_t data_end;
    uint32_t next;
    uint32_t record_end;
    uint32_t record_next;
    unsigned video_stream;
    unsigned audio_stream;
} AviReader;

/* AVI 1.0, 640x480 MJPG with 48 kHz signed 16-bit mono PCM. */
AviResult Avi_Open(AviReader *avi, AviReadAt read, void *context, uint32_t file_size);
AviResult Avi_Next(AviReader *avi, AviPacket *packet);

#endif
