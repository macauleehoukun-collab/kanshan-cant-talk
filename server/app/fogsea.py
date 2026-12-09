"""雾海 FOG SEA：学英语的肉鸽牌战（2026-11-27 用户："做成学英语的类杀戮尖塔肉鸽，记得做完整，全部都你自己设计"、"单独做"）。

看山和 Archie 坐一块浮冰，从北极漂去 Archie 在苏格兰海边的家。海上的雾会把词吃掉。

- 卡 = 英语单词，按词性分工：名词打人、形容词修饰下一个名词、动词给下一个名词加效果、功能词（I / the / and / very…）做小事。
- 一回合出的牌按顺序排成一句话；凑成完整的英语句子（"I throw a big stone."）全场多一下，看山把这句念出来。
  He 后面的动词自动加 s、a 碰到元音自动变 an——语法在出牌里看见。
- 他只会你教的：战后三选一拿新词，拿了要先教他意思（三选一）。教对了写进看山的英语白名单（平时聊天也会用）；
  教错了是"半懂"卡（效果减半），篝火边复习好。
- 雾会往牌堆里塞"混词"（字母打乱的词），拼回去才能用。
- 五层（用户 11-27："搞成五层，第三层一个小 boss，第五层一个大 boss"）：浮冰海 → 北海 → 灯塔礁（小大家伙）→ 雾湾 → 高地海岸（大家伙）。
  第一、二、四层的尽头是雾墙，穿过去就到下一层。还有大雾（精英）、篝火、海鹦小铺、漂流木箱、冰碑（做题）、英文小事件。
- 隐藏的第六层（用户："达到某些条件、拿到关键物品或者负面藏品，开启其他道路去打更高难度的 boss、解锁其他结局"）：
  · 三样关键的东西（灯芯 / 星图 / 被吃掉的那一页）凑齐 → 雾心，打"无声"，结局"雾散了"
  · 身上的雾痕（负面藏品）到三个 → 雾的另一边，打"另一只看山"，结局"雾里的另一个他"
  · 第三层打赢以后可以搭爸爸的船回去 → 结局"爸爸的船"；走完第五层 → "到 Archie 家了"
- 词和题按学段来（fogquiz.py）：小学到六级，开源词库 7400 词；课题可以挑（单词 / 拼写 / 词组 / 语法的各个点）。

战斗规则在前端 web/src/fogrules.ts（同一套 id）；这里管一趟的进度、卡组、发奖励、教词、记录。
结构参考了开源的 oskarrough/slaytheweb（只参考设计：动作改状态、意图、力量 / 虚弱 / 易伤；没抄代码）。
关键物品开隐藏层的做法参考杀戮尖塔的三把钥匙开第四幕（只参考设计）。
"""
from __future__ import annotations

import hashlib
import json
import random

from . import db, diary
from . import fogquiz as Q

SCHEMA = """
create table if not exists fogsea_runs(
  kanshan_id integer primary key, data text not null, updated_at text not null);
create table if not exists fogsea_stats(
  kanshan_id integer primary key, runs integer not null default 0, wins integer not null default 0,
  best text, intro_done integer not null default 0);
create table if not exists fogsea_history(
  id integer primary key, kanshan_id integer not null, at text not null, result text not null);
create table if not exists fogsea_sentences(
  kanshan_id integer not null, text text not null, at text not null, primary key(kanshan_id, text));
"""

FLOORS = 7  # 老航线的层数（别的航线见 LAYOUTS）
COLS = 5
PATHS = 4
MAX_HP = 50

# ---------------- 航线（每片海随机抽一种布局）----------------
# cols / paths / floors：宽、几条路、几层；chest / rest：固定是木箱 / 篝火的层（最后一层一定是篝火）；
# w：中间各层抽房间的权重。用户 11-27："多做一点随机性、多做几种布局"、"多做几种类型，丰富一点"。
LAYOUTS = {
    "classic": {"zh": "老航线", "en": "THE OLD ROUTE", "note": "Archie 爸爸走过的路，什么都有一点",
                "cols": 5, "paths": 4, "floors": 7, "chest": [3], "rest": [6],
                "w": {"fight": 10, "event": 5, "elite": 4, "shop": 2, "rest": 2, "spell": 2, "listen": 2, "wreck": 1, "mystery": 2, "bottle": 2, "shells": 2, "aurora": 1, "whale": 1}},
    "narrow": {"zh": "窄水道", "en": "THE NARROWS", "note": "两边是冰崖，雾挤在一起，打得多、宝贝也多",
               "cols": 3, "paths": 3, "floors": 8, "chest": [4], "rest": [7],
               "w": {"fight": 12, "event": 3, "elite": 6, "shop": 2, "rest": 2, "spell": 1, "listen": 1, "wreck": 2, "mystery": 1, "bottle": 1, "shells": 1, "aurora": 1, "whale": 1}},
    "wide": {"zh": "开阔海", "en": "OPEN WATER", "note": "海面很宽，岔路多，路上的事也多",
             "cols": 6, "paths": 5, "floors": 6, "chest": [2], "rest": [5],
             "w": {"fight": 8, "event": 7, "elite": 3, "shop": 3, "rest": 2, "spell": 2, "listen": 3, "wreck": 1, "mystery": 2, "bottle": 3, "shells": 2, "aurora": 1, "whale": 2}},
    "islands": {"zh": "群岛", "en": "THE ISLANDS", "note": "一串小岛，岛上能练拼写、听回声",
                "cols": 5, "paths": 4, "floors": 7, "chest": [2, 5], "rest": [6],
                "w": {"fight": 7, "event": 3, "elite": 3, "shop": 2, "rest": 1, "spell": 5, "listen": 5, "wreck": 1, "mystery": 2, "bottle": 2, "shells": 3, "aurora": 1, "whale": 1}},
    "storm": {"zh": "风暴带", "en": "THE STORM BELT", "note": "大浪里全是大雾和沉船，篝火也多一层",
              "cols": 4, "paths": 4, "floors": 8, "chest": [3], "rest": [5, 7],
              "w": {"fight": 8, "event": 2, "elite": 7, "shop": 1, "rest": 1, "spell": 1, "listen": 1, "wreck": 5, "mystery": 2, "bottle": 2, "shells": 1, "aurora": 1, "whale": 1}},
    "fog": {"zh": "浓雾区", "en": "THE THICK FOG", "note": "看不清前面是什么，进去了才知道",
            "cols": 5, "paths": 4, "floors": 7, "chest": [3], "rest": [6],
            "w": {"fight": 5, "event": 2, "elite": 2, "shop": 1, "rest": 1, "spell": 1, "listen": 1, "wreck": 1, "mystery": 14, "bottle": 1, "shells": 1, "aurora": 1, "whale": 1}},
}

# ---------------- 难度 ----------------
DIFFS = {
    "calm": {"zh": "平静", "en": "CALM", "note": "雾软一点、手更热，适合第一次漂", "hp": 0.75, "dmg": 0.75, "gold": 1.2, "max_hp": 10},
    "normal": {"zh": "有浪", "en": "CHOPPY", "note": "照原样漂", "hp": 1.0, "dmg": 1.0, "gold": 1.0, "max_hp": 0},
    "storm": {"zh": "风暴", "en": "STORMY", "note": "雾更厚、下手更狠，冰晶也少", "hp": 1.3, "dmg": 1.3, "gold": 0.85, "max_hp": -5},
}
# ---------------- 一趟多长（用户 11-27："几分钟一局的、几十分钟一局的，分三个档"；界面上不写分钟，只说漂多远）----------------
# 11-27 改成五层以后：一趟总是五层，这里只管每层的路有多长
LENGTHS = {
    "short": {"zh": "近路", "en": "SHORTCUTS", "note": "每层的路短一点，一层四五步", "acts": 5, "floors": 4},
    "mid": {"zh": "照常漂", "en": "THE USUAL WAY", "note": "每层五六步，路上的事不多不少", "acts": 5, "floors": 5},
    "long": {"zh": "绕远路", "en": "THE LONG WAY", "note": "每层的路长，事多、东西也多", "acts": 5, "floors": None},
}
LAYERS = 5  # 正常的层数；再往下是隐藏的第六层

# ---------------- 海况：每片海随机抽一种，整片海都算数 ----------------
# mul：海图上这几种格子的权重乘几；其余字段在结算 / 商店里用
SEAS = {
    "warm": {"zh": "暖流", "en": "WARM CURRENT", "note": "每赢一场暖回 3", "mul": {}},
    "glitter": {"zh": "冰晶潮", "en": "GLITTER TIDE", "note": "冰晶多拿三成", "mul": {}, "gold": 1.3},
    "puffin": {"zh": "海鹦季", "en": "PUFFIN SEASON", "note": "小铺多、东西便宜", "mul": {"shop": 3}, "price": 0.85},
    "echo": {"zh": "回声海", "en": "ECHO WATERS", "note": "拼词岛、回声礁、漂流瓶、贝壳多", "mul": {"spell": 2.5, "listen": 2.5, "bottle": 2.5, "shells": 2.5}},
    "undertow": {"zh": "暗涌", "en": "UNDERTOW", "note": "大雾多，打赢给的冰晶也多", "mul": {"elite": 2}, "elite_gold": 1.5},
    "whales": {"zh": "鲸群", "en": "WHALE SONG", "note": "鲸背和极光多", "mul": {"whale": 5, "aurora": 2}},
}


def _sea(run: dict) -> dict:
    return SEAS.get((run.get("map") or {}).get("sea") or "", {})


# 冰碑（做题的格子）在每种航线里的权重
for _k, _v in {"classic": 3, "narrow": 2, "wide": 3, "islands": 5, "storm": 2, "fog": 2}.items():
    LAYOUTS[_k]["w"]["quiz"] = _v

# 层：pool = 用哪一组雾（ENCOUNTERS 的下标）；look = 海的颜色（前端 act0..4）；end = 尽头是雾墙还是大家伙
# boss 给了好几个就随机一个；hp / dmg：这一层的雾整体多厚、下手多重
ACTS = [
    {"id": "floe", "zh": "浮冰海", "en": "ICE FLOE SEA", "pool": 0, "look": 0, "end": "gate", "boss": "whale", "hp": 1.0, "dmg": 1.0},
    {"id": "north", "zh": "北海", "en": "THE NORTH SEA", "pool": 1, "look": 1, "end": "gate", "boss": "storm", "hp": 0.95, "dmg": 1.0},
    {"id": "reef", "zh": "灯塔礁", "en": "LIGHTHOUSE REEF", "pool": 1, "look": 1, "end": "boss", "boss": "storm", "bosses": ["whale", "storm"],
     "mini": True, "hp": 1.1, "dmg": 1.08},
    {"id": "loch", "zh": "雾湾", "en": "FOGGY LOCH", "pool": 2, "look": 2, "end": "gate", "boss": "greatfog", "hp": 1.0, "dmg": 1.05},
    {"id": "coast", "zh": "高地海岸", "en": "HIGHLAND COAST", "pool": 2, "look": 2, "end": "boss", "boss": "greatfog", "hp": 1.18, "dmg": 1.15},
    {"id": "heart", "zh": "雾心", "en": "THE HEART OF THE FOG", "pool": 3, "look": 3, "end": "boss", "boss": "hush", "hp": 1.25, "dmg": 1.2, "hidden": "keys"},
    {"id": "other", "zh": "雾的另一边", "en": "THE OTHER SIDE", "pool": 3, "look": 4, "end": "boss", "boss": "shade", "hp": 1.25, "dmg": 1.2, "hidden": "marks"},
]
HIDDEN = {"heart": 5, "other": 6}

# 关键的三样东西（凑齐了开雾心）。where 是地图上那一栏的说法：知道有这么三样，大概在哪找
KEYS = {
    "wick": {"zh": "灯塔的灯芯", "en": "Lighthouse Wick", "where": "灯塔礁的大家伙会考你，一道都别答错"},
    "star": {"zh": "北极星图", "en": "Star Chart", "where": "在篝火边别睡，抬头看星星"},
    "page": {"zh": "被吃掉的那一页", "en": "The Eaten Page", "where": "发光的大雾身上带着它"},
}
MARKS_NEED = 3  # 雾痕到几个开雾的另一边

ENDINGS = {
    "ship": {"zh": "爸爸的船", "en": "DAD'S BOAT", "hint": "第三层打赢以后，Archie 爸爸的船会来接。"},
    "home": {"zh": "到 Archie 家了", "en": "WELCOME HOME", "hint": "一直漂到第五层的尽头。"},
    "clear": {"zh": "雾散了", "en": "THE FOG LIFTS", "hint": "雾里藏着三样东西。凑齐了，第五层后面还有路。"},
    "other": {"zh": "雾里的另一个他", "en": "THE OTHER FOX", "hint": "雾在身上留的痕迹够多，它会开另一扇门。"},
}

# ---------------- 词卡 ----------------
# pos: n 名词 / v 动词 / adj 形容词 / fn 功能词（role: subj 主语 / det 冠词 / conj 连词 / adv 副词 / neg）
# fx：dmg 伤害 · hits 次数 · aoe 打全部 · block 挡 · heal 暖回 · draw 抽 · energy 热气 · weak 虚弱（雾打人少 25%）· vuln 易伤（雾挨打多 50%）
# mod：留给"下一个名词"的修饰 —— plus 加伤害 · times 次数翻倍 · also_block / also_heal 同时挡 / 暖（按伤害的比例）·
#      weak / vuln 附加 · aoe 变成打全部 · keep（and：不打断前面的修饰）· amp（very：下一个形容词翻倍）
# up：磨亮以后改动的字段
def _c(word, zh, pos, tier, cost, fx=None, mod=None, up=None, role=None, vi=False, icon=None, exhaust=False):
    return {"id": word, "word": word, "zh": zh, "pos": pos, "tier": tier, "cost": cost, "fx": fx or {}, "mod": mod or {},
            "up": up or {}, "role": role, "vi": vi, "icon": icon or word, "exhaust": exhaust}


