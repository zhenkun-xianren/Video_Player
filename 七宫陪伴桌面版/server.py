from __future__ import annotations

import argparse
import base64
import binascii
import io
import json
import os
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
from companion import Care, answer, cue, direction, model_context
from environment import Environment, environment_scene
from detector import Detectors
import wardrobe
import backdrop

LIVE_PLAYER = Path(os.environ.get("QG_STUDIO", "D:/QigongStudio")) / "Previews/0.8.15/daily-live.js"
FRONT_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.14/daily-live.js"
LIT_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.13/daily-live.js"
PROFILES_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.12/daily-live.js"
FACE_TURN_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.11/daily-live.js"
SIGHT_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.10/daily-live.js"
PREPARATION_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.9/daily-live.js"
HANDOFF_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.8/daily-live.js"
LEGS_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.7/daily-live.js"
SPINE_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.6/daily-live.js"
SHOULDER_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.5/daily-live.js"
NECK_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.4/daily-live.js"
CAPE_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.3/daily-live.js"
ELBOW_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.2/daily-live.js"
SLEEVE_LIFT_PLAYER = LIVE_PLAYER.parents[1] / "0.8.1/daily-live.js"
GESTURE_B_PLAYER = LIVE_PLAYER.parents[1] / "0.8.0/daily-live.js"
FOOT_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.23/daily-live.js"
ORDER_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.22/daily-live.js"
CONTACT_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.21/daily-live.js"
CURL_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.20/daily-live.js"
DEPTH_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.19/daily-live.js"
AVOID_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.18/daily-live.js"
LIMITS_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.17/daily-live.js"
RHYTHM_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.16/daily-live.js"
REACH_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.15/daily-live.js"
COORD_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.14/daily-live.js"
SPACE_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.13/daily-live.js"
ROUTE_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.12/daily-live.js"
LAYER_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.11/daily-live.js"
KIT_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.10/daily-live.js"
HAIR_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.9/daily-live.js"
REENTRY_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.8/daily-live.js"
HOLD_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.7/daily-live.js"
FLOW_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.6/daily-live.js"
SLEEVE_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.5/daily-live.js"
FINGER_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.4/daily-live.js"
ARM_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.3/daily-live.js"
STEP_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.2/daily-live.js"
CENTERED_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.1/daily-live.js"
ORIGINAL_B_PLAYER = LIVE_PLAYER.parents[1] / "0.7.0/daily-live.js"
PREVIOUS_PLAYER = LIVE_PLAYER.parents[1] / "0.6.6/daily-live.js"
MOTION_ASSETS = ROOT / "motion"
MOTION_ATLAS = re.compile(r"/motion/(?:action|transition)-[a-z-]+\.png")
MEDIA = {"/": ("index.html","text/html; charset=utf-8"), "/app.css": ("app.css","text/css; charset=utf-8")}
for file in ("app", "stage", "portrait", "joints", "mic", "sprite-avatar", "capture", "motion/clips"):
    MEDIA[f"/{file}.js"] = (file + ".js", "text/javascript; charset=utf-8")
for file in ("views", "original", "arms", "wardrobe", "light", "warm", "talk", "gesture", "extra"):
    MEDIA[f"/art/{file}.png"] = ("art/" + file + ".png", "image/png")
