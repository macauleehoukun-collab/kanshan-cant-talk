"""极夜推理：自动生成的冰屋小案子（用户 2026-11-26："海龟汤、剧本杀之类……全自动生成剧本"；设计见 docs/IDEAS.md 第四节 2）。

一桩案子 = 北极熊丢了一样东西 + 3 个嫌疑人（看山的朋友们）各一段证词 + 2–3 条线索。
**真凶的证词里有一句违反科学常识**（"零下二十度，我把冰块放门口十分钟就化成水了"）——这就是破绽。
- 你可以追问每个嫌疑人（模型按隐藏真相扮演：无辜的人说真话，真凶圆谎但改不掉那句破绽）。
- 看山先给一个**错误的推理**（他指认了别人），你来纠正：点出那句不对的话 = 指认说这句话的人。
- 生成以后先过一遍**自检**（参考开源 Holmes 的 schema 生成、AI Alibis 的生成后自我批评）：
  代码查结构（破绽那句真的在真凶的证词里、看山指认的不是真凶），再让模型**不看答案**自己破一遍案，
  破出来的人和那句话都对上才算合格；不合格就重新生成。都不行用写好的 MOCK。
- 破绽都来自一张核对过的科学常识表（PRINCIPLES），模型只负责把它编进故事，不让模型自己发明"常识"。
"""
from __future__ import annotations

import asyncio
import json
import random
import re

from . import db, interest
from .config import settings
from .llm import LLMError, chat_json
from .persona.engine import _CRISIS, crisis_line

SCHEMA = """
create table if not exists mystery_case(
  id integer primary key, kanshan_id integer not null,
  status text not null,          -- ready / active / solved / revealed
  seed text not null, data text not null, created_at text not null);
create index if not exists mystery_case_k on mystery_case(kanshan_id, status);
"""

MAX_ASK = 8   # 一桩案子能追问几次（"极夜也会过去的"）

# 嫌疑人都是看山世界里的朋友（北极熊是失主兼主持人，看山是助手）
CAST: list[dict] = [
    {"id": "tern", "name": "燕鸥小姐", "mark": "鸥", "who": "每年飞很远的北极燕鸥，说话快、爱讲旅途见闻"},
    {"id": "walrus", "name": "海象大叔", "mark": "象", "who": "胖胖的海象，爱在冰上晒肚皮、爱吃贝壳，说话慢吞吞"},
    {"id": "owl", "name": "雪鸮婆婆", "mark": "鸮", "who": "白色的雪鸮，夜里眼神好、话少、有点严厉"},
    {"id": "lemming", "name": "旅鼠小弟", "mark": "鼠", "who": "很小的旅鼠，胆小、爱在雪下面打洞、说话结巴"},
    {"id": "fox", "name": "白狐阿姨", "mark": "狐", "who": "看山妈妈的老朋友，聪明、爱打扮、喜欢围巾"},
    {"id": "seal", "name": "环斑海豹", "mark": "豹", "who": "圆滚滚的小海豹，常从冰洞里探头，爱睡觉"},
]

# 破绽用的科学常识（都是核对过的；example 是"违反它的一句话"长什么样）
PRINCIPLES: list[dict] = [
    {"id": "polar_night", "fact": "极夜的时候，太阳整天都不会升起来", "example": "那天下午太阳晒得我睁不开眼", "tags": ["space", "earth"]},
    {"id": "no_melt", "fact": "零下二三十度的室外，冰和雪不会自己化成水", "example": "我把那块冰放在门口，十分钟就化成了一滩水", "tags": ["physics"]},
    {"id": "wet_freeze", "fact": "严寒的室外，湿东西很快就会冻硬", "example": "我把洗好的毛巾挂在外面，过了一个钟头还在滴水", "tags": ["physics"]},
    {"id": "ice_floats", "fact": "冰比水轻，冰块会浮在水面上", "example": "我把冰块扔进冰洞，冰块咕咚一下沉到了海底", "tags": ["physics"]},
    {"id": "no_penguin", "fact": "企鹅只生活在南半球，北极没有企鹅", "example": "我在冰原上碰到一只企鹅，还跟它聊了一会儿", "tags": ["animals", "earth"]},
    {"id": "dark_color", "fact": "光线很暗的时候，眼睛几乎分辨不出颜色", "example": "黑灯瞎火的，我一眼就看清了那条围巾是红色的", "tags": ["biology", "body"]},
    {"id": "breath_white", "fact": "严寒里呼出的气会变成一团白雾，很显眼", "example": "我躲在雪堆后面大口喘气，冷成那样，谁也看不出那里有人", "tags": ["physics"]},
    {"id": "metal_cold", "fact": "同样冻在外面的铁勺子和木勺子，铁的摸起来冷得多、会粘手", "example": "我从门外拿起冻了一夜的铁勺子和木勺子，两把摸起来一样，都不怎么凉", "tags": ["physics"]},
    {"id": "cloud_stars", "fact": "厚厚的云把天遮住的时候，地上看不见星星", "example": "那晚乌云把天盖得严严实实，我躺在雪上数了一百颗星星", "tags": ["space", "earth"]},
]

