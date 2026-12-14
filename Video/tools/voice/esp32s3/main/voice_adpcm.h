#ifndef VOICE_ADPCM_H
#define VOICE_ADPCM_H
#include "voice_wire.h"

#define DRAFT_PER_PACKET (VOICE_PAYLOAD_BYTES / VOICE_ADPCM_BYTES)
#define DRAFT_DEADLINE 2U

/** @brief 只暂存草稿；每块携带独立的初始预测值和步长索引。 */
typedef struct
{
    uint32_t encoded, pending;
    int index;
    uint8_t packets[VOICE_ADPCM_HOLD][VOICE_ADPCM_BYTES];
} VoiceDraft;

/** @brief 重置计数和初始步长。@param draft 预览状态。@return 成功为 true。 */
bool VoiceDraft_Start(VoiceDraft *draft);
/** @brief 编码一块只读 PCM16。@param draft 预览状态。@param pcm 320 个小端样本。
 *  @return 0 继续，2 发送，负数终止预览。 */
int VoiceDraft_Push(VoiceDraft *draft, const uint8_t *pcm);
/** @brief 发送后保留步长。@param draft 预览状态。 */
void VoiceDraft_Sent(VoiceDraft *draft);
/** @brief 放弃未满一批的预览。@param draft 预览状态。 */
void VoiceDraft_Stop(VoiceDraft *draft);
#endif
