"""低带宽草稿的独立解码器。仅预览连接需要本机 Opus 库。"""
import ctypes as c
from functools import lru_cache
from pathlib import Path

import numpy as np

SAMPLES = 320
PACKET_BYTES = 40


@lru_cache(maxsize=1)
def library():
    dll = c.CDLL(str(Path(__file__).with_name("voice_opus.dll")))
    dll.opus_decoder_create.argtypes = [c.c_int32, c.c_int, c.POINTER(c.c_int)]
    dll.opus_decoder_create.restype = c.c_void_p
    dll.opus_decode.argtypes = [c.c_void_p, c.c_char_p, c.c_int32, c.POINTER(c.c_int16), c.c_int, c.c_int]
    dll.opus_decode.restype = c.c_int
    dll.opus_decoder_destroy.argtypes = [c.c_void_p]
    dll.opus_decoder_destroy.restype = None
    return dll


class Decoder:
    """每段录音持有独立解码状态，禁止丢帧补偿和写入正式录音。"""

    def __init__(self):
        self.dll = library()
        err = c.c_int()
        self.handle = self.dll.opus_decoder_create(16000, 1, c.byref(err))
        if not self.handle or err.value:
            self.close()
            raise ValueError(f"草稿解码器初始化失败 {err.value}")

    def decode(self, payload):
        if not self.handle or not payload or len(payload) % PACKET_BYTES:
            raise ValueError("Opus 草稿长度无效")
        pcm = np.empty(len(payload) // PACKET_BYTES * SAMPLES, dtype=np.int16)
        for i, pos in enumerate(range(0, len(payload), PACKET_BYTES)):
            target = pcm[i * SAMPLES:].ctypes.data_as(c.POINTER(c.c_int16))
            n = self.dll.opus_decode(self.handle, payload[pos:pos+PACKET_BYTES], PACKET_BYTES,
                                     target, SAMPLES, 0)
            if n != SAMPLES:
                raise ValueError("Opus 草稿解码失败")
        return pcm.astype(np.float32) / 32768

    def close(self):
        if self.handle:
            self.dll.opus_decoder_destroy(self.handle)
            self.handle = None
