"""Dialogue policy. All environment-sensitive output is derived from one snapshot."""
from datetime import datetime
import re
import threading
import time

from environment import direct, environment_scene

LINES = {
 'morning': ('早上好呀，记得给自己准备一份早餐哦。','おはよう、朝ごはんも忘れないでね。','stretch'),
 'lunch': ('到午饭时间啦，要好好吃饭哦！','お昼だよ。ちゃんとご飯を食べてね！','tummy'),
 'break': ('休息一小会儿，看看远处，让眼睛也放个假吧。','少し遠くを見て、目を休ませてあげようね。','eyes'),
 'evening': ('今天也辛苦啦，晚饭吃过了吗？','今日もお疲れさま。晩ご飯はもう食べた？','wave'),
 'late': ('已经很晚啦，记得早点休息哦。','もう遅いよ、早めに休んでね。','yawn'),
 'midnight': ('这么晚还醒着呀，我都有点困了，一起早点休息吧。','まだ起きてたの？私も眠くなってきたよ、そろそろ休もうね。','drowsy'),
 'cold': ('外面挺冷的，出门记得多穿一点哦。','外は寒いから、暖かくして出かけてね。','hug'),
 'frost': ('好冷呀，出门把围巾和手套也戴上吧。','寒いね、マフラーと手袋も忘れないでね。','rub'),
 'hot': ('今天有点热，记得多喝水呀。','今日は暑いね、こまめに水を飲んでね。','fan'),
 'rain': ('外面在下雨，出门别忘了带伞呀。','雨が降っているよ、傘を忘れないでね。','umbrella'),
 'snow': ('下雪啦，走路慢一点，小心路滑哦。','雪だよ。滑らないように、ゆっくり歩いてね。','snow'),
 'wind': ('外面风挺大的，出门小心哦。','風が強いよ、気をつけて出かけてね。','wind'),
 'tired': ('辛苦啦，先歇一会儿吧，我陪着你。','お疲れさま。少し休もう、そばにいるよ。','comfort'),
 'bed': ('晚安，魔王大人，做个好梦，明天见哦。','おやすみ、魔王さん。いい夢を見てね。また明日。','bed'),
}
GROUP = {'late':'rest','midnight':'rest','frost':'cold'}
def bedtime(t):
    return bool(re.search(r'晚安|我(?:要|想|先|准备|去|得|该|打算|就要|要去)?睡(?:觉)?[了啦咯吧喽]|该睡觉了|睡觉去[啦了]|我要睡觉', t)
                and not re.search('别说|不要|不想|不睡|还不|没说|翻译|是什么意思|为什么|不准备|不打算|不是|如果',t))

def suggestions(t,e):
    h = datetime.fromisoformat(e['now']).hour
    w = e['weather']
    if re.search('累了|很累|好累|疲惫|疲劳|好困|很困|好烦|心情不好|难过|伤心|沮丧',t) and not re.search('不累|不困|不难过',t):
        yield 'tired'
        return
    if h>=22 or h<6:
        yield 'late' if h>=22 else 'midnight'
    if w and e['state']=='live':
        if w['kind'] in ('rain','snow'):
            yield w['kind']
        if w['wind']>=36:
            yield 'wind'
        if w['feels']<10:
            yield 'frost' if w['feels']<0 else 'cold'
        if w['feels']>=30:
            yield 'hot'
    if 6<=h<9: yield 'morning'
    if 11<=h<13: yield 'lunch'
    if 14<=h<17: yield 'break'
    if 18<=h<21: yield 'evening'


class Care:
    def __init__(self):
        self.last = {}
        self.lock = threading.Lock()

    def extra(self, t, e, reply, now=None):
        if re.search('天气预报|只接入了|暂时没取到|暂时没连上',reply):
            return None
        if re.search('故事|笑话|几句话|句话的|写一|代码|解释|解答|计算|只要|只需|带伞|穿什么|穿多少|不要提醒|不用提醒|只回答|别提醒|只说|只需要|翻译|已经吃|吃过了',t):
            return None
        if re.search('保暖|多穿|别着凉|记得|休息|早点睡|吃饭|多喝水|带伞|路滑|晚安|注意安全|吃[过午晚早]饭|别忘',reply):
            return None
        now = time.monotonic() if now is None else now
        with self.lock:
            for key in suggestions(t,e):
                # Avoid unrelated reminders on consecutive turns.
                if key != 'tired' and self.last and now - max(self.last.values()) < 300:
                    return None
                group = GROUP.get(key,key)
                if now - self.last.get(group,-10000) >= 7200:
                    self.last[group] = now
                    return LINES[key]
        return None


def answer(t, e):
    if bedtime(t):
        return [LINES['bed']]
    return direct(t,e)


def model_context(e):
    when = datetime.fromisoformat(e['now'])
    w = e['weather']
    weather = '当前天气未知，不猜测。'
    if w:
        weather = (f"泰安{w['at'][11:16]}的天气是{w['name']}，气温{w['temp']:g}℃，"
                   f"体感{w['feels']:g}℃，湿度{w['humidity']}%，风速{w['wind']:g}公里/小时。")
    return (f"\n本轮北京时间{when:%Y年%m月%d日 %H:%M}，{e['weekday']}。{weather}"
            "以上只作聊天背景，优先回答用户的问题，用一到两句简洁自然的中文，"
            "不要复述背景，不主动添加生活提醒，关怀由系统另行安排。"
            "没有预报和其他城市的数据，不编造。不要输出舞台指令、表情符号或括号动作。")


def cue(text,user):
    if re.search('累|沮丧|安慰|难过|辛苦|疲惫',user): return 'comfort'
    if re.search('你好|嗨|早安|早上好|再见|挥手',text): return 'wave'
    if re.search('开心|哈哈|高兴|太棒',text): return 'laugh'
    if re.search('害羞|不好意思',text): return 'shy'
    if re.search('吗|？|什么|怎么',text): return 'speakBoth'
    return 'speak'


def direction(e, previous, action):
    settings = environment_scene(e,previous)
    face = {'bed':'sleep','eyes':'tired','drowsy':'tired','yawn':'tired',
            'rub':'chilly','hug':'chilly','comfort':'gentle','laugh':'happy'}.get(action,'smile')
    if action=='bed':
        settings.update(outfit='pajamas',background='bedroom',effect='clear',sky='night',windy=False)
    return dict(**settings,face=face,action=action)