CARDS = {c["id"]: c for c in [
    # —— 名词：打人 ——
    _c("snow", "雪", "n", 1, 1, {"dmg": 6}, up={"fx": {"dmg": 9}}),
    _c("ice", "冰", "n", 1, 1, {"dmg": 5, "block": 2}, up={"fx": {"dmg": 7, "block": 3}}),
    _c("fish", "鱼", "n", 1, 1, {"dmg": 4, "heal": 1}, up={"fx": {"dmg": 6, "heal": 2}}),
    _c("stone", "石头", "n", 1, 2, {"dmg": 12}, up={"fx": {"dmg": 16}}),
    _c("wave", "浪", "n", 1, 1, {"dmg": 4, "aoe": True}, up={"fx": {"dmg": 6, "aoe": True}}),
    _c("ball", "球", "n", 1, 1, {"dmg": 4, "draw": 1}, up={"fx": {"dmg": 6, "draw": 1}}),
    _c("egg", "蛋", "n", 1, 0, {"dmg": 3}, up={"fx": {"dmg": 5}}),
    _c("owl", "猫头鹰", "n", 1, 1, {"dmg": 4, "weak": 1}, up={"fx": {"dmg": 6, "weak": 1}}),
    _c("rock", "岩石", "n", 2, 2, {"dmg": 14}, up={"fx": {"dmg": 19}}),
    _c("storm", "风暴", "n", 2, 2, {"dmg": 8, "aoe": True}, up={"fx": {"dmg": 11, "aoe": True}}),
    _c("hammer", "锤子", "n", 2, 1, {"dmg": 9}, up={"fx": {"dmg": 12}}),
    _c("iceberg", "冰山", "n", 2, 2, {"dmg": 9, "block": 6}, up={"fx": {"dmg": 12, "block": 8}}),
    _c("anchor", "锚", "n", 2, 3, {"dmg": 22}, up={"fx": {"dmg": 30}}),
    _c("whale", "鲸", "n", 3, 3, {"dmg": 18, "aoe": True}, up={"fx": {"dmg": 24, "aoe": True}}),
    _c("thunder", "雷", "n", 3, 2, {"dmg": 10, "aoe": True, "weak": 1}, up={"fx": {"dmg": 13, "aoe": True, "weak": 1}}),
    _c("glacier", "冰川", "n", 3, 3, {"dmg": 16, "block": 12}, up={"fx": {"dmg": 20, "block": 15}}),
    _c("avalanche", "雪崩", "n", 3, 3, {"dmg": 15, "aoe": True, "vuln": 1}, up={"fx": {"dmg": 20, "aoe": True, "vuln": 1}}),
    _c("aurora", "极光", "n", 3, 1, {"dmg": 4, "aoe": True, "draw": 1}, up={"fx": {"dmg": 6, "aoe": True, "draw": 2}}),
    # —— 动词：给下一个名词加效果 ——
    _c("throw", "扔", "v", 1, 1, {}, {"times": 2}, up={"cost": 0}),
    _c("hide", "躲", "v", 1, 1, {"block": 5}, {"also_block": 1.0}, up={"fx": {"block": 8}}, vi=True),
    _c("eat", "吃", "v", 1, 1, {"heal": 1}, {"also_heal": 0.5}, up={"fx": {"heal": 3}}),
    _c("run", "跑", "v", 1, 1, {"draw": 2}, up={"fx": {"draw": 3}}, vi=True),
    _c("swim", "游泳", "v", 1, 0, {"draw": 1}, up={"fx": {"draw": 1, "block": 3}}, vi=True),
    _c("kick", "踢", "v", 2, 1, {"dmg": 6}, {"plus": 3}, up={"fx": {"dmg": 9}, "mod": {"plus": 4}}),
    _c("freeze", "冻住", "v", 2, 1, {"weak": 2}, {"weak": 1}, up={"fx": {"weak": 3}}),
    _c("shout", "大喊", "v", 2, 1, {"vuln": 1, "aoe": True}, up={"fx": {"vuln": 2, "aoe": True}}, vi=True),
    _c("push", "推", "v", 2, 1, {"dmg": 4}, {"plus": 5}, up={"fx": {"dmg": 6}, "mod": {"plus": 7}}),
    _c("break", "打碎", "v", 3, 2, {}, {"aoe": True, "plus": 4}, up={"cost": 1}),
    _c("protect", "保护", "v", 3, 2, {"block": 13}, up={"fx": {"block": 18}}),
    _c("remember", "想起", "v", 3, 1, {"recall": 1}, up={"cost": 0}, vi=True, exhaust=True),
    # —— 形容词：修饰下一个名词 ——
    _c("big", "大的", "adj", 1, 1, {}, {"plus": 5}, up={"mod": {"plus": 8}}),
    _c("cold", "冷的", "adj", 1, 1, {}, {"plus": 1, "weak": 1}, up={"mod": {"plus": 3, "weak": 1}}),
    _c("hot", "热的", "adj", 1, 1, {"heal": 2}, {"plus": 2}, up={"fx": {"heal": 3}, "mod": {"plus": 3}}),
    _c("small", "小的", "adj", 1, 0, {"draw": 1}, {"plus": 1}, up={"mod": {"plus": 3}}),
    _c("white", "白的", "adj", 1, 0, {"block": 3}, up={"fx": {"block": 5}}),
    _c("heavy", "重的", "adj", 2, 1, {}, {"plus": 8}, up={"mod": {"plus": 11}}),
    _c("sharp", "尖的", "adj", 2, 1, {}, {"plus": 2, "vuln": 2}, up={"mod": {"plus": 4, "vuln": 2}}),
    _c("quick", "快的", "adj", 2, 0, {"draw": 1}, up={"fx": {"draw": 2}}),
    _c("frozen", "冻住的", "adj", 2, 1, {}, {"weak": 2}, up={"mod": {"weak": 2, "plus": 3}}),
    _c("huge", "巨大的", "adj", 3, 2, {}, {"times": 2}, up={"cost": 1}),
    _c("brave", "勇敢的", "adj", 3, 1, {"block": 6}, {"plus": 3}, up={"fx": {"block": 9}, "mod": {"plus": 4}}),
    _c("gentle", "温柔的", "adj", 3, 1, {"heal": 3}, {"also_heal": 0.5}, up={"fx": {"heal": 5}}),
    # —— 功能词 ——
    _c("I", "我", "fn", 1, 0, {"block": 3}, role="subj", up={"fx": {"block": 5}}, icon="i"),
    _c("you", "你", "fn", 1, 0, {"vuln": 1}, role="subj", up={"fx": {"vuln": 2}}),
    _c("we", "我们", "fn", 2, 1, {"block": 4, "ally": 4}, role="subj", up={"fx": {"block": 6, "ally": 6}}),
    _c("he", "他", "fn", 2, 0, {"draw": 1}, role="subj", up={"fx": {"draw": 1, "block": 3}}),
    _c("the", "这个", "fn", 1, 0, {}, {"plus": 2}, role="det", up={"mod": {"plus": 4}}),
    _c("a", "一个", "fn", 1, 0, {"draw": 1}, {"plus": 1}, role="det", up={"mod": {"plus": 2}}),
    _c("and", "和", "fn", 1, 0, {"draw": 1}, {"keep": True}, role="conj", up={"fx": {"draw": 2}}),
    _c("very", "非常", "fn", 2, 0, {}, {"amp": 2}, role="adv", up={"fx": {"draw": 1}}),
    _c("not", "不", "fn", 3, 1, {"cancel": 1}, role="neg", up={"cost": 0}, exhaust=True),
]}
STARTER = ["snow", "snow", "ice", "ice", "fish", "I", "I", "hide", "hide", "throw", "cold"]

# ---------------- 词库里的词变成卡（用户 11-27："词怎么这么少，至少到四级"）----------------
# 手画的 55 张卡之外，开源词库里的名词 / 动词 / 形容词都能当牌：按词性分工，按"比你的学段难多少"定强弱
# （越难的词越厉害，学难词有甜头）。同一个词的效果固定（按词算哈希挑模板），卡面是排版出来的大字。
_GEN = {
    "n": {
        1: [(1, {"dmg": 6}, {"dmg": 9}), (1, {"dmg": 5, "block": 3}, {"dmg": 7, "block": 4}), (1, {"dmg": 4, "draw": 1}, {"dmg": 6, "draw": 1}),
            (1, {"dmg": 4, "weak": 1}, {"dmg": 6, "weak": 1}), (1, {"dmg": 3, "aoe": True}, {"dmg": 5, "aoe": True}), (1, {"dmg": 4, "heal": 1}, {"dmg": 6, "heal": 2})],
        2: [(1, {"dmg": 9}, {"dmg": 12}), (1, {"dmg": 7, "block": 4}, {"dmg": 9, "block": 6}), (1, {"dmg": 6, "vuln": 1}, {"dmg": 8, "vuln": 2}),
            (2, {"dmg": 8, "aoe": True}, {"dmg": 11, "aoe": True}), (2, {"dmg": 15}, {"dmg": 20}), (1, {"dmg": 5, "draw": 1, "heal": 1}, {"dmg": 7, "draw": 1, "heal": 2})],
        3: [(2, {"dmg": 19}, {"dmg": 25}), (2, {"dmg": 10, "aoe": True, "weak": 1}, {"dmg": 13, "aoe": True, "weak": 1}),
            (2, {"dmg": 12, "block": 8}, {"dmg": 15, "block": 11}), (1, {"dmg": 6, "hits": 2}, {"dmg": 8, "hits": 2}),
            (3, {"dmg": 27}, {"dmg": 35}), (1, {"dmg": 8, "vuln": 2}, {"dmg": 11, "vuln": 2})],
    },
    "v": {  # 及物：给下一个名词使劲
        1: [(1, {}, {"times": 2}, {"cost": 0}), (1, {"dmg": 3}, {"plus": 3}, {"fx": {"dmg": 5}}), (1, {"block": 4}, {"also_block": 1.0}, {"fx": {"block": 7}}),
            (0, {}, {"plus": 2}, {"mod": {"plus": 4}})],
        2: [(1, {"dmg": 5}, {"plus": 4}, {"fx": {"dmg": 8}, "mod": {"plus": 5}}), (1, {"weak": 1}, {"weak": 1, "plus": 2}, {"fx": {"weak": 2}}),
            (1, {"heal": 2}, {"also_heal": 0.5}, {"fx": {"heal": 4}}), (1, {}, {"vuln": 2, "plus": 2}, {"cost": 0})],
        3: [(2, {}, {"aoe": True, "plus": 5}, {"cost": 1}), (1, {"dmg": 6}, {"plus": 6, "weak": 1}, {"fx": {"dmg": 9}, "mod": {"plus": 8, "weak": 1}}),
            (1, {"block": 8}, {"times": 2}, {"fx": {"block": 12}}), (2, {"draw": 2}, {"plus": 8}, {"cost": 1})],
    },
    "vi": {  # 不及物：自己有用（I run.）
        1: [(1, {"draw": 2}, {}, {"fx": {"draw": 3}}), (1, {"block": 6}, {}, {"fx": {"block": 9}}), (0, {"draw": 1}, {}, {"fx": {"draw": 1, "block": 3}})],
        2: [(1, {"block": 9, "draw": 1}, {}, {"fx": {"block": 12, "draw": 1}}), (1, {"heal": 3, "draw": 1}, {}, {"fx": {"heal": 5, "draw": 1}}), (0, {"draw": 2}, {}, {"fx": {"draw": 3}})],
        3: [(1, {"block": 12, "draw": 2}, {}, {"fx": {"block": 16, "draw": 2}}), (1, {"energy": 1, "draw": 2}, {}, {"cost": 0}), (2, {"block": 20}, {}, {"fx": {"block": 26}})],
    },
    "adj": {
        1: [(1, {}, {"plus": 5}, {"mod": {"plus": 8}}), (1, {}, {"plus": 1, "weak": 1}, {"mod": {"plus": 3, "weak": 1}}), (0, {"block": 3}, {}, {"fx": {"block": 5}}),
            (0, {"draw": 1}, {"plus": 1}, {"mod": {"plus": 3}})],
        2: [(1, {}, {"plus": 8}, {"mod": {"plus": 11}}), (1, {}, {"plus": 2, "vuln": 2}, {"mod": {"plus": 4, "vuln": 2}}), (1, {"block": 5}, {"plus": 3}, {"fx": {"block": 7}, "mod": {"plus": 4}}),
            (0, {"draw": 1}, {"plus": 2}, {"fx": {"draw": 2}})],
        3: [(2, {}, {"times": 2}, {"cost": 1}), (1, {"block": 6}, {"plus": 5}, {"fx": {"block": 9}, "mod": {"plus": 7}}), (1, {"heal": 3}, {"also_heal": 0.5, "plus": 3}, {"fx": {"heal": 5}}),
            (1, {}, {"plus": 6, "aoe": True}, {"cost": 0})],
    },
}


def _h(w: str) -> int:
    return int(hashlib.md5(w.encode()).hexdigest()[:8], 16)


def gen_def(w: str, level: int) -> dict | None:
    """词库里的一个词 → 一张卡（level 是这一趟的学段）"""
    if w in CARDS:
        return CARDS[w]
    d = Q.word(w)
    if not d or d["pos"] not in ("n", "v", "vi", "adj"):
        return None
    rel = d["lv"] - level
    tier = 1 if rel <= -1 else 2 if rel == 0 else 3
    if level <= 1:
        tier = 1 if d["lv"] <= 1 else 2
    pos = d["pos"]
    vi = pos == "vi"
    opts = _GEN["vi" if vi else pos][tier]
    t = opts[_h(w) % len(opts)]
    if pos == "n":
        cost, fx, upfx = t
        mod, up = {}, {"fx": upfx}
    else:
        cost, fx, mod, up = t
    return {"id": w, "word": w, "zh": d["zh"], "pos": "v" if vi else pos, "tier": tier, "cost": cost, "fx": dict(fx),
            "mod": dict(mod), "up": up, "role": None, "vi": vi, "icon": "", "exhaust": False, "gen": True, "lv": d["lv"]}


def _def(run: dict, w: str) -> dict:
    if w in CARDS:
        return CARDS[w]
    d = (run.get("defs") or {}).get(w) or gen_def(w, run.get("level", 3))
    return d or {"id": w, "word": w, "zh": "", "pos": "n", "tier": 1, "cost": 1, "fx": {"dmg": 5}, "mod": {}, "up": {}, "role": None,
                 "vi": False, "icon": "", "exhaust": False, "gen": True}


def _ensure_defs(run: dict, words) -> None:
    defs = run.setdefault("defs", {})
    for w in words:
        if w not in CARDS and w not in defs:
            g = gen_def(w, run.get("level", 3))
            if g:
                defs[w] = g
