#ifndef MIC_NOISE_H
#define MIC_NOISE_H

#include <stdbool.h>
#include <stdint.h>

/** @brief Convert unsigned ADC samples to signed 16 kHz PCM and remove the DC bias. */
void MicNoise_RemoveDc(const uint16_t *adc, int16_t *pcm, uint32_t count);

/** @brief Measure the background spectrum from a quiet 16 kHz PCM interval of at least 512 samples. */
bool MicNoise_Learn(const int16_t *quiet, uint32_t count);

/** @brief Attenuate background noise in-place using the reference and quieter local frames. */
void MicNoise_Reduce(int16_t *pcm, uint32_t count);

#endif
