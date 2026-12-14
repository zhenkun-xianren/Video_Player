#include "voice_adpcm.h"

_Static_assert(VOICE_PREVIEW_SAMPLES == 320U && VOICE_ADPCM_BYTES == 164U, "IMA block");
_Static_assert(DRAFT_PER_PACKET == 6U && VOICE_ADPCM_HOLD % DRAFT_PER_PACKET == 0U, "whole bursts");

/** @brief 读取有符号小端样本。@param p 两字节地址。@return PCM16 数值。 */
static int Sample(const uint8_t *p)
{
    return (int16_t)((unsigned)p[0] | ((unsigned)p[1] << 8));
}

/** @brief 按 IMA ADPCM 的重建值更新编码状态，防止编解码器漂移。
 *  @param sample 原值。@param pred 上次重建值。@param index 步长索引。@return 四位码字。 */
static inline unsigned Nibble(int sample, int *pred, int *index)
{
    static const int8_t adjust[] = {-1, -1, -1, -1, 2, 4, 6, 8};
    static const int16_t steps[89] = {
        7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 
        23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 
        73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 
        230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 
        724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 
        2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 
        7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 
        22385, 24623, 27086, 29794, 32767
    };
    int step = steps[*index];
    int diff = sample - *pred;
    unsigned code = 0U;
    if (diff < 0) { code = 8U; diff = -diff; }
    int delta = step >> 3;
    if (diff >= step) { code |= 4U; delta += step; diff -= step; }
    step >>= 1;
    if (diff >= step) { code |= 2U; delta += step; diff -= step; }
    step >>= 1;
    if (diff >= step) { code |= 1U; delta += step; }
    int value = *pred + ((code & 8U) ? -delta : delta);
    *pred = value < -32768 ? -32768 : (value > 32767 ? 32767 : value);
    int next = *index + adjust[code & 7U];
    *index = next < 0 ? 0 : (next > 88 ? 88 : next);
    return code;
}

/** @copydoc VoiceDraft_Start */
bool VoiceDraft_Start(VoiceDraft *d)
{
    d->encoded = d->pending = 0U;
    d->index = 32;
    return true;
}

/** @copydoc VoiceDraft_Push */
int VoiceDraft_Push(VoiceDraft *d, const uint8_t *pcm)
{
    if (d->pending >= VOICE_ADPCM_HOLD || !pcm)
        return -1;
    uint8_t *block = d->packets[d->pending++];
    int pred = Sample(pcm);
    int index = d->index;
    block[0] = pcm[0];
    block[1] = pcm[1];
    block[2] = (uint8_t)index;
    block[3] = 0U;
    for (unsigned i = 1U; i < VOICE_PREVIEW_SAMPLES; i += 2U)
    {
        unsigned packed = Nibble(Sample(pcm + 2U * i), &pred, &index);
        if (i + 1U < VOICE_PREVIEW_SAMPLES)
            packed |= Nibble(Sample(pcm + 2U * (i + 1U)), &pred, &index) << 4;
        block[4U + i / 2U] = (uint8_t)packed;
    }
    d->index = index;
    ++d->encoded;
    return d->pending == VOICE_ADPCM_HOLD ? DRAFT_DEADLINE : 0;
}

/** @copydoc VoiceDraft_Sent */
void VoiceDraft_Sent(VoiceDraft *d)
{
    d->pending = 0U;
}

/** @copydoc VoiceDraft_Stop */
void VoiceDraft_Stop(VoiceDraft *d)
{
    d->pending = 0U;
}
