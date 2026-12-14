"""清理电脑试听时的稳定底噪，输入和输出均为 16 kHz PCM16。"""

from dataclasses import dataclass

from swd_link import MAX_SAMPLES, RATE
from voice_activity import detect_speech, reduce_noise


MAX_VOICE_GAIN = 10 ** (24 / 20)
VOICE_TARGET_RMS = 3500.0
SPEECH_OUTPUT_GAIN = 2.0
SPEECH_FALLBACK_GAIN = 1.5
PLAYBACK_PEAK = 32000  # PCM16 正峰值 32767，保留至少 767 个采样单位。


@dataclass(frozen=True)
class DenoisedAudio:
    pcm: bytes
    voice_status: str
    speech_detected: bool | None = None
    speech_intervals: tuple[tuple[int, int], ...] = ()


def _tone_power(samples, fft_size, np):
    window = np.hanning(len(samples) + 1)[:-1]
    spectrum = np.fft.rfft((samples - samples.mean()) * window, n=fft_size)
    return np.abs(spectrum / window.sum()) ** 2


def _suppress_board_noise(samples, np):
    """用开头的底噪和整段频谱核对持续的窄频干扰。"""
    if len(samples) < RATE:
        return samples, False
    reference = samples[int(0.08 * RATE):int(0.66 * RATE)]
    fft_size = 1 << (4 * len(reference) - 1).bit_length()
    power = _tone_power(reference, fft_size, np)
    frequencies = np.fft.rfftfreq(fft_size, 1 / RATE)
    bandwidth = (frequencies >= 85) & (frequencies <= 6200)
    noisy_band = (frequencies >= 3800) & (frequencies <= 4800)
    if power[noisy_band].sum() <= 0.24 * power[bandwidth].sum():
        return samples, False

    peaks = np.flatnonzero((power[1:-1] > power[:-2]) & (power[1:-1] >= power[2:])) + 1
    # 窄峰需明显高于邻近频点，同时在整段录音里持续存在。
    detectable = power[peaks] > 0.0002 * np.var(reference)
    peaks = peaks[detectable & (frequencies[peaks] >= 75) & (frequencies[peaks] <= 5500)]
    median_radius = round(35 * fft_size / RATE)
    full_size = max(fft_size, len(samples))
    full_power = _tone_power(samples, full_size, np)
    full_spacing = RATE / full_size
    tones = []
    for peak in peaks[np.argsort(power[peaks])[::-1]]:
        frequency = frequencies[peak]
        neighborhood = power[max(0, peak - median_radius):peak + median_radius + 1]
        if power[peak] <= 12 * np.median(neighborhood) or any(abs(frequency - tone) < 12 for tone in tones):
            continue
        first = max(0, int(np.ceil((frequency - 2) / full_spacing)))
        last = min(len(full_power), int((frequency + 2) / full_spacing) + 1)
        if full_power[first:last].max() < 0.20 * power[peak]:
            continue
        tones.append(frequency)
        if len(tones) == 20:
            break
    if len(tones) < 5:
        return samples, False

    # 对称频域处理避免整体相位偏移，镜像填充减轻首尾的瞬态影响。
    padding = RATE // 3
    padded = np.pad(samples, (padding, padding), mode="reflect")
    frequencies = np.fft.rfftfreq(len(padded), 1 / RATE)
    response = np.ones(len(frequencies))
    half_width_squared = 4.0 ** 2
    for tone in tones:
        response *= 1 - half_width_squared / (half_width_squared + (frequencies - tone) ** 2)
    filtered = np.fft.irfft(np.fft.rfft(padded) * response, n=len(padded))
    return filtered[padding:padding + len(samples)], True


def _speech_intervals(samples, np, model_timeout, detector=None):
    if len(samples) < RATE // 10:
        return []
    reference_peak = np.quantile(np.abs(samples), 0.995)
    if reference_peak < 1.0:
        return []
    detection_input = np.rint(np.clip(samples * (0.13 * 32768 / reference_peak), -31129, 31129))
    return (detector or detect_speech)(detection_input.astype("<i2").tobytes(), timeout=model_timeout)


