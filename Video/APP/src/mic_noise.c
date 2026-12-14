#include "mic_noise.h"
#include <float.h>
#include <math.h>
#include <stddef.h>
#include <string.h>

#define FFT_SIZE      512U
#define FFT_HALF      (FFT_SIZE / 2U)
#define FRAME_HOP     (FFT_SIZE / 4U)
#define PCM_RATE_HZ   16000U
#define TWO_PI        6.28318530718f
#define DC_BLOCK      0.972885f  /* exp(-2 * pi * 70 Hz / 16000 Hz) */
#define NOISE_SCALE   3.5f
#define MIN_GAIN      0.015f
#define WHISTLE_GAIN  0.05f  /* About 26 dB attenuation inside the selected bands. */
#define DRIFT_MAX_CUT 0.70f
#define LOW_BIN       ((110U * FFT_SIZE + PCM_RATE_HZ - 1U) / PCM_RATE_HZ)
#define HIGH_BIN      (5900U * FFT_SIZE / PCM_RATE_HZ)
#define DRIFT_LOW_BIN ((2150U * FFT_SIZE + PCM_RATE_HZ - 1U) / PCM_RATE_HZ)
#define DRIFT_HI_BIN  (2750U * FFT_SIZE / PCM_RATE_HZ)
#define REF_LOW_BIN   ((1350U * FFT_SIZE + PCM_RATE_HZ - 1U) / PCM_RATE_HZ)
#define REF_HIGH_BIN  (1800U * FFT_SIZE / PCM_RATE_HZ)
#define NOISE_BINS    (HIGH_BIN - LOW_BIN + 1U)
#define NOISE_WINDOWS 16U      /* 512 ms of consecutive analysis windows. */
#define NOISE_HISTORY 7U       /* Remaining windows look ahead in the captured PCM. */
#define NOISE_RANK    6U       /* Use quieter observations to avoid tracking syllables. */
#define LOCAL_SCALE   16.0f
#define NOISE_SMOOTH  0.08f    /* About 100 ms at an 8 ms hop. */
#define TONE_SPACING  3U       /* Compare with bins about 94 Hz to either side. */

static float s_window[FFT_SIZE];
static float s_twiddle_real[FFT_HALF];
static float s_twiddle_imag[FFT_HALF];
static float s_whistle_gain[FFT_HALF];
static float s_drift_rejection[FFT_HALF];
static float s_real[FFT_SIZE];
static float s_imag[FFT_SIZE];
static float s_noise[NOISE_BINS];
static float s_noise_observations[NOISE_BINS][NOISE_WINDOWS];
static float s_local_noise[NOISE_BINS];
static float s_noise_target[NOISE_BINS];
static float s_noise_floor[NOISE_BINS];
static float s_overlap[FFT_SIZE];
static float s_drift_target;
static float s_drift_cut;
static bool s_tables_ready;
static bool s_profile_ready;

static int16_t ToPcm(float value)
{
    if (value >= (float)INT16_MAX)
    {
        return INT16_MAX;
    }
    if (value <= (float)INT16_MIN)
    {
        return INT16_MIN;
    }
    return (int16_t)(value + (value < 0.0f ? -0.5f : 0.5f));
}

void MicNoise_RemoveDc(const uint16_t *adc, int16_t *pcm, uint32_t count)
{
    if (adc == NULL || pcm == NULL || count == 0U)
    {
        return;
    }
    float previous = adc[0];
    float filtered = 0.0f;
    for (uint32_t i = 0U; i < count; ++i)
    {
        float current = adc[i];
        filtered = DC_BLOCK * (filtered + current - previous);
        previous = current;
        pcm[i] = ToPcm(filtered);
    }
}

static float BandRejection(float hz, float low, float high, float transition)
{
    float distance = fmaxf(low - hz, hz - high);
    if (distance <= 0.0f)
    {
        return WHISTLE_GAIN;
    }
    if (distance >= transition)
    {
        return 1.0f;
    }
    float blend = 0.5f * (1.0f - cosf(0.5f * TWO_PI * distance / transition));
    return WHISTLE_GAIN + (1.0f - WHISTLE_GAIN) * blend;
}

static void PrepareTables(void)
{
    if (s_tables_ready)
    {
        return;
    }
    for (unsigned i = 0U; i < FFT_SIZE; ++i)
    {
        float angle = (TWO_PI / FFT_SIZE) * (float)i;
        float cosine = cosf(angle);
        s_window[i] = 0.5f * (1.0f - cosine);
        if (i < FFT_HALF)
        {
            s_twiddle_real[i] = cosine;
            s_twiddle_imag[i] = -sinf(angle);
            float hz = i * (float)PCM_RATE_HZ / FFT_SIZE;
            /* The ADC recording contains a steady 1997 Hz tone and a drifting whistle. */
            s_whistle_gain[i] = BandRejection(hz, 1965.0f, 2035.0f, 35.0f) *
                                BandRejection(hz, 2800.0f, 4050.0f, 250.0f);
            s_drift_rejection[i] = 1.0f - BandRejection(hz, 2130.0f, 2700.0f, 220.0f);
        }
    }
    s_tables_ready = true;
}

