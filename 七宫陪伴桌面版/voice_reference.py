"""Synthesize Japanese locally and apply the tone from the reference recording."""

from math import gcd
from pathlib import Path
import json
import re
import sys
import os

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


def timed_session(model):
    """Expose the duration tensor only in this process, never overwrite the voice."""
    tools = Path(os.environ.get("QG_LIP_TOOLS", "D:/tool/QigongLipSync"))
    if tools.is_dir() and str(tools) not in sys.path:
        sys.path.append(str(tools))
    try:
        import onnx
        from piper_tts.patch_voice_with_alignment import add_alignment_output
        graph = onnx.load(str(model))
        add_alignment_output(graph)
        return session(graph.SerializeToString()), True
    except Exception as exc:
        print(f"音素信息不可用，将跟随实际音量。{exc}", file=sys.stderr, flush=True)
        return session(model), False


def clip_phones(phones, start, stop, source_rate, count, rate):
    """Translate cumulative sample ends into this converted PCM packet."""
    if not phones:
        return []
    result = []
    for end, symbol in phones:
        if end <= start:
            continue
        local_end = min(count, round((min(stop, end) - start) * rate / source_rate))
        if local_end > (result[-1][0] if result else 0):
            result.append([local_end, symbol])
        if end >= stop:
            break
    if result and result[-1][0] < count:
        result.append([count, "_"])
    return result


class JapaneseSpeech:
    def __init__(self, directory: Path, aligned=False):
        from piper_tts import PiperVoice, SynthesisConfig
        from piper_tts.config import PiperConfig

        model = directory / "piper-ja" / "ja_JP-hi_fi_captain-medium.onnx"
        config = json.loads(model.with_suffix(".onnx.json").read_text(encoding="utf-8"))
        runtime, self.aligned = timed_session(model) if aligned else (session(model), False)
        self.voice = PiperVoice(session=runtime, config=PiperConfig.from_dict(config))
        self.config = SynthesisConfig(speaker_id=0, length_scale=.81)

    def generate(self, text):
        audio, rate, _ = self.generate_timed(text)
        return audio, rate

    def generate_timed(self, text):
        pieces, phones = [], []
        cursor = 0
        valid = self.aligned
        rate = self.voice.config.sample_rate
        pause = np.zeros(round(.085 * rate), dtype=np.float32)
        options = {"include_alignments": True} if self.aligned else {}
        for chunk in self.voice.synthesize(text, syn_config=self.config, **options):
            samples = chunk.audio_float_array
            if not samples.size:
                continue
            if pieces:
                pieces.append(pause)
                cursor += len(pause)
                phones.append([cursor, "_"])
            labels = getattr(chunk, "phoneme_alignments", None)
            if not labels or sum(int(p.num_samples) for p in labels) != len(samples):
                valid = False
                cursor += len(samples)
            else:
                for item in labels:
                    if item.num_samples > 0:
                        cursor += int(item.num_samples)
                        phones.append([cursor, item.phoneme])
            pieces.append(samples)
        if not pieces:
            raise RuntimeError("日语播报模型未返回音频。")
        return np.concatenate(pieces), rate, phones if valid else []


class JapaneseVoice:
    def __init__(self, directory: Path, aligned=False):
        self.speech = JapaneseSpeech(directory, aligned=aligned)
        self.tone = ReferenceTone(directory, "profile_ja.npz")

    def generate_chunks(self, text):
        for audio, rate, _ in self.generate_timed_chunks(text):
            yield audio, rate

    def generate_timed_chunks(self, text):
        sentences = [part.strip() for part in re.findall(r"[^。！？!?\n]+[。！？!?]*", text) if part.strip()]
        if not sentences:
            raise RuntimeError("没有可播报的日语台词。")
        pause = np.zeros(round(.12 * SAMPLE_RATE), dtype=np.float32)
        for index, sentence in enumerate(sentences):
            samples, rate, phones = self.speech.generate_timed(sentence)
            split = first_pause(samples, rate) if index == 0 else None
            parts = (samples[:split], samples[split:]) if split else (samples,)
            for part_index, part in enumerate(parts):
                audio, out_rate = self.tone.convert(part, rate)
                start = split if part_index else 0
                local = clip_phones(phones, start, start + len(part), rate, len(audio), out_rate)
                if part_index == len(parts) - 1 and index < len(sentences) - 1:
                    audio = np.concatenate((audio, pause))
                    if local:
                        local.append([len(audio), "_"])
                yield audio, out_rate, {"rate": out_rate, "size": len(audio), "phones": local}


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