# ---------- 说漏嘴案（用户 2026-11-26："不只是学习的，还有真正那种要推理、可以娱乐的"）----------
# 破绽不靠科学常识，靠证词和案情 / 线索对不上——本格推理的老办法：说漏嘴、时间对不上、看不见的东西他看见了。
LOGIC: list[dict] = [
    {"id": "slip", "name": "说漏了嘴",
     "rule": "北极熊只跟大家说了「东西不见了」，没说丢的是什么、原来放在哪——这一点要写进案情 story 里。"
             "拿走的人在证词里随口说出了丢的东西是什么（或者它原来放在哪），这是不在场的人不可能知道的。"},
    {"id": "time", "name": "时间对不上",
     "rule": "线索里给出一个确定的时间点（比如「门口的小灯十点整就没油灭了」）。拿走的人说自己在那之后看到了和它矛盾的情景（比如十一点看见门口灯亮着）。"},
    {"id": "sight", "name": "看不见的东西",
     "rule": "线索交代了某个位置被挡住、看不到某处（比如「木桩和冰屋门口之间隔着一座高高的雪坡」）。拿走的人说自己待在那个位置，却说出了在那儿根本看不到的细节。"},
    {"id": "trace", "name": "脚印和雪",
     "rule": "线索交代了雪什么时候开始下或停、地上留下了什么痕迹（比如「雪是半夜才停的，门口只有一串雪停以后踩出的脚印」）。拿走的人说的去向或时间，和雪、脚印对不上。"},
]

LOGIC_SYSTEM = """你是北极熊，在极夜的冰屋里给一只小北极狐（看山）和他的人类朋友出一桩"极夜推理"小案子（剧本杀，本格推理）。
今晚：北极熊发现自己的{item}不见了。嫌疑人是这几位（只能用他们）：
{cast}
其中一位是"拿走的人"（culprit，你来定）。这一桩的诡计是「{trick}」：
{rule}
规则：
- story 案情：北极熊讲发生了什么，≤110 字，带时间和地点（尺度看最后一条）。
- 每个嫌疑人一段证词 say（第一人称，≤80 字，3–5 句，句子之间用逗号或句号隔开），讲那段时间自己在哪、干什么、看到了什么。
  无辜的人也要有一点可疑的地方（比如说不清自己在哪、和失物有点关系），让人犹豫。
- 拿走的人露馅的那一句写进 flaw.quote，**必须和证词里那一句一字不差、是一个完整的分句**（两个标点之间的一整段）；
  这一句要藏得自然，读第一遍不容易发现。flaw.clue 写和它对不上的那条线索的 title（说漏嘴的那种就写 "案情"）。
  其他人的证词都要和案情、线索对得上，不能也有矛盾。
- flaw.why：这句话为什么露了馅，≤60 字，大白话。
- clues：3 条现场线索，每条 title ≤6 字、text ≤40 字；不能直接说出谁是拿走的人。
- why：拿走的人为什么拿（动机的尺度看最后一条），≤40 字。
- truth：真相从头讲一遍，≤150 字，要说清东西现在在哪。
- kanshan：看山的推理——**他指认错了人**（accuse 不能是拿走的人），reason ≤50 字，听起来有点道理，但抓错了重点。
- title：案子的名字，≤8 字，不剧透。
{age}
只输出 JSON：{{"title":"","story":"","suspects":[{{"id":"","say":""}}],"culprit":"","flaw":{{"quote":"","why":"","clue":""}},"clues":[{{"title":"","text":""}}],"why":"","truth":"","kanshan":{{"accuse":"","reason":""}}}}"""

CHECK_LOGIC = """下面是一桩推理小案子。嫌疑人里恰好有一位的证词和案情或线索对不上（说漏了嘴、时间矛盾、看到了看不到的东西……），说这句话的人就是拿走东西的人。
请你自己找出来。只看案情、证词和线索，别猜动机。
如果你觉得不止一个人的证词有矛盾，或者谁都没有矛盾，ok 写 false。
只输出 JSON：{"suspect":"嫌疑人 id","quote":"那一句原话","ok":true}"""

# 导入：你写的 / 从别处拿来的剧本，整理成我们的格式（角色用剧本自己的）
CONVERT_SYSTEM = """玩家贴来一个推理小剧本（剧本杀 / 推理题）。请把它整理成下面的格式，**人物、情节都用剧本自己的，不要换成别的**：
- title ≤10 字；item 丢了 / 出事的是什么（≤8 字，没有就写"一样东西"）；story 案情 ≤200 字（只写大家都知道的，不剧透）。
- suspects：2–5 个嫌疑人，每人 name（≤6 字）、who（一句话介绍 ≤20 字）、say（第一人称证词 ≤150 字，句子用逗号句号隔开）。
- culprit：真凶的 name。
- flaw.quote：真凶证词里露馅的那一句，**必须和他 say 里的一个分句一字不差**；剧本里真凶的证词没有露馅的话，
  就按剧本的真相，在他的证词里加一句和真相一致、但和线索或常识对不上的话。flaw.why ≤60 字说明为什么露馅。
- clues：1–4 条线索（title ≤6 字，text ≤50 字）；truth 真相 ≤250 字；why 动机 ≤40 字。
- kanshan：小北极狐看山的推理，accuse 一个**不是真凶**的人的 name，reason ≤50 字，听着有理但错了。
- 剧本里看不出真凶是谁（没有答案），ok 写 false。剧本里有色情、或者教人自残的内容，ok 写 false（凶杀、死亡这些推理题材本身没问题）。
只输出 JSON：{"ok":true,"title":"","item":"","story":"","suspects":[{"name":"","who":"","say":""}],"culprit":"","flaw":{"quote":"","why":""},"clues":[{"title":"","text":""}],"truth":"","why":"","kanshan":{"accuse":"","reason":""}}"""

KINDS = ("science", "logic", "import")


