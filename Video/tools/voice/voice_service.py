"""局域网流式识别服务。模型与麦克风输入均在本机运行。"""
import argparse
import atexit
import json
import os
from pathlib import Path
from queue import Empty, Full, Queue
import select
import socket
import socketserver
import struct
import sys
import threading
import tempfile
import time
import wave
import zlib

import numpy as np
from scipy.signal import butter, sosfilt, sosfilt_zi
import sherpa_onnx
import sounddevice as sd

import voice_peak_guard
import voice_fast_final as fast


HEADER = struct.Struct("<4sIIBBHI")
MAGIC = b"VST1"
MAX_PAYLOAD = 1024 - HEADER.size
PORT = 8767
MAX_SECONDS = 20
MIN_SECONDS = 0.25
BOARD_RATE = 16000
MAX_BOARD_PCM_BYTES = (MAX_SECONDS + 1) * BOARD_RATE * 2
BOARD_MODEL_TIMEOUT = 4.0
BOARD_DEEP_REVIEW_SECONDS = 27.0  # 在 40 秒桥接期限内给基础识别和发送留出时间。
DEFAULT_DENOISE_DIR = Path("D:/desktop/视频播放器/语音测试程序")
BOARD_DENOISED_WAV_DIR = Path("D:/desktop/视频播放器/语音存储文件")
IDLE, BEGIN, PCM, END, CANCEL, MIC_BEGIN, PROBE = range(7)
PROFILES = {0: "legacy", 1: "A", 2: "B", 3: "C", 4: "D11", 5: "D8", 6: "D5", 7: "H13", 8: "H16"}
HYBRID, PREVIEW_OPUS = 7, 8
ADPCM_HYBRID, PREVIEW_ADPCM = 8, 9
HYBRID_CODES = (HYBRID, ADPCM_HYBRID)
ADPCM_BYTES, ADPCM_BATCH, ADPCM_PACKET = 164, 48, 6
SELF_TEST = 0xD16B1600
DRAFT_STATS = struct.Struct("<IIII")
DRAFT_BYTES, DRAFT_SAMPLES = 40, 320
SUMMARY = struct.Struct("<III")
BURST_FRAMES = 10
PCM_FRAME_BYTES = 960
PROBE_PAYLOAD = bytes(PCM_FRAME_BYTES)
PARTIAL, FINAL, SILENCE, ERROR, READY = range(16, 21)
LINK, INPUT, SERVICE, INCOMPLETE, TIMEOUT = range(1, 6)
RECORDING_SAVED = 1


def frame(session, sequence, kind, payload=b"", code=0):
    head = HEADER.pack(MAGIC, session, sequence, kind, code, len(payload), 0)
    crc = zlib.crc32(payload, zlib.crc32(head[:-4]))
    return head[:-4] + struct.pack("<I", crc) + payload


class Frames:
    def __init__(self):
        self.pending = bytearray()

    def read(self, data):
        self.pending.extend(data)
        while len(self.pending) >= HEADER.size:
            magic, session, sequence, kind, code, size, crc = HEADER.unpack_from(self.pending)
            if magic != MAGIC or size > MAX_PAYLOAD or not session:
                raise ValueError("协议头无效")
            end = HEADER.size + size
            if len(self.pending) < end:
                break
            payload = bytes(self.pending[HEADER.size:end])
            if zlib.crc32(payload, zlib.crc32(self.pending[:HEADER.size - 4])) != crc:
                raise ValueError("数据校验失败")
            del self.pending[:end]
            yield session, sequence, kind, code, payload


def text_payload(text):
    encoded = text.encode("utf-8")
    if len(encoded) <= MAX_PAYLOAD:
        return encoded
    return encoded[:MAX_PAYLOAD - 3].decode("utf-8", errors="ignore").encode() + "…".encode()


def spoken_chars(text):
    return "".join(filter(str.isalnum, text))


def load_board_processing(directory):
    """复用麦克风上位机的降噪和转写。"""
    if not (directory / "audio_denoise.py").is_file():
        print(f"板载降噪模块未找到，使用原有复核 {directory}", flush=True)
        return None, None, None, None
    sys.path.insert(0, str(directory.resolve()))
    try:
        from audio_denoise import denoise_pcm
        from speech_refinement import warm_grammar_model
        from voice_activity import TranscriptionSession, decode_denoised_pcm
        import voice_activity
    except (ImportError, OSError) as exc:
        print(f"板载降噪加载失败，使用原有复核 {exc}", flush=True)
        return None, None, None, None
    finally:
        sys.path.pop(0)
    # 服务已经在音频环境中运行，复用相同模型，避免每次起一个 Python 进程。
    def detect(pcm, *, timeout):
        try:
            path = voice_activity.VOICE_DIRECTORY / "silero_vad.onnx"
            return voice_activity.speech_segments(pcm, str(path))
        except (OSError, RuntimeError, ValueError):
            return voice_activity.detect_speech(pcm, timeout=timeout)

    def reduce(pcm, *, timeout):
        try:
            return voice_activity.enhanced_samples(pcm, str(voice_activity.ENHANCEMENT_MODEL))
        except (OSError, RuntimeError, ValueError):
            return voice_activity.reduce_noise(pcm, timeout=timeout)

    def process(pcm, *, model_timeout):
        return denoise_pcm(pcm, model_timeout=model_timeout, detector=detect, reducer=reduce)

    print(f"程序 3 已启用 V17 短峰保护、草稿保护与快速复核，上限 {fast.MAX_WAIT:.1f} 秒", flush=True)
    return process, decode_denoised_pcm, warm_grammar_model, TranscriptionSession()


