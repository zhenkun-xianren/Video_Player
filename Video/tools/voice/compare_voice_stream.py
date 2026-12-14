"""只读比对程序 3 的板载原声。约定讲话前后各静音两秒，避开按键声。"""
import argparse
import json
import math
from pathlib import Path
import wave
import zlib
import numpy as np
from scipy.signal import find_peaks

RATE = 16000
LOG = Path("D:/desktop/视频播放器/语音存储文件/传输诊断.jsonl")


def samples(path):
    with wave.open(str(path), "rb") as w:
        if (w.getsampwidth(), w.getnchannels(), w.getframerate()) != (2, 1, RATE):
            raise ValueError(f"WAV 不是板载单声道 16 kHz PCM16 {path}")
        pcm = w.readframes(w.getnframes())
        if len(pcm) != w.getnframes() * 2:
            raise ValueError(f"WAV 尾部缺失 {path}")
    return np.frombuffer(pcm, "<i2").astype(float), f"{zlib.crc32(pcm):08X}"


def ac(block):
    return block - np.mean(block)


def level(x):
    return 20 * math.log10(max(1e-12, np.sqrt(np.mean(x * x)) / 32768))


def peaks(x):
    ix = find_peaks(-x, height=8000, distance=60)[0]
    return len(ix), round(float(np.median(np.diff(ix))) / 16, 3) if len(ix) > 1 else None


def short_bursts(x):
    """辅助观察较小的周期性干扰。逐段去直流，按 10 ms 电平筛选，不预设发包相位。"""
    n = RATE // 100
    size = len(x) // n
    if size < 3:
        return {}
    blocks = x[:size*n].reshape(size, n)
    db = 20 * np.log10(np.maximum(blocks.std(axis=1), 1) / 32768)
    median = float(np.median(db))
    peaks_at = find_peaks(db, height=median + 5.0, distance=20)[0]
    # 独立检查负峰时序。200 ms 内只保留最大的一次，避免把同一批中的多个尖峰重复计数。
    dips = find_peaks(-ac(x), height=4500, distance=RATE // 5)[0]
    def interval_ms(indices, units):
        return round(float(np.median(np.diff(indices))) * units, 3) if len(indices) > 1 else None
    return dict(block_median_dbfs=round(median, 3), block_max_dbfs=round(float(db.max()), 3),
                short_bursts=len(peaks_at), short_burst_ms=(peaks_at * 10).tolist(),
                burst_median_gap_ms=interval_ms(peaks_at, 10),
                dip_groups=len(dips), dip_median_gap_ms=interval_ms(dips, 1000 / RATE),
                dip_ms=np.round(dips * 1000 / RATE, 3).tolist())


def measure(path, *, front_only=False):
    x, crc = samples(path)
    if not x.size:
        raise ValueError("原声为空")
    n, spacing = peaks(ac(x))
    result = dict(samples=len(x), crc32=crc, duration_s=round(len(x) / RATE, 4),
                  ac_rms=round(float(np.std(x)), 2), negative_peaks=n, median_gap_ms=spacing,
                  clipped=int(np.count_nonzero((x <= -32768) | (x >= 32767))))
    if len(x) >= 4 * RATE:
        lo, hi = int(0.35 * RATE), int(1.65 * RATE)
        a, b = ac(x[lo:hi]), ac(x[-hi:-lo])
        quiet = a if front_only else np.concatenate([a, b])
        result.update(quiet_window="front" if front_only else "both", quiet_dbfs=round(level(quiet), 3),
                      first_dbfs=round(level(a), 3), last_dbfs=round(level(b), 3),
                      quiet_negative_peaks=peaks(a)[0] + (0 if front_only else peaks(b)[0]))
    return result


def compare(rows, *, front_only=False):
    baseline = None
    for item in rows:
        if item["mode"] == "A":
            baseline = None
        if not item.get("raw"):
            yield dict(mode=item["mode"], time=item["time"], error="原声未保存，无法比对")
            continue
        row = dict(item)
        raw = measure(item["raw"], front_only=front_only)
        if any(row[k] != raw[k] for k in ("crc32", "samples")):
            raise ValueError(f"电脑原声与板上记录不符 {row['raw']}")
        row["metrics"] = raw
        # 只观察原声。降噪和动态增益会放大语音，也会改变短时电平。
        row["raw_bursts"] = short_bursts(samples(item["raw"])[0])
        if row.get("denoised"):
            row["clean_metrics"] = measure(row["denoised"], front_only=front_only)
        if item["load_ok"] and "quiet_dbfs" in raw:
            if item["mode"] == "A":
                baseline = row
            if baseline:
                ref = baseline["metrics"]
                row["reference"] = baseline["raw"]
                row["quiet_delta_db"] = round(raw["quiet_dbfs"] - ref["quiet_dbfs"], 3)
                row["within_2db"] = row["quiet_delta_db"] <= 2
                row["no_quiet_spikes"] = raw["quiet_negative_peaks"] == 0
        yield row


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--log", type=Path, default=LOG)
    ap.add_argument("--wav", type=Path, nargs="+", help="单独测量 WAV，不作为配对的静音对照")
    ap.add_argument("--last", type=int, default=12)
    ap.add_argument("--front-only", action="store_true", help="尾部仍有语音时，整组都只取开头 0.35 至 1.65 秒")
    ap.add_argument("--reference-session", help="指定已确认的 A 会话，跳过后续误触的 A 录音")
    args = ap.parse_args()
    if args.wav:
        rows = [dict(wav=str(p), **measure(p, front_only=args.front_only)) for p in args.wav]
    elif not args.log.exists():
        print("尚无手动录音记录。")
        return
    else:
        lines = [json.loads(s) for s in args.log.read_text(encoding="utf8").splitlines() if s.strip()]
        if args.reference_session:
            refs = [i for i, row in enumerate(lines) if row["mode"] == "A" and
                    row["session"].lower() == args.reference_session.lower()]
            if len(refs) != 1:
                ap.error("指定的 A 档会话不存在或不唯一")
            pos = refs[0]
            lines = [lines[pos]] + [row for row in lines[pos + 1:] if row["mode"] != "A"]
        selected = max(0, len(lines) - args.last)
        while selected > 0 and selected < len(lines) and lines[selected]["mode"] != "A":
            selected -= 1
        rows = list(compare(lines[selected:], front_only=args.front_only))[-args.last:]
    for row in rows:
        print(json.dumps(row, ensure_ascii=False))


if __name__ == "__main__":
    main()