def kind_of(seed: str) -> str:
    return "logic" if seed.startswith("l:") else "import" if seed.startswith("i:") else "science"


ITEMS = ["一串鱼干", "一罐蜂蜜", "一条毛线围巾", "一盏小油灯", "一本旧相册", "一袋浆果干", "一只铜铃铛", "一包海带饼"]

GEN_SYSTEM = """你是北极熊，在极夜的冰屋里给一只小北极狐（看山）和他的人类朋友出一桩"极夜推理"小案子（剧本杀）。
今晚：北极熊发现自己的{item}不见了。嫌疑人是这几位（只能用他们）：
{cast}
其中一位是"拿走的人"（culprit，你来定）。规则：
- story 案情：北极熊讲发生了什么，≤90 字，带时间和地点（冰屋门口、冰洞边、雪坡……），尺度看最后一条。
- 每个嫌疑人一段证词 say（第一人称，≤70 字，3–4 句，句子之间用逗号或句号隔开），讲那段时间自己在干什么、看到了什么。
- **只有拿走的人的证词里有一句违反下面这条科学常识**：{fact}
  （这句话长这样，别照抄：{example}）
  破绽必须是 TA 说自己**看见 / 做过 / 碰到**的一件具体的事（不能直接念出一条错误的道理），读的人要想一想才发现不对。
  这一句写进 flaw.quote，**必须和证词里那一句一字不差、是一个完整的分句**（两个标点之间的一整段）。
  其他人的证词都要合乎常识、互相不矛盾，也不能出现别的科学错误。
- flaw.why：这句话为什么不可能，≤60 字，大白话。
- clues：2–3 条现场线索，每条 title ≤6 字、text ≤36 字；线索帮忙排除或怀疑，但不能直接说出谁是拿走的人。
- why：拿走的人为什么拿（动机的尺度看最后一条），≤40 字。
- truth：真相从头讲一遍，≤140 字，要说清东西现在在哪。
- kanshan：看山的推理——**他指认错了人**（accuse 不能是拿走的人），reason ≤50 字，听起来有点道理，但是抓错了重点。
- title：案子的名字，≤8 字，不剧透。
{age}
只输出 JSON：{{"title":"","story":"","suspects":[{{"id":"","say":""}}],"culprit":"","flaw":{{"quote":"","why":""}},"clues":[{{"title":"","text":""}}],"why":"","truth":"","kanshan":{{"accuse":"","reason":""}}}}"""

CHECK_SYSTEM = """下面是一桩推理小案子。嫌疑人里恰好有一位的证词里有一句违反科学常识的话（物理、天文、生物方面的常识），说这句话的人就是拿走东西的人。
请你自己找出来。只看证词和线索，别猜动机。
如果你觉得不止一个人的证词有科学错误，ok 写 false。
只输出 JSON：{"suspect":"嫌疑人 id","quote":"那一句原话","ok":true}"""

TALK_SYSTEM = """你在扮演极夜推理小案子里的{name}（{who}）。
案情：{story}
你说过的证词：{say}
隐藏的真相（玩家不知道）：{truth}
{role}
规则：
- 一次只回答一个问题，第一人称，≤45 字，口语，带一点你的性格。
- 不知道的就说不知道，不要编出跟真相矛盾的事。不要提"科学常识""破绽"这些词，不要跳出角色。
{age}
只输出 JSON：{{"line":""}}"""

ROLE_CULPRIT = "你就是拿走东西的人。你不会主动承认，会尽量圆自己的证词，但**不能改口你说过的话**；被问到你那句话时，只会把那句话再肯定一遍。别被逼急了说出东西在哪。"
ROLE_INNOCENT = "你没拿东西，说的都是真话。被问到你看到了什么，可以照实说（真相里有的才说）。"

# 没有模型时用的一桩：写好的、核对过的
MOCK = {
    "title": "门口的冰灯", "item": "一盏小油灯", "principle": "no_melt",
    "story": "极夜的晚上，北极熊把小油灯挂在冰屋门口。等他从冰洞钓鱼回来，油灯不见了，门口只剩一个挂钩。那天外面零下二十五度。",
    "suspects": [
        {"id": "walrus", "say": "我一直趴在冰洞边上晒肚皮，后来睡着了，醒来的时候，看见雪坡上有一点光在晃。"},
        {"id": "owl", "say": "我整晚都站在冰屋后面那根木桩上，冷得缩成一团，没看见谁去过门口。"},
        {"id": "fox", "say": "我去门口给北极熊送冰块，放在门口就走了，十分钟后回来一看，冰块化成了一滩水，我就没敲门。"},
    ],
    "culprit": "fox",
    "flaw": {"quote": "十分钟后回来一看，冰块化成了一滩水", "why": "零下二十五度的室外，冰块不会化，十分钟后它还是硬邦邦的一块冰。"},
    "clues": [{"title": "雪坡上的光", "text": "海象大叔醒来时，看见雪坡上有一点光在晃。"},
              {"title": "门口的脚印", "text": "门口的雪上有一串小小的、挨得很近的脚印。"}],
    "why": "白狐阿姨想借油灯去照雪坡下的路，给看山妈妈送围巾，忘了说一声。",
    "truth": "白狐阿姨根本没去送冰块。她借走了门口的油灯去雪坡下给看山妈妈送围巾——海象大叔看见的那点光就是油灯。为了不被怀疑，她编了送冰块的事。油灯现在挂在看山家门口。",
    "kanshan": {"accuse": "walrus", "reason": "海象大叔说他睡着了，可是他又看见了光——睡着的人怎么会看见光？他一定在骗人！"},
}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def _age_rule(age: str) -> str:
    kid = "别吓人、没有暴力；拿走的人不是坏心眼（比如想给谁一个惊喜、借去用忘了还）。"
    # 用户 2026-11-26："都大人了还怕什么，放宽"：大人 / 长辈的案子可以有真的坏心眼、紧张、有人受伤
    grown = ("尺度：玩家是大人，可以写得紧张、有点黑——动机可以是真的坏心眼（嫉妒、贪心、报复、掩盖自己闯的祸），"
             "可以有人受伤、有人撒弥天大谎；只是不写血腥细节、色情和自残方法。")
    if age in ("toddler", "kid"):
        return "玩家是小朋友：全部用小学低年级能懂的字和短句。" + kid
    if age == "elder":
        return "玩家是长辈：字句平实，别用网络用语。" + grown
    return "写得有悬念、有生活气，像真的发生在冰原上的事。" + grown


