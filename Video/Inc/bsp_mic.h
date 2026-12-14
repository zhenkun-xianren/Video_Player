#ifndef BSP_MIC_H
#include "video_io_types.h"

typedef MicResult BspMicResult;

#define BSP_MIC_CALIBRATION DEV_MIC_CALIBRATION
#define BSP_MIC_CLOCK DEV_MIC_CLOCK
#define BSP_MIC_H MIC_H
#define BSP_MIC_OK DEV_MIC_OK
#define BSP_MIC_OVERRUN DEV_MIC_OVERRUN
#define BSP_MIC_READY_TIMEOUT DEV_MIC_READY_TIMEOUT
#define BSP_MIC_SAMPLE_RATE DEV_MIC_SAMPLE_RATE
#define BSP_MIC_SAMPLE_TIMEOUT DEV_MIC_SAMPLE_TIMEOUT
#define BSP_MIC_STOP_TIMEOUT DEV_MIC_STOP_TIMEOUT

BspMicResult BspMic_Init(void);
BspMicResult BspMic_Capture(uint16_t *samples, uint32_t count);

#endif
