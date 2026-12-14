#include "bsp_jpeg.h"
#include "stm32h7xx_hal.h"

#define OUTPUT_BYTES (VIDEO_JPEG_WIDTH * VIDEO_JPEG_HEIGHT * 3U / 2U)
#define OUTPUT_CHUNK (VIDEO_JPEG_ROW_BYTES * 2U * VIDEO_JPEG_MCU_ROWS)
#define DECODE_TIMEOUT_MS 60U

static JPEG_HandleTypeDef s_jpeg;
static MDMA_HandleTypeDef s_in, s_out;
static uint32_t s_started;
static volatile uint32_t s_decoded, s_error;
static volatile bool s_header_ok, s_done;
_Alignas(32) static uint8_t s_tail[64];
_Alignas(32) static uint8_t s_pixels[OUTPUT_BYTES] __attribute__((section(".bss.jpeg_pixels")));

bool BspJpeg_Init(void)
{
    __HAL_RCC_JPGDECEN_CLK_ENABLE();
    __HAL_RCC_MDMA_CLK_ENABLE();

    s_in.Instance = MDMA_Channel7;
    s_in.Init = (MDMA_InitTypeDef){
        .Request = MDMA_REQUEST_JPEG_INFIFO_TH,
        .TransferTriggerMode = MDMA_BUFFER_TRANSFER,
        .Priority = MDMA_PRIORITY_HIGH,
        .Endianness = MDMA_LITTLE_ENDIANNESS_PRESERVE,
        .SourceInc = MDMA_SRC_INC_BYTE,
        .DestinationInc = MDMA_DEST_INC_DISABLE,
        .SourceDataSize = MDMA_SRC_DATASIZE_BYTE,
        .DestDataSize = MDMA_DEST_DATASIZE_WORD,
        .DataAlignment = MDMA_DATAALIGN_PACKENABLE,
        .BufferTransferLength = VIDEO_JPEG_DMA_ALIGNMENT,
        .SourceBurst = MDMA_SOURCE_BURST_32BEATS,
        .DestBurst = MDMA_DEST_BURST_16BEATS,
    };
    s_out.Instance = MDMA_Channel6;
    s_out.Init = (MDMA_InitTypeDef){
        .Request = MDMA_REQUEST_JPEG_OUTFIFO_TH,
        .TransferTriggerMode = MDMA_BUFFER_TRANSFER,
        .Priority = MDMA_PRIORITY_VERY_HIGH,
        .Endianness = MDMA_LITTLE_ENDIANNESS_PRESERVE,
        .SourceInc = MDMA_SRC_INC_DISABLE,
        .DestinationInc = MDMA_DEST_INC_WORD,
        .SourceDataSize = MDMA_SRC_DATASIZE_WORD,
        .DestDataSize = MDMA_DEST_DATASIZE_WORD,
        .DataAlignment = MDMA_DATAALIGN_PACKENABLE,
        .BufferTransferLength = VIDEO_JPEG_DMA_ALIGNMENT,
        .SourceBurst = MDMA_SOURCE_BURST_32BEATS,
        .DestBurst = MDMA_DEST_BURST_32BEATS,
    };
    s_jpeg.Instance = JPEG;
    __HAL_LINKDMA(&s_jpeg, hdmain, s_in);
    __HAL_LINKDMA(&s_jpeg, hdmaout, s_out);
    if (HAL_MDMA_Init(&s_in) != HAL_OK || HAL_MDMA_Init(&s_out) != HAL_OK ||
        HAL_JPEG_Init(&s_jpeg) != HAL_OK)
        return false;

    HAL_NVIC_SetPriority(JPEG_IRQn, 7U, 0U);
    HAL_NVIC_SetPriority(MDMA_IRQn, 8U, 0U);
    HAL_NVIC_EnableIRQ(JPEG_IRQn);
    HAL_NVIC_EnableIRQ(MDMA_IRQn);
    return true;
}