def _row(kid: int, status: str, kind: str | None = None) -> dict | None:
    with db.conn() as c:
        rows = c.execute("select * from mystery_case where kanshan_id=? and status=? order by id desc limit 12", (kid, status)).fetchall()
    r = next((x for x in rows if kind is None or kind_of(x["seed"]) == kind), None)
    if not r:
        return None
    d = dict(r)
    d["data"] = json.loads(d["data"])
    return d


def _save(cid: int, status: str, data: dict) -> None:
    with db.conn() as c:
        c.execute("update mystery_case set status=?, data=? where id=?", (status, json.dumps(data, ensure_ascii=False), cid))


def _used(kid: int) -> list[str]:
    with db.conn() as c:
        return [r[0] for r in c.execute("select seed from mystery_case where kanshan_id=? order by id desc limit 6", (kid,))]


def _pick_principle(kid: int) -> dict:
    used = set(_used(kid))
    pool = [p for p in PRINCIPLES if p["id"] not in used] or PRINCIPLES
    try:
        top = interest.rank(kid, [dict(p) for p in pool], 3)
        return random.choice(top)
    except Exception:  # noqa: BLE001 — 画像出问题就随机
        return random.choice(pool)


def _norm(t: str) -> str:
    return re.sub(r"[\W_]+", "", t or "")


def clauses(say: str) -> list[str]:
    """把证词切成分句（两个标点之间的一段），界面上一句一句能点"""
    parts = re.split(r"(?<=[，。！？；,!?;])", say)
    return [p for p in (x.strip() for x in parts) if p]


def _same_clause(a: str, b: str) -> bool:
    a, b = _norm(a), _norm(b)
    if not a or not b:
        return False
    return a == b or (len(a) >= 5 and a in b) or (len(b) >= 5 and b in a)


def _valid(d: dict, ids: list[str], story_max: int = 160, say_max: int = 120) -> bool:
    try:
        sus = d["suspects"]
        ok = (isinstance(d["story"], str) and 20 <= len(d["story"]) <= story_max
              and isinstance(sus, list) and [s["id"] for s in sus] == ids
              and all(isinstance(s["say"], str) and 15 <= len(s["say"]) <= say_max for s in sus)
              and d["culprit"] in ids
              and isinstance(d["flaw"]["quote"], str) and isinstance(d["flaw"]["why"], str)
              and isinstance(d["clues"], list) and 1 <= len(d["clues"]) <= 4
              and isinstance(d["truth"], str) and len(d["truth"]) >= 30
              and d["kanshan"]["accuse"] in ids and d["kanshan"]["accuse"] != d["culprit"])
    except (KeyError, TypeError):
        return False
    if not ok:
        return False
    say = next(s["say"] for s in sus if s["id"] == d["culprit"])
    # 破绽那一句必须真的是真凶证词里的一个分句；别人的证词里不能有这句
    if not any(_same_clause(c, d["flaw"]["quote"]) for c in clauses(say)):
        return False
    return not any(_same_clause(c, d["flaw"]["quote"]) for s in sus if s["id"] != d["culprit"] for c in clauses(s["say"]))


FLAW_SYSTEM = """判断一句话描述的事情，在一条科学常识下能不能发生。
常识：{fact}
只输出 JSON：{{"possible":true,"why":"≤20 字"}}"""


async def _flaw_holds(d: dict, fact: str) -> bool:
    """单独再问一次：破绽那句话在这条常识下真的不可能发生（防止模型把常识理解反了）"""
    try:
        r = await chat_json([{"role": "system", "content": FLAW_SYSTEM.format(fact=fact)}, {"role": "user", "content": d["flaw"]["quote"]}],
                            temperature=0.0, max_tokens=80)
    except (LLMError, ValueError):
        return False
    return r.get("possible") is False


async def _self_check(d: dict, cast: dict, system: str = CHECK_SYSTEM) -> bool:
    """不看答案，让模型自己破一遍案：破出来的人和那句话都对上才算合格"""
    lines = [f"案情：{d['story']}"]
    for s in d["suspects"]:
        lines.append(f"嫌疑人 {s['id']}（{cast[s['id']]['name']}）：{s['say']}")
    for c in d["clues"]:
        lines.append(f"线索·{c.get('title', '')}：{c.get('text', '')}")
    try:
        r = await chat_json([{"role": "system", "content": system}, {"role": "user", "content": "\n".join(lines)}],
                            temperature=0.1, max_tokens=160)
    except (LLMError, ValueError):
        return False
    return bool(r.get("ok", True)) and r.get("suspect") == d["culprit"] and _same_clause(str(r.get("quote", "")), d["flaw"]["quote"])


