#include "mic_test_board.h"
#include "mic_test_app.h"
#include "mic_stream_impl.h"
#include "bsp_audio.h"
#include "bsp_boot.h"
#include "bsp_mic.h"
#include "bsp_mic_stream.h"
#include "bsp_sdram.h"
#include "dev_board_io_impl.h"
#include "stm32h7xx.h"

#include <stddef.h>
#include <string.h>

_Static_assert(BSP_MIC_SAMPLE_RATE == MIC_TEST_RATE, "The microphone and the WAV use the same rate");
_Static_assert(MIC_TEST_SLOT_BYTES >= MIC_TEST_CAPACITY * sizeof(uint16_t), "One slot fits a full capture");
_Static_assert(2U * MIC_TEST_SLOT_BYTES <= BSP_SDRAM_SIZE_BYTES, "Both slots fit in SDRAM");
_Static_assert(offsetof(MicTestMailbox, status) == 8U && sizeof(MicTestMailbox) == 56U, "Debugger ABI");

__attribute__((section(".bss.mic_test_swd"), aligned(32)))
volatile MicTestMailbox g_mic_test_mailbox;
static MicTestApp s_app;

/** @brief 初始化板上唯一的麦克风 DMA 端口。@param base 能力对象。@return 静态装配完成时为 0。 */
static int InitMic(DevDevice *base)
{
    (void)base;
    return 0;
}

/** @brief 关联整段存储并启动双缓冲 ADC。@param self 板载麦克风句柄。
 *  @param pcm 写入的连续半字数组。@param capacity 容量，单位样本。@return 已开始采样时为 true。 */
static bool StartMic(MicStream *self, uint16_t *pcm, uint32_t capacity)
{
    (void)self;
    return BspMicStream_Bind(pcm, capacity) && BspMicStream_Start();
}

/** @brief 查询采集进度。@param self 板载麦克风句柄。
 *  @param samples 已采样的数量。@return ADC 和 DMA 正常时为 true。 */
static bool MicProgress(MicStream *self, uint32_t *samples)
{
    (void)self;
    return BspMicStream_Available(samples);
}

/** @brief 停止录音，返回包括尾块在内的采样数。@param self 板载麦克风句柄。
 *  @param samples 成功时返回样本数。@return 录音完成且数据完整时为 true。 */
static bool StopMic(MicStream *self, uint32_t *samples)
{
    (void)self;
    return BspMicStream_Stop() && BspMicStream_Available(samples);
}

/** @brief 把同一时刻的完整状态发布给 SWD。@param status 业务层状态快照。 */
static void Publish(const MicTestStatus *status)
{
    uint32_t previous = g_mic_test_mailbox.revision;
    g_mic_test_mailbox.revision = previous + 1U;
    __DMB();
    g_mic_test_mailbox.status = *status;
    __DMB();
    g_mic_test_mailbox.revision = previous + 2U;
}

/** @copydoc MicTestBoard_Init */
void MicTestBoard_Init(bool board_ready)
{
    static const DevLifecycle lifecycle = {.initialize = InitMic};
    static const MicStreamOps mic_ops = {.start = StartMic, .available = MicProgress, .stop = StopMic};
    static MicStream mic = {.base = {.lifecycle = &lifecycle}, .ops = &mic_ops};
    static const PortRuntimeOps runtime_ops = {.tick_ms = BspBoot_TickMs, .idle = BspBoot_Idle};
    static const PortAudioOps speaker_ops = {
        .stream_start = BspAudio_StreamStart,
        .stream_begin = BspAudio_StreamBegin,
        .stream_free = BspAudio_StreamFree,
        .stream_write = BspAudio_StreamWrite,
        .stream_end = BspAudio_StreamEnd,
        .stream_frames = BspAudio_StreamFrames,
        .stream_underruns = BspAudio_StreamUnderruns,
        .stream_error = BspAudio_StreamError,
        .stream_stop = BspAudio_StreamStop
    };

    RuntimeDevice *runtime = NULL;
    AudioDevice *speaker = NULL;
    MicTestError error = MIC_TEST_STARTUP;
    if (board_ready)
    {
        runtime = PortRuntime_Bind(&runtime_ops);
        speaker = PortAudio_Bind(&speaker_ops);
        if (DevRuntime_Init(runtime) && DevDevice_Init(&mic.base) == 0 && DevAudio_Init(speaker))
            error = BspSdram_Init() == BSP_SDRAM_OK ? MIC_TEST_OK : MIC_TEST_MEMORY;
    }

    g_mic_test_mailbox.request = 0U;
    MicTestApp_Init(&s_app, &mic, speaker, runtime, (uint16_t *)(uintptr_t)BSP_SDRAM_BASE_ADDRESS,
                   (uint16_t *)(uintptr_t)(BSP_SDRAM_BASE_ADDRESS + MIC_TEST_SLOT_BYTES), error);
    Publish(&s_app.status);
}

/** @copydoc MicTestBoard_Poll */
MicTestState MicTestBoard_Poll(void)
{
    const MicTestStatus previous = s_app.status;
    MicTestApp_Command(&s_app, g_mic_test_mailbox.request);
    MicTestApp_Poll(&s_app);
    if (memcmp(&previous, &s_app.status, sizeof(previous)) != 0)
        Publish(&s_app.status);
    return (MicTestState)s_app.status.state;
}
