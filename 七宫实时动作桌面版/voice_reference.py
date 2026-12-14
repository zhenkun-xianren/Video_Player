"""Synthesize Japanese locally and apply the tone from the reference recording."""

from math import gcd
from pathlib import Path
import json
import re

import numpy as np
import onnxruntime as ort
from scipy.fft import rfft
from scipy.signal import resample_poly


SAMPLE_RATE = 22050
FFT_SIZE = 1024
HOP_SIZE = 256
WINDOW = np.hanning(FFT_SIZE + 1)[:-1].astype(np.float32)
MODEL_DIRECTORY = "qigong-reference-voice"


def mono_at_model_rate(samples, rate):
    audio = np.asarray(samples, dtype=np.float32)
    if audio.ndim == 2:
        audio = audio.mean(axis=1)
    if rate != SAMPLE_RATE:
        factor = gcd(rate, SAMPLE_RATE)
        audio = resample_poly(audio, SAMPLE_RATE // factor, rate // factor)
    return audio


def spectrogram(audio):
    # OpenVoice V2 uses a non-centered STFT with reflection padding.
    if audio.size < FFT_SIZE:
        audio = np.pad(audio, (0, FFT_SIZE - audio.size))
    padding = (FFT_SIZE - HOP_SIZE) // 2
    padded = np.pad(audio, (padding, padding), mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(padded, FFT_SIZE)[::HOP_SIZE]
    spectrum = rfft(frames * WINDOW, axis=1)
    return np.sqrt(spectrum.real ** 2 + spectrum.imag ** 2 + 1e-6)[None]


def session(path, threads=2):
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def speaker_embedding(encoder, samples, rate):
    spec = spectrogram(mono_at_model_rate(samples, rate))
    return encoder.run(None, {"spec": spec})[0].reshape(1, 256, 1)


class ReferenceTone:
    def __init__(self, path: Path, profile_name="profile.npz"):
        self.converter = session(path / "converter.onnx", threads=3)
        with np.load(path / profile_name, allow_pickle=False) as profile:
            self.source = profile["source"].astype(np.float32).reshape(1, 256, 1)
            self.target = profile["target"].astype(np.float32).reshape(1, 256, 1)

    def convert(self, samples, rate):
        source = mono_at_model_rate(samples, rate)
        spec = np.ascontiguousarray(spectrogram(source).transpose(0, 2, 1))
        noise = np.random.default_rng(0).standard_normal((1, 192, spec.shape[-1]), dtype=np.float32)
        result = self.converter.run(None, {
            "spec": spec, "noise": noise, "src_se": self.source, "tgt_se": self.target,
        })[0].reshape(-1)[:len(source)]
        # Apply only the peak limit needed to keep converted speech from clipping.
        peak = np.abs(result).max(initial=0)
        if not np.isfinite(peak) or peak < 1e-4:
            raise RuntimeError("参考音色未生成有效语音。")
        return result * min(1.0, .94 / peak), SAMPLE_RATE


class JapaneseSpeech:
    def __init__(self, directory: Path):
        from piper_tts import PiperVoice, SynthesisConfig
        from piper_tts.config import PiperConfig

        model = directory / "piper-ja" / "ja_JP-hi_fi_captain-medium.onnx"
        config = json.loads(model.with_suffix(".onnx.json").read_text(encoding="utf-8"))
        self.voice = PiperVoice(session=session(model), config=PiperConfig.from_dict(config))
        self.config = SynthesisConfig(speaker_id=0, length_scale=.81)

    def generate(self, text):
        pieces = []
        rate = self.voice.config.sample_rate
        pause = np.zeros(round(.085 * rate), dtype=np.float32)
        for chunk in self.voice.synthesize(text, syn_config=self.config):
            if chunk.audio_float_array.size:
                pieces.extend((chunk.audio_float_array, pause))
        if not pieces:
            raise RuntimeError("日语播报模型未返回音频。")
        return np.concatenate(pieces[:-1]), rate


class JapaneseVoice:
    def __init__(self, directory: Path):
        self.speech = JapaneseSpeech(directory)
        self.tone = ReferenceTone(directory, "profile_ja.npz")

    def generate_chunks(self, text):
        sentences = [part.strip() for part in re.findall(r"[^。！？!?\n]+[。！？!?]*", text) if part.strip()]
        if not sentences:
            raise RuntimeError("没有可播报的日语台词。")
        pause = np.zeros(round(.12 * SAMPLE_RATE), dtype=np.float32)
        for index, sentence in enumerate(sentences):
            samples, rate = self.speech.generate(sentence)
            split = first_pause(samples, rate) if index == 0 else None
            parts = (samples[:split], samples[split:]) if split else (samples,)
            for part_index, part in enumerate(parts):
                audio, out_rate = self.tone.convert(part, rate)
                if part_index == len(parts) - 1 and index < len(sentences) - 1:
                    audio = np.concatenate((audio, pause))
                yield audio, out_rate


def first_pause(samples, rate):
    """Find an early breath in long speech, leaving both parts playable."""
    if len(samples) < 3.0 * rate:
        return None
    window = max(1, round(.02 * rate))
    values = samples[:len(samples) // window * window].reshape(-1, window)
    rms = np.sqrt(np.mean(values ** 2, axis=1))
    threshold = max(.001, float(np.quantile(rms, .7)) * .14)
    last = min(int(2.4 * rate / window), len(rms) - int(.85 * rate / window))
    for center in range(int(1.1 * rate / window), last):
        if np.all(rms[center - 2:center + 3] < threshold):
            return center * window
    return None
