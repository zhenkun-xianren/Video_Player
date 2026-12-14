from __future__ import annotations

import argparse
import base64
import binascii
import io
import json
import re
import sys
import threading
import time
import uuid
import wave
import webbrowser
from collections import OrderedDict
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from queue import Empty, Queue
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener
from fast_translation import FastTranslation

ROOT = Path(__file__).resolve().parent
DEFAULT_VOICE = Path("D:/desktop/Qwen 3B Q4/voice-local")
MOTION_ASSETS = ROOT.parent / "09新艺术线描_动作连播_800x480" / "assets"
MOTION_POSTER = ROOT.parent / "七宫十款候选立绘_800x480" / "09-新艺术线描.png"
MOTION_ATLAS = re.compile(r"/motion/(?:action|transition)-[a-z-]+\.png")
MEDIA = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.css": ("app.css", "text/css; charset=utf-8"),
    "/actions.js": ("actions.js", "text/javascript; charset=utf-8"),
    "/avatar.js": ("avatar.js", "text/javascript; charset=utf-8"),
    "/sprite-avatar.js": ("sprite-avatar.js", "text/javascript; charset=utf-8"),
    "/motion/clips.js": (MOTION_ASSETS / "clips.js", "text/javascript; charset=utf-8"),
    "/motion/poster.png": (MOTION_POSTER, "image/png"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/capture.js": ("capture.js", "text/javascript; charset=utf-8"),
    "/assets/portrait.png": ("assets/portrait.png", "image/png"),
    "/assets/body-clean.png": ("assets/body-clean.png", "image/png"),
    "/assets/forearm.png": ("assets/forearm.png", "image/png"),
    "/assets/faces.png": ("assets/faces.png", "image/png"),
}
MAX_BODY = 1_200_000
SAMPLE_RATE = 16_000
MAX_MIC_SECONDS = 20
JAPANESE_TRANSLATOR = "qwen25-3b-q4-0:latest"
JAPANESE_GREETING = "やっほー、魔王さん！"
AVATAR_ADDRESS = re.compile(r"(^\s*(?:(?:你好|您好|嗨|哈喽)[，,、！!。\s]*)?)七公(?=[，,、！？!?。\s]|$)")
CHINESE_OPENING_GREETING = re.compile(r'^[\s“「"]*[嗨嘿]+(?=[，,、！!。\s]|$)')
JAPANESE_INTERJECTION = re.compile(
    r"(?:[やヤ][っッ]?[ほホ][うウー〜～]+|[やヤ][っッ][ほホ]|(?<![A-Za-z])yahou?(?![A-Za-z]))"
    r"[ \t、，,。．.!！?？…]*",
    re.IGNORECASE,
)
MAX_CACHED_CLIPS = 16
FAST_CHAT_OPTIONS = {"num_ctx": 1536, "num_thread": 4}
VOICE_FIRST_LINE = (
    "语音对话的第一句先用一句短而完整的中文直接回应，尽量不超过十二个字，"
    "在自然的句末加句号、问号或叹号。然后再补充。"
    "你以七宫的身份回答，魔王是正在与你聊天的人。"
    "用户请你打招呼时，可以说：嗨，混世魔王！我在呀。"
)


def keep_avatar_role(text):
    corrected, changed = re.subn(
        r"(^\s*我(?:是|叫))(?:混世)?魔王(?=[，,、。！!？?\s]|$)",
        r"\g<1>七宫", text, count=1,
    )
    if changed:
        corrected = re.sub(
            r"(你好(?:啊)?[，,、\s]*)七宫(?=[，,、。！!？?\s]|$)",
            r"\g<1>混世魔王", corrected, count=1,
        )
    return corrected


class JapaneseTranslationError(RuntimeError):
    pass


def spoken_greeting(text, allow_opening):
    text = text.strip()
    opening = JAPANESE_INTERJECTION.match(text) if allow_opening else None
    if opening:
        remainder = JAPANESE_INTERJECTION.sub("", text[opening.end():]).lstrip()
        return f"やっほー、{remainder}" if remainder else "やっほー！"
    return JAPANESE_INTERJECTION.sub("", text).strip()


