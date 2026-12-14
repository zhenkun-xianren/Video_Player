"""One in-memory Silero detector per active browser microphone."""
import threading
import time


class Detectors:
    def __init__(self, path):
        self.model = str(path / 'silero_vad.onnx')
        self.streams = {}
        self.lock = threading.Lock()

    def feed(self, key, pcm):
        import numpy as np
        import sherpa_onnx as so
        if not key or not pcm or len(pcm)>16384 or len(pcm)%1024:
            raise ValueError('检测音频须为完整的 512 点采样帧')
        with self.lock:
            now = time.monotonic()
            self.streams = {k:v for k,v in self.streams.items() if now-v[0]<15}
            if key not in self.streams:
                if len(self.streams)>=8:
                    self.streams.pop(next(iter(self.streams)))
                cfg = so.VadModelConfig()
                cfg.sample_rate = 16000
                cfg.num_threads = 1
                v = cfg.silero_vad
                v.model = self.model
                v.threshold = .4
                v.min_speech_duration = .15
                v.min_silence_duration = 2.0
                v.max_speech_duration = 19
                vad = so.VoiceActivityDetector(cfg,buffer_size_in_seconds=25)
            else:
                vad = self.streams[key][1]
            self.streams[key] = (now,vad)
            a = np.frombuffer(pcm,dtype='<i2').astype(np.float32)/32768
            heard = False
            for frame in a.reshape(-1,512):
                vad.accept_waveform(frame)
                heard |= vad.is_speech_detected()
                if not vad.empty():
                    del self.streams[key]
                    return {'heard':True,'end':True}
            return {'heard':heard,'end':False}
