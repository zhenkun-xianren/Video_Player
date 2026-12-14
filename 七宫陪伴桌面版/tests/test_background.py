"""Voice and text command policy, without an actual microphone or weather access."""
from pathlib import Path
from urllib.request import Request, urlopen
from unittest.mock import Mock
import json
import threading
import unittest

import backdrop
from server import PreviewServer


class BackgroundCommands(unittest.TestCase):
    def test_known_targets(self):
        commands = {
            '7宫请把背景换成星空。': 'night', '7公。\n换成晚上的背景。': 'night',
            '七宫，请把背景换成星空。': 'night', '换个日出的背景': 'dawn',
            '改成白天背景': 'day', '请切换到黄昏': 'dusk', '换成冬景': 'winter',
            '背景设置为卧室': 'bedroom', '把背景换成下雪的': 'snow',
            '夏天的背景': 'heat', '给我换张雨天的背景吧': 'rain', '切换到刮风场景': 'wind',
            '请切换背景': 'next', '下一张背景': 'next', '切换到上一个背景': 'prev',
            '背景跟随天气': 'auto', '恢复自动背景': 'auto', '切回默认场景': 'auto',
            '当前的背景是什么': 'current', '有哪些背景': 'list',
            '把背景换成海底': 'unsupported',
        }
        for text, expected in commands.items():
            with self.subTest(text=text):
                self.assertEqual(backdrop.parse(text), expected)
        for key, (name, *_) in backdrop.SCENES.items():
            self.assertEqual(backdrop.parse('请换成' + name + '背景'), key)
            self.assertEqual(backdrop.resolve('prev', backdrop.resolve('next', key)), key)

    def test_do_not_switch(self):
        for text in ('泰安下雪了吗？','明天会下雨吗','今天白天多少度','现在几点了','晚安','换上冬装',
                     '不换背景','请别换成星空背景','我不想切换背景','请换装','换成睡衣',
                     '你说切换背景是什么意思','把切换背景翻译成日语','换个背景音乐','怎么换背景',
                     '我想知道今天的日出时间','切换背景的语音控制','我没说换成白天背景'):
            with self.subTest(text=text):
                self.assertIsNone(backdrop.parse(text))

    def test_text_audio_weather_and_isolation(self):
        with PreviewServer(0, Path('.')) as srv:
            snapshot = dict(now='2026-12-14T14:10:00+08:00', weekday='星期一',
                            state='offline', weather=None)
            srv.environment.snapshot = lambda: dict(snapshot)
            srv.environment.ready.set()
            threading.Thread(target=srv.serve_forever, daemon=True).start()

            def turn(t='', scene=None, outfit=None, **kw):
                raw = json.dumps(dict(text=t, voice=False, manualBackground=scene,
                                      manualOutfit=outfit, **kw)).encode()
                with urlopen(f'http://127.0.0.1:{srv.server_port}/api/turn', raw, timeout=5) as res:
                    events = [json.loads(line) for line in res]
                self.assertEqual(events[-1]['event'], 'done', events)
                return [ev for ev in events if ev['event'] == 'text']

            try:
                def motion(*args, **kw):
                    return turn(*args, **kw)[0]['motion']
                # Old tabs send outfit state alone. Never announce a change they cannot keep.
                origin = f'http://127.0.0.1:{srv.server_port}'
                client = dict(text='换一个背景', voice=False, manualOutfit='summer', fromSleep=False)
                def browser_events():
                    request = Request(origin+'/api/turn', json.dumps(client).encode(), {'Origin':origin})
                    with urlopen(request, timeout=5) as res:
                        return [json.loads(line) for line in res]
                old = browser_events()
                self.assertEqual([event['event'] for event in old], ['error'])
                self.assertIn('新标签页',old[0]['text'])
                client['manualBackground'] = None
                self.assertEqual(browser_events()[0]['motion']['backgroundChange'], 'dusk')
                client['manualBackground'] = 'rain'
                self.assertEqual(browser_events()[0]['motion']['backgroundChange'], 'heat')
                self.assertEqual(motion('现在几点了','rain','summer')['background'], 'rain')
                self.assertEqual(motion('换一个背景')['background'], 'dusk')
                self.assertEqual(motion('换成星空背景','rain','summer')['outfit'], 'summer')
                self.assertEqual(motion('请换装','night','summer')['background'], 'night')
                self.assertEqual(motion('换成卧室背景')['action'], 'wave')
                self.assertEqual(motion('晚安','snow')['background'], 'bedroom')
                self.assertEqual(motion('现在几点了','snow',fromSleep=True)['effect'], 'snow')
                self.assertEqual(motion('现在几点了')['background'], 'day')
                self.assertEqual(motion('现在几点了',{'bad':1})['background'], 'day')
                self.assertEqual(motion('切回自动背景','rain','winter')['outfit'], 'winter')
                self.assertEqual(motion('恢复自动换装','snow','winter')['effect'], 'snow')
                reset = motion('恢复真实环境','rain','summer')
                self.assertEqual((reset['backgroundChange'],reset['wardrobe']), ('auto','auto'))
                self.assertEqual(motion('把背景换成海底','night')['background'], 'night')
                self.assertEqual(motion('当前是什么背景','winter')['background'], 'winter')
                self.assertEqual(motion('有哪些背景','rain')['background'], 'rain')
                self.assertNotIn('backgroundChange', motion('泰安天气怎么样','snow'))
                self.assertIsNone(srv._voice)
                srv._voice = Mock()
                srv._voice.transcribe.return_value = '7宫请把背景换成星空。'
                lines = turn(pcm='AAAA'*3000)
                self.assertEqual(len(lines), 1)
                self.assertEqual(lines[0]['motion']['backgroundChange'], 'night')
                srv._voice.endpoint.assert_not_called()
            finally:
                srv.shutdown()