def save_board_recording(directory, session, pcm, *, label="板载原声"):
    directory.mkdir(parents=True, exist_ok=True)
    prefix = f"{label}_{time.strftime('%Y%m%d_%H%M%S')}_{session:08x}_"
    with tempfile.NamedTemporaryFile(dir=directory, prefix=prefix, suffix=".tmp", delete=False) as file:
        temporary = Path(file.name)
        try:
            with wave.open(file, "wb") as audio:
                audio.setparams((1, 2, BOARD_RATE, 0, "NONE", "not compressed"))
                audio.writeframes(pcm)
            file.flush()
            os.fsync(file.fileno())
        except BaseException:
            file.close()
            temporary.unlink(missing_ok=True)
            raise
    result = temporary.with_suffix(".wav")
    try:
        temporary.replace(result)
    except OSError:
        temporary.unlink(missing_ok=True)
        raise
    return result


class Conditioner:
    def __init__(self, rate, board=False):
        low = 125 if board else 80
        self.sos = butter(2, (low, min(7300, rate * 0.45)), "bandpass", fs=rate, output="sos")
        self.state = None
        self.noise_filter = BoardNoiseFilter() if board else None
        self.gain = 1.0

    def process(self, samples):
        if self.state is None:
            self.state = sosfilt_zi(self.sos) * samples[0]
        filtered, self.state = sosfilt(self.sos, samples, zi=self.state)
        if self.noise_filter is not None:
            filtered = self.noise_filter.process(filtered)
        return self.level(filtered)

    def level(self, samples):
        if not len(samples):
            return np.empty(0, dtype=np.float32)
        rms = float(np.sqrt(np.mean(samples * samples)))
        if rms >= 0.004 or self.noise_filter is not None:
            limit = 4.0
            if self.noise_filter is not None:
                limit = 6.0 if self.noise_filter.speech_hold else 1.0
            gain = float(np.clip(0.055 / max(rms, 0.001), 0.6, limit))
            self.gain += (0.45 if gain < self.gain else 0.12) * (gain - self.gain)
        return np.clip(samples * self.gain, -0.98, 0.98).astype(np.float32)

    def finish(self):
        if self.noise_filter is None:
            return np.empty(0, dtype=np.float32)
        return self.level(self.noise_filter.finish())


class BoardNoiseFilter:
    """用 32 ms 重叠窗跟踪板端噪声。输出保留录音的长度和顺序。"""

    HOP = 256
    WINDOW = np.sqrt(np.hanning(2 * HOP + 1)[:-1])
    SPEECH_BAND = slice(10, 77)  # 312.5 to 2375 Hz at 16 kHz.

    def __init__(self):
        self.pending = np.zeros(self.HOP)
        self.overlap = np.zeros(self.HOP)
        self.noise = None
        self.buffered = 0
        self.speech_hold = 0

    def process(self, samples):
        self.pending = np.concatenate((self.pending, samples))
        self.buffered += len(samples)
        hop = self.HOP
        blocks = []
        consumed = 0
        for start in range(0, len(self.pending) - 2 * hop + 1, hop):
            bins = np.fft.rfft(self.pending[start:start + 2 * hop] * self.WINDOW)
            power = np.abs(bins) ** 2
            first = self.noise is None
            if first:
                self.noise = 1.5 * power
            else:
                # 较大的频谱变化可能是讲话，降低它对噪声估计的影响。
                step = np.where(power < 1.8 * self.noise, 0.09, 0.003)
                self.noise += step * (power - self.noise)
            band = self.SPEECH_BAND
            voice = power[band].sum() > 8.0 * self.noise[band].sum()
            self.speech_hold = 4 if voice else max(0, self.speech_hold - 1)
            mask = np.sqrt(np.maximum(0.16 ** 2, 1.0 - 1.35 * self.noise / (power + 1e-9)))
            cleaned = np.fft.irfft(bins * mask) * self.WINDOW
            if not first:
                blocks.append(cleaned[:hop] + self.overlap)
            self.overlap = cleaned[hop:]
            consumed = start + hop
        self.pending = self.pending[consumed:]
        self.buffered -= len(blocks) * hop
        return np.concatenate(blocks) if blocks else np.empty(0)

    def finish(self):
        remaining = self.buffered
        result = self.process(np.zeros(2 * self.HOP))[:remaining]
        self.buffered = 0
        return result