def _cardable(w: str) -> bool:
    """能当牌的词：手画的 51 张 + 词库里的名词 / 动词 / 形容词"""
    if w in CARDS:
        return True
    d = Q.word(w)
    return bool(d and d["pos"] in ("n", "v", "vi", "adj"))


def _card_pos(w: str) -> str:
    if w in CARDS:
        return CARDS[w]["pos"]
    d = Q.word(w)
    return "v" if d and d["pos"] == "vi" else (d["pos"] if d else "")


_BANK_ROWS: list | None = None


def bank_words() -> list:
    """词库页用：[词, 中文, 词性, 学段]（手画的牌学段记 0）"""
    global _BANK_ROWS
    if _BANK_ROWS is None:
        rows = [[c["id"], c["zh"], c["pos"], 0] for c in CARDS.values()]
        rows += [[w, d["zh"], "v" if d["pos"] == "vi" else d["pos"], d["lv"]] for w, d in Q.bank()["words"].items()
                 if w not in CARDS and d["pos"] in ("n", "v", "vi", "adj")]
        _BANK_ROWS = rows
    return _BANK_ROWS


INTRO_WORDS = ["snow", "ice", "fish", "I", "hide", "throw", "cold"]

# ---------------- 遗物 ----------------
RELICS = {
    "scarf": {"zh": "Archie 的格子围巾", "en": "Tartan Scarf", "note": "每场第一句完整的句子，多抽 2 张。", "pool": "start"},
    "teapot": {"zh": "小茶壶", "en": "Teapot", "note": "每场打完，暖回 4 点。", "pool": "common"},
    "dictionary": {"zh": "口袋字典", "en": "Pocket Dictionary", "note": "每场第一张混词自己拼好。", "pool": "common"},
    "umbrella": {"zh": "雨伞", "en": "Umbrella", "note": "每场一开始挡 6。", "pool": "common"},
    "postcard": {"zh": "明信片", "en": "Postcard", "note": "拿新词时多一个可以挑。", "pool": "common"},
    "biscuits": {"zh": "字母饼干", "en": "Alphabet Biscuits", "note": "每场第一回合多抽 2 张。", "pool": "common"},
    "lantern": {"zh": "冰晶灯", "en": "Ice Lantern", "note": "每场第一回合多 1 口热气。", "pool": "common"},
    "feather": {"zh": "海鹦羽毛", "en": "Puffin Feather", "note": "体温上限多 8。", "pool": "common"},
    "ticket": {"zh": "旧船票", "en": "Old Ferry Ticket", "note": "海鹦小铺打八折。", "pool": "common"},
    "watch": {"zh": "怀表", "en": "Pocket Watch", "note": "一回合只出了 3 张以内，下回合多抽 2 张。", "pool": "uncommon"},
    "postbox": {"zh": "红色邮筒", "en": "Red Postbox", "note": "每说出 3 句完整的句子，所有的雾挨 10 下。", "pool": "uncommon"},
    "grammar": {"zh": "语法书", "en": "Grammar Book", "note": "完整句子的伤害多一半。", "pool": "uncommon"},
    "poems": {"zh": "诗集", "en": "Book of Poems", "note": "形容词少花 1 口热气。", "pool": "rare"},
    "shell": {"zh": "回音海螺", "en": "Echo Shell", "note": "每回合多 1 口热气；拿新词时少一个可以挑。", "pool": "boss"},
    "backpack": {"zh": "大书包", "en": "Big Backpack", "note": "每回合多抽 1 张。", "pool": "boss"},
    "golden": {"zh": "金色字母", "en": "Golden Letters", "note": "所有名词多打 3。", "pool": "boss"},
    # —— 雾痕：雾留在身上的东西，有坏处；攒到三个，第五层后面会多一扇门 ——
    "chill": {"zh": "冻僵的爪子", "en": "Frozen Paw", "note": "每场一开始体温 -3。", "pool": "mark"},
    "murmur": {"zh": "雾的低语", "en": "The Whisper", "note": "每场一开始，牌堆里多一张混词。", "pool": "mark"},
    "crack": {"zh": "裂开的镜子", "en": "Cracked Mirror", "note": "雾一开始就变强 1。", "pool": "mark"},
    "hollow": {"zh": "空心的词", "en": "Hollow Word", "note": "每场第一回合少抽 1 张。", "pool": "mark"},
    "noname": {"zh": "忘掉的名字", "en": "Forgotten Name", "note": "体温上限 -6。", "pool": "mark"},
    "echo": {"zh": "回不去的回声", "en": "Lost Echo", "note": "拿新词时少一个可以挑。", "pool": "mark"},
}
MARKS = [k for k, v in RELICS.items() if v["pool"] == "mark"]

# ---------------- 雾 ----------------
# 前端照 kind 出招（意图用英文动词写，旁边小字中文）；这里只要血量和名字
ENEMIES = {
    "mumble": {"zh": "嘟囔雾", "en": "Mumble", "hp": (22, 26), "act": 0},
    "gull": {"zh": "雾鸥", "en": "Fog Gull", "hp": (14, 17), "act": 0},
    "crab": {"zh": "冰蟹", "en": "Ice Crab", "hp": (29, 33), "act": 0},
    "seal": {"zh": "雾海豹", "en": "Fog Seal", "hp": (56, 60), "act": 0, "elite": True},
    "whale": {"zh": "雾鲸", "en": "Fog Whale", "hp": (112, 112), "act": 0, "boss": True},
    "mist": {"zh": "海雾", "en": "Sea Mist", "hp": (32, 36), "act": 1},
    "lantern": {"zh": "灯笼鱼", "en": "Lantern Fish", "hp": (26, 30), "act": 1},
    "arm": {"zh": "雾触手", "en": "Fog Arm", "hp": (20, 23), "act": 1},
    "ghost": {"zh": "灯塔的回声", "en": "Lighthouse Echo", "hp": (72, 78), "act": 1, "elite": True},
    "storm": {"zh": "风暴嘴", "en": "Storm Mouth", "hp": (110, 110), "act": 1, "boss": True},
    "smog": {"zh": "烟雾", "en": "Smog", "hp": (40, 45), "act": 2},
    "pigeon": {"zh": "雾鸽", "en": "Fog Pigeon", "hp": (22, 25), "act": 2},
    "clock": {"zh": "发条雾", "en": "Clockwork Fog", "hp": (44, 48), "act": 2},
    "piper": {"zh": "风笛雾", "en": "Fog Piper", "hp": (78, 84), "act": 2, "elite": True},
    "greatfog": {"zh": "大雾", "en": "The Great Fog", "hp": (165, 165), "act": 2, "boss": True},
    "hush": {"zh": "无声", "en": "The Hush", "hp": (230, 230), "act": 3, "boss": True},
    "shade": {"zh": "另一只看山", "en": "The Other Fox", "hp": (205, 205), "act": 3, "boss": True},
}
ENCOUNTERS = [
    # 每片海：普通（前两层更弱）/ 普通 / 精英
    {"easy": [["mumble"], ["gull", "gull"], ["crab"]], "hard": [["mumble", "gull"], ["crab", "gull"], ["mumble", "mumble"]], "elite": [["seal"]]},
    {"easy": [["mist"], ["arm", "arm"], ["lantern"]], "hard": [["mist", "arm"], ["lantern", "arm"], ["lantern", "lantern"]], "elite": [["ghost"]]},
    {"easy": [["smog"], ["pigeon", "pigeon"], ["clock"]], "hard": [["smog", "pigeon"], ["clock", "pigeon"], ["pigeon", "pigeon", "pigeon"]], "elite": [["piper"]]},
    # 隐藏层：以前的大雾当小怪
    {"easy": [["seal"], ["ghost"]], "hard": [["piper"], ["ghost", "gull"], ["seal", "arm"], ["smog", "clock"]], "elite": [["piper", "pigeon"], ["ghost", "mist"], ["seal", "lantern"]]},
]

# ---------------- 事件（英文，读懂了才好选；每个选项下面一行小字中文） ----------------
# eff：hp ± · maxhp + · gold ± · relic 随机遗物 · upgrade 随机磨亮 / pick_upgrade 自己挑 · remove 自己挑一张去掉 ·
#      dup 自己挑一张复制 · word 新词（要教）· spell 拼词小游戏 · gamble · quiz（读短文答题）
EVENTS = {
    "bottle": {"act": None, "title": ["A Bottle in the Fog", "雾里的漂流瓶"],
               "text": ["A bottle drifts by. There is a note inside.", "\"Help! The fog ate my words.\""],
               "zh": "漂过来一个瓶子，里面有张纸条：“救命！雾把我的词吃掉了。”",
               "choices": [{"en": "Give him one of your words.", "zh": "送他一个你的词（去掉一张卡，+25 冰晶）", "eff": {"remove": 1, "gold": 25}, "after": ["The bottle floats away, happy.", "瓶子开心地漂走了。"]},
                           {"en": "Keep the bottle.", "zh": "瓶子留下（+35 冰晶）", "eff": {"gold": 35}, "after": ["There are crystals in the bottle!", "瓶子里还有冰晶！"]},
                           {"en": "Let it go.", "zh": "让它漂走", "eff": {}}]},
    "puffin": {"act": None, "title": ["The Puffin Can't Spell", "不会拼写的海鹦"],
               "text": ["A puffin looks at you.", "\"How do you spell this word? I forgot.\""],
               "zh": "一只海鹦盯着你：“这个词怎么拼？我忘了。”",
               "choices": [{"en": "Help him spell it.", "zh": "帮它拼（拼对了磨亮一张卡）", "eff": {"spell": 1}},
                           {"en": "Sorry, I have to go.", "zh": "抱歉，我得走了", "eff": {}}]},
    "story": {"act": None, "title": ["Archie's Story", "Archie 讲的故事"],
              "text": ["Archie sits down next to you.", "\"When I was small, I was afraid of the sea. My mum said: the sea is big, but you are brave.\""],
              "zh": "Archie 挨着你坐下，讲他小时候怕海的事。",
              "quiz": {"q": "What did Archie's mum say?", "zh": "Archie 的妈妈说了什么？",
                       "a": ["You are brave.", "The sea is small.", "Go home now."], "ok": 0},
              "choices": [{"en": "Answer him.", "zh": "回答他（答对了体温上限 +6）", "eff": {"quiz": 1, "maxhp": 6}},
                          {"en": "Just listen.", "zh": "只是听着（暖回 6）", "eff": {"hp": 6}, "after": ["\"Thank you for listening.\"", "“谢谢你听我讲。”"]}]},
    "pup": {"act": None, "title": ["A Lost Seal Pup", "走丢的小海豹"],
            "text": ["A seal pup is crying on the ice.", "\"I can't find my mum.\""],
            "zh": "冰上一只小海豹在哭：“我找不到妈妈了。”",
            "choices": [{"en": "Help him look for her.", "zh": "陪它找（-7 体温，得一样东西）", "eff": {"hp": -7, "relic": 1}, "after": ["You find his mum! She gives you a gift.", "找到妈妈了！海豹妈妈送了你们一样东西。"]},
                        {"en": "Give him a fish.", "zh": "给它一条鱼（去掉一张 fish，暖回 12）", "eff": {"remove_word": "fish", "hp": 12}, "need": "fish", "after": ["He eats the fish and stops crying.", "它吃了鱼，不哭了。"]},
                        {"en": "Say goodbye.", "zh": "说再见", "eff": {}}]},
    "thin": {"act": None, "title": ["DANGER: THIN ICE", "危险：薄冰"],
             "text": ["A sign stands in the snow.", "DANGER: THIN ICE. DO NOT RUN."],
             "zh": "雪里插着一块牌子：危险，薄冰，不要跑。",
             "choices": [{"en": "Go around.", "zh": "绕过去（-3 体温，走得累）", "eff": {"hp": -3}, "after": ["It is a long way round.", "绕了好远。"]},
                         {"en": "Run across!", "zh": "跑过去！（一半可能 +50 冰晶，一半可能 -10 体温）", "eff": {"gamble": 1}}]},
    "mirror": {"act": None, "title": ["The Ice Mirror", "冰镜子"],
               "text": ["In the ice, you see another little fox.", "It copies everything you do."],
               "zh": "冰里有另一只小狐狸，你做什么它就学什么。",
               "choices": [{"en": "Wave hello.", "zh": "挥挥手（复制一张卡）", "eff": {"dup": 1}},
                           {"en": "Walk away.", "zh": "走开", "eff": {}}]},
    "soup": {"act": None, "title": ["The Soup Boat", "卖汤的小船"],
             "text": ["A little boat comes out of the fog.", "\"Hot soup! Twenty crystals a bowl!\""],
             "zh": "雾里划出一条小船：“热汤！二十颗冰晶一碗！”",
             "choices": [{"en": "One bowl, please.", "zh": "来一碗（-20 冰晶，暖回 18）", "eff": {"gold": -20, "hp": 18}, "cost": 20, "after": ["\"Enjoy!\" The soup is very hot.", "“慢慢喝！”汤很烫，看山一口气喝完了。"]},
                         {"en": "No, thank you.", "zh": "不用了，谢谢", "eff": {}}]},
    "letters": {"act": None, "title": ["Letter Snow", "下字母雪了"],
                "text": ["Letters fall from the sky like snow.", "A, B, C... they make a new word!"],
                "zh": "天上下起了字母雪，落在冰上拼成了一个新词。",
                "choices": [{"en": "Catch the word.", "zh": "接住这个词（得一个新词，要教他）", "eff": {"word": 1}},
                            {"en": "Catch some crystals.", "zh": "接冰晶（+20 冰晶）", "eff": {"gold": 20}, "after": ["The letters melt into crystals.", "字母化成了冰晶。"]}]},
    "keeper": {"act": [1, 2], "title": ["The Lighthouse Keeper", "守灯塔的老人"],
               "text": ["An old keeper smiles at you.", "\"The fog is not bad, little fox. It just forgets things. Rest here.\""],
               "zh": "守灯塔的老人笑着说：“雾不坏，小狐狸。它只是总忘事。歇一会儿吧。”",
               "choices": [{"en": "Rest here.", "zh": "歇一会儿（暖回一半）", "eff": {"hp_pct": 0.5}, "after": ["You sleep by the warm lamp.", "你们在暖和的灯下睡了一觉。"]},
                           {"en": "Ask about the fog.", "zh": "问问雾的事（自己挑一张磨亮）", "eff": {"pick_upgrade": 1}}]},
    "tea": {"act": [3, 4], "title": ["Tea on the Pier", "码头上的茶"],
            "text": ["A cat in a hat is on the pier.", "\"Would you like some tea? Milk or lemon?\""],
            "zh": "码头上一只戴帽子的猫：“要喝茶吗？加牛奶还是柠檬？”",
            "choices": [{"en": "Milk, please.", "zh": "牛奶，谢谢（暖回 8，体温上限 +4）", "eff": {"hp": 8, "maxhp": 4}, "after": ["\"Good choice.\" The cat smiles.", "“好选择。”猫笑了。"]},
                        {"en": "Lemon, please.", "zh": "柠檬，谢谢（随机磨亮两张）", "eff": {"upgrade": 2}, "after": ["Sour! But your head feels clear.", "好酸！不过脑子清楚多了。"]}]},
    "drummer": {"act": [3, 4], "title": ["The Lonely Drum", "一面孤单的鼓"],
                "text": ["Someone left a drum on the shore.", "\"Play me,\" it seems to say."],
                "zh": "岸边有人落下一面鼓，好像在说“敲敲我”。",
                "choices": [{"en": "Play it loudly.", "zh": "使劲敲（-5 体温，得一样东西）", "eff": {"hp": -5, "relic": 1}, "after": ["BOOM! Something falls out of the drum.", "咚！鼓里掉出来一样东西。"]},
                            {"en": "Play it softly.", "zh": "轻轻敲（+30 冰晶）", "eff": {"gold": 30}, "after": ["Tap, tap. A fish brings you crystals.", "嗒、嗒。一条鱼给你们送来了冰晶。"]}]},
}

