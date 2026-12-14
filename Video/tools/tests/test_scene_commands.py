"""Board background commands and backwards compatibility with V19."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"voice"))
import voice_chat5_scene as backdrop

class BackgroundCommands(unittest.TestCase):
    def test_known_targets(self):
        commands = {
            '7宫请把背景换成星空。': 'night', '7公。\n换成晚上的背景。': 'night',
            '七宫，请把背景换成星空。': 'night', '换个日出的背景': 'dawn',
            '改成白天背景': 'day', '请切换到黄昏': 'dusk', '换成冬景': 'winter',
            '背景设置为卧室': 'bedroom', '把背景换成下雪的': 'snow',
            '夏天的背景': 'heat', '给我换张雨天的背景吧': 'rain', '切换到刮风场景': 'wind',
            '请切换背景': 'next', '下一张背景': 'next', '切换到上一个背景': 'prev',
            '背景跟随天气': 'auto', '恢复自动背景': 'auto', '切回默认场景': 'day',
            '当前的背景是什么': 'current', '有哪些背景': 'list',
            '把背景换成海底': 'unsupported',
        }
        for text, expected in commands.items():
            with self.subTest(text=text):
                self.assertEqual(backdrop.parse(text), expected)
        for key, (name, *_) in backdrop.SCENES.items():
            self.assertEqual(backdrop.parse('请换成' + name + '背景'), key)
            n=backdrop.KEYS.index(key)
            code,lines=backdrop.route('下一张背景',n)
            self.assertEqual(backdrop.route('上一个背景',code & 31)[0],128+n)
            self.assertEqual(backdrop.route('换成'+name+'背景',n)[0],0)
            self.assertEqual(backdrop.route('换成'+name+'背景',0)[0],128+n)

    def test_do_not_switch(self):
        for text in ('泰安下雪了吗？','明天会下雨吗','今天白天多少度','现在几点了','晚安','换上冬装',
                     '不换背景','请别换成星空背景','我不想切换背景','请换装','换成睡衣',
                     '你说切换背景是什么意思','把切换背景翻译成日语','换个背景音乐','怎么换背景',
                     '我想知道今天的日出时间','切换背景的语音控制','我没说换成白天背景'):
            with self.subTest(text=text):
                self.assertIsNone(backdrop.parse(text))
                self.assertEqual(backdrop.route(text,9), (0,None))

    def test_protocol(self):
        for n in range(11):
            for mode in (0,16):
                for test in (0,1):
                    args=backdrop.decode_flags(0x42470000|mode|n|(test<<8))
                    self.assertEqual(args,(bool(test),n|mode))
        for n in (0,1):
            self.assertEqual(backdrop.decode_flags(n),(bool(n),None))
            self.assertEqual(backdrop.route('换个背景',None),(0,None))
        for bad in (33,0x4247000B,0x42470020,0x42470203):
            self.assertRaises(ValueError,backdrop.decode_flags,bad)
        self.assertEqual(backdrop.route('把背景切换成雪景',10)[0],137)
        self.assertEqual(backdrop.route('换回原版背景',10)[0],128)
        self.assertEqual(backdrop.route('请把背景换成白天',18)[0],130)
        with patch.object(backdrop,'automatic',return_value='night'):
            self.assertEqual(backdrop.route('恢复自动背景',9)[0],148)
            self.assertEqual(backdrop.route('现在几点了',9),(0,None))
            self.assertEqual(backdrop.route('现在几点了',18),(148,None))

if __name__=="__main__":
    unittest.main()
