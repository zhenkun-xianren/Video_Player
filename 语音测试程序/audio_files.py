"""读取和保存板端的无损、单声道 PCM WAV。"""

from datetime import datetime
import os
from pathlib import Path
import tempfile
import wave
import zlib

from swd_link import MAX_SAMPLES, RATE


def read_wav(path):
    with wave.open(str(path), "rb") as wav:
        data = (wav.getnchannels(), wav.getsampwidth(), wav.getframerate(), wav.getcomptype())
        if data != (1, 2, RATE, "NONE") or not 0 < wav.getnframes() <= MAX_SAMPLES:
            raise ValueError("只支持板载测试使用的 16 kHz、16 位单声道 WAV。")
        count = wav.getnframes()
        pcm = wav.readframes(count)
        if len(pcm) != 2 * count:
            raise ValueError("WAV 文件缺少 PCM 样本。")
    return pcm


def find_saved(directory, recording):
    identity, count, crc = recording
    for path in directory.glob(f"*_{identity:08X}_{crc:08X}.wav"):
        try:
            pcm = read_wav(path)
        except (OSError, EOFError, ValueError, wave.Error):
            continue
        if len(pcm) == 2 * count and zlib.crc32(pcm) == crc:
            return path
    return None


def write_pcm_wav(stream, pcm):
    with wave.open(stream, "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        wav.writeframes(pcm)


def save_wav(directory, recording, pcm):
    identity, count, crc = recording
    if len(pcm) != count * 2 or zlib.crc32(pcm) != crc:
        raise ValueError("保存前的 PCM 长度或 CRC32 校验失败。")
    directory.mkdir(parents=True, exist_ok=True)
    existing = find_saved(directory, recording)
    if existing is not None:
        return existing

    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")[:-3]
    path = directory / f"板载录音_{timestamp}_{identity:08X}_{crc:08X}.wav"
    fd, name = tempfile.mkstemp(dir=directory, prefix=".recording-", suffix=".tmp")
    temp = Path(name)
    try:
        with os.fdopen(fd, "wb") as output:
            write_pcm_wav(output, pcm)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
    return path
