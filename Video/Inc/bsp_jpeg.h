#ifndef BSP_JPEG_H
#define BSP_JPEG_H

#include <stdbool.h>
#include <stdint.h>

#include "video_io_types.h"

bool BspJpeg_Init(void);
/* The input is DMA-aligned and zero-padded to a full 32-byte transfer. */
bool BspJpeg_Start(uint8_t *input, uint32_t padded_bytes);
/* 0 while busy, 1 when complete, -1 on format, peripheral or timeout errors. */
int BspJpeg_Poll(void);
const void *BspJpeg_Pixels(void);
uint16_t BspJpeg_AvailableRows(void);
uint32_t BspJpeg_Error(void);
void BspJpeg_Abort(void);

#endif
