"""程序 5 时间、日期、星期和天气回归检查。只使用本地固定数据，不向真实设备发送请求。"""
import sys, json, io, unittest
from pathlib import Path
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]
code=root/'Video/tools/voice' if (root/'Video/tools/voice').is_dir() else root/'源码'
sys.path.insert(0,str(code))
import voice_chat5_weather as wx

NOW = datetime(2026,12,31,23,50,tzinfo=wx.BEIJING)

def body(stamp=NOW):
    return dict(utc_offset_seconds=28800,
        current=dict(time=stamp.strftime("%Y-%m-%dT%H:%M"),weather_code=3,temperature_2m=-3.5),
        daily=dict(time=["2027-01-02","2026-12-31","2027-01-01"],
            temperature_2m_min=[-7,0,-4],temperature_2m_max=[-2,1,5],weather_code=[73,3,61]))

def response(data):
    return io.BytesIO(json.dumps(data).encode())

def ask(q, history=(), now=NOW):
    return wx.answer(q, history, now=now)

class WeatherTests(unittest.TestCase):
    def setUp(self):
        wx._cache=None
        p=patch.object(wx,'urlopen',side_effect=lambda *a,**kw:response(body()))
        self.net=p.start()
        self.addCleanup(p.stop)

    def test_beijing_time(self):
        for t in ("七宫，现在几点了？","现在北京时间是多少","告诉我当前时间","报一下时间","现在几点几分"):
            reply=ask(t,now=NOW.astimezone(timezone.utc))[0]
            self.assertIn("23点50分",reply[1])
            self.assertIn("23時50分",reply[2])
        self.net.assert_not_called()

    def test_current_date(self):
        for t in ("今天是几号？","今天几月几日","请问，今天的日期是多少？","当前日期",
                  "麻烦告诉我今天是几号。","今天是什么日期","几月几号","今天是几？"):
            with self.subTest(t=t):
                code,zh,ja=ask(t)[0]
                self.assertEqual(code,"speak")
                self.assertIn("2026年12月31日",zh)
                self.assertIn("2026年12月31日",ja)
        self.net.assert_not_called()

    def test_current_weekday(self):
        for t in ("今天是星期几","现在是星期几？","礼拜几","今天周几呀","今天星期几呢",
                  "现在是星期？","今天是几？","七宫，星期几？"):
            with self.subTest(t=t):
                code,zh,ja=ask(t)[0]
                self.assertIn("星期四",zh)
                self.assertIn("木曜日",ja)
        self.net.assert_not_called()

    def test_calendar_across_midnight(self):
        for offset,stamp,cn,jp in [(0,"2026年12月31日","四","木"),(10,"2027年1月1日","五","金")]:
            when=NOW.astimezone(timezone.utc)+timedelta(minutes=offset)
            _,zh,ja=ask("今天是几月几号，星期几，现在几点了？",now=when)[0]
            self.assertIn(stamp+"，星期"+cn,zh)
            self.assertIn(stamp+"、"+jp+"曜日",ja)
            self.assertIn("0点00分" if offset else "23点50分",zh)
        for i in range(7):
            when=datetime(2024,2,26,tzinfo=wx.BEIJING)+timedelta(days=i)
            _,zh,ja=ask("今天的日期和星期几",now=when)[0]
            self.assertIn("星期"+"一二三四五六日"[i],zh)
            self.assertIn("月火水木金土日"[i]+"曜日",ja)
            if i==3:
                self.assertIn("2024年2月29日",zh)
        self.net.assert_not_called()

    def test_calendar_with_time_and_weather(self):
        _,zh,ja=ask("现在的时间是多少？今天星期几？")[0]
        self.assertIn("23点50分",zh)
        self.assertIn("星期四",zh)
        self.net.assert_not_called()
        rows=ask("现在是周期气节，当前天气如何？")
        self.assertIn("星期四",rows[0][1])
        self.assertIn("气温-3.5℃",rows[1][1])
        rows=ask("今天是几号？明天的天气呢？")
        self.assertEqual(len(rows),2)
        self.assertIn("明天预计小雨",rows[1][1])
        rows=ask("今天几号星期几，现在几点，今天明天后天天气怎么样？")
        self.assertEqual(len(rows),3)
        self.assertIn("星期四",rows[0][1])
        self.assertIn("23点50分",rows[0][1])
        self.assertIn("-3.5℃",rows[0][1])
        self.assertIn("中雪",rows[2][1])

    def test_regular_model(self):
        for t in ("你好","我想吃西红柿炒鸡蛋","明天呢","明天几点起床","我想明天去散步",
                  "天气真好","你喜欢什么天气","时间管理","请翻译现在几点了","我有点发烧，体温多少度算高",
                  "为什么下雨","现在几点下班","明天星期几","后天是几号",
                  "我生日是几月几号","今天是星期几用日语怎么说","下次考试是几号","请换装","讲一个下雪的故事"):
            self.assertIsNone(ask(t),t)
        self.net.assert_not_called()

    def test_now_and_two_days(self):
        today=ask("现在泰安的天气怎么样？")[0]
        self.assertIn("-3.5℃",today[1])
        self.assertIn("マイナス3点5",today[2])
        self.assertIn("阴",ask("泰安当前天气")[0][1])
        self.assertIn("小雨",ask("明天会下雨吗？")[0][1])
        self.assertIn("中雪",ask("后天的天气呢？")[0][1])
        self.assertIn("最高-2℃",ask("后天温度")[0][1])
        self.assertEqual(len(ask("明后两天天气如何")),2)
        self.assertEqual(len(ask("明天和后天的天气")),2)
        self.assertEqual(self.net.call_count,1)
        self.assertEqual(self.net.call_args.args[0],wx.URL)

    def test_followup(self):
        history=[dict(role='assistant',content=ask("泰安天气")[0][1])]
        for q,label in (("那明天呢？","小雨"),("后天","中雪")):
            line=ask(q,history)[0]
            self.assertIn(label,line[1])
            history.append(dict(role='assistant',content=line[1]))
        self.assertIsNone(ask("明天一起吃饭吗",history))
        self.assertIsNone(ask("后天呢", [dict(role="assistant",content="明天是周五。")]))

    def test_mixed_request(self):
        self.assertEqual(len(ask("北京时间和当前天气")),2)
        rows=ask("现在北京时间几点？今天明天后天天气怎么样？")
        self.assertEqual(len(rows),3)
        for action,zh,ja in rows:
            self.assertTrue(action=="speak" and ja and len(zh.encode())<256 and len(zh)<43)
        self.assertIn("23点50分",rows[0][1])
        self.assertIn("气温-3.5",rows[0][1])
        self.assertIn("小雨",rows[1][1])
        self.assertIn("中雪",rows[2][1])

    def test_network_retry(self):
        self.net.side_effect=[OSError("connection"),response(body())]
        self.assertIn("小雨",ask("明天天气")[0][1])
        self.assertEqual(self.net.call_count,2)

    def test_offline(self):
        self.net.side_effect=TimeoutError()
        self.assertIn("查不到",ask("泰安当前天气")[0][1])
        self.assertIn("北京时间",ask("几点了")[0][1])

    def test_cache_expiry_and_rollover(self):
        ask("今天天气")
        self.net.side_effect=OSError("offline")
        now=NOW+timedelta(minutes=16)
        self.assertIn("昨天23:50",ask("当前气温",now=now)[0][1])
        self.assertIn("中雪",ask("明天天气",now=now)[0][1])
        self.assertIn("查不到",ask("后天天气",now=now)[0][1])
        self.assertIn("查不到",ask("现在几度",now=NOW+timedelta(minutes=31))[0][1])

    def test_bad_response(self):
        data=body()
        for bad in [body(NOW-timedelta(hours=1)),dict(data,utc_offset_seconds=0),
                    dict(data,current=dict(data["current"],temperature_2m=float('nan'))),
                    dict(data,current=dict(data["current"],weather_code=432)),{}]:
            self.net.side_effect=lambda *a,**kw:response(bad)
            self.assertIn("查不到",ask("泰安天气")[0][1])

    def test_unsupported(self):
        for t in ("后天上海天气如何","昨天的天气","大后天会下雨吗"):
            self.assertIn("泰安",ask(t)[0][1])
        self.net.assert_not_called()

if __name__=="__main__":
    unittest.main(verbosity=2)