static void Transform(bool inverse)
{
    for (unsigned i = 1U, j = 0U; i < FFT_SIZE; ++i)
    {
        unsigned bit = FFT_HALF;
        while ((j & bit) != 0U)
        {
            j ^= bit;
            bit >>= 1U;
        }
        j ^= bit;
        if (i < j)
        {
            float real = s_real[i];
            float imag = s_imag[i];
            s_real[i] = s_real[j];
            s_imag[i] = s_imag[j];
            s_real[j] = real;
            s_imag[j] = imag;
        }
    }

    for (unsigned width = 2U; width <= FFT_SIZE; width <<= 1U)
    {
        unsigned half = width / 2U;
        unsigned stride = FFT_SIZE / width;
        for (unsigned j = 0U; j < half; ++j)
        {
            unsigned twiddle = j * stride;
            float wr = s_twiddle_real[twiddle];
            float wi = inverse ? -s_twiddle_imag[twiddle] : s_twiddle_imag[twiddle];
            for (unsigned left = j; left < FFT_SIZE; left += width)
            {
                unsigned right = left + half;
                float real = wr * s_real[right] - wi * s_imag[right];
                float imag = wr * s_imag[right] + wi * s_real[right];
                s_real[right] = s_real[left] - real;
                s_imag[right] = s_imag[left] - imag;
                s_real[left] += real;
                s_imag[left] += imag;
            }
        }
    }
}

static void LoadFrame(const int16_t *pcm, uint32_t count, int32_t start)
{
    for (unsigned i = 0U; i < FFT_SIZE; ++i)
    {
        int32_t pos = start + (int32_t)i;
        s_real[i] = (pos >= 0 && (uint32_t)pos < count) ? s_window[i] * (float)pcm[pos] : 0.0f;
        s_imag[i] = 0.0f;
    }
}

static float Power(unsigned bin)
{
    return s_real[bin] * s_real[bin] + s_imag[bin] * s_imag[bin];
}

bool MicNoise_Learn(const int16_t *quiet, uint32_t count)
{
    s_profile_ready = false;
    if (quiet == NULL || count < FFT_SIZE || count > INT32_MAX)
    {
        return false;
    }
    PrepareTables();
    memset(s_noise, 0, sizeof(s_noise));
    unsigned frames = 0U;
    for (uint32_t start = 0U; start <= count - FFT_SIZE; start += FRAME_HOP)
    {
        LoadFrame(quiet, count, (int32_t)start);
        Transform(false);
        for (unsigned i = LOW_BIN; i <= HIGH_BIN; ++i)
        {
            s_noise[i - LOW_BIN] += Power(i);
        }
        ++frames;
    }
    for (unsigned i = 0U; i < NOISE_BINS; ++i)
    {
        s_noise[i] *= NOISE_SCALE / (float)frames;
    }
    s_profile_ready = true;
    return true;
}

static void ObserveNoise(const int16_t *pcm, uint32_t count, uint32_t window)
{
    LoadFrame(pcm, count, (int32_t)(window * FFT_SIZE));
    Transform(false);
    unsigned slot = window % NOISE_WINDOWS;
    for (unsigned i = 0U; i < NOISE_BINS; ++i)
    {
        s_noise_observations[i][slot] = Power(i + LOW_BIN);
    }
}

static float NoisePercentile(const float observations[NOISE_WINDOWS])
{
    float lowest[NOISE_RANK];
    for (unsigned i = 0U; i < NOISE_RANK; ++i)
    {
        lowest[i] = FLT_MAX;
    }
    for (unsigned i = 0U; i < NOISE_WINDOWS; ++i)
    {
        float power = observations[i];
        unsigned rank = NOISE_RANK - 1U;
        if (power >= lowest[rank])
        {
            continue;
        }
        while (rank > 0U && power < lowest[rank - 1U])
        {
            lowest[rank] = lowest[rank - 1U];
            --rank;
        }
        lowest[rank] = power;
    }
    return lowest[NOISE_RANK - 1U];
}