def _finish(d: dict, cast: dict, principle: dict, item: str) -> dict:
    d["title"] = str(d.get("title") or "极夜里的事")[:10]
    d["clues"] = [{"title": str(c.get("title", ""))[:8], "text": str(c.get("text", ""))[:50]} for c in d["clues"] if isinstance(c, dict)][:3]
    d["why"] = str(d.get("why") or "")[:60]
    d["item"] = item
    d["principle"] = principle["id"]
    d["fact"] = principle["fact"]
    for s in d["suspects"]:
        s |= {"name": cast[s["id"]]["name"], "mark": cast[s["id"]]["mark"], "who": cast[s["id"]]["who"]}
    return d


def _finish_logic(d: dict, cast: dict, trick: dict, item: str) -> dict:
    d = _finish(d, cast, {"id": trick["id"], "fact": ""}, item)
    key = str(d["flaw"].get("clue") or "")
    hit = next((c for c in d["clues"] if key and (key in c["title"] or c["title"] in key)), None)
    d["fact"] = f"「{hit['title']}」：{hit['text']}" if hit else f"案情：{d['story']}"
    d["trick"] = trick["name"]
    return d


LOGIC_MOCK = {
    "title": "没说出口的铃铛", "item": "一只铜铃铛", "principle": "slip",
    "story": "极夜的晚上，北极熊钓鱼回来，发现窗台上少了一样东西。他把大家叫到冰屋门口，只说了一句：「我的东西不见了。」没说丢的是什么。",
    "suspects": [
        {"id": "seal", "say": "我一直在冰洞里泡着，后来困了，就在洞边睡了一觉，醒来天还黑着，我什么都没看见。"},
        {"id": "tern", "say": "我在屋顶上歇脚，听见窗台那边叮了一声，以为是风，就把头埋进翅膀里接着睡了。"},
        {"id": "lemming", "say": "我、我在雪下面打洞，打到冰屋墙根就回去了，那只铃铛又不是我拿的，我连窗台都够不着。"},
    ],
    "culprit": "lemming",
    "flaw": {"quote": "那只铃铛又不是我拿的", "why": "北极熊只说东西不见了，没说是铃铛。旅鼠小弟怎么知道丢的是铃铛？", "clue": "案情"},
    "clues": [{"title": "窗台下的洞", "text": "窗台正下方的雪里，有一个刚刨开的小洞。"},
              {"title": "叮的一声", "text": "燕鸥小姐半夜听见窗台那边响了一声。"},
              {"title": "空窗台", "text": "窗台很高，个子小的动物站在地上够不着。"}],
    "why": "旅鼠小弟想把铃铛挂在自己的洞口，这样雪下面也能听见有人来串门。",
    "truth": "旅鼠小弟从墙根打洞，正好钻到窗台下面，顺着冰墙的裂缝爬上去，碰响了铃铛，把它拖进了洞里。他说自己够不着窗台，其实是从里面爬上去的。铃铛现在挂在他的洞口。",
    "kanshan": {"accuse": "tern", "reason": "燕鸥小姐听见了叮的一声还假装睡觉，她一定就在窗台旁边！"},
}



async def _write_logic(kid: int) -> dict:
    """说漏嘴案：挑一个诡计 + 挑嫌疑人（大人四位、小朋友三位）→ 写 → 代码查结构 → 模型自己破一遍 → 不合格重写"""
    age = _age(kid)
    used = {x[2:] for x in _used(kid) if x.startswith("l:")}
    trick = random.choice([t for t in LOGIC if t["id"] not in used] or LOGIC)
    item = random.choice(ITEMS)
    cast = {c["id"]: c for c in CAST}
    data: dict | None = None
    if not settings.use_mock:
        n = 3 if age in ("toddler", "kid") else 4
        for attempt in range(3):
            if attempt:
                trick = random.choice([t for t in LOGIC if t["id"] != trick["id"]])
            pick = random.sample(CAST, n)
            ids = [c["id"] for c in pick]
            cast_txt = "\n".join(f"- id={c['id']}：{c['name']}，{c['who']}" for c in pick)
            try:
                d = await chat_json([
                    {"role": "system", "content": LOGIC_SYSTEM.format(item=item, cast=cast_txt, trick=trick["name"], rule=trick["rule"], age=_age_rule(age))},
                    {"role": "user", "content": f"嫌疑人顺序就按这个：{', '.join(ids)}。开始写。"},
                ], temperature=0.95, max_tokens=1700)
            except (LLMError, ValueError):
                continue
            if _valid(d, ids) and await _self_check(d, cast, CHECK_LOGIC):
                data = _finish_logic(d, cast, trick, item)
                break
    if data is None:
        return _fallback("logic")
    data.update(talks=[], kanshan_said=False, misses=[], solved_at=None)
    return {"seed": f"l:{trick['id']}", "data": data}


def _fallback(kind: str) -> dict:
    """写好的、核对过的一桩。模型没有 / 不合格 / 太慢时用，界面上如实标「提前写好的」"""
    cast = {c["id"]: c for c in CAST}
    if kind == "logic":
        data = _finish_logic(json.loads(json.dumps(LOGIC_MOCK, ensure_ascii=False)), cast, LOGIC[0], LOGIC_MOCK["item"])
        seed = f"l:{LOGIC[0]['id']}"
    else:
        data = _finish(json.loads(json.dumps(MOCK, ensure_ascii=False)), cast, next(p for p in PRINCIPLES if p["id"] == "no_melt"), MOCK["item"])
        seed = "no_melt"
    data.update(talks=[], kanshan_said=False, misses=[], solved_at=None, prewritten=True)
    return {"seed": seed, "data": data}


