#ifndef APP_MIC_TEST_H
#define APP_MIC_TEST_H

#include "dev_board_io.h"


#define MIC_TEST_REQUEST 0x4D494331UL
#define MIC_TEST_FILTER_REQUEST 0x4D494346UL  /**< Reprocess the ADC buffer already in RAM. */
#define MIC_TEST_SECONDS 4U
#define MIC_TEST_SAMPLES (DEV_MIC_SAMPLE_RATE * MIC_TEST_SECONDS)

typedef enum
{
    MIC_TEST_INITIALIZING,
    MIC_TEST_READY,
    MIC_TEST_PLAYING_CUE,
    MIC_TEST_RECORDING,
    MIC_TEST_DONE,
    MIC_TEST_FAILED,
    MIC_TEST_MEASURING_NOISE,
    MIC_TEST_FILTERING,
    MIC_TEST_PLAYING_RECORDING
} MicTestStage;

typedef struct
{
    uint32_t stage;
    uint32_t mic_result;
    uint32_t cue_result;
    uint32_t sample_rate;
    uint32_t sample_count;
    uint32_t ambient_bias;
    uint32_t elapsed_ms;
    uint32_t filter_elapsed_ms;
    uint32_t playback_result;
    uint32_t playback_frames;
    uint32_t playback_rate_hz;
    uint32_t playback_elapsed_ms;
} MicTestReport;

extern volatile uint32_t g_mic_test_request;
extern volatile MicTestReport g_mic_test;
extern uint16_t g_mic_test_samples[MIC_TEST_SAMPLES];
extern int16_t g_mic_test_filtered[MIC_TEST_SAMPLES];

void AppMicTest_Init(MicDevice *mic, AudioDevice *audio, RuntimeDevice *runtime);
void AppMicTest_Poll(void);

#endif
