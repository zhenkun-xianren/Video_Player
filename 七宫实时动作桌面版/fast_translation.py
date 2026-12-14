"""Local short-sentence translation with a fallback to the chat model."""

import json
import re
import shutil
import subprocess
import threading
import time
from queue import Empty, Queue


SIMPLE_INVITATION = re.compile(
    r"(?:我们|咱们)(?:可以)?(?:先|一起)?"
    r"(?:去|来|出去|到|看看|坐下|休息|走走)[\u4e00-\u9fff]{0,14}[。！!]?"
)
COMPLEX_CHINESE = re.compile(r"魔王|七宫|冒险|还是|要不要|只要|除非|等到|出去[再就]|了[再就]")
KANA = re.compile(r"[ぁ-ゖァ-ヺ]")
WRONG_OUTPUT = re.compile(r"[a-zA-Z]{2,}|悪魔の王|キング|リスクを冒|[这们吗啦么让个帮说还为对给边见没别欢难顶图书听译]")


class FastTranslation:
    def __init__(self, script, models):
        self.script = script
        self.models = models
        self.node = shutil.which("node") if (models / "bergamot" / "translator.js").is_file() else None
        self.process = None
        self.responses = None
        self.retry_at = 0

    @staticmethod
    def read_responses(process, responses):
        try:
            for line in process.stdout:
                try:
                    message = json.loads(line)
                except ValueError:
                    continue
                if isinstance(message, dict):
                    responses.put(message)
        finally:
            responses.put(None)

    def translate(self, text):
        if not self.node or time.monotonic() < self.retry_at:
            return ""
        text = text.strip()
        if not SIMPLE_INVITATION.fullmatch(text) or COMPLEX_CHINESE.search(text):
            return ""
        try:
            if self.process is None or self.process.poll() is not None:
                self.process = subprocess.Popen(
                    [self.node, str(self.script), str(self.models)],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                    text=True, encoding="utf-8", bufsize=1,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                self.responses = Queue()
                threading.Thread(target=self.read_responses, args=(self.process, self.responses),
                                 daemon=True).start()
            self.process.stdin.write(json.dumps({"text": text}, ensure_ascii=False) + "\n")
            self.process.stdin.flush()
            result = self.responses.get(timeout=5)
            if result is None or result.get("error"):
                raise OSError("本地翻译进程未返回译文。")
            translated = result.get("text", "").strip()
            if KANA.search(translated) and not WRONG_OUTPUT.search(translated):
                return translated
            return ""
        except (OSError, Empty, ValueError):
            if self.process is not None:
                try:
                    self.process.terminate()
                    self.process.wait(timeout=1)
                except (OSError, subprocess.TimeoutExpired):
                    pass
            self.process = None
            self.retry_at = time.monotonic() + 30
            return ""
