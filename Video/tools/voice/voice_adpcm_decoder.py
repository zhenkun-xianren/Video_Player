"""16 kHz 单声道 IMA ADPCM 草稿解码。独立分块，跨网络包保留滤波器状态。"""
import struct

import numpy as np
from scipy.signal import butter, iirnotch, sosfilt, sosfilt_zi, tf2sos

BLOCK_BYTES, SAMPLES = 164, 320
STEPS = (
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21,
    23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
    73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209,
    230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658,
    724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
    2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484,
    7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350,
    22385, 24623, 27086, 29794, 32767
)
ADJUST = (-1, -1, -1, -1, 2, 4, 6, 8)


def decode_blocks(payload):
    """返回等长 PCM16，先低半字节。每块的首个采样以原值发送。"""
    if not payload or len(payload) % BLOCK_BYTES:
        raise ValueError("ADPCM 草稿长度无效")
    pcm = np.empty(len(payload) // BLOCK_BYTES * SAMPLES, dtype="<i2")
    pos = 0
    for offset in range(0, len(payload), BLOCK_BYTES):
        pred, index, reserved = struct.unpack_from("<hBB", payload, offset)
        if index > 88 or reserved or payload[offset + BLOCK_BYTES - 1] & 0xf0:
            raise ValueError("ADPCM 块头或填充无效")
        pcm[pos] = pred
        pos += 1
        for i in range(SAMPLES - 1):
            code = (payload[offset + 4 + i // 2] >> (4 * (i & 1))) & 15
            step = STEPS[index]
            diff = (step >> 3) + (step if code & 4 else 0)
            diff += (step >> 1 if code & 2 else 0) + (step >> 2 if code & 1 else 0)
            pred = min(32767, max(-32768, pred + (-diff if code & 8 else diff)))
            index = min(88, max(0, index + ADJUST[code & 7]))
            pcm[pos] = pred
            pos += 1
    return pcm


# 此前在 ESP32 运行的预览带通和板上窄带干扰抑制。完整 WAV 与最终复核不走这条路径。
_TONES = (94, 116.4, 174.6, 188, 232.8, 282, 291, 349.2, 376, 407.4, 466, 470,
          523.8, 564, 582, 640.2, 658, 815, 873, 931.2, 989.4, 1047.6)
_SOS = np.vstack([butter(2, (170, 3700), "bandpass", fs=16000, output="sos"),
                  *(tf2sos(*iirnotch(f, f / 12, fs=16000)) for f in _TONES)])
_ZI = sosfilt_zi(_SOS)


class Decoder:
    def __init__(self):
        self.state = None

    def decode(self, payload):
        samples = decode_blocks(payload).astype(np.float32) / 32768
        if self.state is None:
            self.state = _ZI * samples[0]
        filtered, self.state = sosfilt(_SOS, samples, zi=self.state)
        return filtered.astype(np.float32)

    def close(self):
        self.state = None