class LocalVoice:
    def __init__(self, directory: Path, original_voice: bool = False):
        sys.path.insert(0, str(directory))
        from assistant import MODEL, collect_reply, models_at, request
        from speech import load_voice, shape_voice
        from transcription import FinalTranscriber
        import numpy as np

        self.np = np
        self.collect_reply = collect_reply
        self.models_at = models_at
        self.request = request
        self.model = MODEL
        self.load_voice = load_voice
        self.shape_voice = shape_voice
        self.transcriber_class = FinalTranscriber
        self.transcriber = None
        self.speaker = None
        self.japanese = not original_voice
        self.reference_path = directory / "qigong-reference-voice"
        self.fast_translation = FastTranslation(ROOT / "local-translation.mjs", directory / "qigong-fast-mt")
        self.reference = None
        self.speech_cache = OrderedDict()
        self.asr_lock = threading.Lock()
        self.speech_lock = threading.Lock()
        self.translation_lock = threading.Lock()

    def endpoint(self):
        for port in (11434, 11435):
            url = f"http://127.0.0.1:{port}"
            models = self.models_at(url)
            if models is not None and self.model in models:
                return url
        raise RuntimeError("Ollama 未找到七宫。请启动本地 Ollama，再试一次。")

    def transcribe(self, raw):
        samples = self.np.frombuffer(raw, dtype="<i2").astype(self.np.float32) / 32768
        with self.asr_lock:
            if self.transcriber is None:
                self.transcriber = self.transcriber_class()
            return self.transcriber.transcribe(samples, SAMPLE_RATE).strip()

    @lru_cache(maxsize=2)
    def persona(self, endpoint):
        with self.request(endpoint, "/api/show", {"model": self.model}, timeout=6) as response:
            description = json.load(response)
        return description.get("system", "").strip()

    def voice_messages(self, endpoint, messages):
        persona = self.persona(endpoint)
        return [{"role": "system", "content": persona + "\n\n" + VOICE_FIRST_LINE}, *messages]

    def collect_chat(self, endpoint, messages, output, cancelled, speak):
        try:
            if speak and self.japanese and JAPANESE_TRANSLATOR in (self.models_at(endpoint) or ()):
                messages = self.voice_messages(endpoint, messages)
                self.collect_reply(endpoint, messages, output, cancelled, model=JAPANESE_TRANSLATOR,
                                   options=FAST_CHAT_OPTIONS)
                return
            self.collect_reply(endpoint, messages, output, cancelled)
        except Exception as exc:
            if not cancelled.is_set():
                output.put(("error", exc))

    def warm_chat(self):
        endpoint = self.endpoint()
        if JAPANESE_TRANSLATOR in (self.models_at(endpoint) or ()):
            body = {
                "model": JAPANESE_TRANSLATOR, "stream": False, "keep_alive": "15m",
                "messages": self.voice_messages(endpoint, [{"role": "user", "content": "在吗？"}]),
                "options": {**FAST_CHAT_OPTIONS, "num_predict": 1},
            }
            with self.request(endpoint, "/api/chat", body, timeout=45) as response:
                response.read()

    @lru_cache(maxsize=64)
    def japanese_text(self, endpoint, text, *, retry=False):
        if re.fullmatch(r"[嗨嘿]+[，,、\s]*混世魔王[！!。\s]*", text):
            return JAPANESE_GREETING
        if not retry:
            fast = self.fast_translation.translate(text)
            if fast:
                return fast
        installed = self.models_at(endpoint) or set()
        translator = JAPANESE_TRANSLATOR if not retry and JAPANESE_TRANSLATOR in installed else self.model
        prompt = (
            "把用户提供的简体中文台词译成自然、俏皮但不过分的日语口语。"
            "保留原意、问答语气和专名。不要加原文没有的招呼、语气词或称呼。只输出日文译文。"
            "「混世魔王」译为「魔王さん」。"
        )
        source = f"翻成日语，只写译文：{text}" if retry else text
        body = {
            "model": translator, "keep_alive": "15m", "stream": False, "think": False,
            "messages": [{"role": "system", "content": prompt}, {"role": "user", "content": source}],
            "options": {"num_ctx": 1536, "num_predict": min(240, max(48, len(text) * 3)), "temperature": .2,
                        "num_thread": 4},
        }
        with self.request(endpoint, "/api/chat", body, timeout=65) as response:
            result = json.load(response)
        translation = result.get("message", {}).get("content", "").strip().strip("「」“”\"")
        if not re.search(r"[ぁ-ゖァ-ヺ]", translation):
            raise JapaneseTranslationError("本地模型未返回可播报的日语。")
        return translation

    def wave_chunks(self, text, cancelled=None):
        with self.speech_lock:
            if cancelled is not None and cancelled.is_set():
                return
            if self.japanese:
                if text in self.speech_cache:
                    self.speech_cache.move_to_end(text)
                    yield from self.speech_cache[text]
                    return
                if self.reference is None:
                    from voice_reference import JapaneseVoice
                    self.reference = JapaneseVoice(self.reference_path)
                chunks = self.reference.generate_chunks(text)
            else:
                if self.speaker is None:
                    self.speaker = self.load_voice()
                output = self.speaker.generate(text)
                if not len(output.samples):
                    raise RuntimeError("本地播报没有生成音频。")
                shaped = self.shape_voice(output.samples, output.sample_rate)
                chunks = ((shaped, output.sample_rate),)
            encoded_clips = []
            for shaped, rate in chunks:
                if cancelled is not None and cancelled.is_set():
                    return
                pcm = self.np.rint(self.np.clip(shaped, -1, 1) * 32767).astype("<i2")
                stream = io.BytesIO()
                with wave.open(stream, "wb") as wav:
                    wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
                    wav.writeframes(pcm.tobytes())
                encoded = base64.b64encode(stream.getvalue()).decode("ascii")
                encoded_clips.append(encoded)
                yield encoded
            if self.japanese and sum(map(len, encoded_clips)) <= 320_000:
                self.speech_cache[text] = tuple(encoded_clips)
                if len(self.speech_cache) > MAX_CACHED_CLIPS:
                    self.speech_cache.popitem(last=False)

    @staticmethod
    def queued_phrases(phrases, cancelled):
        while not cancelled.is_set():
            try:
                phrase = phrases.get(timeout=.25)
            except Empty:
                continue
            if phrase is None or cancelled.is_set():
                return
            yield phrase

    def translate_phrases(self, endpoint, phrases, translated, cancelled):
        first_phrase = True
        try:
            for text in self.queued_phrases(phrases, cancelled):
                allow_opening = first_phrase and CHINESE_OPENING_GREETING.match(text) is not None
                first_phrase = False
                with self.translation_lock:
                    if cancelled.is_set():
                        return
                    try:
                        spoken = spoken_greeting(self.japanese_text(endpoint, text), allow_opening)
                        if not spoken and not re.fullmatch(r"[嗨嘿、，,！!。\s]+", text):
                            raise JapaneseTranslationError("译文只有额外的招呼。")
                    except JapaneseTranslationError:
                        if cancelled.is_set():
                            return
                        spoken = spoken_greeting(self.japanese_text(endpoint, text, retry=True), allow_opening)
                        if not spoken:
                            raise JapaneseTranslationError("译文没有可播报的台词。")
                if spoken:
                    translated.put((spoken, text))
        except Exception as exc:
            translated.put(exc)
        finally:
            translated.put(None)

    def stream_audio(self, endpoint, phrases, events, cancelled):
        ready = phrases
        if self.japanese:
            ready = Queue()
            threading.Thread(target=self.translate_phrases, args=(endpoint, phrases, ready, cancelled),
                             daemon=True).start()
        try:
            for item in self.queued_phrases(ready, cancelled):
                if isinstance(item, Exception):
                    raise item
                spoken, text = item if self.japanese else (item, item)
                for index, audio in enumerate(self.wave_chunks(spoken, cancelled)):
                    if cancelled.is_set():
                        return
                    events.put(("audio", (audio, text if index == 0 else "")))
        except Exception as exc:
            if not cancelled.is_set():
                print(f"播报失败: {exc}", file=sys.stderr, flush=True)
                events.put(("voiceUnavailable", None))
        finally:
            events.put(("voiceDone", None))


