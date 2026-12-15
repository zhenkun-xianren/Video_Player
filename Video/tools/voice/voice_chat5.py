"""程序 5，录完后的一次性 VST1 对话。只用本地模型和桌面版的日语音色。"""
from __future__ import annotations

import base64
import importlib.util
import io
import json
import os
from pathlib import Path
import queue
import re
import select
import struct
import sys
import threading
import time
import wave
import zlib

import numpy as np
from scipy.signal import resample_poly
import voice_chat5_clock as clock

LIVE = Path(os.environ.get("CHAT5_DESKTOP", "D:/desktop/视频播放器/outputs/七宫聊天屏_20261210/七宫实时动作桌面版"))
ACTIONS = ("greet", "listen", "think", "speak", "nod", "shy", "laugh", "speakPoint", "speakBoth", "speakChest")
MODEL = "qwen25-3b-q4-0:latest"
APOLOGY = "抱歉，刚才没听清，可以再说一次吗？"
REPEAT_JA = "ごめんね、よく聞き取れなかった。もう一度お願い。"
PROMPT = """
你是七宫，正在和魔王对话。直接用简体中文回答最新一句，不要重复提问或沿用上一轮的答案。
只输出 JSON 数组。每项的 answer 是你实际要说的中文回答，action 是你的动作。
算术题直接给出计算结果，问候时自然回应。听不清时请对方补充，不编造实时信息。
日常只说一句，需解释时才分两三句，每句最多26字。不要写角色名、括号、旁白、日语或表情。
greet 打招呼，listen 倾听，think 思考，speak 回答，nod 赞同，shy 害羞，
laugh 笑，speakPoint 提示，speakBoth 热情说明，speakChest 表达感受。
"""
SCHEMA = {"type": "array", "minItems": 1, "maxItems": 3, "items": {
    "type": "object", "properties": {"answer": {"type": "string", "minLength": 1, "maxLength": 26},
    "action": {"type": "string", "enum": list(ACTIONS)}},
    "required": ["answer", "action"], "additionalProperties": False}}
_gate = threading.Lock()
_history = {}
_voice = None


def desktop(root):
    global _voice
    if _voice is None:
        sys.path.insert(0, str(LIVE))
        spec = importlib.util.spec_from_file_location("player_chat5_desktop", LIVE / "server.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        _voice = module.LocalVoice(root)
    return _voice


def _plain(text):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())


def _echo(answer, question):
    """识别照抄或仅删掉问句开头的应答。问候、肯定词可以正常重复。"""
    a, q = _plain(answer), _plain(question)
    if not a:
        return True
    if not q or a not in q:
        return False
    ask = re.search(r"[?？]|什么|怎么|多少|为什么|哪[个里儿天]|谁|吗|几点|几[个点岁]|是否", question)
    if not ask:
        return len(a) >= 6 and a == q
    return (a == q or (len(a) >= 3 and
            (re.search(r"[?？]|什么|怎么|多少|哪[个里儿天]|谁|吗|几点|几[个点岁]|是否", answer)
             or (a in q and len(a) >= 6 and len(a) >= len(q)*.8))))


def replies(voice, endpoint, turns, cancelled, previous=()):
    """每条台词只生成一个中文答案。播报使用该答案的独立译文。"""
    question = turns[-1]["content"]
    last_q = next((m["content"] for m in reversed(turns[:-1]) if m["role"] == "user"), "")
    different = bool(last_q) and _plain(last_q) != _plain(question)
    old = {_plain(t) for t in previous} if different else set()
    if different:
        old.update(_plain(m["content"]) for m in turns[-2:-1] if m["role"] == "assistant")
    emitted = set()
    for retry in range(2):
        if cancelled.is_set():
            return
        strict = "\n刚才的候选重复了问题或旧回答。忽略无关历史，直接回答最后一个问题，不能复述问句。" if retry else ""
        system = voice.persona(endpoint) + "\n" + PROMPT + strict
        messages = turns[-1:] if retry else turns
        short = retry or (len(question) <= 18 and not re.search("为什么|怎么|解释|讲|介绍|详细|故事|几句|举例", question))
        body = {"model": MODEL, "messages": [{"role": "system", "content": system}, *messages],
                "stream": True, "format": {**SCHEMA, "maxItems": 1 if short else 3}, "keep_alive": "30m",
                "options": {"num_thread": 4, "num_ctx": 1536, "num_predict": 180,
                            "temperature": .18 if retry else .42}}
        decoder = json.JSONDecoder()
        buf = ""
        with voice.request(endpoint, "/api/chat", body, timeout=60) as response:
            for row in response:
                if cancelled.is_set():
                    return
                chunk = json.loads(row)
                if "error" in chunk:
                    raise RuntimeError(chunk["error"])
                buf += chunk.get("message", {}).get("content", "")
                while len(emitted) < body["format"]["maxItems"]:
                    buf = buf.lstrip("[, \r\n\t")
                    try:
                        item, end = decoder.raw_decode(buf)
                    except ValueError:
                        break
                    buf = buf[end:]
                    if not isinstance(item, dict) or item.get("action") not in ACTIONS:
                        continue
                    text = item.get("answer")
                    if not isinstance(text, str):
                        continue
                    text = re.sub(r"[\x00-\x1f]+", "", text).strip()
                    norm = _plain(text)
                    if len(text) > 32 or norm in emitted or norm in old or _echo(text, question):
                        continue
                    if re.search("[ぁ-ゖァ-ヺ]", text) or (different and _echo(text, last_q)):
                        continue
                    emitted.add(norm)
                    yield item["action"], text, ""
                if len(emitted) >= body["format"]["maxItems"] or chunk.get("done"):
                    break
        if emitted:
            return
    if not cancelled.is_set():
        yield "listen", APOLOGY, REPEAT_JA



