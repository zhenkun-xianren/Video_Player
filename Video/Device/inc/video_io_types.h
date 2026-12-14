#ifndef VIDEO_IO_TYPES_H
#define VIDEO_IO_TYPES_H

#include <stdint.h>

typedef enum
{
    DEV_AUDIO_OK,
    DEV_AUDIO_ARGUMENT,
    DEV_AUDIO_GPIO,
    DEV_AUDIO_CLOCK,
    DEV_AUDIO_TX_TIMEOUT,
    DEV_AUDIO_TX_ERROR
} AudioResult;

typedef struct
{
    uint32_t speech_frames;
    uint32_t spi_status;
    uint32_t sample_rate_hz;
} AudioPlayback;

#define DEV_MIC_SAMPLE_RATE 16000U

typedef enum
{
    DEV_MIC_OK,
    DEV_MIC_CLOCK,
    DEV_MIC_CALIBRATION,
    DEV_MIC_READY_TIMEOUT,
    DEV_MIC_SAMPLE_TIMEOUT,
    DEV_MIC_OVERRUN,
    DEV_MIC_STOP_TIMEOUT
} MicResult;

#define DEV_NOR_BASE_ADDRESS   0x60000000UL
#define DEV_NOR_SIZE_BYTES     (32UL * 1024UL * 1024UL)
#define DEV_NOR_SECTOR_BYTES   (128UL * 1024UL)
#define DEV_NOR_BUFFER_WORDS   256U

typedef struct
{
    uint32_t manufacturer;
    uint32_t device[3];
    uint32_t cfi_signature;    /**< 0x515259 表示 QRY。 */
    uint32_t cfi_command_set;
    uint32_t cfi_interface;
    uint32_t cfi_size_exp;
    uint32_t cfi_buffer_exp;
    uint32_t cfi_regions;
    uint32_t cfi_sectors;
    uint32_t cfi_sector_bytes;
    uint32_t features;
} NorInfo;

typedef enum
{
    DEV_NOR_OK,
    DEV_NOR_ARGUMENT,
    DEV_NOR_TIMEOUT,
    DEV_NOR_STATUS_ERROR
} NorResult;

#define VIDEO_JPEG_WIDTH  640U
#define VIDEO_JPEG_HEIGHT 480U
#define VIDEO_JPEG_LIMIT  (64U * 1024U)
#define VIDEO_JPEG_DMA_ALIGNMENT 32U
#define VIDEO_JPEG_MCU_ROWS 16U
#define VIDEO_JPEG_ROW_BYTES (VIDEO_JPEG_WIDTH * 3U / 2U)

typedef enum
{
    RGB_MODE_INDICATOR,
    RGB_MODE_GREEN_PWM
} RgbMode;

#define RGB_FULL_SCALE 1000U

#endif
