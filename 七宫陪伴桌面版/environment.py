"""Beijing wall clock, Tai'an weather and deterministic bilingual answers."""
from datetime import datetime, timedelta, timezone
import json
import math
from http.client import HTTPException
import re
import threading
from urllib.request import urlopen

BJ = timezone(timedelta(hours=8))
URL = ("https://api.open-meteo.com/v1/forecast?latitude=36.18528&longitude=117.12"
       "&timezone=Asia%2FShanghai&current=temperature_2m,relative_humidity_2m,"
       "apparent_temperature,weather_code,wind_speed_10m,precipitation,is_day"
       "&daily=sunrise,sunset&forecast_days=1")
CODES = {}
for codes, name, ja, kind in [
    ([0], '晴', '晴れ', 'clear'), ([1], '大部晴朗', 'ほぼ晴れ', 'clear'),
    ([2], '局部多云', '晴れ時々曇り', 'cloud'), ([3], '阴', '曇り', 'cloud'),
    ([45,48], '有雾', '霧', 'fog'), ([51,53,55], '毛毛雨', '霧雨', 'rain'),
    ([56,57,66,67], '冻雨', '着氷性の雨', 'rain'), ([61], '小雨', '小雨', 'rain'),
    ([63], '中雨', '雨', 'rain'), ([65], '大雨', '大雨', 'rain'),
    ([71,77], '小雪', '小雪', 'snow'), ([73], '中雪', '雪', 'snow'),
    ([75], '大雪', '大雪', 'snow'), ([80,81,82], '阵雨', 'にわか雨', 'rain'),
    ([85,86], '阵雪', 'にわか雪', 'snow'), ([95], '雷雨', '雷雨', 'rain'),
    ([96,99], '雷雨伴冰雹', 'ひょうを伴う雷雨', 'rain')]:
    CODES.update(dict.fromkeys(codes, (name, ja, kind)))


def decode_weather(obj):
    c, daily = obj['current'], obj['daily']
    if obj['utc_offset_seconds'] != 28800:
        raise ValueError('时区不符')
    when = datetime.fromisoformat(c['time']).replace(tzinfo=BJ)
    code = int(c['weather_code'])
    name, ja, kind = CODES[code]
    w = dict(at=when.isoformat(), code=code, name=name, ja=ja, kind=kind,
             temp=float(c['temperature_2m']), feels=float(c['apparent_temperature']),
             humidity=int(c['relative_humidity_2m']), wind=float(c['wind_speed_10m']),
             rain=float(c['precipitation']), day=bool(c['is_day']))
    for k in ('sunrise','sunset'):
        d = datetime.fromisoformat(daily[k][0])
        if d.date() != when.date():
            raise ValueError('日出日落日期不符')
        w[k] = d.strftime('%H:%M')
    if not (0 <= w['humidity'] <= 100 and w['wind'] >= 0 and w['rain'] >= 0
            and all(math.isfinite(w[k]) for k in ('temp','feels','wind','rain'))):
        raise ValueError('天气数据无效')
    return w


class Environment:
    def __init__(self):
        self.latest = None
        self.failed = False
        self.lock = threading.Lock()
        self.ready = threading.Event()

    def refresh(self):
        try:
            with urlopen(URL, timeout=7) as response:
                w = decode_weather(json.load(response))
            if not -120 <= (datetime.now(BJ) - datetime.fromisoformat(w['at'])).total_seconds() <= 1800:
                raise ValueError('天气数据已过期')
            with self.lock:
                self.latest, self.failed = w, False
        except (OSError, HTTPException, ValueError, KeyError, TypeError, IndexError, OverflowError) as err:
            with self.lock:
                self.failed = True
            print('天气刷新失败', err, flush=True)
        finally:
            self.ready.set()

    def background(self):
        def loop():
            while True:
                self.refresh()
                threading.Event().wait(120 if self.failed else 900)
        threading.Thread(target=loop, daemon=True).start()

    def snapshot(self, now=None):
        now = now or datetime.now(BJ)
        with self.lock:
            w, failed = self.latest, self.failed
        state = 'loading' if not self.ready.is_set() else 'offline'
        if w:
            age = (now - datetime.fromisoformat(w['at'])).total_seconds()
            if -120 <= age <= 1800:
                state = 'cached' if failed else 'live'
                if w['at'][:10] != now.date().isoformat():
                    w = dict(w, sunrise=None, sunset=None)
            else:
                w = None
        return dict(now=now.isoformat(), city='山东 · 泰安', state=state, weather=w,
                    weekday='星期' + '一二三四五六日'[now.weekday()])