bool BspJpeg_Start(uint8_t *input, uint32_t padded_bytes)
{
    if (!padded_bytes || padded_bytes > VIDEO_JPEG_LIMIT || (padded_bytes & (VIDEO_JPEG_DMA_ALIGNMENT - 1U)) ||
        ((uintptr_t)input & (VIDEO_JPEG_DMA_ALIGNMENT - 1U)))
        return false;

    s_started = HAL_GetTick();
    s_decoded = 0U;
    s_error = 0U;
    s_header_ok = false;
    s_done = false;
    return HAL_JPEG_Decode_DMA(&s_jpeg, input, padded_bytes, s_pixels, OUTPUT_CHUNK) == HAL_OK;
}

int BspJpeg_Poll(void)
{
    if (s_error)
        return -1;
    if (s_done)
        return s_header_ok && s_decoded == OUTPUT_BYTES ? 1 : -1;
    if (HAL_GetTick() - s_started >= DECODE_TIMEOUT_MS)
    {
        s_error = 0x80000000U | (s_header_ok ? 0x40000000U : 0U) | s_decoded;
        return -1;
    }
    return 0;
}

uint32_t BspJpeg_Error(void)
{
    return s_error ? s_error : (s_decoded | (s_header_ok ? 0U : 0x40000000U));
}

const void *BspJpeg_Pixels(void)
{
    return s_pixels;
}

uint16_t BspJpeg_AvailableRows(void)
{
    return s_header_ok ? (uint16_t)(s_decoded / (VIDEO_JPEG_ROW_BYTES * VIDEO_JPEG_MCU_ROWS) *
                                    VIDEO_JPEG_MCU_ROWS) : 0U;
}

void BspJpeg_Abort(void)
{
    if (HAL_JPEG_GetState(&s_jpeg) != HAL_JPEG_STATE_READY)
        (void)HAL_JPEG_Abort(&s_jpeg);
}

void JPEG_IRQHandler(void)
{
    HAL_JPEG_IRQHandler(&s_jpeg);
}

void MDMA_IRQHandler(void)
{
    HAL_MDMA_IRQHandler(&s_in);
    HAL_MDMA_IRQHandler(&s_out);
}

void HAL_JPEG_InfoReadyCallback(JPEG_HandleTypeDef *jpeg, JPEG_ConfTypeDef *info)
{
    (void)jpeg;
    s_header_ok = info->ImageWidth == VIDEO_JPEG_WIDTH && info->ImageHeight == VIDEO_JPEG_HEIGHT &&
                  info->ColorSpace == JPEG_YCBCR_COLORSPACE &&
                  info->ChromaSubsampling == JPEG_420_SUBSAMPLING;
    if (!s_header_ok)
        s_error = 0x40000000U;
}

void HAL_JPEG_GetDataCallback(JPEG_HandleTypeDef *jpeg, uint32_t used)
{
    (void)used;
    HAL_JPEG_ConfigInputBuffer(jpeg, jpeg->pJpegInBuffPtr, 0U);
}

void HAL_JPEG_DataReadyCallback(JPEG_HandleTypeDef *jpeg, uint8_t *output, uint32_t bytes)
{
    (void)output;
    if (bytes > OUTPUT_BYTES - s_decoded)
        s_error = 0x20000000U;
    else
        s_decoded += bytes;

    uint32_t remaining = OUTPUT_BYTES - s_decoded;
    if (remaining && !s_error)
    {
        HAL_JPEG_ConfigOutputBuffer(jpeg, s_pixels + s_decoded,
                                   remaining < OUTPUT_CHUNK ? remaining : OUTPUT_CHUNK);
    }
    else
        HAL_JPEG_ConfigOutputBuffer(jpeg, s_tail, sizeof(s_tail));
}

void HAL_JPEG_DecodeCpltCallback(JPEG_HandleTypeDef *jpeg)
{
    (void)jpeg;
    s_done = true;
}

void HAL_JPEG_ErrorCallback(JPEG_HandleTypeDef *jpeg)
{
    s_error = HAL_JPEG_GetError(jpeg) | 0x10000000U;
}