def synthesize(voice, ja, cancelled):
    parts = []
    for clip in voice.wave_chunks(ja, cancelled):
        with wave.open(io.BytesIO(base64.b64decode(clip)), "rb") as wav:
            if (wav.getnchannels(), wav.getsampwidth()) != (1, 2):
                raise ValueError("音色格式错误")
            pcm = np.frombuffer(wav.readframes(wav.getnframes()), "<i2").astype(np.float32)
            parts.append(resample_poly(pcm, 16000, wav.getframerate()))
    if cancelled.is_set():
        return b""
    if not parts or not 0 < sum(map(len, parts)) <= 262144:
        raise ValueError("单句播报时长超限")
    return np.rint(np.clip(np.concatenate(parts), -32767, 32767)).astype("<i2").tobytes()


def recognize(server, pcm, sid, save):
    folder = server.denoised_dir / "程序5"
    raw = save(folder, sid, pcm, label="对话原声")
    with server.model_lock:
        models = server.models
        enhanced = models.board_denoiser(pcm, model_timeout=4.0)
        if len(enhanced.pcm) != len(pcm):
            raise ValueError("降噪长度错误")
        clean = save(folder, sid, enhanced.pcm, label="对话降噪")
        text = models.board_transcriber(enhanced.pcm, models.final.decode, rate=16000)
    text = text.strip() if any(c.isalnum() for c in text) else ""
    print(f"程序5 {sid:08x} 原声 {len(pcm)//2} 样本，语音区间 {len(enhanced.speech_intervals)}，转文字 {len(text)} 字", flush=True)
    return text, raw, clean, bool(enhanced.speech_intervals)


