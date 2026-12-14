"""Local scene commands. The browser owns the selection, not the weather service."""
import re

from wardrobe import REQUEST, END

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
    if target in ('自动', '自动模式', '真实环境', '默认', '实时', '原来', '原来的'):
        return 'auto' if re.search(NOUN, t) else None
    for key, (cn, _, _, _, _, synonyms) in SCENES.items():
        if re.fullmatch(cn + '|' + synonyms, target):
            return key
    # An explicit request for an unavailable background stays local as well.
    if found and match(NOUN + TO + '.+|' + TO + '.+' + NOUN):
        return 'unsupported'
    return None


def current(scene):
    if scene['effect'] == 'snow':
        return 'snow'
    return scene['background']


def resolve(intent, active):
    if intent in ('prev', 'next'):
        step = -1 if intent == 'prev' else 1
        return ORDER[(ORDER.index(active) + step) % len(ORDER)]
    return intent if intent == 'auto' or intent in SCENES else None


def settings(key):
    _, _, panel, sky, effect, _ = SCENES[key]
    return dict(background=panel, sky=sky, effect=effect, windy=effect == 'wind')


def confirmation(intent, selection, active):
    if intent in ('list', 'unsupported'):
        intro = '暂时没有这张背景哦。' if intent == 'unsupported' else ''
        names = '、'.join(row[0] for row in SCENES.values())
        return (intro + f'可选背景有{names}。试着说“换成星空背景”吧。',
                '朝焼けや星空、雪景色などから選べるよ。', 'speakBoth')
    if intent == 'auto':
        return '好啦，背景会跟着时间和天气变化啦。', 'また時間と天気に合わせて背景を変えるね。', 'wave'
    cn, jp = SCENES[selection or active][:2]
    if intent == 'current' or selection == active:
        return f'现在显示的是{cn}背景哦。', f'今の背景は{jp}だよ。', 'wave'
    return f'好啦，换成{cn}背景了！', f'背景を{jp}に変えたよ！', 'wave'
