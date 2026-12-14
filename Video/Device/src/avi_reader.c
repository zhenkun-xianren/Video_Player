#include "avi_reader.h"
#include <string.h>

#define FCC(a,b,c,d) ((uint32_t)(a) | ((uint32_t)(b) << 8) | \
                      ((uint32_t)(c) << 16) | ((uint32_t)(d) << 24))
#define LIST FCC('L','I','S','T')

typedef struct
{
    uint32_t id, offset, size, next;
} Chunk;

static uint32_t U16(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8);
}

static uint32_t U32(const uint8_t *p)
{
    return U16(p) | (U16(p + 2) << 16);
}

static AviResult ReadChunk(const AviReader *avi, uint32_t pos, uint32_t end, Chunk *c)
{
    uint8_t b[8];
    if (pos > end || end - pos < sizeof(b))
        return AVI_INVALID;
    if (!avi->read(avi->context, pos, b, sizeof(b)))
        return AVI_IO_ERROR;

    c->id = U32(b);
    c->offset = pos + sizeof(b);
    c->size = U32(b + 4);
    uint32_t room = end - c->offset;
    if (c->size > room || (c->size & 1U) > room - c->size)
        return AVI_INVALID;
    c->next = c->offset + c->size + (c->size & 1U);
    return AVI_OK;
}

static AviResult Prefix(const AviReader *avi, const Chunk *c, void *data, uint32_t bytes)
{
    if (c->size < bytes)
        return AVI_INVALID;
    return avi->read(avi->context, c->offset, data, bytes) ? AVI_OK : AVI_IO_ERROR;
}

static AviResult ParseStream(AviReader *avi, const Chunk *list, unsigned index)
{
    uint8_t hdr[48], fmt[20];
    Chunk format = {0};
    bool has_header = false;
    uint32_t end = list->offset + list->size;
    for (uint32_t pos = list->offset + 4U; pos < end;)
    {
        Chunk c;
        AviResult result = ReadChunk(avi, pos, end, &c);
        if (result != AVI_OK)
            return result;
        if (c.id == FCC('s','t','r','h'))
        {
            result = Prefix(avi, &c, hdr, sizeof(hdr));
            if (result != AVI_OK)
                return result;
            has_header = true;
        }
        if (c.id == FCC('s','t','r','f'))
            format = c;
        pos = c.next;
    }
    if (!has_header || index >= 100U)
        return AVI_INVALID;

    uint32_t type = U32(hdr);
    if (type == FCC('v','i','d','s'))
    {
        AviResult result = Prefix(avi, &format, fmt, sizeof(fmt));
        if (result != AVI_OK)
            return result;
        uint32_t scale = U32(hdr + 20);
        uint32_t rate = U32(hdr + 24);
        if (avi->video_stream != 100U || U32(fmt + 4) != 640U || U32(fmt + 8) != 480U ||
            U32(fmt + 16) != FCC('M','J','P','G') || U32(hdr + 28) != 0U ||
            scale == 0U || scale > 1001U || rate < scale || rate > AVI_MAX_FPS * scale)
            return AVI_INVALID;
        avi->rate = rate;
        avi->scale = scale;
        avi->frame_count = U32(hdr + 32);
        avi->video_stream = index;
    }
    else if (type == FCC('a','u','d','s'))
    {
        AviResult result = Prefix(avi, &format, fmt, 16U);
        if (result != AVI_OK)
            return result;
        if (avi->audio_stream != 100U || U16(fmt) != 1U || U16(fmt + 2) != 1U ||
            U32(fmt + 4) != 48000U || U16(fmt + 12) != 2U || U16(fmt + 14) != 16U ||
            U32(hdr + 28) != 0U)
            return AVI_INVALID;
        avi->audio_stream = index;
    }
    return AVI_OK;
}

