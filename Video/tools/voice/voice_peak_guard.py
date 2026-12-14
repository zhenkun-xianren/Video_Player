"""程序 3 的短峰保护。只处理整段降噪与提响后的电脑副本。"""
from dataclasses import replace

import numpy as np
from scipy.signal import butter, sosfiltfilt

VERSION = 17
RATE = 16000
LEVEL_SAMPLES = RATE // 100  # 每 10 ms 的有效值
SPEECH_BAND = butter(6, (300, 3400), fs=RATE, btype="bandpass", output="sos")


def _speech_evidence(raw):
    """使用和麦克风上位机相同的判据，得到持续语音变化的中心时刻。"""
    # load_board_processing 在本机模型可用时加载此模块，旧协议及预览无需依赖它。
    from audio_denoise import _suppress_board_noise

    samples, _ = _suppress_board_noise(raw - raw[:RATE].mean(), np)
    windows = np.lib.stride_tricks.sliding_window_view(samples, 1024)[::256]
    power = abs(np.fft.rfft(windows * np.sqrt(np.hanning(1025)[:-1]))) ** 2
    freq = np.fft.rfftfreq(1024, 1 / RATE)
    power = power[:, (freq > 350) & (freq < 3250)]
    relative = power / np.maximum(1, np.median(power, axis=0))
    evidence = np.minimum(relative, 24).mean(axis=1)
    count = np.convolve((evidence >= 1.9).astype(int), np.ones(16, dtype=int), mode="same")
    return (np.flatnonzero(count >= 7) * 256 + 512) / RATE


def _levels(samples):
    """去掉每个完整窗口的直流分量，计算 dBFS。"""
    length = len(samples) // LEVEL_SAMPLES * LEVEL_SAMPLES
    rms = samples[:length].reshape(-1, LEVEL_SAMPLES).std(axis=1)
    return 20 * np.log10(np.maximum(1e-9, rms) / 32768)


def protect(raw_pcm, enhanced, *, batches, batch_samples):
    """在确认已发送的批次附近查找短峰。原声及人声检测区间保持不变。"""
    if len(raw_pcm) != len(enhanced.pcm) or len(raw_pcm) % 2:
        raise ValueError("原声和降噪样本未对齐")
    if (batch_samples != 48 * 320 or batches < 0
            or batches * batch_samples > len(raw_pcm) // 2):
        raise ValueError("预览时间基准或批次数无效")
    if not batches or len(raw_pcm) // 2 < batch_samples + 24 * LEVEL_SAMPLES:
        return enhanced, []

    raw = np.frombuffer(raw_pcm, dtype="<i2").astype(float)
    clean = np.frombuffer(enhanced.pcm, dtype="<i2").astype(float)
    times = _speech_evidence(raw)
    band = sosfiltfilt(SPEECH_BAND, raw - raw.mean())
    raw_db, clean_db = _levels(band), _levels(clean)
    trace = []
    output = clean.copy()
    for batch in range(1, batches + 1):
        i = batch * batch_samples // LEVEL_SAMPLES
        if i + 24 > len(raw_db):
            break
        # 批次后 100 ms 内查找最高峰，跳过突起区域，用前后背景做参照。
        k = i + int(np.argmax(clean_db[i:i + 10]))
        when = (k + 0.5) * 0.01
        ref = np.r_[i - 16:i, i + 12:i + 24]
        prominence = float(clean_db[k] - np.median(clean_db[ref]))
        spike = float(raw_db[k] - np.median(raw_db[ref]))
        gap = float(np.min(np.abs(times - when))) if len(times) else None
        depth = 0.0
        if spike >= 2.0 and prominence >= 8.0 and (gap is None or gap >= 0.60):
            depth = min(12.0, prominence - 5.0)
            # 两个批次相距 960 ms，各自最多覆盖 100 ms，互不重叠。
            # 中间 50 ms 采用固定衰减，左右各用 25 ms 余弦过渡。
            center = k * LEVEL_SAMPLES + LEVEL_SAMPLES // 2
            start, end = center - RATE // 20, center + RATE // 20
            rel = np.abs(np.arange(start, end) / RATE - when)
            blend = 0.5 + 0.5 * np.cos(np.pi * np.clip((rel - 0.025) / 0.025, 0, 1))
            output[start:end] *= 10 ** (-depth * blend / 20)
        trace.append(dict(batch=batch, peak_time_s=round(when, 3),
                          distance_s=None if gap is None else round(gap, 3),
                          relative_raw_db=round(spike, 2), relative_clean_db=round(prominence, 2),
                          cut_db=round(depth, 2)))
    if not any(event["cut_db"] for event in trace):
        return enhanced, trace
    return replace(enhanced, pcm=np.rint(output).astype("<i2").tobytes()), trace

