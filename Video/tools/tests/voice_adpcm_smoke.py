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
        assert reason == 2 and count == 48
        payload = buf[2:2 + count * 164]
        assert len(payload) == count * 164
        buf = buf[2 + len(payload):]
        batches.append((reason, count, payload))
        sent += count
        pauses += reason == 1
        deadlines += reason == 2
    assert 0 <= len(pcm) // 640 - sent < 48
    print("ADPCM", len(pcm), "->", sent * 164, "bytes, batches", [(r, n) for r, n, _ in batches])
    return batches, (sent, pauses, deadlines, 0)


def preview(server, sid, batches):
    sent = 0
    with socket.create_connection(server.server_address, timeout=10) as sock:
        for reason, n, data in batches:
            burst = bytearray()
            for i in range(0, n, 6):
                part = data[i*164:(i+6)*164]
                burst.extend(vs.frame(sid, sent + i, vs.PREVIEW_ADPCM, part, reason))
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
    ap.add_argument("--expected-guarded", type=Path, help="与已确认的短峰试听 WAV 逐样本比较")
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
        # 只在测试进程记录进入最终复核的精确字节，确认与保存的 WAV 一致。
        reviewed = []
        original_utterance = vs.Utterance

        class TracedUtterance(original_utterance):
            def denoise_board(self, raw_pcm):
                enhanced = super().denoise_board(raw_pcm)
                reviewed.append((enhanced, bytes(raw_pcm)))
                return enhanced

        vs.Utterance = TracedUtterance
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
                    preview(server, vs.SELF_TEST, batches[:1])
                    exchange(server, vs.SELF_TEST, vs.ADPCM_HYBRID, b"", fault="cancel",
                             draft_stats=(48, 0, 1, 0))
                    assert not server.probes and not server.drafts
                    n = preview(server, 701, batches)
                    assert not list(base.rglob("*.wav")) and not log.exists()
                    snap = server.drafts[("127.0.0.1", 701)]
                    assert (snap.frames, snap.partials) == (meta[0], n)
                    if not args.real:
                        for bad in (vs.frame(706, 0, vs.PREVIEW_ADPCM, b"x"*984, 2),
                                    vs.frame(702, 1, vs.PREVIEW_ADPCM, b"x"*164, 1),
                                    vs.frame(703, 0, vs.PREVIEW_ADPCM, b"x"*163, 1),
                                    vs.frame(704, 0, vs.PREVIEW_ADPCM, b"x"*164, 3)):
                            with socket.create_connection(server.server_address, timeout=3) as sock:
                                sock.sendall(bad)
                                assert next(replies(sock), None) is None
                        for bad in ("summary_crc", "frame_crc", "skip", "repeat", "no_summary", "cancel"):
                            exchange(server, 705, vs.ADPCM_HYBRID, pcm[:9740], fault=bad, draft_stats=(0, 0, 0, 2))
                            assert lock.acquire(timeout=1)
                            lock.release()
                        assert not list(base.rglob("*.wav")) and not log.exists()
                    guarded = None
                    cases = [(701, vs.ADPCM_HYBRID, meta), (707, 1, None)]
                    if not args.real:
                        cases.append((708, vs.ADPCM_HYBRID, (0, 0, 0, 3)))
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
                        limit = 2 * vs.BOARD_RATE * vs.MAX_SECONDS
                        assert len(enhanced) == (min(limit, len(pcm)) if args.real else len(pcm))
                        if args.real:
                            checked, original = reviewed.pop(0)
                            assert original == pcm
                            if sid == 701:
                                assert row["fast_review"]["decision"] not in ("timeout", "fallback")
                                if row["draft_history"]:
                                    assert vs.spoken_chars(text).startswith(vs.spoken_chars(row["draft_history"][-1]))
                                assert "fast_review" in row
                                assert row["peak_guard"]["state"] == "ok"
                                guarded = enhanced, row["peak_guard"]["events"], text
                                if args.expected_guarded:
                                    assert read_wav(args.expected_guarded) == enhanced
                                    print("PASS approved audition PCM identical")
                            else:
                                assert "peak_guard" not in row
                                expected, events = vs.voice_peak_guard.protect(
                                    pcm[:len(enhanced)], checked, batches=meta[2],
                                    batch_samples=vs.ADPCM_BATCH * vs.DRAFT_SAMPLES,
                                )
                                assert guarded[:2] == (expected.pcm, events)
                                print("Compare V17 and base texts", repr(guarded[2]), repr(text))
                                assert checked.pcm == enhanced
                        else:
                            assert enhanced == pcm and text == "完整"
                        print("PASS", sid, row["mode"], "PCM CRC32", row["crc32"], "enhanced",
                              hashlib.sha256(enhanced).hexdigest(), "text", text)
                    print("PASS raw and saved audio exact, V17 guard isolated from baseline")
                finally:
                    server.shutdown()
    finally:
        if review:
            review.close()


if __name__ == "__main__":
    main()
