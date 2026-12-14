#include "voice_draft.h"
#include <string.h>

_Static_assert(DRAFT_PER_PACKET * VOICE_OPUS_BYTES <= VOICE_PAYLOAD_BYTES, "Opus batch size");
_Static_assert(VOICE_PREVIEW_SAMPLES * 50U == VOICE_RATE, "20 ms preview");

/** @copydoc VoiceDraft_Start */
bool VoiceDraft_Start(VoiceDraft *d)
{
    VoiceDraft_Stop(d);
    VoiceDraftFilter_Init(&d->filter);
    int error = OPUS_OK;
    d->encoder = opus_encoder_create(VOICE_RATE, 1, OPUS_APPLICATION_VOIP, &error);
    if (!d->encoder || error != OPUS_OK ||
        opus_encoder_ctl(d->encoder, OPUS_SET_BITRATE(16000)) != OPUS_OK ||
        opus_encoder_ctl(d->encoder, OPUS_SET_VBR(0)) != OPUS_OK ||
        opus_encoder_ctl(d->encoder, OPUS_SET_COMPLEXITY(1)) != OPUS_OK ||
        opus_encoder_ctl(d->encoder, OPUS_SET_SIGNAL(OPUS_SIGNAL_VOICE)) != OPUS_OK ||
        opus_encoder_ctl(d->encoder, OPUS_SET_DTX(0)) != OPUS_OK)
    {
        VoiceDraft_Stop(d);
        return false;
    }
    return true;
}

/** @brief 分析 450 至 3150 Hz 的九个频点，估计语音停顿。只改变网络发送时机。
 *  @param d 本次录音的背景估计。@param frame 经过隔直的预览数据。 */
static void Activity(VoiceDraft *d, const int16_t *frame)
{
    static const float coeff[] = {1.9688531f, 1.9351982f, 1.8896121f, 1.8323759f, 1.7254688f, 1.5706339f, 1.3285049f, 0.9772425f, 0.6552604f};
    float score = 0.0f;
    for (unsigned b = 0; b < 9U; ++b)
    {
        float a = 0.0f, z = 0.0f;
        for (unsigned i = 0; i < VOICE_PREVIEW_SAMPLES; ++i)
        {
            float next = (float)frame[i] + coeff[b] * a - z;
            z = a;
            a = next;
        }
        float power = (a*a + z*z - coeff[b]*a*z) / VOICE_PREVIEW_SAMPLES + 4096.0f;
        if (d->encoded == 0U)
            d->noise[b] = power;
        float ratio = power / d->noise[b];
        score += ratio < 8.0f ? ratio : 8.0f;
        float weight = d->encoded < 10U ? 1.0f / (float)(d->encoded + 1U) :
                       (ratio < 1.0f ? 0.045f : 0.012f);
        d->noise[b] += weight * (power - d->noise[b]);
    }
    if (d->encoded >= 10U && score > 17.0f)
    {
        if (++d->hits >= 2U)
            d->voiced = true;
        d->quiet = 0U;
    }
    else
    {
        d->hits = 0U;
        ++d->quiet;
    }
}

/** @copydoc VoiceDraft_Push */
int VoiceDraft_Push(VoiceDraft *d, const uint8_t *pcm)
{
    if (!d->encoder || d->pending >= DRAFT_HOLD)
        return -1;
    opus_int16 frame[VOICE_PREVIEW_SAMPLES];
    VoiceDraftFilter_Process(&d->filter, pcm, frame);
    Activity(d, frame);
    int n = opus_encode(d->encoder, frame, VOICE_PREVIEW_SAMPLES, d->packets[d->pending], VOICE_OPUS_BYTES);
    if (n != (int)VOICE_OPUS_BYTES)
        return -1;
    ++d->pending;
    ++d->encoded;
    if (d->voiced && d->pending >= 15U && d->quiet >= 8U)
        return DRAFT_PAUSE;
    return d->pending >= DRAFT_HOLD ? DRAFT_DEADLINE : 0;
}

/** @copydoc VoiceDraft_Sent */
void VoiceDraft_Sent(VoiceDraft *d)
{
    d->pending = 0U;
    d->voiced = false;
}

/** @copydoc VoiceDraft_Stop */
void VoiceDraft_Stop(VoiceDraft *d)
{
    if (d->encoder)
        opus_encoder_destroy(d->encoder);
    memset(d, 0, sizeof(*d));
}
