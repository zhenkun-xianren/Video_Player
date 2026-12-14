#include "voice_draft_filter.h"
#include <math.h>
#include <string.h>

#define N 512U
#define STEP 160U

/* 16 kHz，二阶 Butterworth 170~3700 Hz 带通，随后抑制样机上稳定的
 * 94、58.2 Hz 及部分谐波，陷波宽度 12 Hz。只应用于压缩草稿。
 * 系数依次为 b0、b1、b2、a1、a2，a0 已归一化为 1。 */
static const float bands[][5] = {
    {0.2408350620f, 0.4816701241f, 0.2408350620f, -0.1829098218f, 0.1975666777f},
    {1.0000000000f, -2.0000000000f, 1.0000000000f, -1.9058730398f, 0.9104446467f},
    {0.9976493398f, -1.9939394147f, 0.9976493398f, -1.9939394147f, 0.9952986795f},
    {0.9976493398f, -1.9932145341f, 0.9976493398f, -1.9932145341f, 0.9952986795f},
    {0.9976493398f, -1.9906103728f, 0.9976493398f, -1.9906103728f, 0.9952986795f},
    {0.9976493398f, -1.9898634721f, 0.9976493398f, -1.9898634721f, 0.9952986795f},
    {0.9976493398f, -1.9869664515f, 0.9976493398f, -1.9869664515f, 0.9952986795f},
    {0.9976493398f, -1.9830764052f, 0.9976493398f, -1.9830764052f, 0.9952986795f},
    {0.9976493398f, -1.9822846736f, 0.9976493398f, -1.9822846736f, 0.9952986795f},
    {0.9976493398f, -1.9765674845f, 0.9976493398f, -1.9765674845f, 0.9952986795f},
    {0.9976493398f, -1.9735874610f, 0.9976493398f, -1.9735874610f, 0.9952986795f},
    {0.9976493398f, -1.9698178704f, 0.9976493398f, -1.9698178704f, 0.9952986795f},
    {0.9976493398f, -1.9619823455f, 0.9976493398f, -1.9619823455f, 0.9952986795f},
    {0.9976493398f, -1.9614095680f, 0.9976493398f, -1.9614095680f, 0.9952986795f},
    {0.9976493398f, -1.9532360071f, 0.9976493398f, -1.9532360071f, 0.9952986795f},
    {0.9976493398f, -1.9465593181f, 0.9976493398f, -1.9465593181f, 0.9952986795f},
    {0.9976493398f, -1.9434124191f, 0.9976493398f, -1.9434124191f, 0.9952986795f},
    {0.9976493398f, -1.9325737242f, 0.9976493398f, -1.9325737242f, 0.9952986795f},
    {0.9976493398f, -1.9290569444f, 0.9976493398f, -1.9290569444f, 0.9952986795f},
    {0.9976493398f, -1.8939769471f, 0.9976493398f, -1.8939769471f, 0.9952986795f},
    {0.9976493398f, -1.8791889919f, 0.9976493398f, -1.8791889919f, 0.9952986795f},
    {0.9976493398f, -1.8633701783f, 0.9976493398f, -1.8633701783f, 0.9952986795f},
    {0.9976493398f, -1.8465780663f, 0.9976493398f, -1.8465780663f, 0.9952986795f},
    {0.9976493398f, -1.8288214271f, 0.9976493398f, -1.8288214271f, 0.9952986795f},
};
_Static_assert(sizeof(bands)/sizeof(bands[0]) == DRAFT_SECTIONS, "draft filter state");

/** @brief 初始化当前草稿的重叠窗，复用余弦表作为 FFT 旋转因子。 */
void VoiceDraftFilter_Init(VoiceDraftFilter *s)
{
    memset(s, 0, sizeof(*s));
    for (unsigned i = 0; i < N; ++i)
        s->curve[i] = cosf(6.28318530718f * (float)i / (float)N);
}

