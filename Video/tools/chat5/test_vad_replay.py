"""Replay local mono 16 kHz WAVs through the exact Program 5 C detector.

python test_vad_replay.py --noise background.wav --speech short.wav quiet-voice.wav
The WAVs stay on this PC. The test does not access a microphone or voice service.
"""
import argparse
from pathlib import Path
import re
import subprocess
import tempfile
import wave

ROOT = Path(__file__).resolve().parents[2]
BLOCK = 320 * 2
DEADLINE = 100


def read_wav(file):
    with wave.open(str(file), "rb") as stream:
        if (stream.getnchannels(), stream.getsampwidth(), stream.getframerate()) != (1, 2, 16000):
            raise ValueError("Expected mono 16-bit PCM at 16 kHz")
        data = stream.readframes(stream.getnframes())
    return data[:len(data) // BLOCK * BLOCK]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--noise", type=Path, required=True)
    parser.add_argument("--speech", type=Path, nargs="+", required=True)
    args = parser.parse_args()
    noise = read_wav(args.noise)
    if len(noise) < BLOCK * 250:
        raise ValueError("The background recording should span at least five seconds")
    head, tail = noise[:250 * BLOCK], noise[-250 * BLOCK:]
    with tempfile.TemporaryDirectory() as tmp:
        exe = Path(tmp) / "vad.exe"
        subprocess.run(["gcc", "-O3", "-std=c11", "-Wall", "-Wextra", "-Werror",
                        "-I", str(ROOT / "Device/inc"), str(ROOT / "Device/src/chat_vad.c"),
                        str(ROOT / "tools/chat5/test_vad.c"), "-lm", "-o", str(exe)], check=True)

        def detect(data):
            (Path(tmp) / "input.pcm").write_bytes(data)
            line = subprocess.check_output([str(exe), "input.pcm"], cwd=tmp, text=True)
            match = re.search(r"triggered=(-?\d+) last=(-?\d+) stop=(-?\d+)", line)
            if not match:
                raise RuntimeError(line)
            return tuple(map(int, match.groups()))

        for name, sample in (("zero", bytes(BLOCK * 1200)), ("noise", noise),
                             ("repeated start", head * 6), ("repeated end", tail * 6)):
            result = detect(sample)
            if result[0] != -1:
                raise AssertionError((name, result))
        print("4 background checks passed")
        for index, file in enumerate(args.speech, 1):
            speech = read_wav(file)
            start, last, stop = detect(speech + tail)
            if not (0 <= start < len(speech) // BLOCK and last >= start and
                    stop == last + DEADLINE and stop < len(speech) // BLOCK + DEADLINE):
                raise AssertionError(("speech", index, start, last, stop))
        print(len(args.speech), "speech starts and two-second endpoints checked")


if __name__ == "__main__":
    main()