async def _write_case(kid: int, kind: str = "science") -> dict:
    """写一桩：挑常识 + 挑三个嫌疑人 → 模型写 → 代码查结构 → 模型自己破一遍 → 不合格重写；还不行用 MOCK"""
    if kind == "logic":
        return await _write_logic(kid)
    age = _age(kid)
    principle = _pick_principle(kid)
    item = random.choice(ITEMS)
    data: dict | None = None
    if not settings.use_mock:
        for attempt in range(3):
            if attempt:  # 同一条常识写不出合格的案子，就换一条（有的常识模型容易理解反）
                principle = random.choice([p for p in PRINCIPLES if p["id"] != principle["id"]])
            pick = random.sample(CAST, 3)
            ids = [c["id"] for c in pick]
            cast = {c["id"]: c for c in CAST}
            cast_txt = "\n".join(f"- id={c['id']}：{c['name']}，{c['who']}" for c in pick)
            try:
                d = await chat_json([
                    {"role": "system", "content": GEN_SYSTEM.format(item=item, cast=cast_txt, fact=principle["fact"],
                                                                    example=principle["example"], age=_age_rule(age))},
                    {"role": "user", "content": f"嫌疑人顺序就按这个：{', '.join(ids)}。开始写。"},
                ], temperature=0.95, max_tokens=1400)
            except (LLMError, ValueError):
                continue
            if _valid(d, ids) and await _flaw_holds(d, principle["fact"]) and await _self_check(d, cast):
                data = _finish(d, cast, principle, item)
                break
    if data is None:
        return _fallback("science")
    data.update(talks=[], kanshan_said=False, misses=[], solved_at=None)
    return {"seed": principle["id"], "data": data}


async def _into_ready(kid: int, kind: str = "science") -> None:
    if _row(kid, "ready", kind):
        return
    got = await _write_case(kid, kind)
    with db.conn() as c:
        c.execute("insert into mystery_case(kanshan_id, status, seed, data, created_at) values(?,?,?,?,?)",
                  (kid, "ready", got["seed"], json.dumps(got["data"], ensure_ascii=False), db.now()))


_WRITING: dict[tuple[int, str], asyncio.Task] = {}
WAIT = 45.0  # 现写最多等这么久（实测 11-27：写一桩约 9 秒，留足余量），超时用写好的一桩


def write_later(kid: int, kind: str = "science") -> None:
    """后台先写好下一桩（不等）"""
    if kind not in ("science", "logic"):
        return
    t = _WRITING.get((kid, kind))
    if t and not t.done():
        return
    try:
        _WRITING[(kid, kind)] = asyncio.get_running_loop().create_task(_into_ready(kid, kind))
    except RuntimeError:
        pass


def _names(d: dict) -> dict:
    return {s["id"]: s["name"] for s in d["suspects"]}


def public(g: dict | None) -> dict | None:
    if not g:
        return None
    d = g["data"]
    over = g["status"] in ("solved", "revealed")
    out = {
        "id": g["id"], "status": g["status"], "kind": kind_of(g["seed"]), "trick": d.get("trick"), "title": d["title"], "item": d["item"], "story": d["story"],
        "suspects": [{"id": s["id"], "name": s["name"], "mark": s["mark"], "say": s["say"], "parts": clauses(s["say"])} for s in d["suspects"]],
        "clues": d["clues"], "talks": d["talks"], "asks_left": MAX_ASK - len(d["talks"]),
        "kanshan": ({"accuse": d["kanshan"]["accuse"], "name": _names(d).get(d["kanshan"]["accuse"]), "reason": d["kanshan"]["reason"]}
                    if d["kanshan_said"] else None),
        "misses": d["misses"], "prewritten": bool(d.get("prewritten")),
    }
    if over:
        out |= {"culprit": d["culprit"], "culprit_name": _names(d)[d["culprit"]], "flaw": d["flaw"], "fact": d["fact"],
                "why": d["why"], "truth": d["truth"], "review": {"asks": len(d["talks"]), "misses": len(d["misses"])}}
    return out


def overview(kid: int) -> dict:
    return {"case": public(_row(kid, "active")), "ready": bool(_row(kid, "ready", "science")), "ready_logic": bool(_row(kid, "ready", "logic"))}


async def start(kid: int, kind: str = "science") -> dict:
    if kind not in ("science", "logic"):
        raise ValueError("没有这种案子。")
    g = _row(kid, "active")
    if g:
        return public(g)
    ready = _row(kid, "ready", kind)
    if not ready:
        # 后台写（已经在写就等那一份），最多等 WAIT 秒；超时用写好的一桩，后台那桩留给下一次
        write_later(kid, kind)
        t = _WRITING.get((kid, kind))
        if t:
            try:
                await asyncio.wait_for(asyncio.shield(t), WAIT)
            except Exception:  # noqa: BLE001
                pass
        else:
            await _into_ready(kid, kind)
        ready = _row(kid, "ready", kind)
    if not ready:
        got = _fallback(kind)
        with db.conn() as c:
            cid = c.execute("insert into mystery_case(kanshan_id, status, seed, data, created_at) values(?,?,?,?,?)",
                            (kid, "active", got["seed"], json.dumps(got["data"], ensure_ascii=False), db.now())).lastrowid
        return public({"id": cid, "status": "active", "seed": got["seed"], "data": got["data"]})
    _save(ready["id"], "active", ready["data"])
    ready["status"] = "active"
    write_later(kid, kind)
    return public(ready)


