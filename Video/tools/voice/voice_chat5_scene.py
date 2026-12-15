"""Program 5 background commands. The board reports the selected scene on every turn."""
import re
from voice_chat5_clock import CLOCK_CAP

ADDRESS = r'(?:七宫|七公|七工|西公|鸡公|七功|西宫|柒宫|[7７][宫公工功])'
REQUEST = r'(?:你好|嗨|哈喽)?(?:'+ADDRESS+r')?(?:请你?|求你?|麻烦你?|能不能|可以|能|来|给我|帮我|让你|你|我想看你|再|快|赶紧|试试|现在){0,5}'
END = r'(?:给我看(?:看)?|给我看看|看一下|看看|一下|好不好|可以吗|好吗|行吗|吧|呀|啊|啦|哦|吗|呢|呗){0,3}'

# The IDs for snow and wind share an existing scenery panel with other presets.
# id: (Chinese name, Japanese name, panel, sky, effect, spoken alternatives)
SCENES = {
    'dawn': ('清晨', '朝焼け', 'dawn', 'dawn', 'clear', '早晨|清早|早上|黎明|日出|晨光|朝霞|晨曦'),
    'day': ('白天', '青空', 'day', 'day', 'clear', '白昼|日间|白日|蓝天(?:白云)?|晴天|晴朗|白云|中午'),
    'dusk': ('黄昏', '夕焼け', 'dusk', 'dusk', 'clear', '傍晚|夕阳|日落|晚霞|落日|夕阳西下'),
    'night': ('星空', '星空', 'night', 'night', 'clear', '晚上|夜晚|夜间|夜空|深夜|黑夜|夜景|月夜|夜里|星夜|月亮|星星|满天星(?:空)?'),
    'winter': ('冬景', '冬景色', 'winter', 'day', 'clear', '寒冷|冬天|冬季|冬日|冰雪|冷天'),
    'rain': ('雨天', '雨の風景', 'rain', 'day', 'rain', '下雨(?:天)?|下着雨|雨景|雨中|雨水|小雨|大雨|雨滴|雨'),
    'heat': ('夏日', '夏の風景', 'heat', 'day', 'clear', '高温|夏天|夏季|炎夏|炎热|酷暑|阳光|烈日|盛夏'),
    'bedroom': ('卧室', '寝室', 'bedroom', 'night', 'clear', '房间|睡房|室内|房间里|晚安|睡觉|夜间卧室'),
    'snow': ('雪景', '雪景色', 'winter', 'day', 'snow', '下雪(?:天)?|下着雪|飘雪|雪天|雪花|雪地|大雪|小雪|雪'),
    'wind': ('大风', '風の吹く空', 'day', 'day', 'wind', '刮风|吹风|起风|有风|风天'),
}
ORDER = tuple(SCENES)
NOUN = r'(?:背景(?:图(?:片)?)?|场景|壁纸)'
VERB = r'(?:切换|更换|调换|变换|改|换|切|调|变|设置|设|转)'
TO = VERB + r'(?:一下|下)?(?:成|为|到|回|至|上)?'
PREFIX = REQUEST + r'(?:把|将)?(?:当前的?|现在的?|这个|这张|你的|屏幕的?)?'
RESET = (r'(?:恢复|切回|回到|切换到|换回|启用|开启|取消手动)(?:自动|实时|默认|原来的?|真实|天气)?' + NOUN
         + r'|(?:恢复|回到|切回)真实环境|(?:恢复|开启)?自动(?:切换|换)?背景'
         + r'|(?:让)?背景(?:恢复|切回|回到|换回)(?:自动|默认|实时|原来)(?:模式)?'
         + r'|(?:让)?背景(?:自动)?(?:跟随|根据|按照?|随)(?:真实)?(?:时间和天气|天气|时间)(?:自动)?(?:切换|变化|换)?'
         + r'|(?:跟随|根据|按照?|随)(?:真实)?(?:时间和天气|天气|时间)(?:自动)?(?:切换|变化|换)?背景')
# Restrict every match to a complete instruction. A weather question or a quoted
# command embedded in a longer sentence must not activate a scene.
NEXT = (r'(?:切换|更换|换|换换|换一换|换掉|换成|切)(?:一下|下|一个|一张|一幅|个|张|种|一种|另一个|另一张|下一个|下一张)?'
        + r'(?:新|别的|其他|新的)?' + NOUN + r'|' + NOUN + r'(?:切换|换一换|换一下|换一个|换一张|换掉)')
NAV = r'(?:(?:切换|换|切|回)(?:成|到|回)?)?(上|下)(?:一?[个张幅种]|一)' + NOUN
TARGET = (r'(?:' + NOUN + TO + r'|' + TO + r'(?:一个|一张|个|张|一个新的)?(?:' + NOUN + r'(?:为|到|成)?)?'
          + r'|显示|使用|来个|来一个|我想看(?:看)?|我想要|让我看看)(?P<name>.+?)')
NAMED = re.compile(r'(?P<subject>.+?)(?:的)?' + NOUN)