MEDIA["/motion/poster.png"] = ("motion/poster.png", "image/png")
MAX_BODY = 1_200_000
SAMPLE_RATE = 16_000
MAX_MIC_SECONDS = 20
JAPANESE_TRANSLATOR = "qwen25-3b-q4-0:latest"
JAPANESE_GREETING = "やっほー、魔王さん！"
AVATAR_ADDRESS = re.compile(r"(^\s*(?:(?:你好|您好|嗨|哈喽)[，,、！!。\s]*)?)(?:七公|鸡公|七功|七工|西公|西宫|柒宫|[7７][宫公工功])(?=[，,、！？!?。\s]|$|你好|今天|现在|晚安|早安|你能|请|帮我|换|切|把|给我|恢复|上一个|下一个)")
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
    "直接回答，只有在用户打招呼时才回以招呼。"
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

    def collect_chat(self, endpoint, messages, output, cancelled, context):
        try:
            prompt = self.voice_messages(endpoint, messages)
            prompt[0]["content"] += context
            model = JAPANESE_TRANSLATOR if JAPANESE_TRANSLATOR in (self.models_at(endpoint) or ()) else self.model
            self.collect_reply(endpoint, prompt, output, cancelled, model=model, options=FAST_CHAT_OPTIONS)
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
        for encoded, _ in self.wave_packets(text, cancelled):
            yield encoded

    def wave_packets(self, text, cancelled=None):
        # Keep metadata attached to the exact PCM it describes, including cache hits.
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
                    self.reference = JapaneseVoice(self.reference_path, aligned=True)
                chunks = self.reference.generate_timed_chunks(text)
            else:
                if self.speaker is None:
                    self.speaker = self.load_voice()
                output = self.speaker.generate(text)
                if not len(output.samples):
                    raise RuntimeError("本地播报没有生成音频。")
                shaped = self.shape_voice(output.samples, output.sample_rate)
                chunks = ((shaped, output.sample_rate, None),)
            encoded_clips = []
            for shaped, rate, timing in chunks:
                if cancelled is not None and cancelled.is_set():
                    return
                pcm = self.np.rint(self.np.clip(shaped, -1, 1) * 32767).astype("<i2")
                stream = io.BytesIO()
                with wave.open(stream, "wb") as wav:
                    wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
                    wav.writeframes(pcm.tobytes())
                encoded = base64.b64encode(stream.getvalue()).decode("ascii")
                encoded_clips.append((encoded, timing))
                yield encoded, timing
            if self.japanese and sum(len(clip[0]) for clip in encoded_clips) <= 320_000:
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
            for text, known, motion in self.queued_phrases(phrases, cancelled):
                if known:
                    translated.put((known, text, motion))
                    first_phrase = False
                    continue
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
                    translated.put((spoken, text, motion))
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
                spoken, text, motion = item if self.japanese else (item[0], item[0], item[2])
                for index, (audio, timing) in enumerate(self.wave_packets(spoken, cancelled)):
                    if cancelled.is_set():
                        return
                    events.put(("audio", (audio, text if index == 0 else "", motion, timing)))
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
    # Each browser fetches several art and motion atlases at once.
    request_queue_size = 64

    def __init__(self, port, voice_root, original_voice=False):
        super().__init__(("127.0.0.1", port), Handler)
        self.voice_root = voice_root
        self.original_voice = original_voice
        self._voice = None
        self._voice_lock = threading.Lock()
        self.environment = Environment()
        self.care = Care()
        self.detectors = Detectors(voice_root)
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

    def send_json(self, body):
        data = json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
        self.header(200, "application/json; charset=utf-8", len(data))
        self.wfile.write(data)

    def do_GET(self):
        if not self.allowed_origin():
            self.send_error(403)
            return
        if urlsplit(self.path).path == "/api/environment":
            e = self.server.environment.snapshot()
            previous = urlsplit(self.path).query.removeprefix("outfit=")
            self.send_json(dict(**e, scene=environment_scene(e, previous)))
            return
        if self.path == "/api/health":
            data = b'{"app":"qigong-companion"}'
            self.header(200, "application/json", len(data))
            self.wfile.write(data)
            return
        path = urlsplit(self.path).path
        player = {
            "/daily-live.js": LIVE_PLAYER,
            "/daily-live-0814.js": FRONT_B_PLAYER,
            "/daily-live-0813.js": LIT_B_PLAYER,
            "/daily-live-0812.js": PROFILES_B_PLAYER,
            "/daily-live-0811.js": FACE_TURN_B_PLAYER,
            "/daily-live-0810.js": SIGHT_B_PLAYER,
            "/daily-live-089.js": PREPARATION_B_PLAYER,
            "/daily-live-088.js": HANDOFF_B_PLAYER,
            "/daily-live-087.js": LEGS_B_PLAYER,
            "/daily-live-086.js": SPINE_B_PLAYER,
            "/daily-live-085.js": SHOULDER_B_PLAYER,
            "/daily-live-084.js": NECK_B_PLAYER,
            "/daily-live-083.js": CAPE_B_PLAYER,
            "/daily-live-082.js": ELBOW_B_PLAYER,
            "/daily-live-081.js": SLEEVE_LIFT_PLAYER,
            "/daily-live-080.js": GESTURE_B_PLAYER,
            "/daily-live-0723.js": FOOT_B_PLAYER,
            "/daily-live-0722.js": ORDER_B_PLAYER,
            "/daily-live-0721.js": CONTACT_B_PLAYER,
            "/daily-live-0720.js": CURL_B_PLAYER,
            "/daily-live-0719.js": DEPTH_B_PLAYER,
            "/daily-live-0718.js": AVOID_B_PLAYER,
            "/daily-live-0717.js": LIMITS_B_PLAYER,
            "/daily-live-0716.js": RHYTHM_B_PLAYER,
            "/daily-live-0715.js": REACH_B_PLAYER,
            "/daily-live-0714.js": COORD_B_PLAYER,
            "/daily-live-0713.js": SPACE_B_PLAYER,
            "/daily-live-0712.js": ROUTE_B_PLAYER,
            "/daily-live-0711.js": LAYER_B_PLAYER,
            "/daily-live-0710.js": KIT_B_PLAYER,
            "/daily-live-079.js": HAIR_B_PLAYER,
            "/daily-live-078.js": REENTRY_B_PLAYER,
            "/daily-live-077.js": HOLD_B_PLAYER,
            "/daily-live-076.js": FLOW_B_PLAYER,
            "/daily-live-075.js": SLEEVE_B_PLAYER,
            "/daily-live-074.js": FINGER_B_PLAYER,
            "/daily-live-073.js": ARM_B_PLAYER,
            "/daily-live-072.js": STEP_B_PLAYER,
            "/daily-live-071.js": CENTERED_B_PLAYER,
            "/daily-live-070.js": ORIGINAL_B_PLAYER,
            "/daily-live-066.js": PREVIOUS_PLAYER,
        }.get(path)
        if player and player.is_file():
            data = player.read_bytes()
            self.header(200, "text/javascript; charset=utf-8", len(data))
            self.wfile.write(data)
            return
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
        if self.path == "/api/vad":
            try:
                key = str(uuid.UUID(self.headers.get("X-Stream", "")))
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 16384:
                    raise ValueError("检测帧长度不正确")
                self.send_json(self.server.detectors.feed(key, self.rfile.read(length)))
            except (ValueError, RuntimeError, ImportError, OSError) as err:
                self.json_error(400, str(err))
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
            voice = self.server.local_voice() if samples or speak else None
            if samples:
                text = wardrobe.clean_asr(AVATAR_ADDRESS.sub(r"\g<1>七宫", voice.transcribe(samples), count=1))
                if not text:
                    self.event("unheard")
                    return
                self.event("transcript", text=text)
            if cancelled.is_set():
                return
            env = self.server.environment
            background_intent = backdrop.parse(text)
            if not background_intent and re.search("泰安|天气|温度|体感|风速|湿度|日出|日落|气温|下雪|下雨|多少度",text):
                env.ready.wait(3)
            e = env.snapshot()
            previous = body.get("outfit", "normal")
            scene = environment_scene(e, previous)
            automatic = scene['outfit']
            scene_pin = body.get('manualBackground')
            if not isinstance(scene_pin, str) or scene_pin not in backdrop.SCENES:
                scene_pin = None
            active = scene_pin or backdrop.current(scene)
            selection = backdrop.resolve(background_intent, active)
            # An already-open wardrobe-only page plays the new scenery once and
            # then discards it. Current browsers send an explicit null in auto mode.
            if (selection in backdrop.SCENES and self.headers.get('Origin')
                    and 'manualOutfit' in body and 'fromSleep' in body and 'manualBackground' not in body):
                self.event('error', text='此页面版本较早，无法保持背景。请在新标签页打开七宫后再换背景。')
                return
            if selection:
                scene_pin = None if selection == 'auto' else selection
            pinned = body.get('manualOutfit')
            if not isinstance(pinned,str) or pinned not in wardrobe.NAMES:
                pinned = None
            current = pinned or (previous if previous in wardrobe.ORDER else automatic)
            if body.get('fromSleep') is True:
                current = 'pajamas'
            change = wardrobe.command(text,current)
            if change:
                pinned = None if change == 'auto' else change
            if selection == 'auto' and change == 'auto':
                pieces = [('好啦，背景和衣服都恢复自动啦。', '背景も服も自動に戻したよ。', 'wave')]
            elif background_intent:
                pieces = [backdrop.confirmation(background_intent, selection, active)]
            elif change:
                pieces = [wardrobe.confirmation(change,automatic,current)]
            else:
                pieces = answer(text,e)
            queue = Queue()
            endpoint = None
            if pieces:
                for part in pieces:
                    queue.put(("line",part))
                queue.put(("done",None))
            else:
                voice = voice or self.server.local_voice()
                endpoint = voice.endpoint()
                messages = history + [{"role":"user", "content":text}]
                threading.Thread(target=voice.collect_chat, args=(
                    endpoint, messages, queue, cancelled, model_context(e) +
                    f" 你现在穿着{wardrobe.NAMES[pinned or automatic][0]}。"), daemon=True).start()
            phrases = Queue()
            voice_done = not speak
            finished = False
            reply = []
            if speak:
                threading.Thread(target=voice.stream_audio, args=(endpoint, phrases, queue, cancelled),
                                 daemon=True).start()

            def emit(part):
                cn, jp, action = part
                if not cn:
                    return
                motion = direction(e, previous, action)
                if pinned and action != 'bed':
                    motion['outfit'] = pinned
                    # Outdoor props with baked-in costumes must respect the selected outfit.
                    required = {'fan':'summer','drink':'summer','rub':'winter','hug':'winter','snow':'winter'}
                    if action in required and pinned != required[action]:
                        motion['action'] = 'comfort'
                if scene_pin and action != 'bed':
                    motion.update(backdrop.settings(scene_pin))
                if selection:
                    motion['backgroundChange'] = selection
                    motion['backgroundLabel'] = backdrop.SCENES[scene_pin][0] if scene_pin else ''
                if change:
                    motion.update(wardrobe=change, automatic=automatic)
                reply.append(cn)
                self.event("text", text=cn, motion=motion)
                if not voice_done:
                    phrases.put((cn,jp,motion))

            deadline = time.monotonic()+100
            while not cancelled.is_set():
                try:
                    kind, payload = queue.get(timeout=.25)
                except Empty:
                    if time.monotonic()>deadline:
                        raise RuntimeError("七宫暂时没有回复，请再试一次。")
                    continue
                deadline = time.monotonic()+100
                if kind=="speech":
                    emit((keep_avatar_role(payload) if not reply else payload,None,cue(payload,text)))
                elif kind=="line":
                    emit(payload)
                elif kind=="done":
                    if not reply:
                        raise RuntimeError("本地模型没有生成回复。")
                    if not change and not background_intent and not any(part[2]=='bed' for part in pieces):
                        extra = self.server.care.extra(text,e,''.join(reply))
                        if extra:
                            emit(extra)
                    finished = True
                    phrases.put(None)
                elif kind=="audio":
                    audio, caption, motion, timing = payload
                    self.event("audio",data=audio,text=caption,motion=motion,timing=timing)
                elif kind=="voiceUnavailable":
                    self.event("voiceUnavailable",text="日语播报暂时不可用，已保留文字。")
                elif kind=="voiceDone":
                    voice_done = True
                elif kind=="error":
                    raise RuntimeError(str(payload))
                if finished and voice_done and not cancelled.is_set():
                    self.event("done",text=''.join(reply))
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
    parser.add_argument("--port", type=int, default=8779)
    parser.add_argument("--voice-root", type=Path, default=DEFAULT_VOICE)
    parser.add_argument("--original-voice", action="store_true", help="使用原来的播报音色")
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--sync", action="store_true", help="选择日常装实时口型页面")
    args = parser.parse_args()
    page = "?sync=1#outfit=normal" if args.sync else ""
    if not (args.voice_root / "assistant.py").is_file():
        parser.error("本地语音目录中找不到 assistant.py。")
    if args.open:
        url = f"http://127.0.0.1:{args.port}/"
        try:
            opener = build_opener(ProxyHandler({}))
            with opener.open(url + "api/health", timeout=1) as reply:
                if json.load(reply).get("app") == "qigong-companion":
                    webbrowser.open(url + page)
                    return
        except (OSError, ValueError, AttributeError):
            pass
    with PreviewServer(args.port, args.voice_root, args.original_voice) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"七宫陪伴桌面版已启动  {url}", flush=True)
        server.environment.background()
        server.prepare_voice()
        if args.open:
            webbrowser.open(url + page)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
