"""Offline regression for Program 5 subtitles. Never opens a microphone or network."""
import io
import json
from pathlib import Path
import sys
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "voice"))
import voice_chat5 as chat


class Voice:
    def __init__(self, *items):
        self.items = list(items)
        self.bodies = []

    def persona(self, _url):
        return ""

    def request(self, url, path, body, timeout):
        self.bodies.append(body)
        content = json.dumps([dict(action="speak", answer=s) for s in self.items.pop(0)], ensure_ascii=False)
        return io.BytesIO(b"".join((json.dumps({"message": {"content": content[i:i+3]}})+"\n").encode()
                                    for i in range(0, len(content), 3)))


class Captions(unittest.TestCase):
    def ask(self, q, voice, previous=(), prior=None):
        messages = []
        if prior is not None:
            messages += [{"role": "user", "content": prior}, {"role": "assistant", "content": "".join(previous)}]
        messages += [{"role": "user", "content": q}]
        return [x[1] for x in chat.replies(voice, "", messages, threading.Event(), previous)]

    def test_echo(self):
        v = Voice(["1加1等于多少？"], ["1加1等于2。"])
        self.assertEqual(self.ask("你知道1加1等于多少吗？", v), ["1加1等于2。"])
        self.assertEqual(len(v.bodies), 2)

    def test_stale(self):
        v = Voice(["１加１等于多少。"], ["你想问哪个城市的天气？"])
        answer = self.ask("今天是天气。", v, ("1加1等于多少？",), "你知道1加1等于多少吗？")
        self.assertEqual(answer, ["你想问哪个城市的天气？"])
        self.assertEqual(len(v.bodies[-1]["messages"]), 2)

    def test_duplicate_inside_reply(self):
        v = Voice(["可以准备两杯水。", "可以准备两杯水！", "记得带上杯子。"])
        self.assertEqual(self.ask("怎么准备？", v), ["可以准备两杯水。", "记得带上杯子。"])

    def test_repeat_allowed(self):
        v = Voice(["你好呀！"])
        self.assertEqual(self.ask("你好。", v, ("你好呀！",), "你好！"), ["你好呀！"])

    def test_second_failure(self):
        v = Voice(["你吃饭了吗？"], ["你吃饭了吗？"])
        self.assertEqual(self.ask("你吃饭了吗？", v), [chat.APOLOGY])

    def test_cancel(self):
        stop = threading.Event()
        stop.set()
        self.assertFalse(list(chat.replies(Voice(), "", [{"role": "user", "content": "你好"}], stop)))


if __name__ == "__main__":
    unittest.main(verbosity=2)

