#include "player_file_impl.h"

#include <stddef.h>

/** @copydoc DevPlayerFile_Init */
uint32_t DevPlayerFile_Init(PlayerFile *self)
{
    if (self == NULL)
        return UINT32_MAX;
    const int status = DevDevice_Init(&self->base);
    return status < 0 ? UINT32_MAX : (uint32_t)status;
}

/** @copydoc DevPlayerFile_Open */
uint32_t DevPlayerFile_Open(PlayerFile *self, const char *path, uint32_t *size)
{
    if (self == NULL || !DevDevice_IsReady(&self->base) || path == NULL || size == NULL)
        return UINT32_MAX;
    return self->ops->open(self, path, size);
}

/** @copydoc DevPlayerFile_Close */
void DevPlayerFile_Close(PlayerFile *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        self->ops->close(self);
}

/** @copydoc DevPlayerFile_ReadAt */
bool DevPlayerFile_ReadAt(void *context, uint32_t offset, void *buffer, uint32_t bytes)
{
    PlayerFile *self = context;
    return self != NULL && DevDevice_IsReady(&self->base) &&
           (buffer != NULL || bytes == 0U) && bytes <= UINT32_MAX - offset &&
           self->ops->read(self, offset, buffer, bytes);
}

/** @copydoc DevPlayerFile_NotFound */
bool DevPlayerFile_NotFound(PlayerFile *self)
{
    return self != NULL && DevDevice_IsReady(&self->base) && self->ops->not_found(self);
}

/** @copydoc DevPlayerFile_Error */
uint32_t DevPlayerFile_Error(PlayerFile *self)
{
    return self != NULL ? self->ops->error(self) : UINT32_MAX;
}