def _clean_residual_noise(samples, mix, np, model_timeout, reducer=None):
    """混合额外降噪，保留已有的辅音细节和时序。"""
    centered = samples - samples.mean()
    peak = np.quantile(np.abs(centered), 0.995)
    if peak < 1.0:
        return samples
    normalized = np.clip(centered * (0.35 / peak), -0.98, 0.98)
    pcm = np.rint(normalized * 32768).astype("<i2").tobytes()
    result = (reducer or reduce_noise)(pcm, timeout=model_timeout)
    if result is None:
        return samples
    cleaned = np.frombuffer(result, dtype="<f4").astype(float)
    if not np.all(np.isfinite(cleaned)):
        return samples
    energy = np.dot(cleaned, cleaned)
    shared = np.dot(samples, cleaned)
    if energy <= 1e-12 or shared <= 0.5 * np.sqrt(np.dot(samples, samples) * energy):
        return samples
    return (1 - mix) * samples + mix * cleaned * (shared / energy)


def _speech_envelope(centers, intervals, np, *, tail_seconds=0.45):
    # 原有提响保留较长尾段，额外的频谱放宽在句尾更快回落。
    protection = np.zeros(len(centers))
    fade = min(0.18, tail_seconds) * RATE
    for start, end in intervals:
        attack = np.clip((centers - start + 0.12 * RATE) / (0.08 * RATE), 0, 1)
        release = np.clip((end + tail_seconds * RATE - centers) / fade, 0, 1)
        protection = np.maximum(protection, attack * release)
    return protection


def _enhance_voice(samples, centers, protection, np):
    """用局部电平给弱字提响，并平滑回到静音段的播放增益。"""
    half_window = int(0.048 * RATE)
    left = np.clip(centers - half_window, 0, len(samples))
    right = np.clip(centers + half_window, 0, len(samples))
    energy = np.concatenate(([0.0], np.cumsum(samples ** 2)))
    rms = np.sqrt((energy[right] - energy[left]) / np.maximum(1, right - left))
    valid = right - left >= half_window
    background = rms[valid & (protection == 0)]
    floor = np.quantile(background, 0.65) if len(background) >= 8 else np.quantile(rms[valid], 0.25)
    clarity = np.clip((rms / max(10.0, floor) - 1) / 0.75, 0, 1)
    # 保护区内保有温和增益，弱字无需跨过单独的音量门限。
    desired = np.clip(VOICE_TARGET_RMS / np.maximum(1.0, rms), 1, MAX_VOICE_GAIN)
    extra = (desired - 1) * (0.33 + 0.67 * clarity) * protection
    smooth = np.convolve(np.pad(extra, (2, 2)), [0.06, 0.24, 0.40, 0.24, 0.06], mode="valid")

    # 平衡前后音节的响度，只有比底噪明显的帧才能继续提响。
    speech_frames = valid & (protection >= 0.85)
    if np.any(speech_frames):
        voice_level = np.quantile(rms[speech_frames], 0.85) / max(10.0, floor)
        confidence = np.clip((voice_level - 2.5) / 2.0, 0, 1)
        audible = np.clip((rms / max(10.0, floor) - 1.35) / 1.25, 0, 1)
        local_output = rms * (1 + smooth)
        balance = np.clip((2050.0 / np.maximum(1.0, local_output)) ** 0.65, 0.68, 1.82)
        change = (balance - 1) * confidence * audible * protection
        change = np.convolve(np.pad(change, (2, 2)), [0.05, 0.22, 0.46, 0.22, 0.05], mode="valid")
        smooth = (1 + smooth) * (1 + change) - 1

    positions = np.arange(len(samples))
    enhanced = samples * (1 + np.interp(positions, centers, smooth))
    peak = max(1.0, np.max(np.abs(enhanced)))
    enhanced *= min(1.0, PLAYBACK_PEAK / peak)
    envelope = np.interp(positions, centers, protection)
    return _boost_speech(enhanced, envelope, np)


