#include "bsp_voice_peer.h"

#include "driver/spi_slave_hd.h"
#include "esp_attr.h"
#include "esp_random.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <string.h>

#define BUS SPI2_HOST
#define RX_READY 1U
#define TX_READY 2U

static DMA_ATTR uint8_t s_receive[VOICE_FRAME_BYTES];
static DMA_ATTR uint8_t s_send[VOICE_FRAME_BYTES];
static uint32_t s_generation;

/** @brief 通知主任务 TX DMA 已接管描述符。@param context 主任务句柄。
 *  @param event DMA 事件。@param wake ISR 调度结果。@return 消费了该事件。 */
static bool TxReady(void *context, spi_slave_hd_event_t *event, int *wake)
{
    (void)event;
    xTaskNotifyFromISR((TaskHandle_t)context, TX_READY, eSetBits, wake);
    return true;
}

/** @brief 通知主任务 RX DMA 已接管描述符。@param context 主任务句柄。
 *  @param event DMA 事件。@param wake ISR 调度结果。@return 消费了该事件。 */
static bool RxReady(void *context, spi_slave_hd_event_t *event, int *wake)
{
    (void)event;
    xTaskNotifyFromISR((TaskHandle_t)context, RX_READY, eSetBits, wake);
    return true;
}

/** @copydoc BspVoicePeer_Init */
esp_err_t BspVoicePeer_Init(void)
{
    /* N16R8 模块与 STM32 板上 QSPI 已验证的 SPI2 接线。 */
    const spi_bus_config_t bus = {
        .mosi_io_num = 11, .miso_io_num = 13, .sclk_io_num = 12,
        .quadwp_io_num = 14, .quadhd_io_num = 9,
        .data4_io_num = -1, .data5_io_num = -1, .data6_io_num = -1, .data7_io_num = -1,
        .max_transfer_sz = VOICE_FRAME_BYTES,
    };
    const spi_slave_hd_slot_config_t slot = {
        .mode = 0, .spics_io_num = 10,
        .command_bits = 8, .address_bits = 8, .dummy_bits = 8,
        .queue_size = 2, .dma_chan = SPI_DMA_CH_AUTO,
        .cb_config = {.cb_recv_dma_ready = RxReady, .cb_send_dma_ready = TxReady,
                      .arg = xTaskGetCurrentTaskHandle()},
    };
    s_generation = esp_random();
    return spi_slave_hd_init(BUS, &bus, &slot);
}

/** @copydoc BspVoicePeer_Exchange */
esp_err_t BspVoicePeer_Exchange(const uint8_t tx[VOICE_FRAME_BYTES], uint8_t rx[VOICE_FRAME_BYTES])
{
    memcpy(s_send, tx, sizeof(s_send));
    spi_slave_hd_data_t out = {.data = s_send, .len = sizeof(s_send)};
    spi_slave_hd_data_t in = {.data = s_receive, .len = sizeof(s_receive)};
    ESP_ERROR_CHECK(spi_slave_hd_queue_trans(BUS, SPI_SLAVE_CHAN_TX, &out, portMAX_DELAY));
    ESP_ERROR_CHECK(spi_slave_hd_queue_trans(BUS, SPI_SLAVE_CHAN_RX, &in, portMAX_DELAY));

    uint32_t ready = 0U;
    while (ready != (TX_READY | RX_READY))
    {
        uint32_t bits;
        if (xTaskNotifyWait(0U, TX_READY | RX_READY, &bits, portMAX_DELAY) == pdTRUE)
            ready |= bits & (TX_READY | RX_READY);
    }
    if (++s_generation == 0U)
        ++s_generation;
    uint32_t mailbox[8] = {VOICE_MAILBOX_MAGIC, s_generation, ~s_generation};
    spi_slave_hd_write_buffer(BUS, 0, (uint8_t *)mailbox, sizeof(mailbox));

    spi_slave_hd_data_t *finished_rx;
    spi_slave_hd_data_t *finished_tx;
    ESP_ERROR_CHECK(spi_slave_hd_get_trans_res(BUS, SPI_SLAVE_CHAN_RX, &finished_rx, portMAX_DELAY));
    ESP_ERROR_CHECK(spi_slave_hd_get_trans_res(BUS, SPI_SLAVE_CHAN_TX, &finished_tx, portMAX_DELAY));
    if (finished_rx != &in || finished_tx != &out || in.trans_len != VOICE_FRAME_BYTES)
        return ESP_ERR_INVALID_SIZE;
    memcpy(rx, s_receive, sizeof(s_receive));
    return ESP_OK;
}
