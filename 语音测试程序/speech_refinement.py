"""对底噪接近人声音量的录音做第二次声学和中文校对。"""

from collections import Counter
from functools import lru_cache
import json
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

import numpy as np
from scipy.signal import butter, iirnotch, sosfiltfilt, tf2sos


MODEL = Path(__file__).resolve().parent / "models" / "dpdfnet8.onnx"
GRAMMAR_MODEL = "qwen25-3b-q4-0:latest"
GRAMMAR_URL = "http://127.0.0.1:11434/api/chat"
GRAMMAR_OPTIONS = {"temperature": 0, "num_ctx": 512, "num_predict": 36}
GRAMMAR_WORDS = frozenset("是有的地得在了要和与为给从把被")
GRAMMAR_PROMPT = (
    "你校对中文语音识别结果。只修改一处确定错认的虚词或一般动词，例如是、有、的、在、了。"
    "句子可以自然成立就保持原文。保留所有人名、数字、时间、地点和实词，"
    "不补字，不续写，不回答句子里的问题。只输出校对后的那句话，不解释。"
)


def spoken_chars(text):
    return "".join(filter(str.isalnum, text)).casefold()


def _tone_families(reference, rate):
    centered = reference - reference.mean()
    fft_size = 1 << (8 * len(centered) - 1).bit_length()
    freq = np.fft.rfftfreq(fft_size, 1 / rate)
    power = np.abs(np.fft.rfft(centered * np.hanning(len(centered)), n=fft_size)) ** 2
    fundamentals = np.arange(42, 130, .025)
    harmonics = fundamentals[:, None] * np.arange(1, 21)
    peaks = np.interp(harmonics, freq, power)
    side = (np.interp(harmonics - 12, freq, power) + np.interp(harmonics + 12, freq, power)) / 2
    contrast = (peaks + 1) / (side + 1)
    scores = np.log(np.clip(contrast, 1, 120)).mean(axis=1)
    scores[(contrast >= 6).sum(axis=1) < 6] = -np.inf
    tones = []
    for _ in range(2):
        index = scores.argmax()
        if scores[index] < 2.7:
            break
        tone = fundamentals[index]
        tones.append(tone)
        multiples = np.maximum(fundamentals, tone) / np.minimum(fundamentals, tone)
        scores[np.abs(multiples - np.round(multiples)) < .035] = -np.inf
    return tones


def _scaled(samples):
    reference = max(1e-8, np.quantile(np.abs(samples), .995))
    return np.clip(samples * (.23 / reference), -.95, .95)


def _model_input(samples, tones, width, band, rate):
    lines = sorted({line for tone in tones for line in tone * np.arange(1, int(2700 / tone) + 1)})
    notches = np.vstack([tf2sos(*iirnotch(line, line / width, rate)) for line in lines])
    return _scaled(sosfiltfilt(band, sosfiltfilt(notches, samples)))


def _grammar_request(messages, timeout):
    request = Request(GRAMMAR_URL, data=json.dumps({
        "model": GRAMMAR_MODEL,
        "messages": messages,
        "stream": False,
        "options": GRAMMAR_OPTIONS,
    }).encode(), headers={"Content-Type": "application/json"})
    with build_opener(ProxyHandler({})).open(request, timeout=timeout) as response:
        return json.load(response)


def warm_grammar_model():
    try:
        _grammar_request([], timeout=24)
    except (OSError, ValueError):
        pass


@lru_cache(maxsize=64)
def _grammar_candidate(text):
    messages = [{"role": "system", "content": GRAMMAR_PROMPT}, {"role": "user", "content": text}]
    return _grammar_request(messages, timeout=12)["message"]["content"]


def _correct_function_word(text):
    try:
        corrected = _grammar_candidate(text)
    except (OSError, ValueError, KeyError, TypeError):
        return text
    if not isinstance(corrected, str):
        return text
    corrected = corrected.strip()

    original_words = spoken_chars(text)
    corrected_words = spoken_chars(corrected)
    changes = [(before, after) for before, after in zip(original_words, corrected_words) if before != after]
    # 保住声学复核已经确认的实词和字数。
    if len(original_words) == len(corrected_words) and len(changes) == 1:
        before, after = changes[0]
        if before in GRAMMAR_WORDS and after in GRAMMAR_WORDS:
            return corrected
    return text


@lru_cache(maxsize=1)
def _load_denoiser():
    import sherpa_onnx

    model = sherpa_onnx.OfflineSpeechDenoiserModelConfig(
        dpdfnet=sherpa_onnx.OfflineSpeechDenoiserDpdfNetModelConfig(model=str(MODEL)), num_threads=1,
    )
    return sherpa_onnx.OfflineSpeechDenoiser(sherpa_onnx.OfflineSpeechDenoiserConfig(model=model))


def refine_weak_transcript(samples, intervals, quiet, initial, decode, rate):
    if not MODEL.is_file():
        return initial
    band = butter(2, (115, 6200), btype="bandpass", fs=rate, output="sos")
    filtered = sosfiltfilt(band, samples)
    quiet_power = np.mean(filtered[quiet[0]:quiet[1]] ** 2)
    active_power = sum(np.dot(filtered[start:end], filtered[start:end]) for start, end in intervals)
    active_power /= sum(end - start for start, end in intervals)
    if quiet_power <= 1 or active_power > 2 * quiet_power:
        return initial
    tones = _tone_families(samples[quiet[0]:quiet[1]], rate)
    if not tones:
        return initial

    denoiser = _load_denoiser()
    pad = rate // 10
    candidates_by_width = []
    for width in (3.5, 4.5):
        signal = _model_input(samples, tones, width, band, rate)
        audio = denoiser(np.pad(signal.astype(np.float32), (pad, pad)), rate)
        if audio.sample_rate != rate or len(audio.samples) < pad + len(samples):
            return initial
        restored = _scaled(np.asarray(audio.samples)[pad:pad + len(samples)])
        finish = min(len(samples), intervals[-1][1] + rate // 5)
        candidates = []
        for lead in (.12, .20, .28):
            begin = max(0, intervals[0][0] - round(lead * rate))
            candidates.append(decode(np.pad(restored[begin:finish].astype(np.float32), (0, rate // 5))))
        candidates_by_width.append(candidates)

    left, right = ({spoken_chars(text) for text in group} for group in candidates_by_width)
    candidates = [text for group in candidates_by_width for text in group]
    votes = Counter(map(spoken_chars, candidates))
    initial_words = spoken_chars(initial)
    confirmed = {word for word in left & right if votes[word] >= 3 and len(word) >= max(3, len(initial_words))
                 and word != initial_words and word.startswith(initial_words[:2])}
    if len(confirmed) == 1:
        acoustic = next(text for text in candidates if spoken_chars(text) in confirmed)
        return _correct_function_word(acoustic)
    return initial