def work(server, key, sid, pcm, test, save, events, stop, scene=None, night_capable=False, snapshot=None):
    acquired = False
    started = time.monotonic()
    try:
        if test:
            text = ("倒计时十秒" if snapshot is not None else
                    "七宫，晚安。" if night_capable else
                    "把背景切换成雪景" if scene is not None else "你好，七宫！请用一句话打个招呼。")
            speech = True
        else:
            text, raw, clean, speech = recognize(server, pcm, sid, save)
            if not speech and not text:
                events.put((18, b"", 0))
                return
        from voice_chat5_scene import route
        packet = b""
        answer_clock = None
        if snapshot is not None:
            a, t, flags = snapshot
            elapsed = int(1000*(time.monotonic()-started))
            state = (max(0,a-elapsed), t if flags & clock.PAUSED else max(0,t-elapsed), flags)
            answer_clock = clock.route(text, state)
        if answer_clock:
            packet, scene_lines = answer_clock
            bg_code = clock.CLOCK_CODE if packet else 0
        else:
            bg_code, scene_lines = route(text, scene, night_capable=night_capable)
        if stop.is_set():
            return
        events.put((21, packet + text[:130].encode(), bg_code))
        for _ in range(800):
            if stop.is_set():
                return
            acquired = _gate.acquire(timeout=.1)
            if acquired:
                break
        if not acquired:
            raise RuntimeError("上一轮模型尚未释放")
        voice = desktop(server.models.voice_root)
        history, previous = ([], ()) if test else _history.get(key, ([], ()))
        messages = history[-4:] + [{"role": "user", "content": text}]
        lines = []
        if scene_lines:
            phrases = scene_lines
        elif text:
            # Only direct time/weather questions bypass the language model.
            # Both subtitle and speech are formatted from one local snapshot.
            from voice_chat5_weather import answer
            phrases = answer(text, history)
            if phrases is None:
                endpoint = voice.endpoint()
                phrases = replies(voice, endpoint, messages, stop, previous)
        else:
            phrases = [("listen", APOLOGY, REPEAT_JA)]
        for action, zh, ja in phrases:
            if stop.is_set():
                return
            # 模型不再同时自由填写字幕和日语两份回答。合成只接受当前字幕的译文。
            if not ja:
                ja = voice.japanese_text(endpoint, zh)
            if stop.is_set():
                return
            audio = synthesize(voice, ja, stop)
            if stop.is_set():
                return
            crc = zlib.crc32(audio)
            meta = struct.pack("<II", len(audio)//2, crc) + zh.encode()
            events.put((22, meta, ACTIONS.index(action) + 1))
            for i in range(0, len(audio), 960):
                events.put((23, audio[i:i+960], 0))
            lines.append(dict(action=action, zh=zh, ja=ja, samples=len(audio)//2, crc32=f"{crc:08X}"))
            print(f"程序5 {sid:08x} {action} {len(audio)//2} samples {crc:08X}", flush=True)
        if test:
            print("程序5 自检台词", lines, flush=True)
        if not test and not stop.is_set():
            info = dict(raw=raw.name, clean=clean.name, input=text, speech=speech, lines=lines)
            raw.with_suffix(".json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf8")
            if text:
                if len(_history) >= 16 and key not in _history:
                    del _history[next(iter(_history))]
                spoken = tuple(x["zh"] for x in lines)
                _history[key] = (messages + [{"role": "assistant", "content": "".join(spoken)}], spoken)
        events.put((17, b"", 0))
    except Exception as exc:
        print(f"程序5 {sid:08x} {type(exc).__name__} {exc}", flush=True)
        events.put((19, b"", 3))
    finally:
        if acquired:
            _gate.release()


def warmup(root):
    """电脑端一次性加载本地模型及语音合成。只合成固定短句，不采音、不保留对话。"""
    try:
        with _gate:
            voice = desktop(root)
            endpoint = voice.endpoint()
            body = {"model": MODEL, "messages": [
                {"role": "system", "content": voice.persona(endpoint) + "\n" + PROMPT},
                {"role": "user", "content": "你好"}],
                "format": SCHEMA, "stream": False, "keep_alive": "30m",
                "options": {"num_thread": 4, "num_ctx": 1536, "num_predict": 1}}
            with voice.request(endpoint, "/api/chat", body, timeout=70) as response:
                response.read()
            synthesize(voice, REPEAT_JA, threading.Event())
        print("程序5 七宫对话预热完成", flush=True)
    except Exception as exc:
        print(f"程序5 暂未预热，收到对话时重试 {exc}", flush=True)


def serve(handler, sid, seq, payload, parser, frame, save):
    if seq or len(payload) != 12:
        raise ValueError("对话请求头错误")
    from voice_chat5_scene import decode_flags, NIGHT_CAP
    magic, dialog, flags = struct.unpack("<4sII", payload)
    test, scene = decode_flags(flags)
    if magic != b"CG51" or not dialog:
        raise ValueError("对话类型错误")
    sock = handler.request
    sock.settimeout(10)
    handler.emit(20)
    expected, data = 1, bytearray()
    snapshot = None
    capable = bool(flags & clock.CLOCK_CAP)
    deadline = time.monotonic() + 45
    while True:
        packet = sock.recv(16384)
        if not packet:
            return
        if time.monotonic() >= deadline:
            raise ValueError("语音接收超时")
        done = False
        for session, index, kind, code, chunk in parser.read(packet):
            if (session, index, code) != (sid, expected, 0) or done:
                raise ValueError("对话序号错误")
            expected += 1
            if kind == 4:
                return
            if kind == 2 and 0 < len(chunk) <= 960 and len(chunk)%2 == 0 and len(data)+len(chunk) <= 640000:
                data.extend(chunk)
            elif kind == 3 and len(chunk)==(24 if capable else 12) and chunk[:12] == struct.pack("<III", len(data)//2, zlib.crc32(data), 0):
                if capable:
                    snapshot = struct.unpack_from("<III",chunk,12)
                done = True
            else:
                raise ValueError("对话录音校验失败")
        if done:
            break
    if test and data and data != np.arange(64000, dtype="<u2").tobytes():
        raise ValueError("自检上行样本不一致")
    if test and data:
        print(f"程序5 {sid:08x} 自检上行 64000 样本逐字节一致", flush=True)
    if not test and len(data) < 8000:
        raise ValueError("对话录音时长错误")
    events, stop = queue.Queue(), threading.Event()
    key = handler.client_address[0], dialog
    threading.Thread(target=work, args=(handler.server, key, sid, bytes(data), test, save, events, stop, scene, bool(flags & NIGHT_CAP), snapshot), daemon=True).start()
    last = started = time.monotonic()
    try:
        while time.monotonic() - started < 150:
            if select.select([sock], [], [], 0)[0]:
                return  # END 后的唯一合法上行是取消或断开。
            try:
                kind, chunk, code = events.get(timeout=.12)
            except queue.Empty:
                if time.monotonic() - last < 1.5:
                    continue
                kind, chunk, code = 24, b"", 0
            sock.sendall(frame(sid, handler.sequence, kind, chunk, code))
            handler.sequence += 1
            last = time.monotonic()
            if kind in (17, 18, 19):
                print(f"程序5 {sid:08x} 完成 {kind} {last-started:.2f}s 自检={test}", flush=True)
                return
        handler.emit(19, code=5)
    finally:
        stop.set()
