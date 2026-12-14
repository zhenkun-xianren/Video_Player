#ifndef VOICE_DRAFT_H
#define VOICE_DRAFT_H
#include "voice_wire.h"
#include "opus.h"
#include "voice_draft_filter.h"

#define DRAFT_HOLD 72U
#define DRAFT_PER_PACKET 24U
#define DRAFT_PAUSE 1U
#define DRAFT_DEADLINE 2U

/** @brief 只存储最多 1.44 秒的草稿压缩副本，原声始终由 STM32 管理。 */
typedef struct
{
    OpusEncoder *encoder;
    VoiceDraftFilter filter;
    float noise[9];
    uint32_t encoded, pending, quiet, hits;
    bool voiced;
    uint8_t packets[DRAFT_HOLD][VOICE_OPUS_BYTES];
} VoiceDraft;

/** @brief 新录音重置编码状态。@param draft 草稿对象。@return 编码器就绪为 true。 */
bool VoiceDraft_Start(VoiceDraft *draft);
/** @brief 输入一帧只读小端 PCM16。@param draft 草稿对象。@param pcm 320 个采样。
 *  @return 0 继续缓存，1 停顿，2 满时限，负值表示放弃草稿。 */
int VoiceDraft_Push(VoiceDraft *draft, const uint8_t *pcm);
/** @brief 取走一批后清除计数，保留编码器和噪声历史。@param draft 草稿对象。 */
void VoiceDraft_Sent(VoiceDraft *draft);
/** @brief 释放编码状态。@param draft 草稿对象。 */
void VoiceDraft_Stop(VoiceDraft *draft);
#endif