def _active(kid: int) -> dict:
    g = _row(kid, "active")
    if not g:
        raise ValueError("今晚还没有案子。")
    return g


def _mock_line(d: dict, sid: str) -> str:
    s = next(x for x in d["suspects"] if x["id"] == sid)
    if sid == d["culprit"]:
        return "我说过了呀，" + clauses(s["say"])[-1].rstrip("，。")
    return "我真的没去过门口，你可以问问别人。"


async def talk(kid: int, sid: str, question: str) -> dict:
    """追问一个嫌疑人"""
    q = question.strip()[:60]
    if not q:
        raise ValueError("想问 TA 什么？")
    if _CRISIS.search(q):
        return {"care": crisis_line(_age(kid))}
    g = _active(kid)
    d = g["data"]
    if len(d["talks"]) >= MAX_ASK:
        raise ValueError("天快亮了，大家都回去睡了。该指认了。")
    s = next((x for x in d["suspects"] if x["id"] == sid), None)
    if not s:
        raise ValueError("没有这个人。")
    who = s.get("who") or next((c["who"] for c in CAST if c["id"] == sid), "冰原上的一位朋友")
    line = None
    if not settings.use_mock:
        history = [m for t in d["talks"] if t["sid"] == sid for m in
                   ({"role": "user", "content": t["q"]}, {"role": "assistant", "content": json.dumps({"line": t["a"]}, ensure_ascii=False)})]
        try:
            r = await chat_json([
                {"role": "system", "content": TALK_SYSTEM.format(name=s["name"], who=who, story=d["story"], say=s["say"], truth=d["truth"],
                                                                 role=ROLE_CULPRIT if sid == d["culprit"] else ROLE_INNOCENT,
                                                                 age=_age_rule(_age(kid)))},
                *history[-8:],
                {"role": "user", "content": q},
            ], temperature=0.7, max_tokens=120)
            line = str(r.get("line") or "").strip()[:70] or None
        except (LLMError, ValueError, AttributeError):
            line = None
    if not line:
        line = _mock_line(d, sid) if settings.use_mock else "……（TA 没听清，挠了挠头）"
    d["talks"].append({"sid": sid, "name": s["name"], "q": q, "a": line})
    _save(g["id"], "active", d)
    return {"line": line, "case": public(g | {"data": d})}


def kanshan(kid: int) -> dict:
    """听听看山怎么想（他会指认错人）"""
    g = _active(kid)
    d = g["data"]
    d["kanshan_said"] = True
    _save(g["id"], "active", d)
    return public(g | {"data": d})


def accuse(kid: int, sid: str, quote: str) -> dict:
    """指认：点出某人证词里不对的那一句。说这句话的人就是你指认的人"""
    g = _active(kid)
    d = g["data"]
    s = next((x for x in d["suspects"] if x["id"] == sid), None)
    if not s or not any(_same_clause(c, quote) for c in clauses(s["say"])):
        raise ValueError("点一句证词里的话。")
    right_person = sid == d["culprit"]
    right_line = right_person and _same_clause(quote, d["flaw"]["quote"])
    if right_line:
        _save(g["id"], "solved", d)
        interest.signal(kid, next((p["tags"] for p in PRINCIPLES if p["id"] == g["seed"]), []), 0.3, "mystery")
        write_later(kid, kind_of(g["seed"]))
        return {"solved": True, "case": public(g | {"status": "solved"})}
    d["misses"].append({"sid": sid, "name": s["name"], "quote": quote, "close": right_person})
    _save(g["id"], "active", d)
    if right_person:
        line = f"是{s['name']}没错……可是这句话没毛病。TA 证词里还有一句更不对劲。"
    elif len(d["misses"]) >= 2 and kind_of(g["seed"]) == "science":
        line = f"北极熊小声说：想想这条常识——{d['fact']}。"
    elif len(d["misses"]) >= 2:
        line = "北极熊小声说：把每个人的话，和案情、线索一句一句对一对。"
    else:
        line = "北极熊摇摇头：这句话在冰原上完全说得通。"
    return {"solved": False, "line": line, "case": public(g | {"data": d})}


async def swap(kid: int) -> dict:
    """这桩不想查：收起来（不进查过的案子），换一桩同一种的"""
    g = _active(kid)
    kind = kind_of(g["seed"])
    _save(g["id"], "skipped", g["data"])
    return await start(kid, kind if kind in ("science", "logic") else "science")


def reveal(kid: int) -> dict:
    g = _active(kid)
    _save(g["id"], "revealed", g["data"])
    write_later(kid, kind_of(g["seed"]))
    return public(g | {"status": "revealed"})


def history(kid: int, limit: int = 40) -> list[dict]:
    with db.conn() as c:
        rows = c.execute("select * from mystery_case where kanshan_id=? and status in ('solved','revealed') order by id desc limit ?",
                         (kid, limit)).fetchall()
    out = []
    for r in rows:
        g = dict(r)
        g["data"] = json.loads(g["data"])
        p = public(g)
        if p:
            p["at"] = g["created_at"]
            out.append(p)
    return out


