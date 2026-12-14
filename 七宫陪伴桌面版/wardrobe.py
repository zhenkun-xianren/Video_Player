"""Local wardrobe commands. No shared state between different browser tabs."""
import re

NAMES = {
    'normal': ('日常装', 'いつもの服'),
    'winter': ('冬装', '冬服'),
    'summer': ('夏装', '夏服'),
    'pajamas': ('睡衣', 'パジャマ'),
}
ALIASES = {
    'normal': r'日常装?|平时的?衣服|原来的?衣服|原装|常服|原版(?:服装)?|默认服装',
    'winter': r'冬装|冬衣|冬天的?衣服|冬服|厚衣服|厚外套|大衣|棉袄',
    'summer': r'夏装|夏天的?衣服|夏服|夏裙|白裙子?|连衣裙|裙子|薄衣服',
    'pajamas': r'睡衣|睡袍|睡觉的?衣服',
}
ORDER = tuple(NAMES)
ADDRESS = r'(?:七宫|七公|七工|西公|鸡公|七功|西宫|柒宫|[7７][宫公工功])'
REQUEST = r'(?:你好|嗨|哈喽)?(?:'+ADDRESS+r')?(?:请你?|求你?|麻烦你?|能不能|可以|能|来|给我|帮我|让你|你|我想看你|再|快|赶紧|试试|现在){0,5}'
END = r'(?:给我看(?:看)?|给我看看|看一下|看看|一下|好不好|可以吗|好吗|行吗|吧|呀|啊|啦|哦|吗|呢|呗){0,3}'
NEXT = r'(?:换(?:一下|个|一套|套)?装|换(?:一下|一换|件|一件|套|一套|身|一身|个|另一套|下)?(?:新|别的|其他)?(?:衣服|服装|造型)|换一套|换一身|换套|换个造型|下一套(?:衣服|服装)?|换下一套|换装一下)'
RESET = r'(?:恢复|切回|回到|启用|开启|取消手动)(?:按天气|根据天气)?自动(?:换装|穿衣|模式)?|自动换装|(?:按|根据)天气(?:自动)?(?:换装|穿衣)|取消手动换装|恢复(?:天气换装|真实环境)'


def clean_asr(text):
    # Restrict correction of homophones to a complete short voice command.
    compact = re.sub(r'[\s，。！？、.!?,]', '', text)
    if re.fullmatch(r'(?:'+ADDRESS+r')?(?:请|求|请你)?换[装妆庄桩](?:吧|呀|啊)?', compact):
        return ('七宫，' if re.match(ADDRESS, compact) else '') + '请换装。'
    return text


def command(text, current):
    t = re.sub(r'[\s，。！？、.!?,～~]', '', text)
    if not 1 <= len(t) <= 40:
        return None
    def match(action):
        return re.fullmatch(REQUEST + '(?:' + action + ')' + END, t)
    if match(RESET):
        return 'auto'
    if match(NEXT):
        return ORDER[(ORDER.index(current) + 1) % len(ORDER)]
    for key, pattern in ALIASES.items():
        if match(r'(?:换成|换上|换回|换到|换套|换一套|改穿|穿上|穿|换|切换到|切换成|试试)(?:一套|一件|那套|那件)?(?:'+pattern+r')'):
            return key
    return None


def confirmation(selection, automatic, current):
    cn, ja = NAMES[automatic if selection == 'auto' else selection]
    if selection == 'auto':
        return f'好呀，恢复自动换装啦，现在穿的是{cn}。', f'また天気に合わせて着替えるね。今は{ja}だよ。', 'wave'
    if selection == current:
        return f'我已经穿着{cn}啦！', f'もう{ja}を着てるよ！', 'wave'
    return f'锵锵！换好{cn}啦，好看吗？', f'じゃーん！{ja}に着替えたよ。似合うかな？', 'wave'