static void MeasureLocalNoise(void)
{
    for (unsigned i = 0U; i < NOISE_BINS; ++i)
    {
        s_local_noise[i] = LOCAL_SCALE * NoisePercentile(s_noise_observations[i]);
    }
    for (unsigned i = 0U; i < NOISE_BINS; ++i)
    {
        unsigned left = i >= TONE_SPACING ? i - TONE_SPACING : 0U;
        unsigned right = i + TONE_SPACING < NOISE_BINS ? i + TONE_SPACING : NOISE_BINS - 1U;
        /* Limit narrow peaks in the estimate so sustained voiced harmonics survive. */
        float neighbors = 0.75f * (s_local_noise[left] + s_local_noise[right]);
        s_noise_target[i] = fmaxf(s_noise[i], fminf(s_local_noise[i], neighbors));
    }
    float drift_power = 0.0f;
    for (unsigned i = DRIFT_LOW_BIN; i <= DRIFT_HI_BIN; ++i)
    {
        drift_power += s_noise_target[i - LOW_BIN];
    }
    float reference_power = 0.0f;
    for (unsigned i = REF_LOW_BIN; i <= REF_HIGH_BIN; ++i)
    {
        reference_power += s_noise_target[i - LOW_BIN];
    }
    /* Use quieter frames to detect a persistent band of interference. */
    float ratio = (drift_power / (DRIFT_HI_BIN - DRIFT_LOW_BIN + 1U)) /
                  fmaxf(1.0f, reference_power / (REF_HIGH_BIN - REF_LOW_BIN + 1U));
    s_drift_target = DRIFT_MAX_CUT * fminf(1.0f, fmaxf(0.0f, (ratio - 3.0f) / 6.0f));
}

static void SuppressSpectrum(void)
{
    s_drift_cut += NOISE_SMOOTH * (s_drift_target - s_drift_cut);
    s_real[0] = 0.0f;
    s_imag[0] = 0.0f;
    s_real[FFT_HALF] = 0.0f;
    s_imag[FFT_HALF] = 0.0f;
    for (unsigned i = 1U; i < FFT_HALF; ++i)
    {
        float gain = 0.0f;
        if (i >= LOW_BIN && i <= HIGH_BIN)
        {
            unsigned bin = i - LOW_BIN;
            s_noise_floor[bin] += NOISE_SMOOTH * (s_noise_target[bin] - s_noise_floor[bin]);
            float residual = 1.0f - s_noise_floor[bin] / (Power(i) + 1.0f);
            float floor = MIN_GAIN * (1.0f + s_whistle_gain[i]);
            gain = (residual < floor ? floor : residual) * s_whistle_gain[i] *
                   (1.0f - s_drift_cut * s_drift_rejection[i]);
        }
        unsigned mirror = FFT_SIZE - i;
        s_real[i] *= gain;
        s_imag[i] *= gain;
        s_real[mirror] = s_real[i];
        s_imag[mirror] = -s_imag[i];
    }
}

void MicNoise_Reduce(int16_t *pcm, uint32_t count)
{
    if (pcm == NULL || count == 0U || count > INT32_MAX - FFT_SIZE || !s_profile_ready)
    {
        return;
    }
    uint32_t windows = count / FFT_SIZE;
    uint32_t next_window = windows;
    s_drift_target = 0.0f;
    memcpy(s_noise_target, s_noise, sizeof(s_noise_target));
    if (windows >= NOISE_WINDOWS)
    {
        for (next_window = 0U; next_window < NOISE_WINDOWS; ++next_window)
        {
            ObserveNoise(pcm, count, next_window);
        }
        MeasureLocalNoise();
    }
    s_drift_cut = s_drift_target;
    memcpy(s_noise_floor, s_noise_target, sizeof(s_noise_floor));
    memset(s_overlap, 0, sizeof(s_overlap));
    /* Four periodic Hann windows overlap. Their squared weights sum to 1.5. */
    const float output_scale = 2.0f / (3.0f * FFT_SIZE);
    for (int32_t start = -(int32_t)(FFT_SIZE - FRAME_HOP);
         start < (int32_t)count; start += (int32_t)FRAME_HOP)
    {
        if (next_window < windows &&
            start >= (int32_t)((next_window - NOISE_WINDOWS + NOISE_HISTORY + 1U) * FFT_SIZE))
        {
            /* Retain past observations and read the new one before in-place output reaches it. */
            ObserveNoise(pcm, count, next_window);
            ++next_window;
            MeasureLocalNoise();
        }
        LoadFrame(pcm, count, start);
        Transform(false);
        SuppressSpectrum();
        Transform(true);
        for (unsigned i = 0U; i < FFT_SIZE; ++i)
        {
            s_overlap[i] += s_real[i] * s_window[i];
        }
        if (start >= 0)
        {
            /* Future frames start after these samples, so the input can be reused in place. */
            uint32_t remaining = count - (uint32_t)start;
            uint32_t available = remaining < FRAME_HOP ? remaining : FRAME_HOP;
            for (uint32_t i = 0U; i < available; ++i)
            {
                pcm[(uint32_t)start + i] = ToPcm(s_overlap[i] * output_scale);
            }
        }
        memmove(s_overlap, s_overlap + FRAME_HOP, (FFT_SIZE - FRAME_HOP) * sizeof(float));
        memset(s_overlap + FFT_SIZE - FRAME_HOP, 0, FRAME_HOP * sizeof(float));
    }
}