def _boost_speech(samples, envelope, np):
    """预检整段讲话的峰值，选一个固定档位，避免逐字增益跳动和削顶。"""
    magnitude = np.abs(samples)
    extra = magnitude * envelope
    gain = SPEECH_OUTPUT_GAIN
    if np.max(magnitude + (gain - 1.0) * extra) > PLAYBACK_PEAK:
        gain = SPEECH_FALLBACK_GAIN
        exceeds = magnitude + (gain - 1.0) * extra > PLAYBACK_PEAK
        if np.any(exceeds):
            # 原有音节平衡已限制基准峰值。只有参与提响的样本才可能越界。
            active = exceeds & (extra > 0)
            if np.any(active):
                headroom = (PLAYBACK_PEAK - magnitude[active]) / extra[active]
                gain = 1.0 + max(0.0, float(np.min(headroom)))
    return samples * (1.0 + (gain - 1.0) * envelope), gain


def _spectral_gain(smoothed, noise, strength, floor, np):
    gain = np.maximum(floor ** 2, 1.0 - strength * noise / (smoothed + 1e-12)) ** 0.75
    for _ in range(2):
        neighbor = np.pad(gain, ((0, 0), (1, 1)), mode="edge")
        gain = 0.16 * neighbor[:, :-2] + 0.68 * neighbor[:, 1:-1] + 0.16 * neighbor[:, 2:]
    return gain


def _speech_detail_gain(smoothed, noise, np):
    """用相邻频率的能量判断弱人声，减轻单个频点的过度衰减。"""
    relative_power = smoothed / (noise + 1e-12)
    nearby = np.pad(np.minimum(relative_power, 7.0), ((0, 0), (4, 4)), mode="edge")
    neighborhoods = np.lib.stride_tricks.sliding_window_view(nearby, 9, axis=1)
    weights = np.array([0.013, 0.047, 0.116, 0.201, 0.246, 0.201, 0.116, 0.047, 0.013])
    support = np.clip((np.einsum("ijk,k->ij", neighborhoods, weights) - 1.02) / 0.74, 0, 1)
    excess = np.maximum(0, relative_power - 1)
    return 0.058 + 0.942 * excess / (excess + 2.45 - 1.15 * support)


def _voice_level_ratio(smoothed, gain, band, quiet, protection, np):
    speech = protection > 0.85
    if not np.any(speech):
        return 0.0
    rms = np.sqrt(np.sum(smoothed[:, band] * gain[:, band] ** 2, axis=1))
    noise_level = max(1.0, np.quantile(rms[quiet], 0.65))
    return np.quantile(rms[speech], 0.9) / noise_level


def _detail_mix(level_ratio, np):
    # 根据初次降噪后人声与底噪的电平差决定放宽多少。
    confidence = np.clip((level_ratio - 2.1) / 0.5, 0, 1)
    return confidence * (0.15 + 0.50 * np.clip((level_ratio - 1.8) / 3.0, 0, 1))


def _consonant_passband(power, frequency, quiet, treble, protection, np):
    """短暂放开有辅音活动的频段，在干扰密集处保留衰减。"""
    consonant_band = (frequency >= 4350) & (frequency <= 6200)
    high_power = power[:, consonant_band].sum(axis=1)
    reference = max(1.0, np.quantile(high_power[quiet], 0.75))
    activity = np.clip((high_power / reference - 0.96) / 0.52, 0, 1)
    activity = np.convolve(np.pad(activity, (1, 1), mode="edge"), [0.20, 0.60, 0.20], mode="valid")
    noise_dip = 1 - 0.76 * np.exp(-0.5 * ((frequency - 4210) / 580) ** 2)
    high_cut = np.cos(np.pi / 2 * np.clip((frequency - 5300) / 1300, 0, 1)) ** 2
    raised = 0.82 * noise_dip * high_cut
    return treble + (protection * activity)[:, None] * np.maximum(0, raised - treble)


