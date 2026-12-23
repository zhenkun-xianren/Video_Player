"""Bake one local speech take. Keep the converted samples and their own timing together."""
from pathlib import Path
import hashlib
import json
import os
import sys
import wave

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "七宫陪伴桌面版"))
from voice_reference import JapaneseVoice, SAMPLE_RATE

STUDIO = Path(os.environ.get("QG_STUDIO", "D:/QigongStudio"))
VOICE = Path(os.environ.get("QG_VOICE_ROOT", "D:/desktop/Qwen 3B Q4/voice-local"))
LINES = [
    (.61, "あっ、来てくれたんだ！", "啊，你来啦！"),
    (3.95, "やっほー！こっち、こっち！", "嗨，这边，这边！"),
    (7.49, "ねえ、あの雲を見て。", "快看那朵云。"),
    (10.73, "うさぎみたいだね。君には何に見える？", "好像一只兔子呀。你觉得像什么？"),
]


def build():
    directory = STUDIO / "Motions/v8.13"
    directory.mkdir(parents=True, exist_ok=True)
    voice = JapaneseVoice(VOICE / "qigong-reference-voice", aligned=True)
    duration = json.loads((HERE / "motions.json").read_text("utf-8"))["actions"]["demo"]["duration"]
    pcm = np.zeros(round(duration * SAMPLE_RATE), dtype="<i2")
    phones, lines = [], []
    cursor = 0
    for at, text, translation in LINES:
        start = round(at * SAMPLE_RATE)
        if cursor > start:
            raise ValueError("示范台词重叠，请缩短台词")
        if cursor < start:
            phones.append([start, "_"])
        cursor = start
        for audio, rate, timing in voice.generate_timed_chunks(text):
            if not timing["phones"] or rate != SAMPLE_RATE:
                raise RuntimeError("示范需要日语音素时间，请检查本地对齐组件")
            if cursor + len(audio) > len(pcm):
                raise ValueError("最后一句超出动作时间")
            pcm[cursor:cursor + len(audio)] = np.rint(np.clip(audio, -1, 1) * 32767).astype("<i2")
            phones.extend([end + cursor, phoneme] for end, phoneme in timing["phones"])
            cursor += len(audio)
        lines.append([start, cursor, text, translation])
        print(text, start / rate, cursor / rate, flush=True)
    if cursor < len(pcm):
        phones.append([len(pcm), "_"])
    wav = directory / "japanese.wav"
    with wave.open(str(wav), "wb") as f:
        f.setparams((1, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
        f.writeframes(pcm.tobytes())
    track = dict(rate=SAMPLE_RATE, size=len(pcm), phones=phones, lines=lines,
                 sha256=hashlib.sha256(wav.read_bytes()).hexdigest())
    (directory / "japanese.json").write_text(json.dumps(track, ensure_ascii=False), "utf-8")
    print(len(phones), "timed intervals", track["sha256"])


if __name__ == "__main__":
    build()