def parse(text):
    t = re.sub(r'[\s，。！？、.!?,～~：:]', '', text)
    if not 1 <= len(t) <= 40:
        return None

    def match(expr):
        return re.fullmatch(PREFIX + '(?:' + expr + ')' + END, t)

    if re.search('背景音|背景故事|背景乐|翻译|怎么|为什么|意思|功能|语音控制', t):
        return None
    if match(r'(?:切回|换回|恢复|切换到|回到|换成)(?:默认|原版|紫色|原来的?)的?'+NOUN):
        return 'original' if re.search('紫色|原版|原来', t) else 'day'
    if match(RESET):
        return 'auto'
    nav = match(NAV) or match(NOUN + r'(?:换到|切到|换成|换)?(上|下)一?[个张幅种]')
    if nav:
        return 'prev' if nav[1] == '上' else 'next'
    if match(NEXT):
        return 'next'
    if match(r'(?:有哪些|有什么|可以换哪些|能换哪些)' + NOUN + r'|' + NOUN + r'(?:有哪些|有什么)'):
        return 'list'
    if match(r'(?:是什么|是哪个)' + NOUN + r'|' + NOUN + r'(?:是什么|是哪个)'):
        return 'current'
    found = match(TARGET)
    target = found['name'] if found else t
    named = NAMED.fullmatch(target)
    if named:
        target = named['subject']
    elif not found or (not re.search(NOUN, t) and not re.search(VERB, t)):
        return None
    target = target.removesuffix('的')
    if target in ('原版', '紫色', '紫色渐变') and re.search(NOUN,t):
        return 'original'
    if target in ('自动', '自动模式', '真实环境', '默认', '实时', '原来', '原来的'):
        return 'auto' if re.search(NOUN, t) else None
    for key, (cn, _, _, _, _, synonyms) in SCENES.items():
        if re.fullmatch(cn + '|' + synonyms, target):
            return key
    # An explicit request for an unavailable background stays local as well.
    if found and match(NOUN + TO + '.+|' + TO + '.+' + NOUN):
        return 'unsupported'
    return None

AUTO = 16
REPLY = 128
HEADER = 0x42470000
NIGHT_CAP = 0x400
GOODNIGHT = REPLY | 0x20 | 8
BEDTIME = re.compile(
    r'(?:(?:你好|嗨)?' + ADDRESS + r')?(?:晚安(?:' + ADDRESS + r')?|'
    r'我(?:要|想|先|准备|要去|该|得|打算|去)睡(?:觉)?|该睡觉|睡觉去)(?:了|啦|咯|喽|呀|吧|啊|哦|呢){0,2}'
)


def bedtime(text):
    return bool(BEDTIME.fullmatch(re.sub(r'[\s，。！？、.!?,～~：:]', '', text)))

KEYS = ('original',) + ORDER


def decode_flags(flags):
    if flags in (0, 1):
        return bool(flags), None  # V19, or V20 without the optional card pack
    if flags & ~(0x11f | NIGHT_CAP | CLOCK_CAP) != HEADER or flags & 15 >= len(KEYS):
        raise ValueError('背景参数无效')
    return bool(flags & 0x100), flags & 31


def automatic():
    # Only requested by the explicit auto command. Never set clothes or actions.
    from datetime import datetime
    import voice_chat5_weather as conditions
    now = datetime.now(conditions.BEIJING)
    entry, _ = conditions._weather(now, [])
    if entry:
        (name, _), temp = entry[1]
        if "雪" in name:
            return 'snow'
        if "雨" in name:
            return 'rain'
        if temp < 10:
            return 'winter'
        if temp >= 30:
            return 'heat'
    return ('night' if now.hour < 5 or now.hour >= 19 else
            'dawn' if now.hour < 8 else 'day' if now.hour < 17 else 'dusk')


def route(text, state, *, night_capable=False):
    """Return VOICE_CHAT_TEXT.code and optional ordinary speech lines."""
    if state is None or not text:
        return 0, None
    if night_capable and bedtime(text):
        return GOODNIGHT, [('greet', '晚安，魔王大人，做个好梦，明天见哦。',
                            'おやすみ、魔王さん。いい夢を見てね。また明日。')]
    intent = parse(text)
    if not intent:
        if state & AUTO:
            new = AUTO | KEYS.index(automatic())
            if new != state:
                return REPLY | new, None
        return 0, None
    if intent in ('list', 'unsupported'):
        return 0, [
            ('speak', '背景有清晨、白天、黄昏、星空和卧室。',
             '朝焼け、青空、夕焼け、星空、寝室があるよ。'),
            ('speak', '还可以选冬景、雪景、雨天、夏日或大风。',
             '冬景色、雪景色、雨、夏、風も選べるよ。')]
    current = state & 15
    if intent in ('next', 'prev'):
        step = 1 if intent == 'next' else -1
        target = 1 + ((current or (0 if step == 1 else 1))-1+step) % len(ORDER)
    elif intent == 'current':
        target = current
    elif intent == 'auto':
        target = AUTO | KEYS.index(automatic())
    else:
        target = KEYS.index(intent)
    key = KEYS[target & 15]
    cn, ja = ('原版紫色', '元の紫色') if not target else SCENES[key][:2]
    if intent == 'current' or state == target and intent != 'auto':
        return 0, [('speak', f'现在是{cn}背景。', f'今の背景は{ja}だよ。')]
    if intent == 'auto':
        return REPLY | target, [('speak',f'恢复自动背景了，现在是{cn}。',f'自動に戻したよ。今は{ja}だよ。')]
    return REPLY | target, [('speak', f'好啦，换成{cn}背景了！', f'背景を{ja}に変えたよ！')]
