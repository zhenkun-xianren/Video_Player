"""本机重放 WAV，对照 ESP 草稿、完整原声、整段降噪和最终文本。仅使用临时目录。"""
import argparse
import hashlib
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
from types import SimpleNamespace

from voice_stream_smoke import exchange, read_wav, replies, TestUtterance, vs


def encode(encoder, pcm):
    buf = subprocess.run([str(encoder)], input=pcm, stdout=subprocess.PIPE, check=True).stdout
    sent = pauses = deadlines = 0
    batches = []
    while buf:
        reason, count = buf[:2]
        assert reason in (1, 2) and 15 <= count <= 72
        assert reason == 1 or count == 72
        payload = buf[2:2 + count * 40]
        assert len(payload) == count * 40
        buf = buf[2 + len(payload):]
        batches.append((reason, count, payload))
        sent += count
        pauses += reason == 1
        deadlines += reason == 2
    assert 0 <= len(pcm) // 640 - sent < 72
    print("Opus", len(pcm), "->", sent * 40, "bytes, batches", [(r, n) for r, n, _ in batches])
    return batches, (sent, pauses, deadlines, 0)


def preview(server, sid, batches):
    sent = 0
    with socket.create_connection(server.server_address, timeout=10) as sock:
        for reason, n, data in batches:
            burst = bytearray()
            for i in range(0, n, 24):
                part = data[i*40:(i+24)*40]
                burst.extend(vs.frame(sid, sent + i, vs.PREVIEW_OPUS, part, reason))
            sock.sendall(burst)
            sent += n
        sock.shutdown(socket.SHUT_WR)
        updates = []
        for idx, (s, seq, kind, code, payload) in enumerate(replies(sock)):
            assert (s, seq, kind, code) == (sid, idx, vs.PARTIAL, 0)
            updates.append(payload.decode("utf8"))
        print("Draft updates", updates)
    return len(updates)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("encoder", type=Path)
    ap.add_argument("wav", type=Path)
    ap.add_argument("--real", action="store_true")
    ap.add_argument("--root", type=Path, default=Path("D:/desktop/Qwen 3B Q4/voice-local"))
    args = ap.parse_args()
    pcm = read_wav(args.wav)
    batches, meta = encode(args.encoder, pcm)
    assert batches
    review = None
    if args.real:
        denoise, decode, warmup, review = vs.load_board_processing(vs.DEFAULT_DENOISE_DIR)
        assert denoise and decode and review
        models = vs.Models(args.root, denoise, decode, warmup, review)
    else:
        vs.Utterance = TestUtterance
        models = SimpleNamespace(prepare_board=lambda: None)
    try:
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            log = base / "传输诊断.jsonl"
            lock = threading.Lock()
            with vs.VoiceServer(("127.0.0.1", 0), models, None, lock, base / "raw",
                                denoised_dir=base / "clean") as server:
                threading.Thread(target=server.serve_forever, daemon=True).start()
                try:
                    n = preview(server, 701, batches)
                    assert not list(base.rglob("*.wav")) and not log.exists()
                    assert server.drafts[("127.0.0.1", 701)] == (meta[0], n)
                    if not args.real:
                        for bad in (vs.frame(702, 1, vs.PREVIEW_OPUS, b"x"*40, 1),
                                    vs.frame(703, 0, vs.PREVIEW_OPUS, b"x"*39, 1),
                                    vs.frame(704, 0, vs.PREVIEW_OPUS, b"x"*40, 3)):
                            with socket.create_connection(server.server_address, timeout=3) as sock:
                                sock.sendall(bad)
                                assert next(replies(sock), None) is None
                        for bad in ("summary_crc", "frame_crc", "skip", "repeat", "no_summary", "cancel"):
                            exchange(server, 705, vs.HYBRID, pcm[:9740], fault=bad, draft_stats=(0, 0, 0, 2))
                            assert lock.acquire(timeout=1)
                            lock.release()
                        assert not list(base.rglob("*.wav")) and not log.exists()
                    baseline = None
                    cases = [(701, vs.HYBRID, meta), (707, 1, None)]
                    if not args.real:
                        cases.append((708, vs.HYBRID, (0, 0, 0, 3)))
                    for sid, profile, stats in cases:
                        text = exchange(server, sid, profile, pcm, draft_stats=stats)
                        assert lock.acquire(timeout=1)
                        lock.release()
                        row = json.loads(log.read_text(encoding="utf8").splitlines()[-1])
                        assert row["mode"] == vs.PROFILES[profile] and row["text"] == text
                        assert row["load_ok"] == (sid != 708)
                        assert read_wav(row["raw"]) == pcm
                        if sid == 701:
                            assert row["decoded_frames"] == meta[0] and row["preview_partials"] == n
                        enhanced = read_wav(row["denoised"])
                        assert len(enhanced) == len(pcm)
                        if baseline is None:
                            baseline = enhanced, text
                        assert baseline == (enhanced, text)
                        print("PASS", sid, row["mode"], "PCM CRC32", row["crc32"], "enhanced",
                              hashlib.sha256(enhanced).hexdigest(), "text", text)
                    print("PASS preview isolated, original exact, same whole-recording enhancement and text")
                finally:
                    server.shutdown()
    finally:
        if review:
            review.close()


if __name__ == "__main__":
    main()
