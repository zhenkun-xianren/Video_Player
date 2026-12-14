"""程序 3 松手后的文字选择。按连接隔离，超时不发送第二次结果。"""
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from dataclasses import dataclass
from time import monotonic

import numpy as np
from scipy.signal import sosfiltfilt

# 从收到完整原声 END 起计。原声必须写完才允许向板子确认已保存。
MAX_WAIT = 1.5
PREVIEW_TTL = 5.0
MIN_DRAFT = 2


def words(text):
    return "".join(ch for ch in text if ch.isalnum())


def useful(text):
    return text.strip() if words(text) else ""


@dataclass(frozen=True)
class Preview:
    frames: int
    partials: int
    kind: int
    history: tuple
    timestamp: float

    def matches(self, kind, sent, now):
        return (self.kind == kind and 0 < self.frames <= sent
                and 0 <= now - self.timestamp <= PREVIEW_TTL)


def preserves_prefix(history, candidate):
    """两个连续显示的版本已一致的开头保留到松手，未确认的尾字仍可变化。"""
    if len(history) < 2:
        return True
    left, right = words(history[-2]), words(history[-1])
    count = 0
    for a, b in zip(left, right):
        if a != b:
            break
        count += 1
    return count < MIN_DRAFT or words(candidate).startswith(right[:count])


def choose(displayed, primary, extra=""):
    """已发出文字优先。只有两条整段路径认可同一段延续时才追加。"""
    locked = words(displayed)
    base, alternate = words(primary), words(extra)
    if not locked:
        if base:
            return primary.strip(), "whole"
        return useful(extra), "alternate" if alternate else "silence"
    if base == locked:
        return primary.strip() if primary.strip().startswith(displayed.strip()) else displayed, "confirmed"
    if len(base) > len(locked) and base.startswith(locked) and base == alternate:
        # 按有效字符定位后缀，不用整段候选替换已有的标点和文字。
        n = 0
        for index, ch in enumerate(primary):
            n += ch.isalnum()
            if n == len(locked):
                return displayed.rstrip() + primary[index + 1:], "extend"
    return displayed, "keep_draft"


def recognize(model, pcm, raw, displayed, deadline):
    """整段降噪音频只解码一次。草稿缺尾时，使用带通原声做一次交叉确认。"""
    if monotonic() >= deadline:
        return "", ""
    primary = ""
    if pcm:
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        primary = useful(model.decode(np.pad(samples, (0, 3200))))
    locked, full = words(displayed), words(primary)
    extend = bool(locked and full.startswith(locked) and len(full) > len(locked))
    extra = ""
    if (extend or (not pcm and not locked)) and len(raw) >= 8000 and monotonic() + 0.15 < deadline:
        from voice_adpcm_decoder import _SOS
        samples = np.frombuffer(raw, dtype="<i2").astype(float) / 32768
        filtered = sosfiltfilt(_SOS, samples).astype(np.float32)
        extra = useful(model.decode(np.pad(filtered, (0, 3200))))
    return primary, extra


class FastReview:
    """单独的整段模型和串行队列，超时后不占用流式模型，不再访问板端连接。"""

    def __init__(self, model):
        self.model = model
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="voice-final")

    def process(self, prepare, raw, displayed, deadline, saved):
        enhanced, path, guard = prepare()
        saved.append((path, guard))
        pcm = enhanced.pcm if enhanced is not None else None
        primary, extra = "", ""
        try:
            primary, extra = recognize(self.model, pcm, raw, displayed, deadline)
        except Exception as exc:
            print(f"快速识别异常，保留已显示文字 {exc}", flush=True)
        return primary, extra, path, guard

    def finish(self, prepare, raw, displayed, start, fallback=""):
        deadline = start + MAX_WAIT
        saved = []
        future = self.pool.submit(self.process, prepare, raw, displayed, deadline, saved)
        primary, extra, path, guard = "", "", None, None
        try:
            primary, extra, path, guard = future.result(timeout=max(0, deadline - monotonic()))
            final, reason = choose(displayed, primary, extra)
        except TimeoutError:
            # 此后只允许后台完成文件保存。没有发送回调，不会覆盖屏幕或下一次录音。
            final, reason = useful(displayed or fallback), "timeout"
        except Exception as exc:
            print(f"快速复核异常，沿用草稿 {exc}", flush=True)
            final, reason = useful(displayed or fallback), "fallback"
        if not path and saved:
            path, guard = saved[0]
        decision = dict(displayed=displayed, candidate=primary, alternate=extra, decision=reason,
                        elapsed_ms=round((monotonic() - start) * 1000), limit_ms=round(MAX_WAIT * 1000))
        return final, path, guard, decision