def _from_import(j: dict) -> dict | None:
    """把导入的剧本（我们导出的 JSON，或者模型整理过的）变成一桩案子；角色用剧本自己的，id 编成 s1 s2……"""
    try:
        sus = [x for x in j["suspects"] if isinstance(x, dict) and str(x.get("name", "")).strip() and isinstance(x.get("say"), str)][:5]
        names = [str(x["name"]).strip()[:8] for x in sus]
        if len(sus) < 2 or len(set(names)) != len(names):
            return None
        ids = [f"s{i + 1}" for i in range(len(sus))]
        by = dict(zip(names, ids))
        culprit = by.get(str(j.get("culprit", "")).strip()) or (j.get("culprit") if j.get("culprit") in ids else None)
        if not culprit:
            return None
        ks = j.get("kanshan") if isinstance(j.get("kanshan"), dict) else {}
        accuse = by.get(str(ks.get("accuse", "")).strip()) or (ks.get("accuse") if ks.get("accuse") in ids else None)
        if not accuse or accuse == culprit:
            accuse = next(i for i in ids if i != culprit)
            ks = {"reason": f"{names[ids.index(accuse)]}说得最多，说得越多越可疑！"}
        d = {
            "title": str(j.get("title") or "带来的案子")[:10], "item": str(j.get("item") or "一样东西")[:10],
            "story": str(j.get("story") or "").strip()[:260],
            "suspects": [{"id": i, "say": x["say"].strip()[:200], "name": n, "mark": n[0],
                          "who": str(x.get("who") or "剧本里的人")[:30]} for i, n, x in zip(ids, names, sus)],
            "culprit": culprit,
            "flaw": {"quote": str(j["flaw"]["quote"]).strip(), "why": str(j["flaw"].get("why") or "")[:80]},
            "clues": [{"title": str(c.get("title", ""))[:8], "text": str(c.get("text", ""))[:60]} for c in j.get("clues", []) if isinstance(c, dict)][:4],
            "why": str(j.get("why") or "")[:60], "truth": str(j.get("truth") or "").strip()[:320],
            "kanshan": {"accuse": accuse, "reason": str(ks.get("reason") or "")[:60] or "我觉得就是 TA！"},
        }
    except (KeyError, TypeError, AttributeError, StopIteration):
        return None
    if not d["clues"]:
        d["clues"] = [{"title": "案情", "text": d["story"][:50]}]
    if not _valid(d, ids, story_max=260, say_max=200):
        return None
    d |= {"fact": "导入的剧本：对照真相看看那句话哪里不对。", "trick": "导入的剧本", "principle": "import",
          "talks": [], "kanshan_said": False, "misses": [], "solved_at": None}
    return d


async def import_case(kid: int, text: str) -> dict:
    """导入一个剧本（贴文字或者传 .txt / .json）：认出人物、证词、真凶、露馅的那一句 → 直接开案"""
    t = text.strip()[:6000]
    if len(t) < 30:
        raise ValueError("贴一个完整的剧本来：要有案情、每个人的证词，还有真相。")
    if _CRISIS.search(t):
        return {"care": crisis_line(_age(kid))}
    d = None
    if t.startswith("{"):
        try:
            j = json.loads(t)
            d = _from_import(j) if isinstance(j, dict) else None
        except ValueError:
            d = None
    if d is None and not settings.use_mock:
        for _ in range(2):
            try:
                sys_ = CONVERT_SYSTEM + ("\n玩家是小朋友：剧本里有凶杀、死亡、暴力的，ok 也写 false。" if _age(kid) in ("toddler", "kid") else "")
                j = await chat_json([{"role": "system", "content": sys_}, {"role": "user", "content": t}], temperature=0.2, max_tokens=2200)
            except (LLMError, ValueError):
                continue
            if isinstance(j, dict) and j.get("ok") is False:
                raise ValueError("这个剧本北极熊没法主持：要么看不出真凶是谁（把真相也贴上），要么内容不适合现在这个模式。")
            d = _from_import(j) if isinstance(j, dict) else None
            if d:
                break
    if d is None:
        raise ValueError("北极熊没读懂这个剧本。要写清楚：案情、每个人说了什么、真凶是谁、他哪句话露了馅。")
    with db.conn() as c:
        c.execute("update mystery_case set status='shelved' where kanshan_id=? and status='active'", (kid,))
        cur = c.execute("insert into mystery_case(kanshan_id, status, seed, data, created_at) values(?,?,?,?,?)",
                        (kid, "active", "i:import", json.dumps(d, ensure_ascii=False), db.now()))
        cid = cur.lastrowid
    return {"case": public({"id": cid, "status": "active", "seed": "i:import", "data": d})}


def export(kid: int, cid: int) -> dict:
    """破过的一桩，整理成能分享给朋友导入的 JSON"""
    with db.conn() as c:
        r = c.execute("select * from mystery_case where id=? and kanshan_id=? and status in ('solved','revealed')", (cid, kid)).fetchone()
    if not r:
        raise ValueError("这桩案子还没破。")
    d = json.loads(r["data"])
    names = _names(d)
    return {"format": "kanshan-mystery/1", "title": d["title"], "item": d["item"], "story": d["story"],
            "suspects": [{"name": x["name"], "who": x.get("who") or next((c["who"] for c in CAST if c["id"] == x["id"]), ""), "say": x["say"]}
                         for x in d["suspects"]],
            "culprit": names[d["culprit"]], "flaw": {"quote": d["flaw"]["quote"], "why": d["flaw"]["why"]},
            "clues": d["clues"], "why": d.get("why", ""), "truth": d["truth"],
            "kanshan": {"accuse": names.get(d["kanshan"]["accuse"], ""), "reason": d["kanshan"]["reason"]}}
