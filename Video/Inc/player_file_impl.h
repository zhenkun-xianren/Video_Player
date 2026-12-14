#ifndef PLAYER_FILE_IMPL_H
#define PLAYER_FILE_IMPL_H

#include "player_file.h"
#include "device_sd_card.h"
#include "dev_device_impl.h"

typedef struct
{
    uint32_t (*open)(PlayerFile *self, const char *path, uint32_t *size);
    void (*close)(PlayerFile *self);
    bool (*read)(PlayerFile *self, uint32_t offset, void *buffer, uint32_t bytes);
    bool (*not_found)(PlayerFile *self);
    uint32_t (*error)(PlayerFile *self);
} PlayerFileOps;

struct PlayerFile
{
    DevDevice base;
    const PlayerFileOps *ops;
};

PlayerFile *PortPlayerFile_Bind(SdCard *card);

#endif
