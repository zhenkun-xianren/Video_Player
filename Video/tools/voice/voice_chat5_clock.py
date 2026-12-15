"""Program 5 voice reminders. All mutable clock state lives on the STM32."""
from datetime import datetime, timedelta, timezone
import re
import struct
import unicodedata

BEIJING = timezone(timedelta(hours=8))
CLOCK_CAP, CLOCK_CODE = 0x800, 0x40
ALARM, TIMER, CLEAR_ALARM, CLEAR_TIMER, CLEAR_BOTH, PAUSE, RESUME = range(1, 8)
PAUSED, SNOOZED = 1 << 16, 1 << 17
DIGITS = '零一二三四五六七八九'


def number(match):
    s = match[0].replace("两", "二").replace("〇", "零")
    if not any(c in s for c in "十百千"):
        return "".join(str(DIGITS.index(c)) for c in s)
    result = 0
    digit = None
    previous = 10000
    for c in s:
        if c in DIGITS:
            if digit:
                return "?"
            digit = DIGITS.index(c)
        else:
            unit = {"十":10, "百":100, "千":1000}[c]
            if unit >= previous:
                return "?"
            result += (digit if digit is not None else 1)*unit
            digit, previous = None, unit
    return str(result+(digit or 0))


def duration(s):
    s = s.replace("个", "").replace("钟头", "小时")
    s = re.sub(r"(\d+)半小时", r"\1小时30分", s)
    s = re.sub(r"(\d+)小时半", r"\1小时30分", s)
    s = re.sub(r"(\d+)分(?:钟)?半", r"\1分30秒", s)
    s = s.replace("半小时", "30分").replace("半分钟", "30秒").replace("刻钟", "刻")
    m = re.fullmatch(r"(?:(\d{1,5})小时)?(?:(\d{1,5})刻)?(?:(\d{1,5})分(?:钟)?)?(?:(\d{1,5})秒(?:钟)?)?", s)
    if not m:
        return 0
    h, q, minute, sec = [int(x or 0) for x in m.groups()]
    return h*3600+q*900+minute*60+sec


def span(seconds, ja=False):
    h, left = divmod(seconds, 3600)
    m, s = divmod(left, 60)
    units = ('時間', '分', '秒') if ja else ('小时', '分', '秒')
    if not ja and m and not s:
        units = ('小时', '分钟', '秒')
    return ''.join(str(n)+unit for n, unit in zip((h, m, s), units) if n) or '0秒'


def alarm_target(s, now):
    m = re.fullmatch(r'(今天|明天|后天|明早|明晚|今晚|今早)?(凌晨|早晨|早上|上午|中午|下午|傍晚|晚上|夜里)?'
                     r'(\d{1,2})(?:[:](\d{1,2})|[点时]钟?(半|1刻|3刻|\d{1,2}分?)?)', s)
    if not m:
        return None
    day, period, h, minute, zh = m.groups()
    if not period and day in ('明晚','今晚','明早','今早'):
        period = '晚上' if day.endswith('晚') else '早上'
    h = int(h)
    minute = int(minute or {'半':'30','1刻':'15','3刻':'45'}.get(zh,(zh or "0").rstrip("分")))
    if h>23 or minute>59:
        return None
    if period in ('下午','晚上','傍晚','夜里','中午') and 0<h<12 and (period!='中午' or h<6):
        h += 12
    elif period in ('凌晨','晚上','夜里') and h==12:
        h=0
    elif period in ('凌晨','早上','早晨','上午') and h>12:
        return None
    days = 2 if day=='后天' else int(bool(day and day.startswith('明')))
    target = now.replace(hour=h,minute=minute,second=0,microsecond=0)+timedelta(days=days)
    if not day and target<=now:
        target += timedelta(days=1)
    return target


