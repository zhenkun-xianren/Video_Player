"""识别结果过短时，用原始采样重新估计底噪并复核弱音节。"""

from collections import Counter

import numpy as np
from scipy.signal import butter, iirnotch, istft, sosfiltfilt, stft, tf2sos
from speech_refinement import refine_weak_transcript, spoken_chars


def _remove_hum(samples, reference, rate):
    centered = reference - reference.mean()
    fft_size = 1 << (4 * len(reference) - 1).bit_length()
    freq = np.fft.rfftfreq(fft_size, 1 / rate)
    power = np.abs(np.fft.rfft(centered * np.hanning(len(reference)), n=fft_size)) ** 2
    fundamentals = np.linspace(47, 63, 321)
    harmonics = fundamentals[:, None] * np.arange(2, 12)
    peaks = np.interp(harmonics, freq, power)
    nearby = (np.interp(harmonics - 12, freq, power) + np.interp(harmonics + 12, freq, power)) / 2
    contrast = (peaks + 1.0) / (nearby + 1.0)
    best = np.log(np.clip(contrast, 1, 80)).mean(axis=1).argmax()
    if np.count_nonzero(contrast[best] >= 6) < 5:
        return samples

    # 多个谐波同时出现时，再对窄频电源干扰作陷波。
    notches = [tf2sos(*iirnotch(tone, tone / 5.3, rate)) for tone in fundamentals[best] * np.arange(1, 12)]
    return sosfiltfilt(np.vstack(notches), samples)


def _reduce_floor(samples, quiet_span, rate, size, strength):
    window = np.sqrt(np.hanning(size + 1)[:-1])
    options = dict(fs=rate, window=window, nperseg=size, noverlap=3 * size // 4)
    _, times, spectrum = stft(samples, boundary="even", **options)
    starts = times * rate - size / 2
    silence = (starts >= quiet_span[0]) & (starts + size < quiet_span[1])
    power = np.abs(spectrum) ** 2
    noise = power[:, silence].mean(axis=1, keepdims=True)
    padded_power = np.pad(power, ((0, 0), (1, 1)), mode="edge")
    smoothed = .20 * padded_power[:, :-2] + .60 * padded_power[:, 1:-1] + .20 * padded_power[:, 2:]
    gain = np.sqrt(np.maximum(.09 ** 2, 1 - strength * noise / np.maximum(smoothed, 1e-12)))
    _, restored = istft(spectrum * gain, **options)
    restored = restored[:len(samples)]
    peak = max(1.0, np.quantile(np.abs(restored), .995))
    return np.clip(restored * (.23 * 32768 / peak), -31000, 31000) / 32768


def review_transcript(pcm, intervals, initial, decode, rate):
    speech_seconds = sum(end - start for start, end in intervals) / rate
    if speech_seconds < 1.0:
        return initial

    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float64)
    starts, ends = zip(*intervals)
    silence = [(end + round(.06 * rate), start - rate // 10)
               for end, start in zip((0, *ends), (*starts, len(samples)))]
    quiet = max(silence, key=lambda span: span[1] - span[0])
    if quiet[1] - quiet[0] < rate // 4:
        return initial
    if len(spoken_chars(initial)) < max(3, np.ceil(1.5 * speech_seconds)):
        reviewed = _review_short(samples, intervals, quiet, initial, decode, rate)
        if reviewed != initial:
            return reviewed
    return refine_weak_transcript(samples, intervals, quiet, initial, decode, rate)


def _review_short(samples, intervals, quiet, initial, decode, rate):
    initial_words = spoken_chars(initial)
    starts, ends = zip(*intervals)
    clean = _remove_hum(samples, samples[quiet[0]:quiet[1]], rate)
    band = butter(2, (120, 5300), btype="bandpass", fs=rate, output="sos")
    clean = sosfiltfilt(band, clean)

    finish = min(len(samples), ends[-1] + rate // 5)
    results = []
    for size, strength in ((512, 2.35), (1024, 3.0)):
        restored = _reduce_floor(clean, quiet, rate, size, strength)
        candidates = []
        for lead in (.12, .20, .28):
            begin = max(0, starts[0] - round(lead * rate))
            window = np.pad(restored[begin:finish].astype(np.float32), (0, rate // 5))
            candidates.append(decode(window))
        results.append(candidates)

    words_by_profile = [[spoken_chars(text) for text in candidates] for candidates in results]
    counts = Counter(word for profile in words_by_profile for word in profile)
    choices = {
        word for word, count in counts.items()
        if count >= 2 and len(word) >= len(initial_words) + 2 and word.startswith(initial_words)
        and all(any(word.startswith(other) and len(other) >= len(word) - 1 for other in profile)
                for profile in words_by_profile)
    }
    # 取两种时间窗相互印证的最长结果，长度相同的分歧交还首轮判断。
    longest = max(map(len, choices), default=0)
    complete = {word for word in choices if len(word) == longest}
    if len(complete) == 1:
        return next(text for candidates in results for text in candidates if spoken_chars(text) in complete)
    return initial