class Models:
    def __init__(self, root, board_denoiser=None, board_transcriber=None, board_warmup=None, board_review=None):
        from importlib.util import spec_from_file_location, module_from_spec

        path = root / "transcription.py"
        spec = spec_from_file_location("player_voice_transcription", path)
        module = module_from_spec(spec)
        spec.loader.exec_module(module)
        self.voice_root = root
        self.final = module.FinalTranscriber()
        self.fast_review = fast.FastReview(module.FinalTranscriber())
        self.board_denoiser = board_denoiser
        self.board_transcriber = board_transcriber
        self.board_warmup = board_warmup
        self.board_review = board_review
        self.next_board_warmup = time.monotonic() + 180
        # 程序 3 的 ADPCM 路径只用常驻的快速模型，旧协议按需启动深度复核。
        model = root / "sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01"
        self.online = sherpa_onnx.OnlineRecognizer.from_zipformer2_ctc(
            tokens=str(model / "tokens.txt"), model=str(model / "model.int8.onnx"),
            num_threads=1, enable_endpoint_detection=False,
        )

    def prepare_board(self):
        """在录音期间后台加载中文校对，控制重复加载频率。"""
        now = time.monotonic()
        if self.board_warmup is not None and now >= self.next_board_warmup:
            self.next_board_warmup = now + 180
            threading.Thread(target=self.board_warmup, daemon=True).start()