def route(text, snapshot, now=None):
    """Return binary control and deterministic bilingual line, or None for ordinary chat.

    Snapshot = alarm ms left, timer ms left, target minute and status bits.
    An empty control never changes the device. Parse the entire requested value.
    """
    now = now or datetime.now(BEIJING)
    alarm, timer, info = snapshot
    s = unicodedata.normalize('NFKC', text)
    s = re.sub(r'[\s,。!?、，]+','',s)
    s = re.sub(r'^(?:你好|嗨)?(?:[七7柒][宫工公功]|西宫)?(?:请你?|能不能|可以|能|麻烦你?|给我|帮我|我想要?|我要|你|再|来){0,7}', '', s)
    s = re.sub(r'(?:可以吗|行吗|好吗|好不好|吗|吧|呀|哦|呢|啦|啊|呗)+$', '', s)
    s = s.replace('闹铃','闹钟').replace('闹中','闹钟').replace('定时器','倒计时').replace('计时器','倒计时').replace('倒记时','倒计时')
    s = re.sub(r'^叫我(.+?)起床$',r'\1叫我起床',s)
    if re.search('提醒我|叫我',s) and not re.search(r'点|时|分|秒|钟|刻|叫我起床|:',s):
        return None
    if not re.search('闹钟|倒计时|计时|叫醒我|叫我起床|[分秒钟点时半刻后]叫我|提醒我|提醒一下|定时|所有提醒|全部提醒', s):
        return None

    def reply(zh, ja, action='speakPoint', op=0, delay=0, minute=0):
        packet = struct.pack('<4sIII', b'CLK1', op, delay, minute) if op else b''
        return packet, [(action,zh,ja)]

    s = re.sub(r'^(?:把)?(?:这个|我的)?(倒计时|闹钟)(?:给我|帮我)', r'\1',s)
    if re.fullmatch(r'(?:把|将)?(?:我?的)?(?:这个|当前的?|已设的?)?(?:取消|停止|关闭|关掉|关了|清除|删掉|删除)(?:我?的)?(?:这个|当前的?|所有的?|全部的?)?(倒计时|计时|闹钟|提醒|闹钟和倒计时|倒计时和闹钟)(?:了|一下)?',s) or re.fullmatch(
            r'(?:把|将)?(?:我?的)?(?:所有的?|全部的?)?(闹钟|倒计时|计时|提醒|闹钟和倒计时|倒计时和闹钟)(?:都)?(?:取消|停止|关闭|关掉|清除|删掉|删除)(?:掉|了)?',s):
        if ('闹钟' in s and '计时' in s) or '提醒' in s:
            return reply('闹钟和倒计时都清除了。','アラームとタイマーを解除したよ。','nod',CLEAR_BOTH)
        if '闹钟' in s:
            return reply('闹钟已取消。','アラームを解除したよ。','nod',CLEAR_ALARM)
        return reply('倒计时已取消。','タイマーを取り消したよ。','nod',CLEAR_TIMER)

    if re.fullmatch(r'(?:把)?(?:(?:暂停|继续|恢复)(?:一下)?倒?计时|倒?计时(?:暂停|继续|恢复))',s):
        if not timer:
            return reply('现在没有倒计时。','今はタイマーを使っていないよ。')
        if '暂停' in s:
            return reply('倒计时暂停了。','タイマーを一時停止したよ。','nod',PAUSE)
        return reply('继续倒计时。','タイマーを再開するね。','nod',RESUME)
    if re.search(r'还剩|还要多久|还有多长时间|还有几秒|还有几分钟|还要几分钟|还要几秒|还有多长|多久响|剩余|还有多久|还剩下|还有多少|剩多少|剩多久|查询|查看|看一下|现在有|设了吗|有没|几点响|几点的|是几点|什么时候响|状态|几分钟了',s) and not re.search(r'\d|[一二两三四五六七八九十]',s.replace('看一下','')):
        if '闹钟' in s:
            if not alarm:
                return reply('现在没有设置闹钟。','アラームはセットされていないよ。')
            if info & SNOOZED:
                return reply('闹钟将在'+span((alarm+999)//1000)+'后再响。',span((alarm+999)//1000,True)+'後にまた鳴るよ。')
            h, m = divmod(info & 0xffff,60)
            if '多久' in s or '还' in s:
                return reply('还有'+span((alarm+999)//1000)+'响铃。',span((alarm+999)//1000,True)+'後に鳴るよ。')
            return reply(f'闹钟定在{h}点{m:02d}分。',f'アラームは{h}時{m}分だよ。')
        if not timer:
            return reply('现在没有倒计时。','タイマーは動いていないよ。')
        n=(timer+999)//1000
        status='已暂停，' if info & PAUSED else ''
        return reply(status+'还剩'+span(n)+'。',('一時停止中だよ。' if status else '')+'残り'+span(n,True)+'だよ。')

    if '每天' in s or '工作日' in s or '每周' in s or '周末' in s or '星期' in s:
        return reply('暂时只支持一次提醒，请说具体时间。','一回だけ設定できるよ。時刻を教えてね。')
    if re.search('不要|别给|不用|不想|不需要|不能|如果|假如|为什么|怎么|什么是|原理|电影|故事',s):
        return None
    # Standard spoken clock forms. Strip the alarm keyword only after the target
    # is normalized so incomplete or invalid times never become durations.
    s = s.replace('明天早晨','明天早上').replace('明天上午','明天早上').replace('明天晚上','明晚')
    s = re.sub('[零〇一二两三四五六七八九十百千]+',number,s)
    s = re.sub(r'(\d+)个(半?小时|半?钟头)', r'\1\2',s)
    s = re.sub(r'^(?:现在|从现在开始)?(?:新建|添加|设置|设定|打开|开启|开始|启动|设|定(?!时)|订|开|调|弄|来|做|打)?(?:1?个|1下)?','',s)
    s = re.sub(r'^(?:闹钟|倒计时|计时|定时)(?:设为|设置为|调到|到|设置|设定|开始|为|是|从|1下|1个|个)?','',s)
    s = re.sub(r'(?:后|以后|之后)?(?:再)?(?:的)?(?:闹钟|倒计时|计时|叫醒我|叫我起床|叫我|提醒我起床|提醒我|提醒一下我|提醒一下|响铃)$','',s)
    s = re.sub(r'(?:后|以后|之后)$','',s)
    target = alarm_target(s,now)
    if target is not None:
        if target <= now:
            return reply('这个时间已经过了，请换个时间。','もう過ぎているよ。別の時刻にしてね。')
        delay = int((target-now).total_seconds()*1000+0.999)
        day = (target.date()-now.date()).days
        h,m = target.hour,target.minute
        when=('今天','明天','后天')[day]
        jp=('今日','明日','明後日')[day]
        return reply(f'闹钟已设好，{when}{h:02d}:{m:02d}提醒你。',f'{jp}の{h}時{m}分にアラームをセットしたよ。','nod',ALARM,delay,h*60+m)
    seconds=duration(s)
    if 1 <= seconds <= 86400:
        return reply('开始倒计时，'+span(seconds)+'。',span(seconds,True)+'のタイマーをスタートするね。','speakPoint',TIMER,seconds*1000)
    return reply('请说早上七点的闹钟，或倒计时五分钟。','時刻か、タイマーの長さを教えてね。','think')
