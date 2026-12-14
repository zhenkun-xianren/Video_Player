#ifndef VIDEO_PORT_VOICE_BOARD_H
#define VIDEO_PORT_VOICE_BOARD_H

#include "dev_board_io.h"
#include "dev_voice_impl.h"

/** @brief 板级装配提供的采样、时钟和 QSPI 操作。 */
typedef struct
{
    uint32_t (*tick_ms)(void);
    bool (*mic_start)(void);
    bool (*mic_stop)(void);
    bool (*mic_available)(uint32_t *samples);
    bool (*mic_peek)(uint32_t offset, uint8_t *pcm, uint32_t count);
    bool (*mic_read)(uint8_t *pcm, uint32_t samples);
    bool (*bus_init)(void);
    uint32_t (*bus_ready)(void);
    bool (*bus_exchange)(uint8_t *tx, uint8_t *rx);
    const int16_t *(*mic_recording)(uint32_t *count);
} VoiceBoardOps;

typedef struct
{
    VoiceDevice device;
    const VoiceBoardOps *io;
    uint32_t session;
    uint32_t outgoing;
    uint32_t previews;
    bool preview_failed;
    uint32_t generation;
    uint32_t started;
    uint32_t last_exchange;
    uint32_t last_poll;
    uint8_t tx[VOICE_FRAME_BYTES];
    uint8_t rx[VOICE_FRAME_BYTES];
    bool active;
    bool recording;
    bool host_ready;
    bool sent_end;
    bool mic_error;
    bool bad_response;
    AudioDevice *speaker;
    const int16_t *replay;
    uint32_t replay_samples;
    uint32_t replay_next;
    uint32_t replay_started;
    uint32_t replay_drain;
    bool replay_armed;
    uint32_t probe_state, probe_frames, probe_start, probe_last, probe_ready;
} PortVoiceBoard;

/** @brief 绑定并初始化语音端口。@param port 整个设备生命周期有效的实例存储。
 *  @param io 同一生命周期内有效的板级操作表。
 *  @param speaker 已初始化的 48 kHz 音频设备，可空。@return 初始化失败时为 NULL。 */
VoiceDevice *PortVoiceBoard_Bind(PortVoiceBoard *port, const VoiceBoardOps *io, AudioDevice *speaker);

/** @brief 在主循环内推进已获电脑保存确认的板端回放。
 *  @param voice 已绑定的语音端口。首次启动允许等待功放稳定，其余调用仅补充 DMA 数据。 */
void PortVoiceBoard_ServicePlayback(PortVoiceBoard *voice);

/** @brief 启动时用一批固定字节检查桥接，绝不启动麦克风。
 *  @param voice 已绑定的端口。手动录音会终止自检。 */
void PortVoiceBoard_Probe(PortVoiceBoard *voice);

#endif