/** @brief 在固定工作区执行 512 点基 2 正逆变换，逆变换归一化在合成时完成。 */
static void Transform(VoiceDraftFilter *s, bool inverse)
{
    float *r = s->re, *im = s->im;
    for (unsigned i = 1, j = 0; i < N; ++i)
    {
        unsigned bit = N >> 1U;
        while (j & bit)
        {
            j ^= bit;
            bit >>= 1U;
        }
        j ^= bit;
        if (i < j)
        {
            float temp = r[i];
            r[i] = r[j];
            r[j] = temp;
            temp = im[i];
            im[i] = im[j];
            im[j] = temp;
        }
    }
    for (unsigned half = 1; half < N; half <<= 1U)
    {
        unsigned stride = N / (half * 2U);
        for (unsigned k = 0; k < half; ++k)
        {
            float a = s->curve[k * stride];
            float b = s->curve[(k * stride + N/4U) & (N - 1U)];
            if (inverse)
                b = -b;
            for (unsigned i = k; i < N; i += 2U * half)
            {
                unsigned j = i + half;
                float x = a*r[j] - b*im[j], y = b*r[j] + a*im[j];
                r[j] = r[i] - x;
                im[j] = im[i] - y;
                r[i] += x;
                im[i] += y;
            }
        }
    }
}

/** @brief 每 10 ms 更新一次噪声参考并做重叠相加，避免底噪占满低码率编码带宽。 */
static void FilterStep(VoiceDraftFilter *s, const uint8_t *pcm, int16_t *out)
{
    memmove(s->input, s->input + STEP, (N - STEP) * sizeof(float));
    for (unsigned i = 0; i < STEP; ++i)
    {
        float v = (float)(int16_t)((uint16_t)pcm[2U*i] | ((uint16_t)pcm[2U*i+1U] << 8U));
        if (!s->blocks && !i)
            s->bias = v;
        v -= s->bias;
        for (unsigned j = 0; j < DRAFT_SECTIONS; ++j)
        {
            const float *a = bands[j];
            float y = a[0]*v + s->state[j][0];
            s->state[j][0] = a[1]*v - a[3]*y + s->state[j][1];
            s->state[j][1] = a[2]*v - a[4]*y;
            v = y;
        }
        s->input[N - STEP + i] = v;
    }
    for (unsigned i = 0; i < N; ++i)
    {
        s->re[i] = s->input[i] * (0.5f - 0.5f*s->curve[i]);
        s->im[i] = 0.0f;
    }
    Transform(s, false);
    ++s->blocks;
    for (unsigned i = 0; i <= N/2U; ++i)
    {
        float p = s->re[i]*s->re[i] + s->im[i]*s->im[i];
        if (s->blocks <= 5U)
            s->noise[i] = p;
        else
        {
            float rate = s->blocks < 65U ? 1.0f/(float)(s->blocks-4U) :
                         (p < s->noise[i] ? 0.015f : 0.001f);
            s->noise[i] += rate * (p - s->noise[i]);
        }
        float g = 1.0f - 1.4f*s->noise[i]/(p + 1.0f);
        if (g < 0.12f)
            g = 0.12f;
        if (i < 6U || i > 129U)
            g *= 0.05f;
        s->re[i] *= g;
        s->im[i] *= g;
        if (i > 0 && i < N/2U)
        {
            s->re[N-i] = s->re[i];
            s->im[N-i] = -s->im[i];
        }
    }
    Transform(s, true);
    for (unsigned i = 0; i < N; ++i)
        s->mix[i] += s->re[i] * (0.5f - 0.5f*s->curve[i]) / (float)N;
    for (unsigned i = 0; i < STEP; ++i)
    {
        /* 512 点 Hann 双窗，160 点步进，重叠平方和约 1.2。 */
        float v = s->mix[i] * (32.0f / 1.2f);
        /* 只对编码副本的强瞬态做软限幅，给 Opus 解码尖峰留余量。 */
        float a = fabsf(v);
        if (a > 11500.0f)
        {
            float excess = a - 11500.0f;
            float limited = 11500.0f + 8200.0f * excess / (8200.0f + excess);
            v = v < 0.0f ? -limited : limited;
        }
        out[i] = (int16_t)v;
    }
    memmove(s->mix, s->mix + STEP, (N - STEP) * sizeof(float));
    memset(s->mix + N - STEP, 0, STEP * sizeof(float));
}

/** @copydoc VoiceDraftFilter_Process */
void VoiceDraftFilter_Process(VoiceDraftFilter *s, const uint8_t *pcm, int16_t *out)
{
    FilterStep(s, pcm, out);
    FilterStep(s, pcm + 2U * STEP, out + STEP);
}
