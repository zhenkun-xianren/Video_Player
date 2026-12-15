"""Voice dispatch and Beijing wall-time tests without a live model."""
import sys
import struct
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'voice'))
import voice_chat5_clock as c
import voice_chat5_scene as scene

NOW = datetime(2026, 12, 31, 22, 45, 0, tzinfo=c.BEIJING)


def command(text, snapshot=(0, 0, 0)):
    answer = c.route(text, snapshot, NOW)
    if not answer or not answer[0]:
        return None
    packet, lines = answer
    magic, op, delay, minute = struct.unpack('<4sIII',packet)
    assert magic == b'CLK1' and len(lines)==1 and all(lines[0])
    return op, delay, minute


class ReminderTest(unittest.TestCase):
    def test_alarm(self):
        for phrase, seconds, minute in (
            ('七宫，请帮我定一个明天早上七点半的闹钟。',31500,450),
            ('设置早上7:30的闹钟',31500,450),
            ('明早七点半叫我起床',31500,450),
            ('能帮我设置一个明天早上七点半的闹钟吗',31500,450),
            ('七宫叫我明早七点半起床',31500,450),
            ('定个闹钟明天上午八点零五分',33600,485),
            ('今天晚上十一点一刻叫醒我',1800,1395),
            ('后天下午两点提醒我',141300,840),
            ('闹钟设置为0:00',4500,0),
            ('闹钟22:45',86400,1365),
        ):
            with self.subTest(phrase=phrase):
                self.assertEqual(command(phrase), (c.ALARM, seconds*1000, minute))

    def test_timer(self):
        for phrase, seconds in (
            ('倒计时十秒',10), ('倒计时1分30秒',90), ('三十秒后提醒我',30),
            ('倒计时一分半',90),('我要倒计时一分钟',60),('设置一个小时倒计时',3600),('倒计时一个半小时',5400),
            ('闹钟五分钟后',300), ('七宫定时两分钟',120), ('倒计时半分钟',30),
            ('打开倒计时24小时',86400), ('计时半个小时',1800),('开始倒计时1小时2分钟3秒',3723)
        ):
            with self.subTest(phrase=phrase):
                self.assertEqual(command(phrase),(c.TIMER,seconds*1000,0))

    def test_commands(self):
        for phrase, op in [('取消倒计时',4),('请帮我关闭闹钟',3),('把闹钟关掉',3),
                           ('取消全部提醒',5),('取消闹钟和倒计时',5),('暂停倒计时',6),('继续倒计时',7)]:
            self.assertEqual(command(phrase,(120000,60000,30)), (op,0,0))

    def test_queries(self):
        self.assertIn('1分30秒',c.route('倒计时还剩多久',(0,89990,0), NOW)[1][0][1])
        self.assertIn('暂停',c.route('倒计时还有多长时间',(0,90000,c.PAUSED), NOW)[1][0][1])
        self.assertIn('7点30分',c.route('闹钟几点响',(30000,0,450), NOW)[1][0][1])
        self.assertIn('没有',c.route('查看闹钟',(0,0,0), NOW)[1][0][1])
        self.assertIsNone(command('继续倒计时'))

    def test_no_accidental_changes(self):
        for phrase in ('今天下午三点的闹钟','倒计时0秒','倒计时25小时','倒计时五','闹钟八点六十分',
                       '每天早上7点的闹钟','不要设置倒计时五秒','闹钟24:70','明天早上18点叫我起床',
                       '现在几点了','我想买个闹钟','我没有闹钟','晚安','换成夜晚背景','倒计时怎么用',
                       '为什么闹钟不响','倒计时五秒还是十秒','早上七点半的闹钟不要了'):
            self.assertIsNone(command(phrase),phrase)
        for phrase in ('七宫晚安','换成卧室背景','明天几点下雨','今天星期几','现在几点了'):
            self.assertIsNone(c.route(phrase,(0,0,0),NOW))

    def test_capability(self):
        for bits in (0,c.CLOCK_CAP,scene.NIGHT_CAP,scene.NIGHT_CAP|c.CLOCK_CAP):
            self.assertEqual(scene.decode_flags(0x42470112|bits),(True,18))


if __name__ == '__main__':
    unittest.main()
