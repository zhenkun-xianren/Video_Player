"""程序 5 按北京时间回答时间、日期、星期和泰安市区天气。"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from http.client import HTTPException
import json
import math
import re
from urllib.request import urlopen

BEIJING = timezone(timedelta(hours=8))
# Open-Meteo https://open-meteo.com/en/docs · 山东泰安市区
URL = ("https://api.open-meteo.com/v1/forecast?latitude=36.18528&longitude=117.12"
       "&timezone=Asia%2FShanghai&current=temperature_2m,weather_code"
       "&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=3")
CODES = {}
for numbers, cn, ja in [
    ((0,), "晴", "晴れ"), ((1,), "大部晴朗", "ほぼ晴れ"),
    ((2,), "局部多云", "晴れ時々曇り"), ((3,), "阴", "曇り"),
    ((45, 48), "有雾", "霧"), ((51, 53, 55), "毛毛雨", "霧雨"),
    ((56, 57, 66, 67), "冻雨", "着氷性の雨"), ((61,), "小雨", "小雨"),
    ((63,), "中雨", "雨"), ((65,), "大雨", "大雨"),
    ((71, 77), "小雪", "小雪"), ((73,), "中雪", "雪"), ((75,), "大雪", "大雪"),
    ((80, 81, 82), "阵雨", "にわか雨"), ((85, 86), "阵雪", "にわか雪"),
    ((95,), "雷雨", "雷雨"), ((96, 99), "雷雨伴冰雹", "ひょうを伴う雷雨"),
]:
    CODES.update(dict.fromkeys(numbers, (cn, ja)))

# voice_chat5.work serializes replies with _gate. Keep only the last valid
# response, indexed by local calendar date, never by yesterday's array offset.
_cache = None


def _temperature(value):
    if type(value) not in (float, int) or not math.isfinite(value) or not -90 <= value <= 65:
        raise ValueError("气温无效")
    return round(value, 1) or 0


def _decode(data):
    if data["utc_offset_seconds"] != 28800:
        raise ValueError("天气时区不符")
    cur, daily = data["current"], data["daily"]
    stamp = datetime.fromisoformat(cur["time"])
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=BEIJING)
    else:
        stamp = stamp.astimezone(BEIJING)
    current = (CODES[cur["weather_code"]], _temperature(cur["temperature_2m"]))
    forecasts = {}
    for day, code, lo, hi in zip(daily["time"], daily["weather_code"],
                                 daily["temperature_2m_min"], daily["temperature_2m_max"]):
        if None in (day, code, lo, hi) or code not in CODES:
            continue
        lo, hi = _temperature(lo), _temperature(hi)
        if lo <= hi:
            forecasts[date.fromisoformat(day)] = CODES[code], lo, hi
    return stamp, current, forecasts


def _fresh(entry, now):
    return entry is not None and -120 <= (now - entry[0]).total_seconds() <= 1800


def _weather(now, days):
    global _cache
    if _cache:
        entry, fetched = _cache
        if (_fresh(entry, now) and 0 <= (now - fetched).total_seconds() < 900
                and fetched.date() == now.date() and all(d in entry[2] for d in days)):
            return entry, False
    # Retry one transient network failure. Only the public city coordinates
    # and forecast fields are sent. Audio and conversation stay local.
    for _ in range(2):
        try:
            with urlopen(URL, timeout=3) as reply:
                entry = _decode(json.load(reply))
            if not _fresh(entry, now):
                raise ValueError("气象数据已过期")
            _cache = entry, now
            return entry, False
        except (OSError, HTTPException, ValueError, KeyError, TypeError, OverflowError) as exc:
            error = type(exc).__name__
    print("程序5 泰安天气暂时不可用", error, flush=True)
    return (_cache[0], True) if _cache and _fresh(_cache[0], now) else (None, False)


def _jp(n):
    return ("マイナス" if n < 0 else "") + f"{abs(n):g}".replace(".", "点")


def _conditions(day, entry, cached, now):
    label, when = (("现在", "今"), ("明天", "明日"), ("后天", "明後日"))[day]
    target = now.date() + timedelta(days=day)
    if entry is None or (day and target not in entry[2]):
        return ("speak", f"暂时查不到泰安{label}的天气。",
                f"泰安の{when}の天気は、今は確認できないよ。")
    stamp, current, forecasts = entry
    prefix = "缓存：" if cached else ""
    preja = "前回の情報では、" if cached else ""
    if day:
        (cn, ja), lo, hi = forecasts[target]
        return ("speak", f"{prefix}泰安{label}预计{cn}，最低{lo:g}℃，最高{hi:g}℃。",
                f"{preja}泰安は{when}、{ja}の予報。最低{_jp(lo)}度、最高{_jp(hi)}度だよ。")
    (cn, ja), temp = current
    if cached or stamp.date() != now.date():
        prior = "昨天" if stamp.date() < now.date() else ""
        jp_prior = "昨日の" if prior else ""
        label = f"{prior}{stamp:%H:%M}"
        when = f"{jp_prior}{stamp.hour}時{stamp.minute}分の時点で"
    return ("speak", f"泰安{label}{cn}，气温{temp:g}℃。",
            f"泰安は{when}、{ja}、気温は{_jp(temp)}度だよ。")


# Keep the Beijing day marker with its question. In "今天几号，明天天气呢"
# the word 今天 describes the date request, not a second weather forecast.
_CALENDAR = re.compile(
    r"(?P<today>今天|今日|现在|当前)?(?:的日期是|是什么|的|是)?"
    r"(?:(?P<date>几月(?:几[号日])?|几[号日]|几几年|日期(?:是多少|是什么|是几号)?)|"
    r"(?P<weekday>(?:星期|礼拜|周)几|星期多少|礼拜多少)|"
    r"(?P<short>星期|礼拜|周|几|周期气节)(?=[呢啊呀啦和还]|今天|现在|当前|$))"
)


def _calendar_query(text):
    """Recognize today's date/weekday and short ASR endings only in context."""
    if re.search(r"农历|阴历|生日|节日|纪念日|保质期|生产日期|出生|截止|开学|考试|有效期|过期|星期几的歌", text):
        return False, False, text
    want_date = want_day = False

    def take(match):
        nonlocal want_date, want_day
        short = match["short"]
        if not match["today"]:
            # Do not answer questions about another date with today's date.
            before = text[:match.start()]
            if short or not (want_date or want_day or re.search(
                    r"^$|(?:七宫|请问|告诉我|查一下|查查|报一下|知道|时间|几点了|和|以及|跟|还有)$", before)):
                return match[0]
        want_date |= bool(match["date"]) or short == "几"
        want_day |= bool(match["weekday"] or short)
        return ""

    remainder = _CALENDAR.sub(take, text)
    return want_date, want_day, remainder