# 沉船格子专用（kind: wreck）：冒险换东西
EVENTS.update({
    "sunken": {"act": None, "kind": "wreck", "title": ["A Sunken Ship", "沉船"],
               "text": ["An old ship lies under the ice.", "Something is shining inside."],
               "zh": "冰底下躺着一条旧船，船舱里有东西在发光。",
               "choices": [{"en": "Dive in!", "zh": "潜下去（-8 体温，得一样东西）", "eff": {"hp": -8, "relic": 1},
                            "after": ["It's cold, but you found it!", "冷死了，不过摸到了！"]},
                           {"en": "Look around the deck.", "zh": "在甲板上找找（+30 冰晶）", "eff": {"gold": 30},
                            "after": ["Some crystals in an old box.", "旧箱子里有些冰晶。"]},
                           {"en": "Leave it.", "zh": "不碰它", "eff": {}}]},
    "ghostship": {"act": None, "kind": "wreck", "title": ["The Ghost Ship", "雾做的船"],
                  "text": ["A ship made of fog sails next to you.", "\"Give me one word, and I will give you gold.\""],
                  "zh": "一条雾做的船靠过来：“给我一个词，我给你冰晶。”",
                  "choices": [{"en": "Give it a word.", "zh": "给它一个词（去掉一张卡，+60 冰晶）", "eff": {"remove": 1, "gold": 60},
                               "after": ["The ship takes the word and smiles.", "雾船收下这个词，笑了。"]},
                              {"en": "Shout \"Go away!\"", "zh": "大喊 Go away!（-4 体温，随机磨亮一张）", "eff": {"hp": -4, "upgrade": 1},
                               "after": ["The fog runs away. You feel strong.", "雾船跑了，你们觉得自己很厉害。"]},
                              {"en": "Hide.", "zh": "躲起来", "eff": {}}]},
    "frozenwords": {"act": None, "kind": "wreck", "title": ["Words in the Ice", "冻在冰里的词"],
                    "text": ["The ship's name is frozen in the ice.", "Can you read it?"],
                    "zh": "船名冻在冰里了，读得出来吗？",
                    "choices": [{"en": "Melt the ice.", "zh": "把冰化开（得一个新词，要教他）", "eff": {"word": 1}},
                                {"en": "Break the ice.", "zh": "砸开（-5 体温，+45 冰晶）", "eff": {"hp": -5, "gold": 45},
                                 "after": ["Crack! Crystals fall out.", "咔嚓！掉出来一把冰晶。"]}]},
})

# 雾痕事件（kind: road，第二层起）：拿好处，身上留下雾的东西。eff.mark = 随机一个雾痕
EVENTS.update({
    "bargain": {"act": [1, 2, 3, 4], "title": ["The Fog's Bargain", "雾的交易"],
                "text": ["The fog speaks in a soft voice.", "\"Take this gift. I only want to stay with you a little.\""],
                "zh": "雾轻轻地说：“收下这个吧。我只想跟着你们一小会儿。”",
                "choices": [{"en": "Take the gift.", "zh": "收下（得一样东西，身上留一道雾痕）", "eff": {"relic": 1, "mark": 1},
                             "after": ["Something cold holds your paw.", "有个冰凉的东西握住了看山的爪子。"]},
                            {"en": "No, thank you.", "zh": "不用了，谢谢", "eff": {}}]},
    "blackbottle": {"act": [1, 2, 3, 4], "title": ["A Black Bottle", "黑色的瓶子"],
                    "text": ["This bottle is black. It is full of crystals.", "But it is very, very cold."],
                    "zh": "一只黑色的瓶子，里面装满了冰晶，可是冷得扎手。",
                    "choices": [{"en": "Open it.", "zh": "打开（+90 冰晶，身上留一道雾痕）", "eff": {"gold": 90, "mark": 1},
                                 "after": ["The crystals are yours. The cold stays.", "冰晶归你们了，冷也留下了。"]},
                                {"en": "Throw it back.", "zh": "扔回海里", "eff": {}}]},
    "otherfox": {"act": [2, 3, 4], "title": ["A Fox in the Fog", "雾里的狐狸"],
                 "text": ["Another little fox waves from the fog.", "\"I can carry your cold for you. Just give me your name.\""],
                 "zh": "雾里有另一只小狐狸在招手：“我可以替你冷。把你的名字给我就行。”",
                 "choices": [{"en": "Give it your name.", "zh": "把名字给它（体温回满，身上留一道雾痕）", "eff": {"hp_pct": 1.0, "mark": 1},
                              "after": ["You feel warm. But what was your name again?", "暖和了。可是……刚才说到哪儿了？"]},
                             {"en": "Hold Archie's hand.", "zh": "拉住 Archie 的手（暖回 5）", "eff": {"hp": 5},
                              "after": ["Archie holds your paw tight.", "Archie 把爪子攥得紧紧的。"]}]},
    "hollowbook": {"act": [2, 3, 4], "title": ["The Empty Book", "空白的书"],
                   "text": ["A book floats by. Every page is empty.", "\"Write in me,\" it whispers. \"I will make your words strong.\""],
                   "zh": "漂过来一本书，每一页都是空的。它小声说：“写在我身上，我让你的词变厉害。”",
                   "choices": [{"en": "Write in it.", "zh": "写（随机磨亮三张，身上留一道雾痕）", "eff": {"upgrade": 3, "mark": 1},
                                "after": ["Your words shine. The book smiles.", "词亮起来了。书笑了。"]},
                               {"en": "Close the book.", "zh": "合上它", "eff": {}}]},
})

BOSS_LINES = {
    "whale": ["A whale made of fog!", "一头雾做的鲸！"],
    "storm": ["The storm is opening its mouth.", "风暴张开了嘴。"],
    "greatfog": ["This is where all the lost words go.", "所有丢掉的词，都到这儿来了。"],
    # 结尾的两个大家伙多说几句：line 是 [英, 中, 英, 中…]，前端两两一组轮着放
    "hush": ["...", "它不说话。",
             "Every word you swallowed is here.", "你咽回去的每一句话，都在它这儿。",
             "Say it out loud this time.", "这一次，说出来。"],
    "shade": ["I am you. The you that stayed in the fog.", "我就是你。留在雾里的那个你。",
              "No words, no mistakes. Isn't that easier?", "不说话，就不会说错。这样不是轻松多了？",
              "Stay with me.", "留下来吧。"],
}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        cols = {r[1] for r in c.execute("pragma table_info(fogsea_stats)")}
        if "prefs" not in cols:
            c.execute("alter table fogsea_stats add column prefs text")
        if "endings" not in cols:
            c.execute("alter table fogsea_stats add column endings text")
    Q.init()


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def _kids(kid: int) -> bool:
    return _age(kid) in ("toddler", "kid")


# ---------------- 地图 ----------------
def _crosses(edges, f, a, b) -> bool:
    for (f1, c1), (_, d1) in edges:
        if f1 == f and ((a < c1 and b > d1) or (a > c1 and b < d1)):
            return True
    return False