def phase(e):
    now = datetime.fromisoformat(e['now'])
    minute = now.hour*60 + now.minute
    w = e['weather'] or {}
    def solar(k, fallback):
        a, b = (w.get(k) or fallback).split(':')
        return int(a)*60 + int(b)
    rise, setting = solar('sunrise','06:30'), solar('sunset','18:00')
    if rise-35 <= minute < rise+65:
        return 'dawn'
    if setting-55 <= minute < setting+25:
        return 'dusk'
    return 'day' if rise <= minute < setting else 'night'


def environment_scene(e, previous='normal'):
    w = e['weather']
    sky = phase(e)
    clothes, backdrop = 'normal', sky
    if w:
        f = w['feels']
        if f < 10 or previous == 'winter' and f < 12:
            clothes = 'winter'
        elif f >= 30 or previous == 'summer' and f > 28:
            clothes = 'summer'
        if w['kind'] == 'rain':
            backdrop = 'rain'
        elif w['kind'] == 'snow' or clothes == 'winter':
            backdrop = 'winter'
        elif clothes == 'summer' and sky == 'day':
            backdrop = 'heat'
    return dict(sky=sky, background=backdrop, outfit=clothes,
                effect=(w or {}).get('kind','clear'), windy=bool(w and w['wind'] >= 36))


def spoken_number(n):
    return ('マイナス' if n < 0 else '') + f'{abs(n):g}'.replace('.', '点')


def ja_clock(clock):
    h, m = map(int, clock.split(':'))
    return f'{h}時{m}分'