def checked_input(body):
    if not isinstance(body, dict):
        raise ValueError("对话输入格式错误。")
    text = body.get("text", "")
    prior = body.get("history", [])
    audio = body.get("pcm", "")
    if not isinstance(text, str) or not isinstance(prior, list) or not isinstance(audio, str):
        raise ValueError("对话输入格式错误。")
    if text.strip() and audio:
        raise ValueError("请使用文字或录音输入。")
    if len(text) > 400:
        raise ValueError("每次文字输入最多 400 字。")

    history = []
    for item in prior[-18:]:
        if not isinstance(item, dict):
            continue
        role, content = item.get("role"), item.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content.strip():
            history.append({"role": role, "content": content.strip()[:180]})
    if history and history[0]["role"] == "assistant":
        history = history[1:]

    samples = b""
    if audio:
        try:
            samples = base64.b64decode(audio, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ValueError("录音格式错误。") from exc
        if len(samples) % 2 or len(samples) > SAMPLE_RATE * MAX_MIC_SECONDS * 2:
            raise ValueError("录音须为不超过 20 秒的 16 位单声道。")
        if len(samples) < SAMPLE_RATE // 2:
            raise ValueError("录音太短，再说一次吧。")
    if not text.strip() and not samples:
        raise ValueError("请输入文字或说一句话。")
    return text.strip(), history, samples, body.get("voice", True) is True


class PreviewServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port, voice_root, original_voice=False):
        super().__init__(("127.0.0.1", port), Handler)
        self.voice_root = voice_root
        self.original_voice = original_voice
        self._voice = None
        self._voice_lock = threading.Lock()
        self._turns = {}
        self._turn_lock = threading.Lock()
        self._warm_lock = threading.Lock()
        self._warm_at = float("-inf")

    def local_voice(self):
        with self._voice_lock:
            if self._voice is None:
                self._voice = LocalVoice(self.voice_root, self.original_voice)
            return self._voice

    def warm_voice(self):
        try:
            voice = self.local_voice()
            tuple(voice.wave_chunks(JAPANESE_GREETING))
            with voice.translation_lock:
                voice.fast_translation.translate("我们先去公园吧。")
            voice.warm_chat()
        except Exception as exc:
            print(f"日语播报预热失败: {exc}", file=sys.stderr, flush=True)

    def prepare_voice(self):
        with self._warm_lock:
            now = time.monotonic()
            if self.original_voice or now - self._warm_at < 10 * 60:
                return
            self._warm_at = now
        threading.Thread(target=self.warm_voice, daemon=True).start()

    def register(self, turn_id, cancelled):
        if turn_id:
            with self._turn_lock:
                if turn_id in self._turns:
                    raise ValueError("这次对话已经在处理了。")
                self._turns[turn_id] = cancelled

    def cancel(self, turn_id):
        with self._turn_lock:
            event = self._turns.get(turn_id)
            if event:
                event.set()

    def release(self, turn_id, cancelled):
        with self._turn_lock:
            if self._turns.get(turn_id) is cancelled:
                self._turns.pop(turn_id)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def allowed_origin(self):
        port = self.server.server_port
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (
            origin is None or origin in {f"http://{host}" for host in hosts}
        )

    def header(self, status, content_type, length=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if length is not None:
            self.send_header("Content-Length", str(length))
        self.end_headers()

    def json_error(self, status, message):
        raw = json.dumps({"error": message}, ensure_ascii=False).encode()
        self.header(status, "application/json; charset=utf-8", len(raw))
        self.wfile.write(raw)

    def do_GET(self):
        if not self.allowed_origin():
            self.send_error(403)
            return
        if self.path == "/api/health":
            data = b'{"app":"qigong-avatar-preview"}'
            self.header(200, "application/json", len(data))
            self.wfile.write(data)
            return
        path = urlsplit(self.path).path
        item = MEDIA.get(path)
        if item is None and MOTION_ATLAS.fullmatch(path):
            item = (MOTION_ASSETS / path.rsplit("/", 1)[-1], "image/png")
        if item is None:
            self.send_error(404)
            return
        relative, content_type = item
        try:
            data = (ROOT / relative).read_bytes()
        except FileNotFoundError:
            self.send_error(404)
            return
        self.header(200, content_type, len(data))
        self.wfile.write(data)

    def event(self, kind, **fields):
        data = json.dumps({"event": kind, **fields}, ensure_ascii=False).encode("utf-8")
        self.wfile.write(data + b"\n")
        self.wfile.flush()

    def do_POST(self):
        if not self.allowed_origin():
            self.send_error(403)
            return
        if self.path == "/api/prepare":
            self.server.prepare_voice()
            self.header(204, "text/plain", 0)
            return
        if self.path not in ("/api/turn", "/api/cancel"):
            self.send_error(404)
            return
        cancelled = threading.Event()
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= MAX_BODY:
                raise ValueError("输入太长或为空。")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError("对话输入格式错误。")
            turn_id = body.get("id")
            if turn_id is not None:
                if not isinstance(turn_id, str) or len(turn_id) != 36:
                    raise ValueError("对话编号格式错误。")
                turn_id = str(uuid.UUID(turn_id))
            if self.path == "/api/cancel":
                self.server.cancel(turn_id)
                self.header(204, "text/plain", 0)
                return
            text, history, samples, speak = checked_input(body)
            self.server.register(turn_id, cancelled)
        except (ValueError, UnicodeDecodeError, TypeError) as exc:
            self.json_error(400, str(exc))
            return

        try:
            self.header(200, "application/x-ndjson; charset=utf-8")
            voice = self.server.local_voice()
            if samples:
                text = AVATAR_ADDRESS.sub(r"\g<1>七宫", voice.transcribe(samples), count=1)
                if not text:
                    self.event("unheard")
                    return
                self.event("transcript", text=text)
            if cancelled.is_set():
                return
            endpoint = voice.endpoint()
            queue = Queue()
            messages = history + [{"role": "user", "content": text}]
            threading.Thread(
                target=voice.collect_chat, args=(endpoint, messages, queue, cancelled, speak),
                daemon=True,
            ).start()
            phrases = Queue() if speak else None
            voice_done = not speak
            reply = None
            first_phrase = True
            if phrases is not None:
                threading.Thread(target=voice.stream_audio, args=(endpoint, phrases, queue, cancelled),
                                 daemon=True).start()
            deadline = time.monotonic() + 100
            while not cancelled.is_set():
                try:
                    kind, payload = queue.get(timeout=.25)
                except Empty as exc:
                    if time.monotonic() > deadline:
                        raise RuntimeError("七宫暂时没有回复，可以再试一次。") from exc
                    continue
                deadline = time.monotonic() + 100
                if kind == "speech":
                    if first_phrase:
                        payload = keep_avatar_role(payload)
                        first_phrase = False
                    self.event("text", text=payload)
                    if not voice_done:
                        phrases.put(payload)
                elif kind == "done":
                    reply = keep_avatar_role(payload[1])
                    if not voice_done:
                        phrases.put(None)
                elif kind == "audio":
                    audio, spoken_caption = payload
                    self.event("audio", data=audio, text=spoken_caption)
                elif kind == "voiceUnavailable":
                    label = "日语播报" if voice.japanese else "播报"
                    self.event("voiceUnavailable", text=f"{label}暂时不可用，文字回复可以继续。")
                elif kind == "voiceDone":
                    voice_done = True
                elif kind == "error":
                    raise RuntimeError(str(payload))
                if reply is not None and voice_done and not cancelled.is_set():
                    self.event("done", text=reply)
                    break
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:
            try:
                self.event("error", text=str(exc))
            except OSError:
                pass
        finally:
            cancelled.set()
            self.server.release(turn_id, cancelled)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8778)
    parser.add_argument("--voice-root", type=Path, default=DEFAULT_VOICE)
    parser.add_argument("--original-voice", action="store_true", help="使用原来的播报音色")
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()
    if not (args.voice_root / "assistant.py").is_file():
        parser.error("本地语音目录中找不到 assistant.py。")
    try:
        preview = PreviewServer(args.port, args.voice_root, args.original_voice)
    except OSError:
        url = f"http://127.0.0.1:{args.port}/"
        existing = None
        if args.open:
            try:
                opener = build_opener(ProxyHandler({}))
                with opener.open(url + "api/health", timeout=2) as reply:
                    existing = json.load(reply).get("app")
            except (OSError, ValueError):
                pass
        if existing == "qigong-avatar-preview":
            webbrowser.open(url)
            return
        raise
    with preview as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"七宫桌面预览已启动  {url}", flush=True)
        server.prepare_voice()
        if args.open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