def _supported_intervals(intervals, power, frequency, centers, complete, np):
    """复核人声提响。只看完整的频谱帧，跳过太短或无法估计背景的录音。"""
    if not intervals or np.count_nonzero(complete) < 80:
        return intervals
    # 逐频点归一化，让持续的电噪声和低频谐波不支配判定。限制孤立强频点的权重。
    band = (frequency > 350) & (frequency < 3250)
    bins = power[complete][:, band]
    reference = np.maximum(np.median(bins, axis=0), 1.0)
    evidence = np.minimum(bins / reference, 24.0).mean(axis=1)
    # 16 个步长共 256 ms。单次短脉冲会跨越数个重叠帧，至少 7 帧支持才允许提响。
    support = np.convolve((evidence >= 1.9).astype(int), np.ones(16, dtype=int), mode="same")
    confirmed = centers[complete][support >= 7]
    margin = RATE // 4
    # 仅在整段都缺少支持时放弃人声增益。整句存在可靠人声就沿用全部弱音和尾音。
    for start, end in intervals:
        if np.any((confirmed >= start - margin) & (confirmed <= end + margin)):
            return intervals
    return []


def denoise_pcm(pcm: bytes, *, model_timeout: float = 8.0, detector=None, reducer=None) -> DenoisedAudio:
    """返回等长 PCM。默认隔离运行模型，程序 3 可传入同进程的检测与降噪函数。"""
    if not 0 < len(pcm) <= 2 * MAX_SAMPLES or len(pcm) % 2:
        raise ValueError("降噪需要完整的 16 位 PCM 样本。")
    try:
        import numpy as np
    except ImportError as exc:
        raise RuntimeError("Python 3.13 需要安装 NumPy 才能生成降噪试听。") from exc

    samples = np.frombuffer(pcm, dtype="<i2").astype(float)
    size = 1024
    hop = size // 4
    padding = size - hop
    window = np.sqrt(np.hanning(size + 1)[:-1])
    centered = samples - samples[:RATE].mean()
    centered, board_noise = _suppress_board_noise(centered, np)
    analysis = np.pad(centered, (padding, padding + size), mode="reflect")
    starts = np.arange(0, len(analysis) - size + 1, hop)
    frames = analysis[starts[:, None] + np.arange(size)]
    spectra = np.fft.rfft(frames * window)
    power = np.abs(spectra) ** 2
    frequency = np.fft.rfftfreq(size, 1 / RATE)
    centers = starts + size // 2 - padding
    times = centers / RATE
    complete = (starts >= padding) & (starts + size <= padding + len(samples))
    opening = complete & (times >= 0.12) & (times <= 0.95)
    band = (frequency >= 145) & (frequency <= 4800)
    energy = power[:, band].sum(axis=1)

    # 开头已经讲话时，从整段较安静的帧估计参考，减轻对弱人声的压制。
    strength = 2.4
    floor = 0.075
    quiet = opening
    if np.any(complete):
        low_energy = np.quantile(energy[complete], 0.25)
        if np.count_nonzero(opening) < 6 or np.quantile(energy[opening], 0.90) > 2.2 * low_energy:
            quiet = complete & (energy <= low_energy)
            strength = 1.25
            floor = 0.20

    gain = 1.0
    has_reference = np.count_nonzero(quiet) >= 6
    if has_reference:
        noise = power[quiet].mean(axis=0)
        temporal = np.pad(power, ((1, 1), (0, 0)), mode="edge")
        smoothed = 0.22 * temporal[:-2] + 0.56 * temporal[1:-1] + 0.22 * temporal[2:]
        gain = _spectral_gain(smoothed, noise, strength, floor, np)

    bass_start, bass_width = (85, 85) if board_noise else (65, 80)
    treble_start, treble_width = (3150, 1500) if board_noise else (4800, 1900)
    bass = np.sin(np.pi / 2 * np.clip((frequency - bass_start) / bass_width, 0, 1)) ** 2
    treble = np.cos(np.pi / 2 * np.clip((frequency - treble_start) / treble_width, 0, 1)) ** 2
    bass_spectra = spectra * bass
    interior = slice(padding, padding + len(samples))

    def reconstruct(mask, passband=treble):
        blocks = np.fft.irfft(bass_spectra * passband * mask, axis=1) * window
        result = np.zeros(len(analysis))
        weights = np.zeros(len(analysis))
        window_power = window ** 2
        for start, block in zip(starts, blocks):
            result[start:start + size] += block
            weights[start:start + size] += window_power
        return result[interior] / weights[interior]

    output = reconstruct(gain)
    intervals = _speech_intervals(output, np, model_timeout, detector)
    status = "人声检测不可用" if intervals is None else "未检测到人声"
    if intervals:
        intervals = _supported_intervals(intervals, power, frequency, centers, complete, np)
        if not intervals:
            status = "未确认持续人声 · 仅基础降噪"
    if intervals:
        protection = _speech_envelope(centers, intervals, np)
        residual_mix = 0.0
        if has_reference:
            # 轻一点的频谱处理仅混入人声附近，底噪估计优先避开检测到的字词。
            quiet_without_voice = quiet & (protection == 0)
            quiet_reference = quiet
            voice_noise = noise
            if np.count_nonzero(quiet_without_voice) >= 6:
                quiet_reference = quiet_without_voice
                voice_noise = power[quiet_reference].mean(axis=0)
            voice_gain = _spectral_gain(
                smoothed, voice_noise, strength * 0.73, max(0.14, floor), np,
            )
            mask = gain + 0.25 * protection[:, None] * (voice_gain - gain)
            passband = treble

            outside_speech = complete & (protection == 0)
            if np.count_nonzero(outside_speech) >= 16:
                quietest = outside_speech & (energy <= np.quantile(energy[outside_speech], 0.75))
                voice_band = (frequency > 150) & (frequency < 4500)
                voice_ratio = _voice_level_ratio(smoothed, gain, voice_band, quietest, protection, np)
                # 第二次降噪按人声与底噪的电平差混合，留住远讲里较弱的音节。
                residual_mix = 0.5 * np.clip((voice_ratio - 3.2) / 1.8, 0, 1)
                blend = _detail_mix(voice_ratio, np)
                if blend > 0:
                    detail_noise = np.maximum(power[quietest].mean(axis=0), 0.65 * voice_noise)
                    detail_gain = _speech_detail_gain(smoothed, detail_noise, np)
                    detail_area = _speech_envelope(centers, intervals, np, tail_seconds=0.16)
                    mask += (blend * detail_area)[:, None] * np.maximum(0, detail_gain - mask)
                    if board_noise and voice_ratio > 5.0:
                        confidence = min(1.0, voice_ratio - 5.0)
                        passband = _consonant_passband(
                            power, frequency, quiet_reference, treble, confidence * detail_area, np,
                        )
            output = reconstruct(mask, passband)
        if residual_mix > 0:
            output = _clean_residual_noise(output, residual_mix, np, model_timeout, reducer)
        output, gain = _enhance_voice(output, centers, protection, np)
        status = f"人声 ×{gain:g} · 弱字保留" if gain >= SPEECH_FALLBACK_GAIN else f"人声 ×{gain:.2f} · 峰值保护"

    pcm = np.rint(output).clip(-PLAYBACK_PEAK, PLAYBACK_PEAK).astype("<i2").tobytes()
    return DenoisedAudio(pcm, status, None if intervals is None else bool(intervals),
                         tuple((start, end) for start, end in intervals or ()))