class Utterance:
    def __init__(self, models, rate, board=False):
        self.models = models
        self.rate = rate
        self.conditioner = Conditioner(rate, board)
        self.stream = models.online.create_stream()
        self.chunks = []
        self.samples = 0
        self.previous = ""
        self.quick_review_at = rate * 11 // 10 if board else None

    def _decode(self):
        online = self.models.online
        while online.is_ready(self.stream):
            online.decode_stream(self.stream)
        return online.get_result(self.stream)

    def _feed(self, samples):
        if len(samples):
            self.chunks.append(samples)
            self.stream.accept_waveform(self.rate, samples)

    def _draft(self, text):
        words = spoken_chars(text)
        previous = spoken_chars(self.previous)
        if words and len(previous) > len(words) and previous.startswith(words):
            words = previous
            text = self.previous
        if (self.quick_review_at is not None and self.quick_review_at <= self.samples <= 4 * self.rate
                and len(words) >= 2):
            # 短句先用复核模型补全可能仍在等待下一块的末尾。
            self.quick_review_at = self.samples + self.rate * 3 // 10
            audio = np.pad(np.concatenate(self.chunks), (0, self.rate // 10))
            candidate = self.models.final.decode(audio).rstrip("。！？")
            candidate_words = spoken_chars(candidate)
            if candidate_words.startswith(words) and len(candidate_words) >= len(words) + 2:
                return candidate
        return text

    def accept(self, samples):
        samples = samples[:max(0, self.rate * MAX_SECONDS - self.samples)]
        if not len(samples):
            return ""
        self.samples += len(samples)
        self._feed(self.conditioner.process(samples))
        text = self._draft(self._decode())
        if text != self.previous:
            self.previous = text
            return text
        return ""

    def finish(self):
        if self.samples < self.rate * MIN_SECONDS:
            return ""
        self._feed(self.conditioner.finish())
        # 补齐 Zipformer 最后一块右侧上下文，零样本只用于流式解码。
        self.stream.accept_waveform(self.rate, np.zeros(self.rate * 7 // 10, dtype=np.float32))
        self.stream.input_finished()
        online = self._decode()
        audio = np.pad(np.concatenate(self.chunks), (0, self.rate // 5))
        final = self.models.final.transcribe(audio, self.rate)
        words = spoken_chars(final)
        if not words:
            return online if spoken_chars(online) else ""
        online_words = spoken_chars(online)
        if online_words.startswith(words) and len(online_words) > len(words):
            return online
        if (words != online_words and 3 <= len(words) <= len(online_words)
                and online_words == spoken_chars(self.previous)):
            return self.previous
        return final

    def denoise_board(self, raw_pcm):
        """生成供保存和最终复核共用的降噪 PCM。"""
        denoiser = self.models.board_denoiser
        if denoiser is None or not raw_pcm:
            return None
        pcm = bytes(raw_pcm[:self.rate * MAX_SECONDS * 2])
        try:
            enhanced = denoiser(pcm, model_timeout=BOARD_MODEL_TIMEOUT)
            if len(enhanced.pcm) != len(pcm):
                raise ValueError("降噪输出的 PCM 长度无效")
            return enhanced
        except (OSError, RuntimeError, TypeError, ValueError) as exc:
            print(f"板载降噪失败，使用原有复核 {exc}", flush=True)
            return None

    def finish_board(self, enhanced, raw_pcm=b"", review_deadline=None):
        """在桥接时限内复核弱音，超时后用整段降噪音频做基础识别。"""
        if self.samples < self.rate * MIN_SECONDS:
            return ""
        transcribe = self.models.board_transcriber
        if enhanced is not None and transcribe is not None:
            worker = self.models.board_review
            remaining = review_deadline - time.monotonic() if review_deadline is not None else 0
            if worker is not None and remaining > 0:
                try:
                    text = worker.transcribe(enhanced.pcm, original_pcm=bytes(raw_pcm[:len(enhanced.pcm)]),
                                             speech_intervals=enhanced.speech_intervals, timeout=remaining)
                    if spoken_chars(text):
                        return text
                except (OSError, RuntimeError, TypeError, ValueError) as exc:
                    print(f"深度复核结束，使用降噪后的基础识别 {exc}", flush=True)
            try:
                text = transcribe(enhanced.pcm, self.models.final.decode, rate=self.rate)
                if spoken_chars(text):
                    return text
            except (OSError, RuntimeError, TypeError, ValueError) as exc:
                print(f"板载降噪复核失败，使用原有复核 {exc}", flush=True)
        return self.finish()


class Microphone:
    def __init__(self):
        self.frames = Queue(maxsize=100)
        self.failed = False
        self.stream = None
        wasapi = next((api["default_input_device"] for api in sd.query_hostapis()
                       if api["name"] == "Windows WASAPI" and api["default_input_device"] >= 0), None)
        for device in (wasapi, None) if wasapi is not None else (None,):
            try:
                self.rate = int(sd.query_devices(device, "input")["default_samplerate"])
                self.stream = sd.InputStream(device=device, samplerate=self.rate, channels=1,
                                             dtype="float32", blocksize=self.rate // 50,
                                             callback=self._receive)
                self.stream.start()
                break
            except (ValueError, sd.PortAudioError):
                self.close()
                if device is None:
                    raise

    def _receive(self, samples, _count, _timing, status):
        try:
            self.frames.put_nowait(samples[:, 0].copy())
            self.failed |= bool(status.input_overflow)
        except Full:
            self.failed = True

    def close(self):
        if self.stream is not None:
            self.stream.close()
            self.stream = None

    def take(self):
        if self.failed:
            raise OSError("麦克风音频帧溢出")
        while True:
            try:
                yield self.frames.get_nowait()
            except Empty:
                break


class WavInput:
    """只为本地预览回放测试音频，按原采样时钟分帧。"""
    def __init__(self, path):
        with wave.open(str(path), "rb") as wav:
            if wav.getnchannels() != 1 or wav.getsampwidth() != 2:
                raise ValueError("预览测试音频需要单声道 PCM16 WAV")
            self.rate = wav.getframerate()
            self.samples = np.frombuffer(wav.readframes(self.rate * MAX_SECONDS), dtype="<i2")
        self.started = time.monotonic()
        self.position = 0
        self.end = None

    def close(self):
        self.end = time.monotonic()

    def take(self):
        due = min(len(self.samples), int(((self.end or time.monotonic()) - self.started) * self.rate))
        stride = self.rate // 50
        remaining = due - self.position
        while remaining >= stride or (self.end is not None and remaining > 0):
            end = self.position + min(stride, remaining)
            yield self.samples[self.position:end].astype(np.float32) / 32768
            self.position = end
            remaining = due - self.position


class VoiceHandler(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.settimeout(1)
        self.request.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self.session = 0
        self.sequence = 0
        self.source = None
        self.utterance = None
        self.raw_pcm = None
        self.locked = False
        self.expect = 0
        self.profile = 0
        self.peak_report = None
        self.draft_session = self.draft_frames = self.draft_partials = 0
        self.draft_decoder = self.draft_utterance = None
        self.draft_kind = self.draft_due = 0
        self.draft_next_check = 100
        self.draft_text = ""
        self.draft_history = []
        self.preview_snapshot = None
        self.displayed = ""
        self.upload_updates = []
        self.review_info = None
        self.sent_frames = self.pause_bursts = self.deadline_bursts = self.preview_fault = 0
        self.probe_session = self.probe_frames = self.live_frames = self.partials = 0
        self.probe_first = self.probe_last = None
        self.opened = self.first_pcm = self.last_pcm = None
        self.raw_path = self.denoised_path = None
        self.last_rx = time.monotonic()
        try:
            self.run()
        except (ConnectionError, TimeoutError):
            pass
        except (ValueError, OSError, sd.PortAudioError) as exc:
            print(f"{self.client_address[0]} 音频会话中止 {exc}", flush=True)
            if self.session:
                self.emit(ERROR, code=INPUT if isinstance(exc, sd.PortAudioError) else INCOMPLETE)
        finally:
            if self.draft_decoder is not None:
                self.draft_decoder.close()
            if self.source is not None:
                self.source.close()
            if self.locked:
                self.server.model_lock.release()

    def emit(self, kind, text="", code=0):
        self.request.sendall(frame(self.session, self.sequence, kind, text_payload(text), code))
        self.sequence += 1

    def audio(self, samples):
        text = self.utterance.accept(samples)
        if self.profile == ADPCM_HYBRID:
            # 上传从第一个样本重放。已有实时草稿时，不让从头识别的短句覆盖屏幕。
            if self.preview_snapshot and self.preview_snapshot.history:
                return
            if not text or len(spoken_chars(text)) < fast.MIN_DRAFT:
                return
            if self.displayed and not spoken_chars(text).startswith(spoken_chars(self.displayed)):
                return
            self.displayed = text
            self.upload_updates.append(text)
        if text:
            self.partials += 1
            self.emit(PARTIAL, text)

    def run(self):
        parser = Frames()
        while time.monotonic() - self.last_rx < (MAX_SECONDS + 3 if self.source else 5):
            readable, _, _ = select.select([self.request], [], [], 0.02)
            if readable:
                data = self.request.recv(4096)
                if not data:
                    return
                self.last_rx = time.monotonic()
                for session, sequence, kind, code, payload in parser.read(data):
                    if not self.session:
                        if kind == BEGIN and code == 9 and not self.draft_session:
                            import voice_chat5
                            self.session = session
                            voice_chat5.serve(self, session, sequence, payload, parser, frame, save_board_recording)
                            return
                        if kind in (PREVIEW_OPUS, PREVIEW_ADPCM):
                            self.preview(session, sequence, code, payload, kind)
                            continue
                        if self.draft_session:
                            raise ValueError("草稿不可混入正式连接")
                        if kind == PROBE:
                            self.probe(session, sequence, code, payload)
                            continue
                        if not self.open(session, sequence, kind, code, payload):
                            return
                    elif session != self.session or sequence != self.expect or code:
                        raise ValueError("音频帧序号不连续")
                    else:
                        self.expect += 1
                        if kind == CANCEL and not payload:
                            return
                        if session == SELF_TEST:
                            raise ValueError("自检只允许取消")
                        if kind == END:
                            self.check_summary(payload)
                            self.complete_utterance()
                            return
                        if kind != PCM or self.source is not None or not payload or len(payload) % 2:
                            raise ValueError("PCM 数据帧格式无效")
                        if self.raw_pcm is not None:
                            if len(self.raw_pcm) + len(payload) > MAX_BOARD_PCM_BYTES:
                                raise ValueError("PCM 超过板载录音容量")
                            if self.profile and (len(payload) > PCM_FRAME_BYTES or
                                                 len(self.raw_pcm) % PCM_FRAME_BYTES):
                                raise ValueError("板载音频仅允许尾帧不足 480 样本")
                            self.last_pcm = time.monotonic()
                            if self.first_pcm is None:
                                self.first_pcm = self.last_pcm
                            self.raw_pcm.extend(payload)
                        self.audio(np.frombuffer(payload, dtype="<i2").astype(np.float32) / 32768)
            if self.source is not None:
                for samples in self.source.take():
                    self.audio(samples)
            if self.utterance and self.utterance.samples >= self.utterance.rate * MAX_SECONDS and self.raw_pcm is None:
                self.complete_utterance()
                return
        if self.session:
            self.emit(ERROR, code=TIMEOUT)

    def preview(self, session, sequence, code, payload, kind=PREVIEW_OPUS):
        """只为当前压缩批次短暂占用在线模型，原声在独立连接中接收和复核。"""
        adpcm = kind == PREVIEW_ADPCM
        width, limit, batch = ((ADPCM_BYTES, ADPCM_PACKET, ADPCM_BATCH) if adpcm else
                               (DRAFT_BYTES, 24, 72))
        n = len(payload) // width
        if (self.probe_frames or self.draft_session not in (0, session) or sequence != self.draft_frames
                or self.draft_kind not in (0, kind) or (adpcm and (code != 2 or n != limit))
                or code not in (1, 2) or not 1 <= n <= limit or len(payload) != n * width
                or sequence + n > MAX_SECONDS * BOARD_RATE // DRAFT_SAMPLES):
            raise ValueError("草稿批次格式或序号错误")
        if self.draft_decoder is None:
            if adpcm:
                from voice_adpcm_decoder import Decoder
                self.draft_next_check = ADPCM_BATCH * 2
            else:
                from voice_opus_decoder import Decoder
            self.draft_kind = kind
            self.draft_decoder = Decoder()
            self.draft_session = session
        samples = self.draft_decoder.decode(payload)
        if session == SELF_TEST:
            if not adpcm or sequence + n > batch:
                raise ValueError("自检格式无效")
            self.draft_frames += n
            with self.server.draft_lock:
                self.server.probes[self.client_address[0]] = (self.draft_frames, time.monotonic())
            return
        if not self.server.model_lock.acquire(blocking=False):
            raise ValueError("正式识别占用中，本次草稿终止")
        try:
            if self.draft_utterance is None:
                self.draft_utterance = Utterance(self.server.models, BOARD_RATE, board=True)
                self.draft_utterance.quick_review_at = None
            text = self.draft_utterance.accept(samples)
            self.draft_frames += n
            self.draft_due = (self.draft_due + n) % batch if code == 2 else 0
            # 弱声可能在流式模型里只出一个字。批次末尾最多每秒复查一次前八秒，
            # 不启动正式复核进程，原声连接到来后无需等待整段草稿处理。
            boundary = (code == 2 and not self.draft_due) or n < limit
            if (boundary and self.draft_next_check <= self.draft_frames <= 400
                    and self.draft_utterance.chunks):
                self.draft_next_check = self.draft_frames + (ADPCM_BATCH if adpcm else 50)
                audio = np.pad(np.concatenate(self.draft_utterance.chunks), (0, BOARD_RATE * 3 // 20))
                candidate = self.server.models.final.decode(audio).rstrip("。！？、，")
                if len(spoken_chars(candidate)) >= max(2, len(spoken_chars(text))):
                    text = candidate
        finally:
            self.server.model_lock.release()
        if (text and text != self.draft_text
                and len(spoken_chars(text)) >= max(2, len(spoken_chars(self.draft_text)))
                and (not adpcm or fast.preserves_prefix(self.draft_history, text))):
            self.draft_text = text
            self.request.sendall(frame(session, self.sequence, PARTIAL, text_payload(text)))
            self.sequence += 1
            self.draft_partials += 1
            self.draft_history.append(text)
        with self.server.draft_lock:
            key = (self.client_address[0], session)
            if key not in self.server.drafts and len(self.server.drafts) >= 32:
                self.server.drafts.pop(next(iter(self.server.drafts)))
            self.server.drafts[key] = fast.Preview(
                self.draft_frames, self.draft_partials, kind, tuple(self.draft_history), time.monotonic(),
            )

    def probe(self, session, sequence, code, payload):
        """C 档的全零负载只计数，不占用识别模型，不进入音频缓冲或文件。"""
        if (code or sequence != self.probe_frames or self.probe_session not in (0, session)
                or payload != PROBE_PAYLOAD or sequence >= 700):
            raise ValueError("无线诊断帧格式或顺序无效")
        self.probe_session = session
        self.probe_frames += 1
        self.probe_last = time.monotonic()
        if self.probe_first is None:
            self.probe_first = self.probe_last

    def check_summary(self, payload):
        """在处理和落盘前，用已停采的板上原声核验整段长度及 CRC32。"""
        if not self.profile:
            if payload:
                raise ValueError("旧版结束帧不应含载荷")
            return
        if self.raw_pcm is None or len(payload) != SUMMARY.size:
            raise ValueError("缺少板载录音校验信息")
        count, checksum, self.live_frames = SUMMARY.unpack(payload)
        if count * 2 != len(self.raw_pcm) or checksum != zlib.crc32(self.raw_pcm):
            raise ValueError("完整原声样本数或 CRC32 不符")
        unit = DRAFT_SAMPLES * 2 if self.profile in HYBRID_CODES else PCM_FRAME_BYTES
        if self.live_frames * unit > len(self.raw_pcm) or (
                self.profile in (1, 3) and self.live_frames):
            raise ValueError("板载实时帧计数无效")
        print(f"{PROFILES[self.profile]} 原声核验通过 {count} 样本 CRC32={checksum:08X} "
              f"采集中总线负载帧={self.live_frames} 无线测试帧={self.probe_frames}", flush=True)

    def log_diagnostic(self, text):
        """记录测量与文件对应关系，负载不足的轮次不可用于噪声判断。"""
        if not self.profile or self.server.record_dir is None:
            return
        count = len(self.raw_pcm) // 2
        expected = count // (BURST_FRAMES * (PCM_FRAME_BYTES // 2)) * BURST_FRAMES
        frames = self.probe_frames if self.profile == 3 else self.live_frames
        span = ((self.probe_last - self.probe_first) if self.probe_first is not None else 0.0)
        pcm_span = self.last_pcm - self.first_pcm if self.first_pcm is not None else 0.0
        valid = self.profile == 1 or (frames > 0 and abs(frames - expected) <= 2 * BURST_FRAMES)
        if self.profile == 3:
            valid &= span >= count / BOARD_RATE - 1.0 and frames % BURST_FRAMES == 0
        if 4 <= self.profile <= 6:
            valid &= pcm_span >= count / BOARD_RATE - 1.0
        if self.profile in HYBRID_CODES:
            snap = self.preview_snapshot
            decoded, partials = (snap.frames, snap.partials) if snap else (0, 0)
            # 结尾未满一批的副本直接丢弃。草稿故障只影响本轮干扰判断。
            valid = (self.preview_fault == 0 and decoded == self.sent_frames > 0
                     and self.sent_frames <= self.live_frames <= count // DRAFT_SAMPLES
                     and count // DRAFT_SAMPLES - self.sent_frames <= 80)
            if self.profile == ADPCM_HYBRID:
                valid &= (self.pause_bursts == 0 and self.sent_frames == self.deadline_bursts * ADPCM_BATCH
                          and self.live_frames - self.sent_frames < ADPCM_BATCH)
        row = dict(time=time.strftime("%Y-%m-%d %H:%M:%S"), session=f"{self.session:08x}",
                   mode=PROFILES[self.profile], samples=count, crc32=f"{zlib.crc32(self.raw_pcm):08X}",
                   pcm_frames=self.expect - 2, live_frames=self.live_frames, probe_frames=self.probe_frames,
                   probe_span_s=round(span, 3), pcm_span_s=round(pcm_span, 3), partials=self.partials,
                   first_pcm_s=round(self.first_pcm - self.opened, 3) if self.first_pcm is not None else None,
                   load_ok=bool(valid), raw=self.raw_path, denoised=self.denoised_path, text=text)
        if self.profile in HYBRID_CODES:
            if self.peak_report is not None:
                row["peak_guard"] = self.peak_report
            if self.review_info is not None:
                row.update(fast_review=self.review_info, draft_history=list(snap.history) if snap else [],
                           upload_updates=self.upload_updates)
            codec = "adpcm" if self.profile == ADPCM_HYBRID else "opus"
            row[codec + "_frames"] = self.sent_frames
            row[codec + "_bytes"] = self.sent_frames * (ADPCM_BYTES if codec == "adpcm" else DRAFT_BYTES)
            row.update(preview_frames=self.live_frames, pause_bursts=self.pause_bursts,
                       deadline_bursts=self.deadline_bursts, preview_fault=self.preview_fault,
                       decoded_frames=decoded, preview_partials=partials)
            print(f"{PROFILES[self.profile]} 草稿 发出/解码={self.sent_frames}/{decoded} 停顿={self.pause_bursts} "
                  f"到期={self.deadline_bursts} 更新={partials} 故障={self.preview_fault}", flush=True)
        if not valid:
            print("诊断负载不足，请勿用本轮判定干扰来源", flush=True)
        try:
            with (self.server.record_dir.parent / "传输诊断.jsonl").open("a", encoding="utf-8") as log:
                log.write(json.dumps(row, ensure_ascii=False) + "\n")
        except OSError as exc:
            print(f"诊断记录保存失败 {exc}", flush=True)

    def open(self, session, sequence, kind, code, payload):
        self.session = session
        if code in HYBRID_CODES and kind == BEGIN and len(payload) == DRAFT_STATS.size:
            self.sent_frames, self.pause_bursts, self.deadline_bursts, self.preview_fault = DRAFT_STATS.unpack(payload)
        elif payload or code in HYBRID_CODES:
            raise ValueError("开始帧的诊断信息无效")
        if (sequence or kind not in (BEGIN, MIC_BEGIN) or code not in PROFILES
                or (kind == MIC_BEGIN and code) or (self.probe_frames and
                    (session != self.probe_session or code != 3 or self.probe_frames % BURST_FRAMES))):
            raise ValueError("需要有效的录音开始帧")
        if session == SELF_TEST:
            with self.server.draft_lock:
                decoded, when = self.server.probes.pop(self.client_address[0], (0, 0))
            ok = (code == ADPCM_HYBRID and decoded == self.sent_frames == ADPCM_BATCH
                  and self.preview_fault == self.pause_bursts == 0 and self.deadline_bursts == 1
                  and time.monotonic() - when < 4)
            print(f"V17 自检 {self.client_address[0]} ADPCM={self.sent_frames}/{decoded} "
                  f"故障={self.preview_fault} 通过={int(ok)}", flush=True)
            self.expect = 1
            self.emit(READY if ok else ERROR, code=voice_peak_guard.VERSION if ok else INCOMPLETE)
            return ok
        self.profile = code
        self.opened = time.monotonic()
        if kind == MIC_BEGIN and self.client_address[0] != "127.0.0.1":
            self.emit(ERROR, code=INPUT)
            return False
        # 松手时，另一条 TCP 连接可能正在处理最后一块草稿。
        self.locked = (self.server.model_lock.acquire(timeout=1.25) if code in HYBRID_CODES
                       else self.server.model_lock.acquire(blocking=False))
        if not self.locked:
            self.emit(ERROR, code=SERVICE)
            return False
        rate = BOARD_RATE
        if kind == MIC_BEGIN:
            self.source = WavInput(self.server.sample) if self.server.sample else Microphone()
            rate = self.source.rate
        else:
            self.raw_pcm = bytearray()
            if code in HYBRID_CODES:
                with self.server.draft_lock:
                    snap = self.server.drafts.pop((self.client_address[0], session), None)
                preview_kind = PREVIEW_ADPCM if code == ADPCM_HYBRID else PREVIEW_OPUS
                if snap and snap.matches(preview_kind, self.sent_frames, time.monotonic()):
                    self.preview_snapshot = snap
                    if snap.history and code == ADPCM_HYBRID:
                        self.displayed = snap.history[-1]
            if code != ADPCM_HYBRID:
                self.server.models.prepare_board()
        self.utterance = Utterance(self.server.models, rate, board=kind == BEGIN)
        if code == ADPCM_HYBRID:
            self.utterance.quick_review_at = None
        self.expect = 1
        self.emit(READY)
        print(f"{self.client_address[0]} 录音开始 {rate} Hz", flush=True)
        return True

    def protect_peaks(self, enhanced):
        """仅信任完整的 ADPCM 批次计数，异常时继续保存和复核原有降噪副本。"""
        report = dict(version=voice_peak_guard.VERSION, state="no_preview", cut_count=0, events=[])
        if enhanced is None or not hasattr(enhanced, "speech_intervals"):
            report["state"] = "unavailable"
            return enhanced, report
        if (self.preview_fault or self.pause_bursts or self.sent_frames != self.deadline_bursts * ADPCM_BATCH
                or not 0 <= self.live_frames - self.sent_frames < ADPCM_BATCH
                or len(self.raw_pcm) // (2 * DRAFT_SAMPLES) - self.live_frames > 2):
            report["state"] = "preview_incomplete"
            return enhanced, report
        if not self.deadline_bursts:
            return enhanced, report
        try:
            guarded, events = voice_peak_guard.protect(
                memoryview(self.raw_pcm)[:len(enhanced.pcm)], enhanced,
                batches=self.deadline_bursts, batch_samples=ADPCM_BATCH * DRAFT_SAMPLES,
            )
            if len(guarded.pcm) != len(enhanced.pcm):
                raise ValueError("短峰处理改变了音频长度")
            cuts = sum(event["cut_db"] > 0 for event in events)
            report.update(state="ok", cut_count=cuts, events=events)
            print(f"V17 短峰保护 检查={len(events)} 处理={cuts}", flush=True)
            return guarded, report
        except Exception as exc:
            # 可选处理失败不能中断原声落盘或阻止板载回放确认。
            report["state"] = "fallback"
            print(f"短峰处理失败，保留常规降噪 {exc}", flush=True)
            return enhanced, report

    def prepare_recording(self):
        """保存降噪文件。原声在提交此作业前已校验并单独落盘。"""
        enhanced = self.utterance.denoise_board(self.raw_pcm)
        report = None
        if self.profile == ADPCM_HYBRID:
            enhanced, report = self.protect_peaks(enhanced)
        path = None
        if self.raw_pcm and self.server.denoised_dir is not None:
            if enhanced is None:
                print("板载降噪 WAV 保存跳过，本段没有有效降噪输出", flush=True)
            else:
                try:
                    saved = save_board_recording(self.server.denoised_dir, self.session, enhanced.pcm, label="板载降噪")
                    path = str(saved)
                    if hasattr(enhanced, "voice_status"):
                        print(f"整段降噪 {enhanced.voice_status}", flush=True)
                    print(f"板载降噪已保存 {len(enhanced.pcm) // 2} 样本 {saved}", flush=True)
                except OSError as exc:
                    print(f"板载降噪 WAV 保存失败 {exc}", flush=True)
        return enhanced, path, report

    def complete_utterance(self):
        if self.source is not None:
            self.source.close()
            for samples in self.source.take():
                self.audio(samples)
        duration = self.utterance.samples / self.utterance.rate
        start = time.monotonic()
        code = 0
        if self.raw_pcm and self.server.record_dir is not None:
            try:
                saved = save_board_recording(self.server.record_dir, self.session, self.raw_pcm)
            except OSError as exc:
                print(f"板载原声保存失败 {exc}", flush=True)
            else:
                self.raw_path = str(saved)
                code = RECORDING_SAVED
                print(f"板载原声已保存 {len(self.raw_pcm) // 2} 样本 {saved}", flush=True)
        if self.profile == ADPCM_HYBRID and hasattr(self.server.models, "fast_review"):
            job = self.server.models.fast_review
            text, self.denoised_path, report, self.review_info = job.finish(
                self.prepare_recording, bytes(self.raw_pcm), self.displayed, start,
                getattr(self.utterance, "previous", ""),
            )
            self.peak_report = report
            print(f"快速复核 {self.session:08x} {self.review_info}", flush=True)
        elif self.raw_pcm is not None:
            enhanced, self.denoised_path, self.peak_report = self.prepare_recording()
            text = self.utterance.finish_board(enhanced, self.raw_pcm, start + BOARD_DEEP_REVIEW_SECONDS)
        else:
            text = self.utterance.finish()
        self.log_diagnostic(text)
        self.emit(FINAL if text else SILENCE, text, code)
        print(f"音频 {duration:.2f} 秒，复核 {time.monotonic() - start:.2f} 秒，"
              f"结果 {len(text)} 字符", flush=True)


class VoiceServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")
    daemon_threads = True

    def __init__(self, address, models, sample, model_lock, record_dir=None, *, denoised_dir=None):
        self.models = models
        self.sample = sample
        self.model_lock = model_lock
        self.drafts = {}
        self.probes = {}
        self.draft_lock = threading.Lock()
        self.record_dir = record_dir
        self.denoised_dir = denoised_dir
        super().__init__(address, VoiceHandler)

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    default = Path("D:/desktop/Qwen 3B Q4/voice-local")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--voice-root", type=Path, default=default)
    parser.add_argument("--lan-ip", help="同时监听指定的本机 WLAN IPv4 地址")
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--preview-sample", type=Path)
    parser.add_argument("--denoise-dir", type=Path, default=DEFAULT_DENOISE_DIR, help="新版降噪模块目录")
    parser.add_argument("--record-dir", type=Path, help="保存板载原始 WAV 并通知设备回放")
    args = parser.parse_args()
    if args.record_dir is not None:
        args.record_dir = args.record_dir.resolve()
        args.record_dir.mkdir(parents=True, exist_ok=True)
    denoised_dir = BOARD_DENOISED_WAV_DIR.resolve()
    denoised_dir.mkdir(parents=True, exist_ok=True)
    print(f"板载降噪 WAV 自动保存 {denoised_dir}", flush=True)
    denoiser, transcriber, warmup, review = load_board_processing(args.denoise_dir)
    models = Models(args.voice_root, board_denoiser=denoiser, board_transcriber=transcriber,
                    board_warmup=warmup, board_review=review)
    if review is not None:
        atexit.register(review.close)
    lock = threading.Lock()
    with VoiceServer(
        ("127.0.0.1", args.port), models, args.preview_sample, lock, args.record_dir, denoised_dir=denoised_dir,
    ) as local:
        if args.lan_ip:
            from voice_lan import VoiceLan
            def create_lan(address):
                return VoiceServer(address, models, None, lock, args.record_dir, denoised_dir=denoised_dir)

            with VoiceLan(args.lan_ip, args.port, create_lan):
                if os.environ.get("CHAT5_WARMUP") == "1":
                    import voice_chat5
                    threading.Thread(target=voice_chat5.warmup, args=(args.voice_root,), daemon=True).start()
                print(f"流式语音转文字就绪 127.0.0.1 / {args.lan_ip}:{args.port}", flush=True)
                local.serve_forever()
        else:
            print(f"流式语音转文字就绪 127.0.0.1:{args.port}", flush=True)
            local.serve_forever()


if __name__ == "__main__":
    main()
