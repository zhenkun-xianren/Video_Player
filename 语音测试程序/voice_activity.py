"""用本机语音环境检测人声、清理底噪和识别中文。"""

from functools import lru_cache
import json
from pathlib import Path
from queue import Empty, Queue
import subprocess
import sys
from threading import Thread
from time import monotonic


VOICE_DIRECTORY = Path("D:/desktop/Qwen 3B Q4/voice-local")
ENHANCEMENT_MODEL = Path(__file__).resolve().parent / "models" / "gtcrn_simple.onnx"
SAMPLE_RATE = 16000
REPLY_PREFIX = b"MIC-TRANSCRIPT "


def _run_voice_model(pcm, model, *options, timeout=8.0):
    python = VOICE_DIRECTORY / ".venv/Scripts/python.exe"
    if not python.is_file() or not model.is_file():
        return None
    try:
        result = subprocess.run(
            [str(python), "-B", str(Path(__file__).resolve()), str(model), *options],
            input=pcm, capture_output=True, check=True, timeout=timeout,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return result.stdout
    except (OSError, subprocess.SubprocessError):
        return None


def detect_speech(pcm, *, timeout=8.0):
    """在离线语音环境中检测人声，失败时返回 None。"""
    result = _run_voice_model(pcm, VOICE_DIRECTORY / "silero_vad.onnx", timeout=timeout)
    if result is not None:
        try:
            return json.loads(result)
        except ValueError:
            return None
    return None


def reduce_noise(pcm, *, timeout=8.0):
    """返回与输入对齐的 float32 音频样本。"""
    result = _run_voice_model(pcm, ENHANCEMENT_MODEL, "--enhance", timeout=timeout)
    return result if result is not None and len(result) == 2 * len(pcm) else None


def transcribe_speech(pcm, *, original_pcm=b"", speech_intervals=(), timeout=30.0):
    """将整段降噪后的 16 kHz PCM 送给本机中文识别模型。"""
    options = ["--transcribe"]
    if original_pcm and speech_intervals:
        if len(original_pcm) != len(pcm):
            raise ValueError("原声与降噪录音的样本数不一致。")
        options.append(json.dumps(speech_intervals))
        pcm += original_pcm
    result = _run_voice_model(pcm, VOICE_DIRECTORY / "transcription.py", *options, timeout=timeout)
    if result is None:
        raise RuntimeError("本机中文识别未能完成，请检查 SenseVoice 模型环境。")
    return result.decode("utf-8").strip()


class TranscriptionSession:
    """在上位机的转写线程中复用隔离的本机模型进程。"""

    def __init__(self):
        self.process = None
        self.replies = None

    @staticmethod
    def _read_replies(stream, replies):
        try:
            with stream:
                for line in stream:
                    if line.startswith(REPLY_PREFIX):
                        replies.put(json.loads(line[len(REPLY_PREFIX):]))
        except (OSError, ValueError):
            pass
        finally:
            replies.put(None)

    def _receive(self, timeout):
        try:
            reply = self.replies.get(timeout=max(0, timeout))
        except Empty as exc:
            raise RuntimeError("本机中文识别超时。") from exc
        if not isinstance(reply, dict):
            raise RuntimeError("本机识别进程已退出。")
        return reply

    def _start(self, timeout):
        if self.process is not None and self.process.poll() is None:
            return
        self.close()
        python = VOICE_DIRECTORY / ".venv/Scripts/python.exe"
        module = VOICE_DIRECTORY / "transcription.py"
        if not python.is_file() or not module.is_file():
            raise RuntimeError("本机语音环境或识别模型不可用。")
        self.process = subprocess.Popen(
            [str(python), "-B", str(Path(__file__).resolve()), str(module), "--serve-transcription"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        self.replies = Queue()
        Thread(target=self._read_replies, args=(self.process.stdout, self.replies), daemon=True).start()
        if not self._receive(timeout).get("ready"):
            raise RuntimeError("本机识别进程初始化失败。")

    def prepare(self):
        try:
            self._start(12)
        except (OSError, RuntimeError):
            self.close()

    def transcribe(self, pcm, *, original_pcm=b"", speech_intervals=(), timeout=30.0):
        if original_pcm and speech_intervals and len(original_pcm) != len(pcm):
            raise ValueError("原声与降噪录音的样本数不一致。")
        original = original_pcm if speech_intervals else b""
        deadline = monotonic() + timeout
        try:
            self._start(min(12, timeout))
            header = json.dumps([len(pcm), len(original), speech_intervals]).encode("ascii")
            self.process.stdin.write(header + b"\n" + pcm + original)
            self.process.stdin.flush()
            text = self._receive(deadline - monotonic()).get("text")
            if not isinstance(text, str):
                raise RuntimeError("本机识别进程返回了无效结果。")
            return text
        except (OSError, RuntimeError) as exc:
            self.close()
            remaining = deadline - monotonic()
            if remaining <= 0:
                raise RuntimeError("本机中文识别超时。") from exc
            return transcribe_speech(pcm, original_pcm=original, speech_intervals=speech_intervals,
                                     timeout=remaining)

    def close(self):
        process, self.process = self.process, None
        self.replies = None
        if process is None:
            return
        try:
            process.stdin.close()
        except OSError:
            pass
        try:
            process.wait(timeout=.4)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def speech_segments(pcm, model):
    import numpy as np
    import sherpa_onnx

    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    config = sherpa_onnx.VadModelConfig()
    config.sample_rate = SAMPLE_RATE
    config.num_threads = 1
    config.silero_vad.model = model
    config.silero_vad.threshold = 0.38
    config.silero_vad.min_speech_duration = 0.08
    config.silero_vad.min_silence_duration = 0.13
    detector = sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=30)
    size = config.silero_vad.window_size
    padded = np.pad(samples, (0, -len(samples) % size))
    for start in range(0, len(padded), size):
        detector.accept_waveform(padded[start:start + size])
    detector.flush()

    intervals = []
    while not detector.empty():
        segment = detector.front
        start = max(0, segment.start)
        end = min(len(samples), start + len(segment.samples))
        if start < end:
            intervals.append((start, end))
        detector.pop()
    return intervals


def enhanced_samples(pcm, model):
    import numpy as np
    import sherpa_onnx

    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    config = sherpa_onnx.OfflineSpeechDenoiserConfig(
        model=sherpa_onnx.OfflineSpeechDenoiserModelConfig(
            gtcrn=sherpa_onnx.OfflineSpeechDenoiserGtcrnModelConfig(model=model),
            num_threads=1,
        ),
    )
    denoiser = sherpa_onnx.OfflineSpeechDenoiser(config)
    padding = int(0.08 * SAMPLE_RATE)
    denoised = denoiser(np.pad(samples, (padding, padding)), SAMPLE_RATE)
    if denoised.sample_rate != SAMPLE_RATE or len(denoised.samples) < padding + len(samples):
        raise ValueError("语音降噪输出的采样率或长度无效。")
    return np.asarray(denoised.samples[padding:padding + len(samples)], dtype="<f4").tobytes()


@lru_cache(maxsize=1)
def _load_transcriber(module_path):
    from importlib.util import module_from_spec, spec_from_file_location

    spec = spec_from_file_location("local_voice_transcription", module_path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.FinalTranscriber()


@lru_cache(maxsize=1)
def prepare_denoised_review():
    """加载弱音复核。程序 3 启动时用它准备共享模块。"""
    from speech_review import review_transcript

    return review_transcript


def decode_denoised_pcm(pcm, decode, *, original_pcm=b"", intervals=(), rate=SAMPLE_RATE):
    """用同一套整段降噪和弱音复核流程生成电脑端的最终文字。"""
    import numpy as np

    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    if not samples.any():
        return ""
    text = decode(np.pad(samples, (0, rate // 5)))
    if original_pcm and intervals:
        try:
            review_transcript = prepare_denoised_review()
            return review_transcript(original_pcm, intervals, text, decode, rate)
        except (ImportError, OSError, RuntimeError, ValueError) as exc:
            print(f"弱音节复核失败 {exc}", file=sys.stderr)
    return text


def _decode_transcription(pcm, module_path, original_pcm=b"", intervals=()):
    return decode_denoised_pcm(
        pcm, lambda samples: _load_transcriber(module_path).decode(samples),
        original_pcm=original_pcm, intervals=intervals,
    )


def _send_reply(reply):
    sys.stdout.buffer.write(REPLY_PREFIX + json.dumps(reply).encode("ascii") + b"\n")
    sys.stdout.buffer.flush()


def _serve_transcription(module_path):
    from speech_refinement import warm_grammar_model
    from swd_link import MAX_SAMPLES

    Thread(target=warm_grammar_model, daemon=True).start()
    _load_transcriber(module_path)
    _send_reply({"ready": True})
    stream = sys.stdin.buffer
    for header in stream:
        length, original_length, intervals = json.loads(header)
        if not 0 <= length <= 2 * MAX_SAMPLES or length % 2 or original_length not in (0, length):
            raise ValueError("转写请求的 PCM 长度无效。")
        audio = stream.read(length + original_length)
        if len(audio) != length + original_length:
            return
        text = _decode_transcription(audio[:length], module_path, audio[length:], intervals)
        _send_reply({"text": text})


def _main():
    if sys.argv[2:] == ["--serve-transcription"]:
        _serve_transcription(sys.argv[1])
        return
    pcm = sys.stdin.buffer.read()
    if sys.argv[2:] == ["--enhance"]:
        sys.stdout.buffer.write(enhanced_samples(pcm, sys.argv[1]))
    elif sys.argv[2:3] == ["--transcribe"]:
        intervals = json.loads(sys.argv[3]) if len(sys.argv) == 4 else ()
        original = b""
        if intervals:
            midpoint = len(pcm) // 2
            pcm, original = pcm[:midpoint], pcm[midpoint:]
        sys.stdout.buffer.write(_decode_transcription(pcm, sys.argv[1], original, intervals).encode("utf-8"))
    else:
        print(json.dumps(speech_segments(pcm, sys.argv[1])))


if __name__ == "__main__":
    _main()
