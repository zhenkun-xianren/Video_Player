"""Local command and HTTP regression tests. No model or computer microphone required."""
from pathlib import Path
from urllib.request import urlopen
import json
import threading
import unittest

from server import PreviewServer
from wardrobe import clean_asr, command


class WardrobeTests(unittest.TestCase):
    def test_cycle(self):
        current='normal'
        for text,want in zip(('请换装','七宫，请换装。','再换一套衣服','换下一套'),
                             ('winter','summer','pajamas','normal')):
            current=command(text,current)
            self.assertEqual(current,want)

    def test_target_and_auto(self):
        for text,want in [('换成日常装','normal'),('请换一套冬装','winter'),
                          ('穿上夏装','summer'),('七宫换上睡衣','pajamas'),
                          ('恢复自动换装','auto'),('按天气换装','auto')]:
            self.assertEqual(command(text,'normal'),want)

    def test_avoid_accidental_change(self):
        for text in ['先别换装','请不要换装','请换装是什么意思','她换衣服了','我穿什么衣服',
                     '换装功能怎么用','我没说请换装','请换妆','晚安','我穿了冬装','请换装翻译成英文']:
            self.assertIsNone(command(text,'winter'))
        for text in ['求换装。','七公请换装。','请换妆！','请换庄']:
            self.assertEqual(command(clean_asr(text),'winter'),'summer')
        self.assertEqual(clean_asr('我要求换装吗？'),'我要求换装吗？')

    def test_http_isolation(self):
        with PreviewServer(0,Path('.')) as srv:
            srv.environment.ready.set()
            worker=threading.Thread(target=srv.serve_forever,daemon=True)
            worker.start()
            def turn(t,manual=None):
                raw=json.dumps(dict(text=t,voice=False,outfit='normal',manualOutfit=manual)).encode()
                with urlopen(f'http://127.0.0.1:{srv.server_port}/api/turn',raw) as response:
                    evts=[json.loads(line) for line in response]
                self.assertEqual(evts[-1]['event'],'done')
                return evts
            try:
                r=turn('请换装')
                self.assertEqual([e['event'] for e in r],['text','done'])
                self.assertEqual(r[0]['motion']['wardrobe'],'winter')
                self.assertEqual(turn('请换装','winter')[0]['motion']['wardrobe'],'summer')
                self.assertEqual(turn('几点了','summer')[0]['motion']['outfit'],'summer')
                self.assertEqual(turn('几点了')[0]['motion']['outfit'],'normal')
                self.assertEqual(turn('换成睡衣')[0]['motion']['action'],'wave')
                self.assertEqual(turn('晚安','summer')[0]['motion']['action'],'bed')
                r=turn('恢复自动换装','summer')
                self.assertEqual(r[0]['motion']['wardrobe'],'auto')
                self.assertEqual(r[0]['motion']['outfit'],'normal')
                self.assertIsNone(srv._voice)
            finally:
                srv.shutdown()