def direct(text, e):
    """A phrase is (Chinese subtitle, Japanese speech, gesture). No LLM for numeric facts."""
    t = re.sub(r'[\s，。！？、.!?,]', '', text)
    dt = datetime.fromisoformat(e['now'])
    out = []
    if re.search('翻译|用.{1,4}怎么说|写一|讲.{0,3}故事|什么意思|唱歌|歌词|的意思|的原理|怎么计算|怎么设置|为什么',t):
        return []
    if re.search(r'当前时间|现在几时|现在多晚|现在多少点|几点(?:钟|了|几分|啦|啊|呀|呢|现在|和|我|告诉|北京|能|可以|多|请|还|在|外面|今天|泰安|天气|星期|$)|现在.{0,4}时间|北京时间|报[个下]?时|什么时间了|时间是|时间多少|^时间$',t) and not re.search('日出|日落|太阳|几点睡|几点起',t):
        out.append((f'现在是北京时间{dt.hour}点{dt.minute:02d}分。', f'北京時間で今は{dt.hour}時{dt.minute}分だよ。', 'speakPoint'))
    if re.search('几月|几号|几日|日期|星期几|礼拜几|周几|哪一天|哪天|哪年|几几年|哪一[年日]',t):
        dates = {'前天':(-2,'一昨日'),'昨天':(-1,'昨日'),'明天':(1,'明日'),'后天':(2,'明後日')}
        day = next((label for label in dates if label in t),'今天')
        delta, jday = dates.get(day,(0,'今日'))
        d = dt + timedelta(days=delta)
        out.append((f'{day}是{d.year}年{d.month}月{d.day}日，星期{"一二三四五六日"[d.weekday()]}。',
                    f'{jday}は{d.year}年{d.month}月{d.day}日、{"月火水木金土日"[d.weekday()]}曜日だよ。','nodTwice'))
    query = re.search('天气|气温|温度|多少度|几度|湿度|风速|风大|刮风|有没有风|体感|冷不冷|热不热|外面冷|外面热|冷吗|热吗|冷么|热么|凉不凉|下着雨|下着雪|在下[雨雪]|下雨|下雪|有雨|有雪|下没下|雨量|带伞|日出|日落|太阳.{0,3}[升落]|晴天|阴天|穿什么|穿多少',t)
    if not query or re.search('喜欢|讨厌|故事|画一|模拟|假如|如果|做梦|想看',t):
        return out
    if re.search('明天|明早|后天|昨天|预报|一周|下周|会不会|未来|今晚会|下午会|什么时候下',t):
        return out + [('我能查到泰安市区现在的天气，还没有接入天气预报哦。','今わかるのは泰安市内の現在の天気だけだよ。','think')]
    if re.search('北京(?!时间)|上海|广州|深圳|济南|青岛|南京|东京|纽约|成都|重庆|杭州|天津|武汉',t):
        return out + [('我现在只接入了山东泰安市区的天气哦。','今わかるのは山東省の泰安市内の天気だけだよ。','think')]
    w = e['weather']
    if not w:
        return out + [('泰安的天气数据暂时没取到，等一会儿再问我吧。','今は泰安の天気が確認できないよ。少し待ってね。','think')]
    cached = e['state'] == 'cached'
    prefix = ('暂时没连上，这是'+w['at'][11:16]+'的数据。') if cached else ''
    preja = ('接続できないので、'+ja_clock(w['at'][11:16])+'の情報だよ。') if cached else ''
    gesture = {'rain':'umbrella','snow':'snow'}.get(w['kind'],'speakPoint')
    if re.search('天气|气温|温度|几度|多少度|下雨|下雪|有雨|有雪|下没下|带伞|晴天|阴天|冷|热|凉|下着雨|下着雪|穿|体感',t):
        cn = f'泰安市区{w["name"]}，气温{w["temp"]:g}℃，体感{w["feels"]:g}℃。'
        jp = f'泰安市内は{w["ja"]}、気温は{spoken_number(w["temp"])}度、体感温度は{spoken_number(w["feels"])}度だよ。'
        if '带伞' in t:
            cn += '记得带伞哦。' if w['kind']=='rain' else '目前没有下雨，稍后的情况还不确定哦。'
            jp += '傘を忘れないでね。' if w['kind']=='rain' else '今は雨が降ってないよ。この後はまだわからないよ。'
        if '穿' in t:
            c, j = ('穿厚外套吧。','厚手のコートがいいよ。') if w['feels'] < 10 else (('穿轻薄透气的衣服吧。','涼しい服がいいよ。') if w['feels'] >= 30 else ('可以分层穿，方便随时增减。','重ね着がいいよ。'))
            cn += c
            jp += j
        out.append((cn, jp, gesture))
    if '湿度' in t:
        out.append((f'泰安的相对湿度是{w["humidity"]}%。', f'泰安の湿度は{w["humidity"]}パーセントだよ。','speakPoint'))
    if '风' in t:
        out.append((f'泰安现在的风速是每小时{w["wind"]:g}公里。', f'泰安の風速は時速{spoken_number(w["wind"])}キロだよ。','wind' if w['wind']>=36 else 'speakPoint'))
    if '雨量' in t:
        out.append((f'泰安最近15分钟的降水量是{w["rain"]:g}毫米。', f'泰安の直近十五分の降水量は{spoken_number(w["rain"])}ミリだよ。','speakPoint'))
    if re.search('日出|日落|太阳',t):
        if w['sunrise']:
            out.append((f'今天泰安日出是{w["sunrise"]}，日落是{w["sunset"]}。', f'今日の泰安の日の出は{ja_clock(w["sunrise"])}、日の入りは{ja_clock(w["sunset"])}だよ。','speakBoth'))
        else:
            out.append(('今天的日出日落数据还没更新哦。','今日の日の出と日の入りはまだ確認できないよ。','think'))
    if cached and out:
        out.insert(0,(prefix, preja,'think'))
    return out
