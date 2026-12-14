"""本机 VST1 回归。在临时目录对比同份 PCM 的原声、降噪、复核和错误路径，完全不访问麦克风。"""
import argparse
import json
from pathlib import Path
import socket
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import wave
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "voice"))
import voice_service as vs


class TestUtterance:
    """以原样字节隔离协议测试，另可用 --real 验证真实降噪和识别。"""

    def __init__(self, models, rate, board=False):
        assert board
        self.rate, self.samples = rate, 0
        self.chunks = []

    def accept(self, samples):
        self.samples += len(samples)
        return "草稿" if self.samples == 480 else ""

    def denoise_board(self, pcm):
        return SimpleNamespace(pcm=bytes(pcm))

    def finish_board(self, enhanced, pcm, deadline):
        assert enhanced.pcm == pcm
        return "完整"


def read_wav(path):
    with wave.open(str(path), "rb") as audio:
        assert (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) == (1, 2, vs.BOARD_RATE)
        return audio.readframes(audio.getnframes())


def replies(sock):
    parser = vs.Frames()
    while data := sock.recv(4096):
        yield from parser.read(data)


def exchange(server, session, profile, pcm, fault=None, paced=False, draft_stats=None):
    request = lambda n, kind, data=b"", code=0: vs.frame(session, n, kind, data, code)
    with socket.create_connection(server.server_address, timeout=45) as sock:
        answer = replies(sock)
        if profile == 3:
            probes = [request(i, vs.PROBE, vs.PROBE_PAYLOAD) for i in range(10)]
            sock.sendall(b"".join(probes))
            if fault == "bad_probe":
                sock.sendall(request(11, vs.PROBE, vs.PROBE_PAYLOAD))
                assert next(answer, None) is None
                return
        meta = vs.DRAFT_STATS.pack(*draft_stats) if draft_stats is not None else b""
        sock.sendall(request(0, vs.BEGIN, meta, code=profile))
        ready_code = vs.voice_peak_guard.VERSION if session == vs.SELF_TEST else 0
        assert next(answer) == (session, 0, vs.READY, ready_code, b"")
        if fault == "cancel":
            sock.sendall(request(1, vs.CANCEL))
            assert next(answer, None) is None
            return
        chunks = [pcm[pos:pos+960] for pos in range(0, len(pcm), 960)]
        seq = 1
        start = time.monotonic()
        for pos in range(0, len(chunks), 10):
            if paced:
                due = start + min((pos + 10) * 0.030, len(pcm) / 32000)
                time.sleep(max(0.0, due - time.monotonic()))
            batch = b""
            for chunk in chunks[pos:pos+10]:
                batch += request(seq, vs.PCM, chunk)
                seq += 1
            if fault == "skip":
                batch = request(2, vs.PCM, chunks[0])
            elif fault == "repeat":
                batch = request(1, vs.PCM, chunks[0]) * 2
            elif fault == "frame_crc":
                batch = batch[:23] + bytes([batch[23] ^ 1]) + batch[24:980]
            elif fault == "short_middle":
                batch = request(1, vs.PCM, chunks[0][:80]) + request(2, vs.PCM, chunks[1])
            sock.sendall(batch[:11])
            sock.sendall(batch[11:])
            if fault in ("skip", "repeat", "frame_crc", "short_middle"):
                break
        else:
            count = len(pcm) // 2 + (fault == "count")
            crc = zlib.crc32(pcm) ^ (fault == "summary_crc")
            live = len(pcm) // 9600 * 10 if profile in (2, 4, 5, 6) else 0
            if profile in vs.HYBRID_CODES:
                live = len(pcm) // (2 * vs.DRAFT_SAMPLES)
            summary = vs.SUMMARY.pack(count, crc, live) if profile and fault != "no_summary" else b""
            sock.sendall(request(seq, vs.END, summary))
        for n, (sid, index, kind, status, payload) in enumerate(answer, 1):
            assert sid == session and index == n
            if kind == vs.PARTIAL:
                continue
            if fault:
                assert kind == vs.ERROR and status == vs.INCOMPLETE, (kind, status)
                return
            assert kind in (vs.FINAL, vs.SILENCE) and status == vs.RECORDING_SAVED
            return payload.decode("utf8")
        raise AssertionError("未收到最终帧")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--real", type=Path, help="同一份历史板载 WAV，带实际识别和降噪")
    ap.add_argument("--root", type=Path, default=Path("D:/desktop/Qwen 3B Q4/voice-local"))
    args = ap.parse_args()
    review = None
    if args.real:
        pcm = read_wav(args.real)
        denoise, decode, warmup, review = vs.load_board_processing(vs.DEFAULT_DENOISE_DIR)
        assert denoise and decode and review
        models = vs.Models(args.root, denoise, decode, warmup, review)
        profiles = (1, 4)
    else:
        vs.Utterance = TestUtterance
        pcm = bytes(range(256)) * 2500
        assert len(pcm) == 640000
        models = SimpleNamespace(prepare_board=lambda: None)
        profiles = range(7)
    try:
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp)
            log = target / "传输诊断.jsonl"
            vault, cleaned = target / "raw", target / "denoised"
            lock = threading.Lock()
            with vs.VoiceServer(("127.0.0.1", 0), models, None, lock, vault, denoised_dir=cleaned) as server:
                threading.Thread(target=server.serve_forever, daemon=True).start()
                try:
                    previous = None
                    for p in profiles:
                        text = exchange(server, 70 + p, p, pcm, paced=args.real and p == 4)
                        assert lock.acquire(timeout=1)
                        lock.release()
                        if p == 0:
                            assert not log.exists() and read_wav(next(vault.glob("*.wav"))) == pcm
                            continue
                        row = json.loads(log.read_text(encoding="utf8").splitlines()[-1])
                        assert row["mode"] == vs.PROFILES[p] and text == row["text"]
                        if args.real:
                            assert row["load_ok"]
                        assert row["probe_frames"] == (10 if p == 3 else 0)
                        assert row["pcm_frames"] == (len(pcm) + 959) // 960
                        assert row["samples"] * 2 == len(pcm) and read_wav(row["raw"]) == pcm
                        enhanced = read_wav(row["denoised"])
                        assert len(enhanced) == len(pcm)
                        if previous is not None:
                            assert enhanced == previous[0], "相同 PCM 的整段降噪不同"
                            assert text == previous[1], "同一份样本的最终文字不同"
                            print("同源最终文字一致", text == previous[1])
                        previous = enhanced, text
                        print("PASS", row["mode"], "origin + enhanced", len(pcm), row["crc32"], text)
                    if not args.real:
                        for i, fault in enumerate(("skip", "repeat", "frame_crc", "short_middle", "count",
                                                   "summary_crc", "no_summary", "bad_probe", "cancel")):
                            exchange(server, 300 + i, 3 if fault == "bad_probe" else 4, pcm[:9722], fault)
                            assert lock.acquire(timeout=1)
                            lock.release()
                            assert len(list(vault.glob("*.wav"))) == len(profiles)
                            assert len(list(cleaned.glob("*.wav"))) == len(profiles)
                            assert len(log.read_text(encoding="utf8").splitlines()) == 6
                            print("PASS rejected / no files", fault)
                finally:
                    server.shutdown()
    finally:
        if review:
            review.close()


if __name__ == "__main__":
    main()