def _calendar_line(now, want_date, want_day, clock):
    zh, ja = [], []
    if want_date:
        value = f"{now.year}年{now.month}月{now.day}日"
        zh.append(value)
        ja.append(value)
    if want_day:
        zh.append("星期" + "一二三四五六日"[now.weekday()])
        ja.append("月火水木金土日"[now.weekday()] + "曜日")
    cn = "今天是" + "，".join(zh) + "。" if zh else ""
    jp = "今日は" + "、".join(ja) + "だよ。" if ja else ""
    if clock:
        cn += f"现在是北京时间{now.hour}点{now.minute:02d}分。"
        jp += f"今は北京時間で{now.hour}時{now.minute}分だよ。"
    return "speak", cn, jp


def answer(text, history=(), *, now=None):
    """Return (action, Chinese subtitle, Japanese speech) or None for normal chat."""
    t = re.sub(r"[\s，。、！？,!?.：:～]+", "", text)
    if re.search(r"翻译|怎么说|是什么意思|讲.{0,10}故事|写.{0,3}[诗文歌]|歌词|假如|如果|喜欢|讨厌|原理|为什么|设置|闹钟|提醒我|换背景|换个背景", t):
        return None
    want_date, want_day, weather_text = _calendar_query(t)
    clock = bool(re.search(r"现在(?:是)?(?:北京)?(?:几[点时]|多少点|什么时间|的?时间)|"
                           r"北京的?时间(?:是|几|多少|现在|呢|了|和|以及|还|跟|$)|当前的?时间|报(?:一下|个|下)?时|告诉我(?:一下)?时间|"
                           r"几点(?:钟|几分)?(?:了|啦|啊|呀|呢|$)|^时间$|^现在是什么时候|时间是多少|日期和时间|时间和日期", t))
    if re.search(r"几点(?:钟)?(?:起|睡|吃|下|上|开|去|到|出|回)|日出|日落|时差|时间过得|时间旅行|时间管理|时间安排", t):
        clock = False
    weather = bool(re.search(r"天气|气温|温度|几度|多少度|冷不冷|热不热|冷吗|热吗|"
                             r"下(?:不下)?[雨雪]|有(?:没有)?[雨雪]|晴天|阴天|带伞", t))
    if re.search(r"室内|室温|体温|发烧|水温|空调|电脑|电池|芯片|板子|摄氏度和|温度计|角度|近视|眼镜|酒精|天气(?:也|真|很|挺)(?:好|不错|糟)|天气不错", t):
        weather = False
    if not weather and re.fullmatch(r"那?(?:今天|现在|明天|后天)(?:呢|呐|怎么样|如何)?", t) and history:
        weather = bool(re.search(r"泰安(?:现在|明天|后天|昨天|\d{2}:)", history[-1]["content"]))
    if not (clock or want_date or want_day or weather):
        return None

    now = datetime.now(BEIJING) if now is None else now.astimezone(BEIJING)
    lines = []
    if clock or want_date or want_day:
        lines.append(_calendar_line(now, want_date, want_day, clock))
    if not weather:
        return lines
    t = weather_text
    if re.search(r"北京|上海|广州|深圳|青岛|济南|南京|杭州|成都|天津|武汉|重庆|东京|纽约|西安|泰山顶", re.sub(r"北京(?:的?时间|现在几点)", "", t)):
        return lines + [("speak", "我目前只能查询山东泰安市区的天气。", "今は泰安市内の天気だけ調べられるよ。")]
    if re.search(r"大后天|昨天|(?<!当)前天|下周|上周|一周|七天|未来三天|下星期", t):
        return lines + [("speak", "我能查泰安现在、明天和后天的天气。", "今と明日、明後日の天気がわかるよ。")]

    both = bool(re.search(r"明后两?天|未来两天|明后日", t))
    days = []
    if both or re.search(r"明天|明日|明早|明晚|今明", t):
        days.append(1)
    if both or re.search(r"后天|后日", t):
        days.append(2)
    if not days or re.search(r"今天|今日|今明|(?:现在|当前)的?(?:天气|温度|气温|和|与|还有|泰安)", t):
        days.insert(0, 0)
    target_dates = [now.date()+timedelta(days=d) for d in days if d]
    entry, cached = _weather(now, target_dates)
    lines.extend(_conditions(d, entry, cached, now) for d in days)
    # The board accepts at most three lines. Combine time and current conditions.
    if len(lines) == 4:
        a, b = lines[:2]
        lines[:2] = [("speak", a[1]+b[1], a[2]+b[2])]
    return lines
