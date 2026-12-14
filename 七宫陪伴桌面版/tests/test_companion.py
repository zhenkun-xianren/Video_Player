"""Standalone no-hardware regression tests, run with unittest discover -s tests."""
from datetime import datetime,timedelta
from pathlib import Path
import json
import threading
import unittest
from unittest.mock import patch
from urllib.request import urlopen,Request
from urllib.error import HTTPError

import companion as cc
from environment import BJ, CODES, Environment, decode_weather, environment_scene, phase
from server import AVATAR_ADDRESS, PreviewServer

def sample(hour=10, feels=20, kind='clear', wind=6):
    env=Environment()
    now=datetime(2026,12,14,hour,7,tzinfo=BJ)
    env.ready.set()
    env.latest=dict(temp=-3.2,feels=feels,wind=wind,humidity=48,kind=kind,code=0,day=True,
                    at=now.isoformat(),name='晴',ja='晴れ',sunrise='07:00',sunset='17:00',rain=0)
    return env.snapshot(now)

class EnvironmentTests(unittest.TestCase):
    def test_clock(self):
        e=sample(0,-8.6)
        parts=cc.answer('七宫，现在是北京时间几点，今天星期几，泰安气温多少？',e)
        cn=''.join(i[0] for i in parts)
        jp=''.join(i[1] for i in parts)
        for s in ['0点07分','星期一','12月14日','-3.2℃','-8.6℃']:self.assertIn(s,cn)
        for s in ['0時7分','月曜日','マイナス3点2度','マイナス8点6度']:self.assertIn(s,jp)

    def test_details(self):
        e=sample()
        s=''.join(a for a,_,_ in cc.answer('泰安现在的湿度、日出日落、风速各是多少？',e))
        for token in ['48%','07:00','17:00','6公里']:self.assertIn(token,s)
        self.assertIn('天气预报',cc.answer('明天天气怎么样',e)[0][0])
        self.assertIn('只接入了',cc.answer('上海的气温是多少',e)[0][0])
        self.assertFalse(cc.answer('我喜欢下雪，你呢？',e))

    def test_decode(self):
        for code in CODES:
            a=decode_weather(dict(utc_offset_seconds=28800,
                current=dict(time='2026-12-14T18:15',temperature_2m=-2.1,relative_humidity_2m=68,
                    apparent_temperature=-5.9,weather_code=code,wind_speed_10m=15,precipitation=0,is_day=0),
                daily=dict(sunrise=['2026-12-14T07:14'],sunset=['2026-12-14T16:57'])))
            self.assertEqual(a['sunset'],'16:57')
            self.assertEqual(a['kind'],CODES[code][2])

    def test_cache_and_failure(self):
        env=Environment()
        env.latest=sample(10,-8)['weather']
        at=datetime.fromisoformat(env.latest['at'])
        with patch('environment.urlopen',side_effect=OSError('offline')):
            env.refresh()
        cached=env.snapshot(at+timedelta(minutes=30))
        self.assertEqual(cached['state'],'cached')
        self.assertIn('10:07',cc.answer('泰安温度',cached)[0][0])
        old=env.snapshot(at+timedelta(minutes=30,seconds=1))
        self.assertIsNone(old['weather'])
        self.assertIn('暂时没取到',cc.answer('现在的天气',old)[0][0])
        self.assertIn('10点37分',cc.answer('现在几点',old)[0][0])
        self.assertNotIn('cold',list(cc.suggestions('你好',old)))

    def test_daily_cycle(self):
        for hour,sky in [(2,'night'),(7,'dawn'),(11,'day'),(16,'dusk'),(20,'night')]:
            self.assertEqual(phase(sample(hour)),sky)
        for h,name in {1:'midnight',5:'midnight',6:'morning',8:'morning',11:'lunch',12:'lunch',
                       14:'break',16:'break',18:'evening',20:'evening',22:'late',23:'late'}.items():
            self.assertEqual(next(cc.suggestions('你好',sample(h))),name)
        for h in [9,10,13,17,21]:
            self.assertFalse(list(cc.suggestions('你好',sample(h))))

    def test_clothes(self):
        def clothing(f,last='normal'):return environment_scene(sample(feels=f),last)['outfit']
        self.assertEqual(clothing(9.9),'winter')
        self.assertEqual(clothing(10),'normal')
        self.assertEqual(clothing(11.9,'winter'),'winter')
        self.assertEqual(clothing(12,'winter'),'normal')
        self.assertEqual(clothing(30),'summer')
        self.assertEqual(clothing(28.1,'summer'),'summer')
        self.assertEqual(clothing(28,'summer'),'normal')
        self.assertEqual(environment_scene(sample(10,-4,'rain'))['background'],'rain')
        self.assertEqual(environment_scene(sample(10,-4))['background'],'winter')
        self.assertNotIn('下雪',cc.answer('外面下雪了吗',sample(10,-4))[0][0])

    def test_reminders(self):
        care=cc.Care()
        for e,action in [(sample(10,-2),'rub'),(sample(10,4),'hug'),(sample(10,31),'fan'),
                         (sample(kind='rain'),'umbrella'),(sample(kind='snow'),'snow'),(sample(wind=50),'wind')]:
            self.assertEqual(cc.Care().extra('你好',e,'你好')[2],action)
        self.assertEqual(care.extra('你好',sample(10,-2),'你好',0)[2],'rub')
        self.assertIsNone(care.extra('你好',sample(10,2),'你好',7199))
        self.assertEqual(care.extra('你好',sample(10,2),'你好',7200)[2],'hug')
        self.assertEqual(care.extra('好累啊，我累了',sample(),'辛苦啦')[2],'comfort')
        self.assertIsNone(care.extra('你好',sample(23),'早点休息哦。'))
        self.assertIsNone(care.extra('请不要提醒',sample(6),'你好'))

    def test_sleep_and_address(self):
        for msg in ['晚安','我要睡觉了','七宫，我先睡啦']:
            action=cc.answer(msg,sample(10,-5))[0][2]
            self.assertEqual(cc.direction(sample(10,-5),'winter',action)['outfit'],'pajamas')
        for msg in ['我不想睡觉了','晚安是什么意思','如果说晚安','不要说晚安']:
            self.assertFalse(cc.bedtime(msg))
        self.assertEqual(AVATAR_ADDRESS.sub(r'\g<1>七宫','鸡公今天是星期几？'),'七宫今天是星期几？')
        self.assertEqual(AVATAR_ADDRESS.sub(r'\g<1>七宫','鸡公煲'),'鸡公煲')
        self.assertEqual(AVATAR_ADDRESS.sub(r'\g<1>七宫','西公今天是星期几'),'七宫今天是星期几')
        self.assertIn('星期二',cc.answer('明天是星期几',sample())[0][0])
        self.assertIsNone(cc.Care().extra('讲个故事',sample(6),'从前有座山'))
        self.assertIsNone(cc.Care().extra('两句话的小故事',sample(6),'从前有座山'))

    def test_offline_http(self):
        with PreviewServer(0,Path('.')) as srv:
            srv.environment.ready.set()
            srv.environment.failed=True
            t=threading.Thread(target=srv.serve_forever,daemon=True)
            t.start()
            try:
                url=f'http://127.0.0.1:{srv.server_port}/api/'
                self.assertEqual(json.load(urlopen(url+'environment'))['state'],'offline')
                with self.assertRaises(HTTPError) as err:
                    urlopen(Request(url+'environment',headers={'Origin':'https://example.org'}))
                self.assertEqual(err.exception.code,403)
                for msg,expected in [('现在几点','北京时间'),('泰安现在什么天气','暂时没取到'),('晚安','晚安')]:
                    with urlopen(url+'turn',json.dumps(dict(text=msg,voice=False)).encode()) as res:
                        stream=[json.loads(s) for s in res]
                    self.assertEqual(stream[-1]['event'],'done')
                    self.assertIn(expected,stream[-1]['text'])
                    self.assertLessEqual(len(stream),3)
            finally:
                srv.shutdown()