def gen_map(rng: random.Random, act: int, layout: str | None = None, floors: int | None = None, sea: str | None = None) -> dict:
    """杀戮尖塔式分叉地图。layout 不给就随机抽一种航线；floors 给了就把航线缩短（宝箱 / 篝火层按比例挪）；sea 不给就随机抽海况。
    第 act 层的尽头：雾墙（gate）或大家伙（boss）；隐藏层是一段短路：雾 → 大雾 → 浓雾 → 篝火 → 大家伙"""
    A = ACTS[act]
    if A.get("hidden"):
        layout, floors = "fog", 4
    lay_id = layout or rng.choice(list(LAYOUTS))
    sea_id = sea or rng.choice(list(SEAS))
    L = dict(LAYOUTS[lay_id])
    if floors and floors < L["floors"]:
        n0, n = L["floors"], floors
        chest = sorted({max(1, round(c * n / n0)) for c in L["chest"]} - {n - 1})
        rest = sorted({round(r * n / n0) for r in L["rest"]} - set(chest) - {0, 1, n - 1, n - 2})
        L.update(floors=n, chest=chest, rest=rest)
    L["w"] = {k: v * SEAS[sea_id]["mul"].get(k, 1) for k, v in L["w"].items()}
    cols, paths, floors = L["cols"], L["paths"], L["floors"]
    edges: set = set()
    starts: list[int] = []
    for p in range(paths):
        c = rng.randrange(cols)
        if p == 1:
            while c == starts[0] and cols > 1:
                c = rng.randrange(cols)
        starts.append(c)
        for f in range(floors - 1):
            opts = [x for x in (c - 1, c, c + 1) if 0 <= x < cols and not _crosses(edges, f, c, x)]
            nxt = rng.choice(opts) if opts else c
            edges.add(((f, c), (f + 1, nxt)))
            c = nxt
    cells = {(f, c) for e in edges for (f, c) in e} | {(0, s) for s in starts}
    kinds = list(L["w"])
    weights = [L["w"][k] for k in kinds]
    types: dict = {}
    for f, c in sorted(cells):
        if f == 0:
            t = "fight"
        elif f == floors - 1 or f in L["rest"]:
            t = "rest"
        elif f in L["chest"]:
            t = "chest"
        else:
            parents = [types.get(a) for a, b in edges if b == (f, c)]
            ok = lambda k: not ((k in ("elite", "shop", "wreck", "whale", "aurora") and f < 2) or (k == "rest" and f < 3)  # noqa: E731
                                or (k == "whale" and f > floors - 4))
            pool = [k for k in kinds if ok(k)]
            pw = [L["w"][k] for k in pool]
            t = rng.choices(pool, pw)[0]
            for _ in range(4):
                if t in ("elite", "shop", "rest", "spell", "listen", "whale", "aurora", "bottle", "shells") and t in parents:
                    t = rng.choices(pool, pw)[0]
        types[(f, c)] = t
    nid = lambda f, c: f"{f}-{c}"  # noqa: E731
    if A.get("hidden"):
        for (f, c) in types:
            types[(f, c)] = {0: "fight", 1: "elite", 2: "mystery", 3: "rest"}.get(f, types[(f, c)])
    nodes = [{"id": nid(f, c), "f": f, "c": c, "type": types[(f, c)]} for f, c in sorted(cells)]
    # 发光的大雾（第二到第四层各一只，身上带着"被吃掉的那一页"）：有大雾就挑一只，没有就把中间一个雾换成发光的
    if 1 <= act <= 3:
        el = [n for n in nodes if n["type"] == "elite"]
        if not el:
            el = ([n for n in nodes if n["type"] == "fight" and 2 <= n["f"] <= floors - 2]
                  or [n for n in nodes if n["type"] not in ("chest", "rest") and 2 <= n["f"] <= floors - 2]
                  or [n for n in nodes if n["type"] not in ("chest", "rest") and n["f"] >= 1])
        if el:
            g = rng.choice(el)
            g["type"] = "elite"
            g["glow"] = True
    nodes.append({"id": "boss", "f": floors, "c": cols // 2, "type": "gate" if A["end"] == "gate" else "boss"})
    links = [[nid(*a), nid(*b)] for a, b in sorted(edges)]
    links += [["start", nid(0, s)] for s in sorted(set(starts))]
    links += [[nid(f, c), "boss"] for f, c in sorted(cells) if f == floors - 1]
    del weights
    return {"nodes": nodes, "links": links, "layout": lay_id, "cols": cols, "floors": floors, "sea": sea_id}


# ---------------- 存取 ----------------
def _load(kid: int) -> dict | None:
    with db.conn() as c:
        r = c.execute("select data from fogsea_runs where kanshan_id=?", (kid,)).fetchone()
    return json.loads(r["data"]) if r else None


def _store(kid: int, run: dict) -> None:
    with db.conn() as c:
        c.execute("insert or replace into fogsea_runs(kanshan_id, data, updated_at) values(?,?,?)",
                  (kid, json.dumps(run, ensure_ascii=False), db.now()))


def _stats(kid: int) -> dict:
    with db.conn() as c:
        r = c.execute("select * from fogsea_stats where kanshan_id=?", (kid,)).fetchone()
    if not r:
        return {"runs": 0, "wins": 0, "best": None, "intro_done": 0, "endings": []}
    d = dict(r)
    d["best"] = json.loads(d["best"]) if d["best"] else None
    d["endings"] = json.loads(d.get("endings") or "[]")
    d.pop("prefs", None)
    return d


def get_prefs(kid: int) -> dict:
    """出发前的设置：难度、词库（all = 都出；off 里的不出；only = 只出 list 里的）"""
    with db.conn() as c:
        r = c.execute("select prefs from fogsea_stats where kanshan_id=?", (kid,)).fetchone()
    p = json.loads(r["prefs"]) if r and r["prefs"] else {}
    return {"diff": p.get("diff") if p.get("diff") in DIFFS else "normal",
            "word_mode": p.get("word_mode") if p.get("word_mode") in ("all", "only") else "all",
            "off": [w for w in p.get("off", []) if _cardable(w)], "only": [w for w in p.get("only", []) if _cardable(w)],
            "length": p.get("length") if p.get("length") in LENGTHS else "mid",
            "level": p.get("level") if p.get("level") in Q.LEVELS else _default_level(kid),
            "topics": [t for t in p.get("topics", []) if t in Q.STUDY]}


def _default_level(kid: int) -> int:
    """没挑过学段：按年龄模式猜一个（小朋友小学、中学生初中、大人四级）"""
    return {"toddler": 1, "kid": 1, "teen": 2}.get(_age(kid), 4)


def set_prefs(kid: int, diff: str | None = None, word_mode: str | None = None,
              off: list[str] | None = None, only: list[str] | None = None, length: str | None = None,
              level: int | None = None, topics: list[str] | None = None) -> dict:
    p = get_prefs(kid)
    if level is not None:
        if level not in Q.LEVELS:
            raise ValueError("没有这个学段")
        p["level"] = level
    if topics is not None:
        p["topics"] = [t for t in dict.fromkeys(topics) if t in Q.STUDY]
    if length is not None:
        if length not in LENGTHS:
            raise ValueError("没有这种航程")
        p["length"] = length
    if diff is not None:
        if diff not in DIFFS:
            raise ValueError("没有这个难度")
        p["diff"] = diff
    if word_mode is not None:
        if word_mode not in ("all", "only"):
            raise ValueError("没有这种词库")
        p["word_mode"] = word_mode
    if off is not None:
        p["off"] = sorted({w for w in off if _cardable(w)})
    if only is not None:
        p["only"] = sorted({w for w in only if _cardable(w)})
    if p["word_mode"] == "only":
        nouns = [w for w in p["only"] if _card_pos(w) == "n"]
        if len(p["only"]) < 4 or not nouns:
            raise ValueError("至少挑 4 个词，里面要有名词")
    elif len(bank_words()) - len(p["off"]) < 6:
        raise ValueError("至少留 6 个词")
    with db.conn() as c:
        c.execute("insert or ignore into fogsea_stats(kanshan_id) values(?)", (kid,))
        c.execute("update fogsea_stats set prefs=? where kanshan_id=?", (json.dumps(p), kid))
    return p


def sentences(kid: int, limit: int = 200) -> list[dict]:
    with db.conn() as c:
        return [dict(r) for r in c.execute("select text, at from fogsea_sentences where kanshan_id=? order by at desc limit ?", (kid, limit))]


def known_words(kid: int) -> list[str]:
    """看山会的英语词（白名单）里，雾海用得上的"""
    st = db.get_state(kid)
    if not st:
        return []
    have = {w.lower() for w in st[0].get("vocab", {}).get("en", [])}
    return [w for w in CARDS if w.lower() in have] + sorted(w for w in have if w not in CARDS and Q.word(w))


def _teach_vocab(kid: int, word: str) -> bool:
    """教会了：写进看山的英语白名单（kanshan.vocab.en），聊天时他也会用。返回是不是新学的"""
    with db.conn() as c:
        r = c.execute("select vocab from kanshan where id=?", (kid,)).fetchone()
        v = json.loads(r["vocab"] or "{}") if r else {}
        en = v.setdefault("en", [])
        if word in en or word.lower() in [w.lower() for w in en]:
            return False
        en.append(word)
        c.execute("update kanshan set vocab=? where id=?", (json.dumps(v, ensure_ascii=False), kid))
    return True


def catalog() -> dict:
    return {"cards": CARDS, "relics": RELICS, "enemies": ENEMIES, "acts": ACTS, "keys": KEYS, "endings": ENDINGS,
            "marks_need": MARKS_NEED, "layers": LAYERS, "study": Q.study_catalog(),
            "layouts": {k: {x: v[x] for x in ("zh", "en", "note")} for k, v in LAYOUTS.items()}, "diffs": DIFFS,
            "lengths": LENGTHS, "seas": {k: {x: v[x] for x in ("zh", "en", "note")} for k, v in SEAS.items()}}


def overview(kid: int) -> dict:
    run = _load(kid)
    with db.conn() as c:
        hist = [{"id": r["id"], "at": r["at"], "result": json.loads(r["result"])}
                for r in c.execute("select * from fogsea_history where kanshan_id=? order by id desc limit 30", (kid,))]
    show = None
    if run and run["status"] == "active":
        show = public(run)
    elif run and run.get("result") and not run.get("seen"):
        # 一趟结束了但结算画面没看到（比如刚输就关了页面）：下次进来补看一次
        run["seen"] = True
        _store(kid, run)
        show = public(run)
    return {"run": show, "stats": _stats(kid),
            "known": known_words(kid), "intro": [CARDS[w] for w in INTRO_WORDS], "history": hist,
            "sentences": sentences(kid, 60), "catalog": catalog(), "kids": _kids(kid), "prefs": get_prefs(kid),
            "qbook": _qbook_count(kid)}


def _qbook_count(kid: int) -> dict:
    with db.conn() as c:
        rows = c.execute("select kind, count(*) n from fogsea_qbook where kanshan_id=? group by kind", (kid,)).fetchall()
    d = {r["kind"]: r["n"] for r in rows}
    return {"fav": d.get("fav", 0), "wrong": d.get("wrong", 0)}


def public(run: dict) -> dict:
    out = {k: v for k, v in run.items() if k not in ("seed",)}
    if isinstance(out.get("room"), dict):
        out["room"] = {k: v for k, v in out["room"].items() if not k.startswith("_")}
    if run.get("status") == "active":
        out["boss"] = _boss_of(run)
        out["marks"] = _marks(run)
    out["next"] = _next_ids(run) if run["status"] == "active" and not run.get("pending") and (not run.get("room") or run["room"].get("done")) else []
    return out


def _next_ids(run: dict) -> list[str]:
    if run.get("jump"):
        return list(run["jump"])
    return [b for a, b in run["map"]["links"] if a == run["pos"]]


def _acts_total(run: dict) -> int:
    return LAYERS


# ---------------- 一趟 ----------------
def start(kid: int) -> dict:
    rng = random.Random()
    seed = rng.randrange(1 << 30)
    rng.seed(seed)
    # 开局卡组：Archie 在出发前教过的那几个词（第一次来的时候在画面上教一遍，写进白名单）
    for w in INTRO_WORDS:
        _teach_vocab(kid, w)
    with db.conn() as c:
        c.execute("insert or ignore into fogsea_stats(kanshan_id) values(?)", (kid,))
        c.execute("update fogsea_stats set intro_done=1 where kanshan_id=?", (kid,))
    prefs = get_prefs(kid)
    D = DIFFS[prefs["diff"]]
    hp0 = MAX_HP + D["max_hp"]
    LN = LENGTHS[prefs["length"]]
    run = {
        "seed": seed, "act": 0, "map": gen_map(rng, 0, floors=LN["floors"]), "pos": "start", "visited": ["start"], "floor": -1,
        "length": prefs["length"], "acts_total": LAYERS,
        # 学段、课题：词和题从这儿出；qlv 是这一趟实际出题的档（连对往上走一点，连错往下退一点）
        "level": prefs["level"], "topics": prefs["topics"], "qlv": prefs["level"], "streak": 0,
        "keys": [], "defs": {}, "qstats": {"asked": 0, "right": 0},
        "hp": hp0, "max_hp": hp0, "gold": 60, "relics": ["scarf"],
        "diff": prefs["diff"], "dmg_mul": D["dmg"],
        "words": {"mode": prefs["word_mode"], "off": prefs["off"], "only": prefs["only"]},
        "deck": [{"w": w} for w in STARTER], "room": None, "pending": None, "status": "active",
        "taught": [], "half_taught": [], "said": [], "fights": 0, "elites": 0, "bosses": 0, "kids": _kids(kid),
    }
    _store(kid, run)
    return public(run)


def _rng(run: dict, salt: str) -> random.Random:
    return random.Random(f"{run['seed']}:{run['act']}:{run['pos']}:{salt}")


def _node(run: dict, nid: str) -> dict:
    return next(n for n in run["map"]["nodes"] if n["id"] == nid)


def _tier_max(run: dict) -> int:
    return 1 if run.get("kids") else [1, 2, 2, 3, 3, 3, 3][min(run["act"], 6)]


def _marks(run: dict) -> list[str]:
    return [r for r in run["relics"] if r in MARKS]


def _qs(run: dict, n: int, salt: str, kinds: list[str] | None = None, bump: int = 0) -> list[dict]:
    """给这一趟出 n 道题：学段按 qlv（会随答题情况浮动），课题按出发前挑的；卡组里的词优先拿来出单词题。
    bump：大家伙出题不低于选的学段，藏着的那两层再往上提一档"""
    rng = _rng(run, f"qs:{salt}")
    avoid = set(run.get("asked_ids") or [])
    deck_words = [d["w"] for d in run["deck"] if Q.word(d["w"])]
    lv = int(run.get("qlv") or run.get("level") or 3)
    if bump:
        lv = min(5, max(lv, int(run.get("level") or 3)) + bump - 1)
    qs = Q.make(lv, run.get("topics") or [], n, rng, avoid=avoid, words=deck_words, kinds=kinds)
    run["asked_ids"] = (list(avoid) + [q["id"] for q in qs])[-300:]
    return qs


def _adapt(run: dict, right: int, wrong: int) -> None:
    """连着答对就把题往上调一点（最多比学段高一档），连着错就往下退（最多低一档）"""
    lv = int(run.get("level") or 3)
    st = int(run.get("streak") or 0)
    for ok in [True] * right + [False] * wrong:
        st = max(0, st) + 1 if ok else min(0, st) - 1
        if st >= 4:
            run["qlv"] = min(5, lv + 1, int(run.get("qlv", lv)) + 1)
            st = 0
        elif st <= -2:
            run["qlv"] = max(1, lv - 1, int(run.get("qlv", lv)) - 1)
            st = 0
    run["streak"] = st
    qs = run.setdefault("qstats", {"asked": 0, "right": 0})
    qs["asked"] += right + wrong
    qs["right"] += right


def _enemy(kind: str, rng: random.Random, kids: bool, mul: float = 1.0) -> dict:
    e = ENEMIES[kind]
    hp = rng.randint(*e["hp"])
    if kids:
        hp = max(6, round(hp * 0.7))
    hp = max(4, round(hp * mul))
    return {"kind": kind, "hp": hp, "max": hp}


def _boss_of(run: dict) -> str:
    A = ACTS[run["act"]]
    if A.get("bosses"):
        return random.Random(f"{run['seed']}:boss:{run['act']}").choice(A["bosses"])
    return A["boss"]


def _fight_room(run: dict, t: str, glow: bool = False) -> dict:
    rng = _rng(run, "fight")
    a = run["act"]
    A = ACTS[a]
    enc = ENCOUNTERS[A["pool"]]
    if t == "boss":
        group = [_boss_of(run)]
    elif t == "elite":
        group = rng.choice(enc["elite"])
    else:
        # 第三层、第五层没有"前两步更弱"这一说
        easy = run["floor"] < 2 and a not in (2, 4)
        group = rng.choice(enc["easy" if easy else "hard"])
    mul = DIFFS.get(run.get("diff", "normal"), DIFFS["normal"])["hp"] * A.get("hp", 1) * (1.25 if glow else 1)
    room = {"type": t, "enemies": [_enemy(k, rng, run.get("kids"), mul) for k in group], "done": False, "won": None,
            "seed": rng.randrange(1 << 30), "line": BOSS_LINES.get(group[0]) if t == "boss" else None,
            "dmg_mul": round(run.get("dmg_mul", 1) * A.get("dmg", 1) * (1.1 if glow else 1), 3)}
    if glow:
        room["glow"] = True
    # 大家伙每隔一回合考你一道；大雾开场考一道（用户 11-27："多搞几种做题的题型"）
    if t == "boss":
        room["qs"] = _qs(run, 8, "boss", bump=2 if run["act"] in HIDDEN.values() else 1)
        room["ask"] = "boss"
    elif t == "elite":
        room["qs"] = _qs(run, 3, "elite")
        room["ask"] = "elite"
    return room


def _allowed(run: dict) -> list[str]:
    """这一趟能出的词：词库设置里"不要"的去掉；"只要这些"就只在里面挑"""
    ws = run.get("words") or {}
    if ws.get("mode") == "only" and ws.get("only"):
        return [w for w in ws["only"] if _cardable(w)]
    off = set(ws.get("off") or [])
    return [w for w in CARDS if w not in off]


def _word_choices(run: dict, n: int, rng: random.Random, rare: bool = False) -> list[str]:
    """挑新词的几个选项。
    只要我挑的：就在你挑的词里出（手画的、词库的都算），没教过的先出。
    全部的词：手画的卡 + 词库里这个学段的词（学段越高，词库的词越多），"不要"的都跳过。"""
    ws = run.get("words") or {}
    have = {d["w"] for d in run["deck"]}
    if ws.get("mode") == "only" and ws.get("only"):
        pool = _allowed(run)
        fresh = [w for w in pool if w not in have]
        rest = [w for w in pool if w in have]
        rng.shuffle(fresh)
        rng.shuffle(rest)
        out = (fresh + rest)[:n]
        _ensure_defs(run, out)
        return out
    off = set(ws.get("off") or [])
    lv = int(run.get("level") or 3)
    # 小朋友也出词库里的词（按挑的学段），只是手画的卡多留一些
    bank_n = {1: n // 3, 2: (n + 1) // 2}.get(lv, n - 1)
    if run.get("kids"):
        bank_n = min(bank_n, (n + 1) // 2)
    hand = _hand_choices(run, n - bank_n, rng, rare) if n - bank_n > 0 else []

    def from_bank(k: int, avoid: set[str]) -> list[str]:
        got: list[str] = []
        hi = rare and lv < 5
        for w in Q.sample_words(lv, k * 6, rng, lv_exact=(lv + 1 if hi and rng.random() < 0.5 else None), maxlen=12):
            if w not in have and w not in off and w not in avoid and w not in got and Q.word(w)["pos"] in ("n", "v", "vi", "adj"):
                got.append(w)
            if len(got) == k:
                break
        return got

    bank = from_bank(bank_n, set(hand)) if bank_n else []
    out = hand + bank
    if len(out) < n:
        out += [w for w in _hand_choices(run, n * 2, rng, rare) if w not in out][: n - len(out)]
    if len(out) < n:
        out += from_bank(n - len(out), set(out))
    rng.shuffle(out)
    _ensure_defs(run, out)
    return out[:n]


def _hand_choices(run: dict, n: int, rng: random.Random, rare: bool = False) -> list[str]:
    tmax = _tier_max(run)
    allowed = _allowed(run)
    only = (run.get("words") or {}).get("mode") == "only"
    # 只要这些词：不卡难度档（你挑的就是你想练的）；平时按这片海的档位
    allowed = [w for w in allowed if w in CARDS]
    pool = [w for w in allowed if only or CARDS[w]["tier"] <= tmax] or allowed
    if rare and tmax > 1:
        hi = [w for w in pool if CARDS[w]["tier"] == tmax]
        pool = hi + pool
    # 还没教过的词优先（他只会你教的：新词才有得教）
    have = {d["w"] for d in run["deck"]}
    fresh = [w for w in pool if w not in have]
    rng.shuffle(fresh)
    rest = [w for w in pool if w in have]
    rng.shuffle(rest)
    out: list[str] = []
    for w in fresh + rest:
        if w not in out:
            out.append(w)
        if len(out) == n:
            break
    return out


def _n_choices(run: dict) -> int:
    n = 3 + ("postcard" in run["relics"]) - ("shell" in run["relics"]) - ("echo" in run["relics"])
    return max(2, n)


def _relic_pick(run: dict, rng: random.Random, pools=("common", "common", "common", "uncommon", "uncommon", "rare")) -> str | None:
    have = set(run["relics"])
    for _ in range(12):
        pool = rng.choice(pools)
        left = [r for r, v in RELICS.items() if v["pool"] == pool and r not in have]
        if left:
            return rng.choice(left)
    left = [r for r, v in RELICS.items() if v["pool"] in ("common", "uncommon", "rare") and r not in have]
    return rng.choice(left) if left else None


def _gain_relic(run: dict, r: str) -> None:
    run["relics"].append(r)
    if r == "feather":
        run["max_hp"] += 8
        run["hp"] += 8
    if r == "noname":
        run["max_hp"] = max(10, run["max_hp"] - 6)
        run["hp"] = min(run["hp"], run["max_hp"])


def _gain_mark(run: dict, rng: random.Random) -> str | None:
    left = [m for m in MARKS if m not in run["relics"]]
    if not left:
        return None
    m = rng.choice(left)
    _gain_relic(run, m)
    return m


def _price(run: dict, base: int) -> int:
    return round(base * (0.8 if "ticket" in run["relics"] else 1) * _sea(run).get("price", 1))


def _shop_room(run: dict) -> dict:
    rng = _rng(run, "shop")
    words = _word_choices(run, 5, rng, rare=True)
    cards = [{"w": w, "price": _price(run, {1: 45, 2: 70, 3: 105}[_def(run, w)["tier"]] + rng.randint(-5, 8)), "sold": False} for w in words]
    relics = []
    for _ in range(3):
        r = _relic_pick(run, rng)
        if r and r not in [x["id"] for x in relics]:
            relics.append({"id": r, "price": _price(run, {"common": 140, "uncommon": 190, "rare": 250}[RELICS[r]["pool"]] + rng.randint(-10, 15)), "sold": False})
    return {"type": "shop", "cards": cards, "relics": relics, "remove": _price(run, 75), "removed": False, "done": True,
            "clean": _price(run, 90), "cleaned": None}


def _event_room(run: dict, kind: str = "road") -> dict:
    rng = _rng(run, "event")
    seen = set(run.get("events", []))
    pool = [k for k, e in EVENTS.items() if e.get("kind", "road") == kind and (e["act"] is None or run["act"] in e["act"]) and k not in seen]
    if not pool:
        pool = [k for k, e in EVENTS.items() if e.get("kind", "road") == kind and e["act"] is None]
    k = rng.choice(pool)
    run.setdefault("events", []).append(k)
    ev = EVENTS[k]
    room = {"type": "event", "kind": kind, "id": k, "title": ev["title"], "text": ev["text"], "zh": ev["zh"],
            "choices": [{"en": c["en"], "zh": c["zh"], "off": bool((c.get("need") and c["need"] not in {d["w"] for d in run["deck"]})
                                                                     or (c.get("cost") and run["gold"] < c["cost"]))}
                        for c in ev["choices"]],
            "picked": None, "outcome": None, "done": False}
    if ev.get("quiz"):
        room["quiz"] = {"q": ev["quiz"]["q"], "zh": ev["quiz"]["zh"], "a": ev["quiz"]["a"]}
    if k == "puffin":
        have = sorted({d["w"] for d in run["deck"] if len(d["w"]) >= 3})
        room["spell"] = rng.choice(have) if have else "snow"
    return room


def _third(v: str) -> str:
    return v + ("es" if v.endswith(("s", "sh", "ch", "x", "z")) else "s")


def _a(w: str) -> str:
    return ("an " if w[0] in "aeiou" else "a ") + w


def _spell_room(run: dict) -> dict:
    """拼词岛：海鹦把你卡组里的三个词打乱了，拼对一个磨亮一张"""
    rng = _rng(run, "spell")
    have = sorted({d["w"] for d in run["deck"] if len(d["w"]) >= 3})
    rng.shuffle(have)
    words = have[:3] or ["snow", "fish", "cold"]
    scr = []
    for w in words:
        letters = list(w)
        for _ in range(8):
            rng.shuffle(letters)
            if "".join(letters) != w:
                break
        scr.append(letters)
    return {"type": "spell", "words": words, "letters": scr, "results": None, "done": False}


def _listen_room(run: dict) -> dict:
    """回声礁：Archie 说一句英语，礁石把三句差不多的话弹回来，挑出他说的那句（三句）"""
    rng = _rng(run, "listen")
    tmax = _tier_max(run)
    allowed = set(_allowed(run))
    deck = {d["w"] for d in run["deck"]}

    def pick(pos, extra=lambda w: True, k=1):
        ws = [w for w, c in CARDS.items() if c["pos"] == pos and c["tier"] <= tmax and extra(w)]
        pref = [w for w in ws if w in deck or w in allowed]
        src = pref if len(pref) >= k + 2 else ws
        rng.shuffle(src)
        return src[:k]

    subjects = ["I", "You", "We", "He"]

    def make() -> tuple[str, list[str]]:
        form = rng.randrange(3)
        subj = rng.choice(subjects)
        if form == 0:
            v1, v2 = pick("v", lambda w: not CARDS[w]["vi"], 2)
            a1, a2 = pick("adj", k=2)
            n1, n2 = pick("n", k=2)
            vv = lambda v, s=subj: _third(v) if s == "He" else v  # noqa: E731
            right = f"{subj} {vv(v1)} the {a1} {n1}."
            wrong = [f"{subj} {vv(v1)} the {a2} {n1}.", f"{subj} {vv(v1)} the {a1} {n2}.", f"{subj} {vv(v2)} the {a1} {n1}."]
        elif form == 1:
            v1, v2 = pick("v", lambda w: CARDS[w]["vi"], 2)
            n1, n2 = pick("n", k=2)
            other = rng.choice([x for x in subjects if x != subj])
            vv = lambda v, s: _third(v) if s == "He" else v  # noqa: E731
            right = f"{subj} {vv(v1, subj)} with {_a(n1)}."
            wrong = [f"{subj} {vv(v2, subj)} with {_a(n1)}.", f"{subj} {vv(v1, subj)} with {_a(n2)}.", f"{other} {vv(v1, other)} with {_a(n1)}."]
        else:
            a1, a2, a3 = pick("adj", k=3)
            n1, n2 = pick("n", k=2)
            right = f"The {n1} is {a1} and {a2}."
            wrong = [f"The {n1} is {a1} and {a3}.", f"The {n2} is {a1} and {a2}.", f"The {n1} is {a3} and {a2}."]
        wrong = [w for w in dict.fromkeys(wrong) if w != right]
        rng.shuffle(wrong)
        opts = [right] + wrong[:2]
        rng.shuffle(opts)
        return right, opts

    qs, ans = [], []
    for _ in range(3):
        right, opts = make()
        qs.append({"say": right, "options": opts})
        ans.append(opts.index(right))
    return {"type": "listen", "qs": qs, "_ans": ans, "results": None, "done": False}


def spell_answer(kid: int, answers: list[str]) -> dict:
    run = _need(kid)
    room = run.get("room")
    if not room or room["type"] != "spell" or room["done"]:
        raise ValueError("这里没有要拼的词")
    rng = _rng(run, "spell:reward")
    res = []
    for i, w in enumerate(room["words"]):
        ok = i < len(answers) and str(answers[i]).strip().lower() == w.lower()
        up = False
        if ok:
            j = next((k for k, d in enumerate(run["deck"]) if d["w"] == w and not d.get("up")), None)
            if j is not None:
                run["deck"][j]["up"] = True
                up = True
            else:
                run["gold"] += 12
        res.append({"w": w, "ok": ok, "up": up})
    if all(r["ok"] for r in res):
        g = round(10 * DIFFS.get(run.get("diff", "normal"), DIFFS["normal"])["gold"])
        run["gold"] += g
        room["bonus"] = g
    del rng
    room.update(results=res, done=True)
    _store(kid, run)
    return public(run)


def listen_answer(kid: int, picks: list[int]) -> dict:
    run = _need(kid)
    room = run.get("room")
    if not room or room["type"] != "listen" or room["done"]:
        raise ValueError("这里没有回声")
    res = [i < len(picks) and picks[i] == a for i, a in enumerate(room["_ans"])]
    each = round(15 * DIFFS.get(run.get("diff", "normal"), DIFFS["normal"])["gold"])
    gold = each * sum(res)
    run["gold"] += gold
    room["gold"] = gold
    if all(res):
        can = [i for i, d in enumerate(run["deck"]) if not d.get("up")]
        if can:
            i = _rng(run, "listen:up").choice(can)
            run["deck"][i]["up"] = True
            room["upgraded"] = run["deck"][i]["w"]
    room.update(results=[{"ok": ok, "say": q["say"]} for ok, q in zip(res, room["qs"])], done=True)
    _store(kid, run)
    return public(run)


POS_ZH = {"n": "名词", "v": "动词", "adj": "形容词", "fn": "小词"}
SIDES = [("on the left", "左边"), ("in the middle", "中间"), ("on the right", "右边")]


def _bottle_room(run: dict) -> dict:
    """漂流瓶：Archie 爸爸写的一句话，海水泡掉了一个词。三个词词性不一样，挑放得进去的那个"""
    rng = _rng(run, "bottle")
    tmax = _tier_max(run)

    def one(pos, extra=lambda w: True, avoid=()):
        ws = [w for w, c in CARDS.items() if c["pos"] == pos and c["tier"] <= tmax and extra(w) and w not in avoid]
        ws = ws or [w for w, c in CARDS.items() if c["pos"] == pos and w not in avoid]
        return rng.choice(ws)

    v = one("v", lambda w: not CARDS[w]["vi"])
    a = one("adj")
    n = one("n")
    subj = rng.choice(["I", "We", "You"])
    words = [subj, v, "the", a, n]
    gap = rng.choice([1, 3, 4])
    right = words[gap]
    used = set(words)
    others = {1: [one("n", avoid=used), one("adj", avoid=used)], 3: [one("v", avoid=used), one("n", avoid=used)],
              4: [one("v", avoid=used), one("adj", avoid=used)]}[gap]
    opts = [right] + others
    rng.shuffle(opts)
    shown = [w if i != gap else "____" for i, w in enumerate(words)]
    return {"type": "bottle", "text": " ".join(shown) + ".", "full": " ".join(words) + ".", "options": opts,
            "pos": [CARDS[o]["pos"] for o in opts], "need": CARDS[right]["pos"], "_ans": opts.index(right),
            "pick": None, "ok": None, "done": False}


def _shells_room(run: dict) -> dict:
    """海豹的贝壳：三只贝壳，一只有珍珠、一只有螃蟹。海豹用英语给一句提示，读懂了就能拿到珍珠"""
    rng = _rng(run, "shells")
    p = rng.randrange(3)
    c = rng.choice([i for i in range(3) if i != p])
    e = 3 - p - c
    easy = (f"The pearl is {SIDES[p][0]}.", f"珍珠在{SIDES[p][1]}。")
    forms = [
        (f"The pearl is not {SIDES[e][0]}. The crab is {SIDES[c][0]}.", f"珍珠不在{SIDES[e][1]}。螃蟹在{SIDES[c][1]}。"),
        (f"The crab is {SIDES[c][0]}. The pearl is not {SIDES[e][0]}.", f"螃蟹在{SIDES[c][1]}。珍珠不在{SIDES[e][1]}。"),
    ]
    if p == 1:
        forms.append((f"The crab is {SIDES[c][0]}. The pearl is next to the crab.", f"螃蟹在{SIDES[c][1]}。珍珠挨着螃蟹。"))
    if c == 1:
        forms.append((f"The pearl and the crab are next to each other. The pearl is not {SIDES[e][0]}.",
                      f"珍珠和螃蟹挨着。珍珠不在{SIDES[e][1]}。"))
    if run.get("kids") or run["act"] == 0:
        forms = [easy, forms[0]]
    hint, zh = rng.choice(forms)
    return {"type": "shells", "hint": hint, "_zh": zh, "_pearl": p, "_crab": c, "pick": None, "done": False}


def room_act(kid: int, kind: str, pick: int | None = None, index: int | None = None) -> dict:
    """漂流瓶 / 贝壳 / 极光 / 鲸背 这几种小格子的选择"""
    run = _need(kid)
    room = run.get("room")
    if run.get("pending") or not room or room["type"] != kind or room.get("done"):
        raise ValueError("这里没有这个")
    mul = DIFFS.get(run.get("diff", "normal"), DIFFS["normal"])["gold"] * _sea(run).get("gold", 1)
    if kind == "bottle":
        if pick not in range(len(room["options"])):
            raise ValueError("挑一个词")
        ok = pick == room["_ans"]
        room.update(pick=pick, ok=ok, answer=room["_ans"], done=True)
        if ok:
            g = round(18 * mul)
            run["gold"] += g
            room["gold"] = g
            rng = _rng(run, "bottle:reward")
            room["reward"] = {"gold": 0, "words": _word_choices(run, _n_choices(run), rng), "picked": None}
        else:
            g = round(6 * mul)
            run["gold"] += g
            room["gold"] = g
    elif kind == "shells":
        if pick not in range(3):
            raise ValueError("挑一只贝壳")
        room.update(pick=pick, pearl=room["_pearl"], crab=room["_crab"], zh=room["_zh"], done=True)
        if pick == room["_pearl"]:
            r = _relic_pick(run, _rng(run, "shells:relic"), ("common", "common", "uncommon"))
            if r:
                _gain_relic(run, r)
                room["relic"] = r
            else:
                g = round(50 * mul)
                run["gold"] += g
                room["gold"] = g
            room["got"] = "pearl"
        elif pick == room["_crab"]:
            room["hurt"] = max(0, min(6, run["hp"] - 1))
            run["hp"] -= room["hurt"]
            room["got"] = "crab"
        else:
            g = round(10 * mul)
            run["gold"] += g
            room["gold"] = g
            room["got"] = "empty"
    elif kind == "aurora":
        if pick == 1:
            if index is None or not (0 <= index < len(run["deck"])) or len(run["deck"]) <= 5:
                raise ValueError("挑一张要换掉的卡")
            old = run["deck"].pop(index)
            room.update(choice="turn", lost=old["w"], done=True)
            rng = _rng(run, "aurora:reward")
            words = [w for w in _word_choices(run, 6, rng, rare=True) if w != old["w"]][:_n_choices(run)]
            room["reward"] = {"gold": 0, "words": words, "picked": None}
        else:
            run["hp"] = min(run["max_hp"], run["hp"] + room["heal"])
            room.update(choice="rest", done=True)
    elif kind == "whale":
        if pick == 1 and room["to"]:
            run["jump"] = room["to"]
            room.update(choice="ride", done=True)
        else:
            run["hp"] = min(run["max_hp"], run["hp"] + room["heal"])
            room.update(choice="sing", done=True)
    else:
        raise ValueError("没有这种地方")
    _store(kid, run)
    return public(run)


def quiz_answer(kid: int, results: list[bool]) -> dict:
    """冰碑：五道题做完了。对一道 +冰晶；对四道磨亮一张；全对再拿一样东西"""
    run = _need(kid)
    room = run.get("room")
    if run.get("pending") or not room or room["type"] != "quiz" or room["done"]:
        raise ValueError("这里没有冰碑")
    res = [bool(x) for x in (results or [])][: len(room["qs"])]
    res += [False] * (len(room["qs"]) - len(res))
    right = sum(res)
    _adapt(run, right, len(res) - right)
    mul = DIFFS.get(run.get("diff", "normal"), DIFFS["normal"])["gold"] * _sea(run).get("gold", 1)
    g = round(10 * right * mul)
    run["gold"] += g
    room.update(results=res, gold=g, done=True)
    rng = _rng(run, "quiz:reward")
    if right >= 4:
        can = [i for i, d in enumerate(run["deck"]) if not d.get("up")]
        if can:
            i = rng.choice(can)
            run["deck"][i]["up"] = True
            room["upgraded"] = run["deck"][i]["w"]
    if right == len(res):
        r = _relic_pick(run, rng, ("common", "common", "uncommon"))
        if r:
            _gain_relic(run, r)
            room["relic"] = r
    _store(kid, run)
    return public(run)


def gate_pass(kid: int) -> dict:
    """穿过雾墙：暖回一点，进下一层"""
    run = _need(kid)
    room = run.get("room")
    if run.get("pending") or not room or room["type"] != "gate" or room["done"]:
        raise ValueError("这里没有雾墙")
    run["hp"] = min(run["max_hp"], run["hp"] + room["heal"])
    room["done"] = True
    return _next_act(kid, run)


def _fork_opts(run: dict) -> list[dict]:
    a = run["act"]
    if a == 2:
        return [{"id": "on", "zh": "接着往南漂", "en": "Keep going.", "open": True},
                {"id": "ship", "zh": "搭爸爸的船回去", "en": "Go home on Dad's boat.", "open": True}]
    keys = run.get("keys", [])
    marks = _marks(run)
    return [{"id": "home", "zh": "回 Archie 家", "en": "Go home.", "open": True},
            {"id": "heart", "zh": "往雾心走", "en": "Into the heart of the fog.", "open": len(keys) >= len(KEYS),
             "need": [k for k in KEYS if k not in keys]},
            {"id": "other", "zh": "推开雾的另一扇门", "en": "Open the other door.", "open": len(marks) >= MARKS_NEED,
             "have": len(marks), "need_n": MARKS_NEED}]


def fork(kid: int, choice: str) -> dict:
    """大家伙打完了，往哪走"""
    run = _need(kid)
    if run.get("pending") != "fork":
        raise ValueError("现在没有岔路")
    opt = next((o for o in _fork_opts(run) if o["id"] == choice), None)
    if not opt or not opt["open"]:
        raise ValueError("那条路还没开")
    run["pending"] = None
    run["fork"] = None
    if choice == "on":
        return _next_act(kid, run)
    if choice == "ship":
        _finish(kid, run, "won", ending="ship")
    elif choice == "home":
        _finish(kid, run, "won", ending="home")
    else:
        run["path"] = choice
        run["hp"] = run["max_hp"]
        return _next_act(kid, run, to=HIDDEN[choice])
    _store(kid, run)
    return public(run)


def reward_open(kid: int) -> dict:
    """漂流瓶答对 / 极光换卡之后：挑一个新词（和战后同一套：挑了先教他）"""
    run = _need(kid)
    room = run.get("room")
    if run.get("pending") or not room or not room.get("reward") or room["reward"].get("picked") or room["type"] not in ("bottle", "aurora"):
        raise ValueError("现在没有可以挑的词")
    run["pending"] = "reward"
    _store(kid, run)
    return public(run)


def go(kid: int, nid: str) -> dict:
    run = _need(kid)
    if run.get("pending"):
        raise ValueError("先把手上的事做完")
    if run["room"] and not run["room"].get("done"):
        raise ValueError("这里还没走完")
    if nid not in _next_ids(run):
        raise ValueError("那边漂不过去")
    node = _node(run, nid)
    if run.pop("jump", None):
        run["rode"] = run.get("rode", 0) + 1
    run["pos"] = nid
    run["visited"].append(nid)
    run["floor"] = node["f"]
    t = node["type"]
    mystery = t == "mystery"
    if mystery:
        # 浓雾：进去了才知道是什么（杀戮尖塔的"？"）
        mr = _rng(run, "mystery")
        t = mr.choices(["fight", "event", "chest", "spell", "listen", "shop", "wreck", "bottle", "shells", "aurora", "quiz"],
                       [26, 26, 8, 8, 8, 5, 6, 7, 7, 4, 9])[0]
        node["revealed"] = t
    if t in ("fight", "elite", "boss"):
        run["room"] = _fight_room(run, t, glow=bool(node.get("glow")) and "page" not in run.get("keys", []))
    elif t == "gate":
        nxt = ACTS[run["act"] + 1] if run["act"] + 1 < LAYERS else None
        run["room"] = {"type": "gate", "to": nxt and {"zh": nxt["zh"], "en": nxt["en"]}, "layer": run["act"] + 2,
                       "heal": max(0, min(round(run["max_hp"] * 0.25), run["max_hp"] - run["hp"])), "done": False}
    elif t == "quiz":
        run["room"] = {"type": "quiz", "qs": _qs(run, 5, "stone"), "results": None, "done": False}
    elif t == "rest":
        run["room"] = {"type": "rest", "heal": max(1, min(round(run["max_hp"] * 0.3), run["max_hp"] - run["hp"])), "choice": None, "done": False,
                       "stars": "star" not in run.get("keys", []) and not ACTS[run["act"]].get("hidden")}
    elif t == "chest":
        rng = _rng(run, "chest")
        r = _relic_pick(run, rng)
        gold = rng.randint(25, 45)
        run["gold"] += gold
        if r:
            _gain_relic(run, r)
        run["room"] = {"type": "chest", "relic": r, "gold": gold, "done": True}
    elif t == "shop":
        run["room"] = _shop_room(run)
    elif t == "spell":
        run["room"] = _spell_room(run)
    elif t == "listen":
        run["room"] = _listen_room(run)
    elif t == "wreck":
        run["room"] = _event_room(run, "wreck")
    elif t == "bottle":
        run["room"] = _bottle_room(run)
    elif t == "shells":
        run["room"] = _shells_room(run)
    elif t == "aurora":
        run["room"] = {"type": "aurora", "heal": max(1, round(run["max_hp"] * 0.2)), "choice": None, "done": False}
    elif t == "whale":
        nxt = sorted({n["id"] for n in run["map"]["nodes"] if n["f"] == node["f"] + 2 and n["type"] != "boss"})
        run["room"] = {"type": "whale", "to": nxt, "heal": 6, "choice": None, "done": False}
    else:
        run["room"] = _event_room(run)
    if mystery:
        run["room"]["mystery"] = True
    _store(kid, run)
    return public(run)


def _need(kid: int) -> dict:
    run = _load(kid)
    if not run or run["status"] != "active":
        raise ValueError("这一趟已经结束了")
    return run


def _norm_sentence(s: str) -> str:
    s = " ".join(str(s).split())[:80]
    return s[:1].upper() + s[1:] if s else s


def fight_end(kid: int, won: bool, hp: int, said: list[str] | None = None, quiz: dict | None = None) -> dict:
    """前端打完了：剩多少体温、这一场说出的完整句子、大家伙考的题答对几道"""
    run = _need(kid)
    room = run.get("room")
    if not room or room["type"] not in ("fight", "elite", "boss") or room["done"]:
        raise ValueError("这里没有雾")
    if quiz:
        asked = max(0, min(int(quiz.get("asked") or 0), len(room.get("qs") or [])))
        right = max(0, min(int(quiz.get("right") or 0), asked))
        room["quiz"] = {"asked": asked, "right": right}
        _adapt(run, right, asked - right)
    hp = max(0, min(int(hp), run["max_hp"]))
    run["hp"] = hp
    new_said = []
    for s in (said or [])[:12]:
        s = _norm_sentence(s)
        if s and s not in run["said"]:
            run["said"].append(s)
            new_said.append(s)
    with db.conn() as c:
        for s in new_said:
            c.execute("insert or ignore into fogsea_sentences(kanshan_id, text, at) values(?,?,?)", (kid, s, db.now()))
    room["said"] = new_said
    if not won or hp <= 0:
        room.update(done=True, won=False)
        _finish(kid, run, "lost")
        _store(kid, run)
        return public(run)
    room.update(done=True, won=True)
    # 关键的东西：灯塔礁的大家伙一道没错 → 灯芯；发光的大雾 → 被吃掉的那一页
    got_key = None
    qz = room.get("quiz") or {}
    if room["type"] == "boss" and ACTS[run["act"]].get("mini") and qz.get("asked", 0) >= 2 and qz.get("right") == qz.get("asked") and "wick" not in run["keys"]:
        got_key = "wick"
    if room.get("glow") and "page" not in run["keys"]:
        got_key = "page"
    if got_key:
        run["keys"].append(got_key)
        room["key"] = got_key
    if "teapot" in run["relics"]:
        run["hp"] = min(run["max_hp"], run["hp"] + 4)
    sea = _sea(run)
    if (run.get("map") or {}).get("sea") == "warm":
        run["hp"] = min(run["max_hp"], run["hp"] + 3)
    rng = _rng(run, "reward")
    t = room["type"]
    gold = {"fight": rng.randint(12, 20), "elite": rng.randint(28, 38), "boss": rng.randint(70, 90)}[t]
    gold = gold * sea.get("gold", 1) * (sea.get("elite_gold", 1) if t == "elite" else 1)
    gold = round(gold * DIFFS.get(run.get("diff", "normal"), DIFFS["normal"])["gold"])
    run["gold"] += gold
    run["fights"] += t == "fight"
    run["elites"] += t == "elite"
    reward: dict = {"gold": gold, "words": _word_choices(run, _n_choices(run), rng, rare=t != "fight"), "picked": None}
    if t == "elite":
        r = _relic_pick(run, rng)
        if r:
            _gain_relic(run, r)
            reward["relic"] = r
    if t == "boss":
        run["bosses"] += 1
        have = set(run["relics"])
        last = bool(ACTS[run["act"]].get("hidden"))
        opts = [r for r, v in RELICS.items() if v["pool"] == "boss" and r not in have]
        rng.shuffle(opts)
        reward["boss_relics"] = [] if last else opts[:3]
        run["hp"] = run["max_hp"] if not last else run["hp"]  # 打完大家伙睡一觉（杀戮尖塔进下一幕回满）
    room["reward"] = reward
    run["pending"] = "reward"
    _store(kid, run)
    return public(run)


def _quiz_for(run: dict, word: str, rng: random.Random) -> dict:
    """教他一个词：出一道题（大多是看词选义，学段高了偶尔换看义选词 / 听音 / 拼写）"""
    _ensure_defs(run, [word])
    c = _def(run, word)
    others = [(x["word"], x["zh"]) for x in CARDS.values() if x["pos"] == c["pos"]]
    q = Q.teach_q(word, c["zh"], c["pos"], rng, int(run.get("qlv") or run.get("level") or 2), others)
    return {"word": word, "zh": c["zh"], "q": q}


def pick(kid: int, word: str | None) -> dict:
    """战后（或者事件 / 商店）挑一个新词：挑了要先教他"""
    run = _need(kid)
    if run.get("pending") != "reward":
        raise ValueError("现在没有可以挑的词")
    rw = run["room"]["reward"]
    if word is None:
        rw["picked"] = "skip"
        return _after_reward(kid, run)
    if word not in rw["words"]:
        raise ValueError("没有这个词")
    rw["picked"] = word
    run["pending"] = "teach"
    run["teach"] = _quiz_for(run, word, _rng(run, f"teach:{word}")) | {"from": "reward"}
    _store(kid, run)
    return public(run)


def teach(kid: int, answer) -> dict:
    """教他这个词：对了 = 学会（进白名单）；错了 = 半懂卡（以后复习）"""
    run = _need(kid)
    if run.get("pending") not in ("teach", "fix"):
        raise ValueError("现在没有要教的词")
    q = run["teach"]
    w = q["word"]
    if q.get("q"):
        ok = Q.check(q["q"], answer)
        Q.answered(kid, q["q"], ok)
        _adapt(run, int(ok), int(not ok))
    else:
        ok = answer == _def(run, w)["zh"]
    q["answer"] = answer
    q["ok"] = ok
    if run["pending"] == "fix":
        i = q["index"]
        if ok:
            run["deck"][i].pop("half", None)
            if w in run["half_taught"]:
                run["half_taught"].remove(w)
            q["new"] = _teach_vocab(kid, w)
            if w not in run["taught"]:
                run["taught"].append(w)
        run["room"]["choice"] = "fix"
        run["room"]["done"] = True
    else:
        card = {"w": w}
        if ok:
            q["new"] = _teach_vocab(kid, w)
            if w not in run["taught"]:
                run["taught"].append(w)
                diary.log(kid, "fogsea_word", w)
        else:
            card["half"] = True
            if w not in run["half_taught"]:
                run["half_taught"].append(w)
        run["deck"].append(card)
    run["pending"] = "taught"
    _store(kid, run)
    return public(run)


def taught_ok(kid: int) -> dict:
    """看完"他学会了 / 他记岔了"那一下，回到原来的地方"""
    run = _need(kid)
    if run.get("pending") != "taught":
        raise ValueError("没有要确认的")
    src = run["teach"].get("from")
    run["teach"] = None
    run["pending"] = None
    if src == "reward":
        return _after_reward(kid, run)
    _store(kid, run)
    return public(run)


def _after_reward(kid: int, run: dict) -> dict:
    room = run["room"]
    if room["type"] == "boss" and not room["reward"].get("boss_done"):
        run["pending"] = "boss_relic" if room["reward"].get("boss_relics") else None
        if not run["pending"]:
            return _after_boss(kid, run)
    else:
        run["pending"] = None
    _store(kid, run)
    return public(run)


def boss_relic(kid: int, rid: str | None) -> dict:
    run = _need(kid)
    if run.get("pending") != "boss_relic":
        raise ValueError("现在不能挑")
    opts = run["room"]["reward"].get("boss_relics") or []
    if rid and rid in opts:
        _gain_relic(run, rid)
    run["room"]["reward"]["boss_done"] = True
    run["pending"] = None
    return _after_boss(kid, run)


def _after_boss(kid: int, run: dict) -> dict:
    """灯塔礁、高地海岸打完：岔路；隐藏层打完：结局"""
    A = ACTS[run["act"]]
    if A.get("hidden"):
        _finish(kid, run, "won", ending="clear" if A["id"] == "heart" else "other")
        _store(kid, run)
        return public(run)
    run["pending"] = "fork"
    run["fork"] = _fork_opts(run)
    _store(kid, run)
    return public(run)


def _next_act(kid: int, run: dict, to: int | None = None) -> dict:
    if to is None and run["act"] >= LAYERS - 1:
        _finish(kid, run, "won", ending="home")
        _store(kid, run)
        return public(run)
    run["act"] = to if to is not None else run["act"] + 1
    rng = random.Random(f"{run['seed']}:map:{run['act']}")
    run["map"] = gen_map(rng, run["act"], floors=LENGTHS.get(run.get("length") or "long", LENGTHS["long"])["floors"])
    run.pop("jump", None)
    run["pos"] = "start"
    run["visited"] = ["start"]
    run["floor"] = -1
    run["room"] = None
    run["pending"] = None
    run["act_start"] = True
    _store(kid, run)
    return public(run)


def rest(kid: int, choice: str, index: int | None = None) -> dict:
    """篝火：睡一会儿（暖回三成）/ 磨亮一张 / 复习一张半懂的（再教一次）"""
    run = _need(kid)
    room = run.get("room")
    if not room or room["type"] != "rest" or room["done"]:
        raise ValueError("这里没有篝火")
    if choice == "heal":
        run["hp"] = min(run["max_hp"], run["hp"] + room["heal"])
        room.update(choice="heal", done=True)
    elif choice == "upgrade":
        if index is None or not 0 <= index < len(run["deck"]) or run["deck"][index].get("up"):
            raise ValueError("这张磨不了")
        run["deck"][index]["up"] = True
        room.update(choice="upgrade", done=True, card=run["deck"][index]["w"])
    elif choice == "stars":
        if "star" in run.get("keys", []) or ACTS[run["act"]].get("hidden"):
            raise ValueError("今晚看不见星星")
        run["keys"].append("star")
        room.update(choice="stars", done=True, key="star")
    elif choice == "fix":
        if index is None or not 0 <= index < len(run["deck"]) or not run["deck"][index].get("half"):
            raise ValueError("这张不用复习")
        w = run["deck"][index]["w"]
        run["pending"] = "fix"
        run["teach"] = _quiz_for(run, w, _rng(run, f"fix:{w}:{index}")) | {"from": "rest", "index": index}
    else:
        raise ValueError("没有这个选项")
    _store(kid, run)
    return public(run)


def buy(kid: int, kind: str, i: int | None = None) -> dict:
    run = _need(kid)
    room = run.get("room")
    if not room or room["type"] != "shop" or run.get("pending"):
        raise ValueError("这里没有小铺")
    if kind == "card":
        it = room["cards"][i] if i is not None and 0 <= i < len(room["cards"]) else None
        if not it or it["sold"] or run["gold"] < it["price"]:
            raise ValueError("买不了")
        run["gold"] -= it["price"]
        it["sold"] = True
        run["pending"] = "teach"
        run["teach"] = _quiz_for(run, it["w"], _rng(run, f"shop:{it['w']}")) | {"from": "shop"}
    elif kind == "relic":
        it = room["relics"][i] if i is not None and 0 <= i < len(room["relics"]) else None
        if not it or it["sold"] or run["gold"] < it["price"]:
            raise ValueError("买不了")
        run["gold"] -= it["price"]
        it["sold"] = True
        _gain_relic(run, it["id"])
    elif kind == "clean":
        marks = _marks(run)
        m = marks[i] if i is not None and 0 <= i < len(marks) else None
        if not m or room.get("cleaned") or run["gold"] < room.get("clean", 90):
            raise ValueError("擦不掉")
        run["gold"] -= room.get("clean", 90)
        run["relics"].remove(m)
        if m == "noname":
            run["max_hp"] += 6
        room["cleaned"] = m
    elif kind == "remove":
        if room["removed"] or run["gold"] < room["remove"] or i is None or not 0 <= i < len(run["deck"]) or len(run["deck"]) <= 5:
            raise ValueError("去不了")
        run["gold"] -= room["remove"]
        room["removed"] = run["deck"].pop(i)["w"]
    else:
        raise ValueError("没有这个")
    _store(kid, run)
    return public(run)


def event(kid: int, choice: int, extra: dict | None = None) -> dict:
    """事件：选一个；有的要接着挑一张卡 / 拼词 / 答题（extra 带过来）"""
    run = _need(kid)
    room = run.get("room")
    if not room or room["type"] != "event" or room["done"]:
        raise ValueError("这里没有事")
    ev = EVENTS[room["id"]]
    if not 0 <= choice < len(ev["choices"]) or room["choices"][choice]["off"]:
        raise ValueError("选不了")
    eff = ev["choices"][choice]["eff"]
    extra = extra or {}
    rng = _rng(run, f"event:{choice}")
    out: list[str] = []
    hp0, max0, gold0 = run["hp"], run["max_hp"], run["gold"]
    if "quiz" in eff:
        ok = extra.get("answer") == ev["quiz"]["ok"]
        room["quiz_ok"] = ok
        if not ok:
            eff = {}
            out.append("Archie 笑了：“Not quite! 是 You are brave.”")
    if "spell" in eff:
        ok = str(extra.get("spell", "")).strip().lower() == room["spell"].lower()
        room["spell_ok"] = ok
        eff = {"upgrade": 1} if ok else {}
        out.append("“Thank you!” 海鹦拍拍翅膀。" if ok else "“Never mind!” 海鹦自己想起来了。")
    if "gamble" in eff:
        if rng.random() < 0.5:
            eff = {"gold": 50}
            out.append("你跑过去了，冰面上还捡到一袋冰晶。")
        else:
            eff = {"hp": -10}
            out.append("冰裂了！看山掉进水里，冻得直打哆嗦。")
    if "hp" in eff:
        run["hp"] = max(1, min(run["max_hp"], run["hp"] + eff["hp"]))
    if "hp_pct" in eff:
        run["hp"] = min(run["max_hp"], run["hp"] + round(run["max_hp"] * eff["hp_pct"]))
    if "maxhp" in eff and room.get("quiz_ok", True):
        run["max_hp"] += eff["maxhp"]
        run["hp"] += eff["maxhp"]
    if "gold" in eff:
        run["gold"] = max(0, run["gold"] + eff["gold"])
    if eff.get("relic"):
        r = _relic_pick(run, rng)
        if r:
            _gain_relic(run, r)
            room["relic"] = r
    if eff.get("mark"):
        m = _gain_mark(run, rng)
        if m:
            room["mark"] = m
            out.append(f"身上多了一道雾痕：{RELICS[m]['zh']}")
    if eff.get("upgrade"):
        can = [i for i, d in enumerate(run["deck"]) if not d.get("up")]
        rng.shuffle(can)
        room["upgraded"] = []
        for i in can[: eff["upgrade"]]:
            run["deck"][i]["up"] = True
            room["upgraded"].append(run["deck"][i]["w"])
    if eff.get("remove_word"):
        j = next((i for i, d in enumerate(run["deck"]) if d["w"] == eff["remove_word"]), None)
        if j is not None:
            run["deck"].pop(j)
    for key in ("remove", "dup", "pick_upgrade"):
        if eff.get(key):
            i = extra.get("index")
            if i is None or not 0 <= i < len(run["deck"]):
                raise ValueError("先挑一张卡")
            if key == "remove":
                if len(run["deck"]) <= 5:
                    raise ValueError("卡太少了，不能再去")
                room["removed"] = run["deck"].pop(i)["w"]
            elif key == "dup":
                run["deck"].append(dict(run["deck"][i]))
                room["copied"] = run["deck"][i]["w"]
            else:
                run["deck"][i]["up"] = True
                room["upgraded"] = [run["deck"][i]["w"]]
    after = ev["choices"][choice].get("after")
    if after and eff:
        out.insert(0, f"{after[0]}　{after[1]}")
    delta = [f"体温 {run['hp'] - hp0:+d}" if run["hp"] != hp0 else "",
             f"上限 {run['max_hp'] - max0:+d}" if run["max_hp"] != max0 else "",
             f"冰晶 {run['gold'] - gold0:+d}" if run["gold"] != gold0 else ""]
    if any(delta):
        out.append(" · ".join(x for x in delta if x))
    room.update(picked=choice, outcome=out, done=True)
    if eff.get("word"):
        w = _word_choices(run, 1, rng, rare=True)[0]
        run["pending"] = "teach"
        run["teach"] = _quiz_for(run, w, _rng(run, f"ev:{w}")) | {"from": "event"}
    _store(kid, run)
    return public(run)


def leave(kid: int) -> dict:
    run = _need(kid)
    _finish(kid, run, "left")
    _store(kid, run)
    return public(run)


def seen(kid: int) -> dict:
    """结算画面看过了，下次进来不用再补看"""
    run = _load(kid)
    if run and run["status"] != "active" and not run.get("seen"):
        run["seen"] = True
        _store(kid, run)
    return {"ok": True}


def _finish(kid: int, run: dict, how: str, ending: str | None = None) -> None:
    run["status"] = how
    result = {"how": how, "ending": ending, "act": run["act"], "floor": run["floor"], "taught": run["taught"], "half": run["half_taught"],
              "keys": run.get("keys", []), "marks": _marks(run), "qstats": run.get("qstats"), "level": run.get("level"),
              "said": run["said"], "deck": len(run["deck"]), "relics": run["relics"], "gold": run["gold"],
              "bosses": run["bosses"], "elites": run["elites"], "fights": run["fights"],
              "length": run.get("length") or "long", "acts_total": _acts_total(run), "rode": run.get("rode", 0)}
    run["result"] = result
    with db.conn() as c:
        c.execute("insert or ignore into fogsea_stats(kanshan_id) values(?)", (kid,))
        prev = c.execute("select best from fogsea_stats where kanshan_id=?", (kid,)).fetchone()
        best = json.loads(prev["best"]) if prev and prev["best"] else None
        score = (min(run["act"], LAYERS), run["floor"])
        if how == "won" or not best or score > (best.get("act", 0), best.get("floor", -1)):
            best = {"act": run["act"], "floor": run["floor"], "won": how == "won" or bool(best and best.get("won"))}
        c.execute("update fogsea_stats set runs=runs+1, wins=wins+?, best=? where kanshan_id=?",
                  (1 if how == "won" else 0, json.dumps(best, ensure_ascii=False), kid))
        c.execute("insert into fogsea_history(kanshan_id, at, result) values(?,?,?)", (kid, db.now(), json.dumps(result, ensure_ascii=False)))
        if ending:
            r = c.execute("select endings from fogsea_stats where kanshan_id=?", (kid,)).fetchone()
            got = json.loads(r["endings"] or "[]") if r else []
            result["first"] = ending not in got
            if ending not in got:
                got.append(ending)
                c.execute("update fogsea_stats set endings=? where kanshan_id=?", (json.dumps(got), kid))
    from . import care
    if how == "won":
        diary.log(kid, "fogsea_won", f"{len(run['taught'])} 个词")
        result["loot"] = care.give_safe(kid, toy=2, fish=2)
    elif how != "left":
        result["loot"] = care.give_safe(kid, fish=1)


def restart(kid: int) -> dict:
    run = _load(kid)
    if run and run["status"] == "active":
        _finish(kid, run, "left")
        _store(kid, run)
    return start(kid)


def reset_records(kid: int) -> dict:
    with db.conn() as c:
        c.execute("delete from fogsea_history where kanshan_id=?", (kid,))
        c.execute("update fogsea_stats set runs=0, wins=0, best=null where kanshan_id=?", (kid,))
        c.execute("delete from fogsea_runs where kanshan_id=?", (kid,))
        c.execute("delete from fogsea_sentences where kanshan_id=?", (kid,))
    return overview(kid)
