#ifndef MIC_TEST_PROTOCOL_H
#define MIC_TEST_PROTOCOL_H

#include <stdint.h>

#define MIC_TEST_MAGIC UINT32_C(0x3154434D) /* MCT1 */
#define MIC_TEST_ABI 1U
#define MIC_TEST_RATE 16000U
#define MIC_TEST_LIMIT_MS 20000U
#define MIC_TEST_MAX_SAMPLES (MIC_TEST_RATE * (MIC_TEST_LIMIT_MS / 1000U))
#define MIC_TEST_CAPACITY (MIC_TEST_MAX_SAMPLES + MIC_TEST_RATE / 25U)
#define MIC_TEST_SLOT_BYTES UINT32_C(0x000A0000)
#define MIC_TEST_COMMAND_MASK UINT32_C(0xFF)

typedef enum
{
    MIC_TEST_START = 1,
    MIC_TEST_STOP,
    MIC_TEST_PLAY
} MicTestCommand;

typedef enum
{
    MIC_TEST_IDLE,
    MIC_TEST_RECORDING,
    MIC_TEST_PLAYING,
    MIC_TEST_UNAVAILABLE
} MicTestState;

typedef enum
{
    MIC_TEST_OK,
    MIC_TEST_BAD_COMMAND,
    MIC_TEST_BUSY,
    MIC_TEST_MEMORY,
    MIC_TEST_CAPTURE,
    MIC_TEST_EMPTY,
    MIC_TEST_NO_RECORDING,
    MIC_TEST_SPEAKER,
    MIC_TEST_PLAY_TIMEOUT,
    MIC_TEST_UNDERRUN,
    MIC_TEST_STARTUP
} MicTestError;

/** @brief 调试器只写 request。其余字段由 STM32 发布，均为小端 32 位字。 */
typedef struct
{
    uint32_t magic;
    uint32_t abi;
    uint32_t ack;
    uint32_t state;
    uint32_t error;
    uint32_t rate;
    uint32_t limit;
    uint32_t recording_id;
    uint32_t pcm_address;
    uint32_t samples;
    uint32_t crc32;
    uint32_t progress;
} MicTestStatus;

typedef struct
{
    uint32_t request;
    uint32_t revision;
    MicTestStatus status;
} MicTestMailbox;

#endif