static AviResult ParseHeader(AviReader *avi, const Chunk *list)
{
    uint32_t end = list->offset + list->size;
    unsigned stream = 0U;
    for (uint32_t pos = list->offset + 4U; pos < end;)
    {
        Chunk c;
        AviResult result = ReadChunk(avi, pos, end, &c);
        if (result != AVI_OK)
            return result;
        if (c.id == LIST)
        {
            uint8_t type[4];
            result = Prefix(avi, &c, type, sizeof(type));
            if (result != AVI_OK)
                return result;
            if (U32(type) == FCC('s','t','r','l'))
            {
                result = ParseStream(avi, &c, stream++);
                if (result != AVI_OK)
                    return result;
            }
        }
        pos = c.next;
    }
    return AVI_OK;
}

AviResult Avi_Open(AviReader *avi, AviReadAt read, void *context, uint32_t file_size)
{
    memset(avi, 0, sizeof(*avi));
    avi->read = read;
    avi->context = context;
    avi->video_stream = avi->audio_stream = 100U;
    Chunk riff;
    AviResult result = ReadChunk(avi, 0U, file_size, &riff);
    if (result != AVI_OK)
        return result;

    uint8_t type[4];
    result = Prefix(avi, &riff, type, sizeof(type));
    if (result != AVI_OK)
        return result;
    if (riff.id != FCC('R','I','F','F') || U32(type) != FCC('A','V','I',' '))
        return AVI_INVALID;

    uint32_t end = riff.offset + riff.size;
    for (uint32_t pos = 12U; pos < end;)
    {
        Chunk c;
        result = ReadChunk(avi, pos, end, &c);
        if (result != AVI_OK)
            return result;
        if (c.id == LIST)
        {
            result = Prefix(avi, &c, type, sizeof(type));
            if (result != AVI_OK)
                return result;
            if (U32(type) == FCC('h','d','r','l'))
            {
                result = ParseHeader(avi, &c);
                if (result != AVI_OK)
                    return result;
            }
            else if (U32(type) == FCC('m','o','v','i'))
            {
                avi->data_end = c.offset + c.size;
                avi->next = c.offset + 4U;
                return avi->video_stream < 100U && avi->audio_stream < 100U &&
                       avi->frame_count != 0U ? AVI_OK : AVI_INVALID;
            }
        }
        pos = c.next;
    }
    return AVI_INVALID;
}

AviResult Avi_Next(AviReader *avi, AviPacket *packet)
{
    while (avi->next < avi->data_end)
    {
        if (avi->next == avi->record_end)
        {
            avi->next = avi->record_next;
            avi->record_end = 0;
            continue;
        }
        Chunk c;
        AviResult result = ReadChunk(avi, avi->next,
                                    avi->record_end ? avi->record_end : avi->data_end, &c);
        if (result != AVI_OK)
            return result;
        avi->next = c.next;
        if (c.id == LIST && avi->record_end == 0)
        {
            uint8_t type[4];
            result = Prefix(avi, &c, type, sizeof(type));
            if (result != AVI_OK)
                return result;
            if (U32(type) == FCC('r','e','c',' '))
            {
                avi->record_end = c.offset + c.size;
                avi->record_next = c.next;
                avi->next = c.offset + 4U;
            }
            continue;
        }

        unsigned tens = (c.id & 0xFFU) - '0';
        unsigned units = ((c.id >> 8) & 0xFFU) - '0';
        if (tens > 9U || units > 9U)
            continue;
        unsigned stream = 10U * tens + units;
        uint32_t kind = c.id >> 16;
        if (stream == avi->video_stream && kind == ('d' | ('c' << 8)))
        {
            *packet = (AviPacket){c.offset, c.size, AVI_JPEG};
            return AVI_OK;
        }
        if (stream == avi->audio_stream && kind == ('w' | ('b' << 8)))
        {
            *packet = (AviPacket){c.offset, c.size, AVI_PCM};
            return AVI_OK;
        }
    }
    return AVI_END;
}
