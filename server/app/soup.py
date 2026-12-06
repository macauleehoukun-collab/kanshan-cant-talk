"""科学海龟汤：北极熊的汤锅（用户 2026-11-26："海龟汤……全自动生成剧本"；设计见 docs/IDEAS.md 第四节 1）。

一碗汤 = 谜面（一个奇怪的小故事）+ 汤底（真实的科学现象）+ 几个要点。你只能问"是 / 不是"的问题。
- **模型现场出题**：从一组科学现象里挑一个（按兴趣画像），先在知乎站内搜一篇**有署名**的高赞回答当种子，
  揭晓时写明"汤底来自知乎 @某某 的回答"（规矩：谁的话就 @ 谁）。知乎没连上 / 小朋友模式就只用现象本身。
- **主持只许从固定几句里选**（是 / 不是 / 无关 / 是也不是）——参考开源 Situation-Puzzle 的做法，防止把汤底说漏。
- 看山坐在旁边也会问（他问得很笨），你一边猜一边看他。最后北极熊复盘：你哪一句问得最值。
- 生成慢（一次模型调用 5–10 秒）：一碗喝完马上在后台熬下一碗，下次打开就是现成的。
"""
from __future__ import annotations

import asyncio
import json
import random
import re

from . import db, interest, zhihu
from .config import settings
from .llm import LLMError, chat_json
from .persona.engine import _CRISIS, crisis_line

SCHEMA = """
create table if not exists soup_game(
  id integer primary key, kanshan_id integer not null,
  status text not null,          -- ready（熬好了没喝）/ active / solved / revealed
  seed text not null, data text not null, created_at text not null);
create index if not exists soup_game_k on soup_game(kanshan_id, status);
"""

ANSWERS = ("是", "不是", "无关", "是也不是")

# 科学现象（汤底的种子）：q 是拿去知乎搜的问题
SEEDS: list[dict] = [
    {"id": "fog_glasses", "q": "为什么冬天从外面进屋眼镜会起雾", "tags": ["physics"]},
    {"id": "salt_ice", "q": "为什么往冰上撒盐冰会化得更快", "tags": ["chemistry"]},
    {"id": "ice_crack", "q": "为什么冰块放进饮料里会咔咔响", "tags": ["physics"]},
    {"id": "snow_quiet", "q": "为什么下大雪以后外面特别安静", "tags": ["physics", "earth"]},
    {"id": "door_shock", "q": "为什么冬天摸门把手会被电一下", "tags": ["physics"]},
    {"id": "lake_fish", "q": "为什么湖面结冰了湖底的鱼还活着", "tags": ["biology", "physics"]},
    {"id": "fridge_mist", "q": "为什么打开冰箱会冒白气", "tags": ["physics"]},
    {"id": "mountain_rice", "q": "为什么在高原上饭煮不熟", "tags": ["physics", "earth"]},
    {"id": "can_burst", "q": "为什么饮料放进冷冻室会把罐子撑破", "tags": ["physics", "chemistry"]},
    {"id": "chopstick_bend", "q": "为什么筷子放进水里看起来是弯的", "tags": ["physics"]},
    {"id": "sunset_red", "q": "为什么天空是蓝的而夕阳是红的", "tags": ["physics", "space"]},
    {"id": "spicy_hot", "q": "为什么吃辣会觉得热", "tags": ["biology", "body", "food"]},
    {"id": "shiver", "q": "为什么人冷的时候会发抖", "tags": ["biology", "body"]},
    {"id": "bird_wire", "q": "为什么鸟站在高压线上不会触电", "tags": ["physics"]},
    {"id": "onion_tears", "q": "为什么切洋葱会流泪", "tags": ["chemistry", "food", "body"]},
    {"id": "ear_plane", "q": "为什么坐飞机的时候耳朵会疼", "tags": ["physics", "body"]},
    {"id": "snow_white", "q": "为什么雪是白色的而冰是透明的", "tags": ["physics", "earth"]},
    {"id": "polar_bear_skin", "q": "北极熊的皮肤为什么是黑色的", "tags": ["animals", "biology"]},
    {"id": "tongue_pole", "q": "为什么冬天舌头舔铁栏杆会被粘住", "tags": ["physics", "body"]},
    {"id": "frost_window", "q": "为什么冬天窗户上的冰花长在屋里那一面", "tags": ["physics", "earth"]},
    {"id": "breath_white", "q": "为什么冬天哈气是白的", "tags": ["physics"]},
    {"id": "aurora", "q": "极光为什么大多是绿色的", "tags": ["space", "physics"]},
    {"id": "moon_face", "q": "为什么月亮总是同一面对着地球", "tags": ["space"]},
    {"id": "popcorn", "q": "爆米花为什么会爆开", "tags": ["food", "physics"]},
]

GEN_SYSTEM = """你是北极熊，在极夜里给一只小北极狐（看山）和他的人类朋友煮"海龟汤"（情境推理游戏）。
给你一个真实的科学现象（可能还附一段知乎回答当参考），请把它做成一碗海龟汤：
- surface 谜面：一个发生在北极的奇怪小故事（主角可以是北极熊、海豹、燕鸥小姐、看山的妈妈，或者路过的人类），≤70 字。
  读起来要"怪"、让人想问为什么；**只写看得见的反常结果，不写过程里的关键细节**（比如汤底是"水汽在冷镜片上凝成水珠"，
  谜面就只能写"她进门就什么都看不见了"，不能写"镜片上全是水珠"）；不能出现科学名词，不能说出原因；只用问"是 / 不是"就能一步步问出来。
  看山是一只不戴眼镜的小北极狐。
- bottom 汤底：把奇怪的事从头讲清楚，原因必须科学正确、和参考一致，≤160 字，大白话。
- facts 要点：玩家要问出来的 3–4 个关键事实，每条 ≤20 字；第 1 条是最核心的原因。
- hints 提示：2 条，从模糊到具体，都不能直接说出答案。
- kanshan 看山的问题：3 个小北极狐会问的"是 / 不是"问题，天真、有点跑偏，其中最多 1 个是问到点子上的；
  每个都给出主持人的回答 a（只能是：是 / 不是 / 无关 / 是也不是）。
- title：这碗汤的名字，≤8 字，有点意思，不剧透。
{age}
只输出 JSON：{"title":"","surface":"","bottom":"","facts":["",""],"hints":["",""],"kanshan":[{"q":"","a":""}]}"""

JUDGE_SYSTEM = """你是海龟汤的主持人。你知道汤底，玩家不知道。
谜面（玩家看得到）：{surface}
汤底：{bottom}
要点（编号从 0 开始）：
{facts}

规则：
- 玩家每次问一个问题。你只能回答这四种之一："是" / "不是" / "无关" / "是也不是"（部分对）。
- 判断以谜面 + 汤底为准：问谜面里本来就有的事（谁、在哪、是不是动物……），照实答"是 / 不是"；
  汤底里没说、也不影响谜底的，才答"无关"。
- 绝对不能透露汤底，不解释，不给提示。
- hits：这个问题被你答"是"或"是也不是"，并且**直接问中**了某几条要点，列出它们的编号；没问中就是 []。
- 玩家如果不是在提问而是在说一段完整的猜测，也照样只答这四种之一。
只输出 JSON：{{"a":"是","hits":[0]}}"""

GUESS_SYSTEM = """你是海龟汤的主持人。汤底：{bottom}
要点（编号从 0 开始）：
{facts}
玩家说出了他的完整猜测。判断他的猜测讲中了哪些要点（意思对就算，不要求原话）。
只输出 JSON：{{"covered":[0,1],"line":"一句 ≤20 字的点评，不透露没猜中的部分"}}"""

# 没有模型（smoke 测试 / mock）时用的一碗：写好的、核对过的
MOCK = {
    "title": "屋里的雾", "surface": "看山的妈妈从雪地里回到冰屋，刚进门，她就什么都看不见了。过了一会儿，她又看得见了。",
    "bottom": "妈妈戴着眼镜。外面很冷，镜片也是冷的；屋里的热空气里有水汽，一碰到冰冷的镜片就凝成小水珠，镜片起了雾。等镜片暖和过来，雾就散了。",
    "facts": ["屋里的水汽碰到冷镜片凝成了水珠", "妈妈戴着眼镜", "外面比屋里冷很多", "镜片变暖以后雾就散了"],
    "hints": ["问题出在她脸上的某样东西。", "想想冷的东西碰到热乎乎、湿乎乎的空气会怎样。"],
    "kanshan": [{"q": "妈妈是不是被雪迷了眼睛？", "a": "不是"}, {"q": "冰屋里是不是有鬼？", "a": "无关"},
                {"q": "是不是跟冷和热有关系？", "a": "是"}],
}


# ---------- 推理汤（用户 2026-11-26："不只是学习的，还有真正那种要推理、可以娱乐的"）----------
# 不讲科学现象，就是纯烧脑的情境推理：一个反转，谜面每个怪处在汤底里都有交代。
# 种子是"反转的类型"，让每碗汤不一样；生成后再让模型给"公平不公平、好不好玩"打分，不够分就重熬。
TWISTS = ["事先约好的暗号", "职业习惯", "身份的误会", "时间差", "看错了的东西", "规则的漏洞", "一样东西的另一种用法",
          "声音", "好心办了怪事", "数字", "倒影和镜子", "天气", "一个没说出口的约定", "小孩子的逻辑", "反着读"]
# 大人 / 长辈多一组更黑的反转（用户 2026-11-26："都大人了还怕什么，放宽"）
DARK_TWISTS = ["死者的身份", "其实早就死了", "一个残忍的善意", "被误会的凶手", "救命的那一下其实是杀人", "替身", "迟到的真相",
               "一句话害死一个人", "不能说出口的秘密", "活着的人才是受害者"]


def _twists(age: str) -> list[str]:
    return TWISTS + DARK_TWISTS if age not in ("toddler", "kid") else TWISTS

PUZZLE_SYSTEM = """你是北极熊，在极夜里给一只小北极狐（看山）和他的人类朋友煮"推理汤"（海龟汤，情境推理游戏）。
这一碗不讲科学知识，就是要**好玩、烧脑、有反转**。这次的反转类型：{twist}。
好汤的秘诀：**谜面让读者不知不觉默认了一个前提，汤底把这个前提翻过来**（比如读者默认"空信封 = 没写信"，
其实空信封本身就是约好的暗号）。所以先想好 trap：读者读谜面时会默认的那个前提（≤30 字），再写谜面和汤底。
反转要让人"啊，原来如此"，靠一个小小的视角转换；不靠冷门知识、不靠"他以前是干什么的"这种补背景、不靠巧合。
- surface 谜面：≤80 字，只写看得见的反常结果，读完让人"啊？为什么？"；不能出现答案的关键词。
- bottom 汤底：≤180 字，把事情从头讲清楚。谜面里**每一个**奇怪的地方都要在汤底里有交代；
  反转要出人意料、但回头一想完全合理。不准用超自然、做梦、精神病、"其实是机器人"这种耍赖的解释。
- 必须是你自己原创的，不要用网上流传的经典题（比如"海龟汤""要一杯水""电梯里的人"这些）。
- facts 要点：玩家要问出来的 3–4 个关键事实，每条 ≤20 字；第 1 条是反转本身。
- hints 提示：2 条，从模糊到具体，都不能直接说出答案。
- kanshan 看山的问题：3 个小北极狐会问的"是 / 不是"问题，天真、有点跑偏，最多 1 个问到点子上；
  每个都给出主持人的回答 a（只能是：是 / 不是 / 无关 / 是也不是）。
- title：≤8 字，有点意思，不剧透。
{age}
只输出 JSON：{{"trap":"","title":"","surface":"","bottom":"","facts":["",""],"hints":["",""],"kanshan":[{{"q":"","a":""}}]}}"""

IDEA_SYSTEM = """你是一位很会出海龟汤（情境推理题）的人。先只想点子，不写全文。
好汤 = 谜面让人默认了一个前提，真相把这个前提翻过来，一句话就能讲明白，"啊，原来如此"。
不靠冷门知识、不靠补背景、不靠巧合、不靠超自然。必须原创，别用网上流传的经典题。
可以往这些方向想：{twists}。
{age}
给 6 个点子，每个：trap 读者会默认的前提（≤20 字），truth 真相（≤30 字），surface 一句谜面（≤40 字）。
只输出 JSON：{{"ideas":[{{"trap":"","truth":"","surface":""}}]}}"""

PICK_SYSTEM = """下面是几个海龟汤点子。挑出最好的一个：反转最出人意料、回头一想又最合理、最适合用"是 / 不是"一步步问出来。
只输出 JSON：{"best":0,"why":"≤20 字"}"""

FAIR_SYSTEM = """你是海龟汤（情境推理）的老玩家，给一碗汤挑毛病。
打分（总分 5）：汤底解释了谜面里所有奇怪的地方（2 分）；反转有意思、不牵强、不耍赖（2 分）；
只靠"是 / 不是"的提问，能一步步问出来（1 分）。
只输出 JSON：{"score":0,"why":"≤20 字"}"""

PUZZLE_MOCK = {
    "title": "空信封", "surface": "燕鸥小姐收到一封从南边寄来的信，拆开一看，信封里什么都没有。她高兴得在冰原上转了三圈。",
    "bottom": "燕鸥小姐的老朋友住在很远的南边，那里刚闹过一场大风暴。两人早就约好：一切平安就寄一个空信封——海鸟邮差按重量收钱，"
              "空信封最便宜，也最快。信封是空的，说明朋友平安无事。",
    "facts": ["空信封是事先约好的暗号", "暗号的意思是一切平安", "她一直在担心远方的朋友", "空信封邮费最便宜"],
    "hints": ["信封里没有东西，本身就是一句话。", "想想她们为什么要事先约好什么都不写。"],
    "kanshan": [{"q": "信是不是被风吹走了？", "a": "不是"}, {"q": "燕鸥小姐是不是不识字？", "a": "不是"},
                {"q": "空着本身是不是有意思？", "a": "是"}],
}

# 导入：你自己写 / 从别处拿来的一碗汤（汤面 + 汤底），北极熊补上要点、提示和看山的问题
SPLIT_SYSTEM = """玩家贴来一段海龟汤（情境推理题）。请把它整理出来：
- title 题目（没有就自己起一个 ≤8 字、不剧透的）；surface 汤面（谜面）；bottom 汤底（答案）。原文照抄，别改写。
- 看不出哪段是汤底（只有题目没有答案），ok 写 false。
只输出 JSON：{"ok":true,"title":"","surface":"","bottom":""}"""

FILL_SYSTEM = """下面是一碗海龟汤（情境推理题）的汤面和汤底。请补上：
- facts：玩家要问出来的 3–4 个关键事实，每条 ≤20 字，第 1 条是最核心的那个；
- hints：2 条提示，从模糊到具体，不能直接说出答案；
- kanshan：3 个小北极狐会问的"是 / 不是"问题，天真、有点跑偏，各带主持人的回答 a（只能是：是 / 不是 / 无关 / 是也不是）。
只输出 JSON：{"facts":["",""],"hints":["",""],"kanshan":[{"q":"","a":""}]}"""

KINDS = ("science", "puzzle", "import")


def kind_of(seed: str) -> str:
    return "puzzle" if seed.startswith("p:") else "import" if seed.startswith("i:") else "science"


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def _age_rule(age: str) -> str:
    if age in ("toddler", "kid"):
        return "玩家是小朋友：谜面和汤底都用小学低年级能懂的字和短句，不要吓人的情节。"
    if age == "elder":
        return "玩家是长辈：字句平实，别用网络用语。" + "：题材放开——可以有死亡、悬疑、阴暗的人性、让人后背发凉的反转（经典海龟汤里的「红汤」那种也行）；只是不写血腥细节、色情和自残方法。"
    # 用户 2026-11-26："都大人了还怕什么，放宽"
    return "玩家是大人：题材放开——可以有死亡、悬疑、阴暗的人性、让人后背发凉的反转（经典海龟汤里的「红汤」那种也行）；只是不写血腥细节、色情和自残方法。"


def _row(kid: int, status: str, kind: str | None = None) -> dict | None:
    with db.conn() as c:
        rows = c.execute("select * from soup_game where kanshan_id=? and status=? order by id desc limit 12", (kid, status)).fetchall()
    r = next((x for x in rows if kind is None or kind_of(x["seed"]) == kind), None)
    if not r:
        return None
    d = dict(r)
    d["data"] = json.loads(d["data"])
    return d


def _save(gid: int, status: str, data: dict) -> None:
    with db.conn() as c:
        c.execute("update soup_game set status=?, data=? where id=?", (status, json.dumps(data, ensure_ascii=False), gid))


def _used_seeds(kid: int) -> list[str]:
    with db.conn() as c:
        return [r[0] for r in c.execute("select seed from soup_game where kanshan_id=? order by id desc limit 16", (kid,))]


def _pick_seed(kid: int) -> dict:
    used = set(_used_seeds(kid))
    pool = [s for s in SEEDS if s["id"] not in used] or SEEDS
    items = [dict(s, tags=s["tags"]) for s in pool]
    try:
        return interest.rank(kid, items, 1)[0]
    except Exception:  # noqa: BLE001 — 画像出问题就随机
        return random.choice(items)


def _bigrams(t: str) -> set[str]:
    t = re.sub(r"[\W_a-zA-Z0-9]+", "", t).replace("为什么", "").replace("什么", "")
    return {t[i:i + 2] for i in range(len(t) - 1)}


def _related(q: str, text: str) -> bool:
    return len(_bigrams(q) & _bigrams(text)) >= 2


def _valid(d: dict) -> bool:
    try:
        ok = (isinstance(d["surface"], str) and 10 <= len(d["surface"]) <= 110
              and isinstance(d["bottom"], str) and 20 <= len(d["bottom"]) <= 260
              and isinstance(d["facts"], list) and 2 <= len(d["facts"]) <= 5 and all(isinstance(f, str) and f for f in d["facts"])
              and isinstance(d.get("hints"), list) and isinstance(d.get("kanshan"), list))
    except (KeyError, TypeError):
        return False
    if not ok:
        return False
    # 谜面不能直接把核心原因说出来
    core = re.sub(r"[\W_]+", "", d["facts"][0])
    return core[:6] not in re.sub(r"[\W_]+", "", d["surface"])


def _tidy(d: dict) -> dict:
    d["kanshan"] = [k for k in d.get("kanshan", []) if isinstance(k, dict) and k.get("q") and k.get("a") in ANSWERS][:3]
    d["hints"] = [h for h in d.get("hints", []) if isinstance(h, str) and h][:2]
    d["title"] = str(d.get("title") or "一碗汤")[:10]
    return d


async def _fair(d: dict) -> int:
    """挑毛病打分（0–5）：≥4 才算好汤"""
    try:
        r = await chat_json([{"role": "system", "content": FAIR_SYSTEM},
                             {"role": "user", "content": f"谜面：{d['surface']}\n汤底：{d['bottom']}"}], temperature=0.0, max_tokens=80)
        return int(r.get("score", 0))
    except (LLMError, ValueError, TypeError, AttributeError):
        return 0


async def _best_idea(twist: str, age: str) -> dict | None:
    """先想 6 个点子，再挑最好的一个（一次写成的汤反转常常很平；参考"先发散再挑"的做法）"""
    others = random.sample([t for t in _twists(age) if t != twist], 2)
    try:
        r = await chat_json([{"role": "system", "content": IDEA_SYSTEM.format(twists="、".join([twist, *others]), age=_age_rule(age))},
                             {"role": "user", "content": "想点子。"}], temperature=1.0, max_tokens=900)
        ideas = [i for i in r.get("ideas", []) if isinstance(i, dict) and i.get("truth") and i.get("surface")][:6]
    except (LLMError, ValueError, AttributeError):
        return None
    if len(ideas) < 2:
        return ideas[0] if ideas else None
    try:
        p = await chat_json([{"role": "system", "content": PICK_SYSTEM},
                             {"role": "user", "content": "\n".join(f"{i}. 谜面：{x['surface']}｜真相：{x['truth']}" for i, x in enumerate(ideas))}],
                            temperature=0.0, max_tokens=60)
        k = int(p.get("best", 0))
    except (LLMError, ValueError, TypeError, AttributeError):
        k = 0
    return ideas[k] if 0 <= k < len(ideas) else ideas[0]


async def _brew_puzzle(kid: int) -> dict:
    """推理汤：挑一个反转类型 → 模型出题 → 结构检查 + 公平性打分 → 不合格重熬；还不行用 PUZZLE_MOCK"""
    age = _age(kid)
    used = {x[2:] for x in _used_seeds(kid) if x.startswith("p:")}
    pool = _twists(age)
    twist = random.choice([t for t in pool if t not in used] or pool)
    data: dict | None = None
    best: tuple[int, dict, str] | None = None  # 三次都没到 4 分：用最好的那碗（≥3 分），别每次都端同一碗 MOCK
    if not settings.use_mock:
        for attempt in range(3):
            if attempt:
                twist = random.choice([t for t in pool if t != twist])
            try:
                idea = await _best_idea(twist, age)
                d = await chat_json([
                    {"role": "system", "content": PUZZLE_SYSTEM.format(twist=twist, age=_age_rule(age))},
                    {"role": "user", "content": f"就照这个点子熬：{json.dumps(idea, ensure_ascii=False)}" if idea else "熬一碗。"},
                ], temperature=0.8, max_tokens=1000)
            except (LLMError, ValueError):
                continue
            if not _valid(d):
                continue
            score = await _fair(d)
            if score >= 4:
                data = _tidy(d)
                break
            if score >= 3 and (best is None or score > best[0]):
                best = (score, d, twist)
        if data is None and best:
            data, twist = _tidy(best[1]), best[2]
    if data is None:
        return _fallback("puzzle")
    data.update(source=None, asked=[], found=[], hints_used=0, kanshan_i=0, guesses=[], phenomenon=None, twist=twist)
    return {"seed": f"p:{twist}", "data": data}


async def _brew(kid: int, kind: str = "science") -> dict:
    """熬一碗：挑现象 → 知乎找有署名的回答当种子 → 模型出题 → 检查；不合格再熬一次，还不行用 MOCK"""
    if kind == "puzzle":
        return await _brew_puzzle(kid)
    age = _age(kid)
    seed = _pick_seed(kid)
    source = None
    if zhihu.available() and age not in ("toddler", "kid"):
        try:
            for it in await zhihu.search(seed["q"], 10):
                if (it.get("ContentType") or "").lower() not in ("answer", "article"):
                    continue
                who = zhihu._author(it)
                text = zhihu.plain(it.get("ContentText"))
                # 搜索偶尔会给不相干的结果：标题 + 正文和现象至少有两组相同的两字词，才拿来当出处
                if who and len(text) > 40 and _related(seed["q"], zhihu.plain(it.get("Title")) + text[:300]):
                    source = {"author": who, "url": it.get("Url"), "title": re.sub(r"\s*-\s*知乎$", "", zhihu.plain(it.get("Title"))),
                              "excerpt": zhihu.excerpt(text, 200), "kind": (it.get("ContentType") or "").lower()}
                    break
        except zhihu.ZhihuError:
            source = None
    data: dict | None = None
    if not settings.use_mock:
        ref = f"\n参考（知乎回答节选）：{zhihu.excerpt(source['excerpt'], 400)}" if source else ""
        for _ in range(2):
            try:
                d = await chat_json([
                    {"role": "system", "content": GEN_SYSTEM.replace("{age}", _age_rule(age))},
                    {"role": "user", "content": f"科学现象：{seed['q']}{ref}"},
                ], temperature=0.9, max_tokens=900)
            except (LLMError, ValueError):
                continue
            if _valid(d):
                data = _tidy(d)
                break
    if data is None:
        return _fallback("science")
    data.update(source=source, asked=[], found=[], hints_used=0, kanshan_i=0, guesses=[], phenomenon=seed["q"])
    return {"seed": seed["id"], "data": data}


def _fallback(kind: str) -> dict:
    """写好的、核对过的一碗。模型没有 / 不合格 / 太慢时端这碗，界面上如实标"提前熬好的"（计划书：缓存兜底要如实标）"""
    if kind == "puzzle":
        data = json.loads(json.dumps(PUZZLE_MOCK, ensure_ascii=False))
        data.update(source=None, asked=[], found=[], hints_used=0, kanshan_i=0, guesses=[], phenomenon=None,
                    twist="事先约好的暗号", prewritten=True)
        return {"seed": "p:事先约好的暗号", "data": data}
    data = json.loads(json.dumps(MOCK, ensure_ascii=False))
    data.update(source=None, asked=[], found=[], hints_used=0, kanshan_i=0, guesses=[], phenomenon=SEEDS[0]["q"], prewritten=True)
    return {"seed": "fog_glasses", "data": data}


async def _brew_into_ready(kid: int, kind: str = "science") -> None:
    if _row(kid, "ready", kind):
        return
    got = await _brew(kid, kind)
    with db.conn() as c:
        c.execute("insert into soup_game(kanshan_id, status, seed, data, created_at) values(?,?,?,?,?)",
                  (kid, "ready", got["seed"], json.dumps(got["data"], ensure_ascii=False), db.now()))


_BREWING: dict[tuple[int, str], asyncio.Task] = {}
WAIT = 55.0  # 现熬最多等这么久（实测 11-27：DeepSeek 熬一碗海龟汤约 42 秒）；不超过 60 秒，免得线上网关先掐断。超时端写好的一碗


def brew_later(kid: int, kind: str = "science") -> None:
    """在后台熬下一碗（不等）"""
    if kind not in ("science", "puzzle"):
        return
    t = _BREWING.get((kid, kind))
    if t and not t.done():
        return
    try:
        _BREWING[(kid, kind)] = asyncio.get_running_loop().create_task(_brew_into_ready(kid, kind))
    except RuntimeError:
        pass


def public(g: dict | None) -> dict | None:
    if not g:
        return None
    d = g["data"]
    over = g["status"] in ("solved", "revealed")
    out = {
        "id": g["id"], "status": g["status"], "kind": kind_of(g["seed"]), "title": d["title"], "surface": d["surface"],
        "asked": d["asked"], "found": len(d["found"]), "total": len(d["facts"]),
        "found_facts": [d["facts"][i] for i in sorted(d["found"])],
        "hints": d["hints"][: d["hints_used"]], "hints_left": len(d["hints"]) - d["hints_used"],
        "kanshan": d["kanshan"][: d["kanshan_i"]], "kanshan_left": len(d["kanshan"]) - d["kanshan_i"],
        "guesses": d["guesses"], "prewritten": bool(d.get("prewritten")),
    }
    if over:
        out |= {"bottom": d["bottom"], "facts": d["facts"], "source": d.get("source"), "review": _review(d)}
    return out


def _review(d: dict) -> dict:
    """北极熊复盘：你哪一句问得最值；问了几句无关的"""
    asked = d["asked"]
    best = max(asked, key=lambda x: (len(x.get("hits", [])), x["a"] == "是"), default=None)
    return {
        "n": len(asked),
        "wasted": sum(1 for x in asked if x["a"] == "无关"),
        "best": best["q"] if best and best.get("hits") else None,
        "best_hits": len(best.get("hits", [])) if best else 0,
    }


def overview(kid: int) -> dict:
    g = _row(kid, "active")
    return {"game": public(g), "ready": bool(_row(kid, "ready", "science")), "ready_puzzle": bool(_row(kid, "ready", "puzzle")),
            "zhihu": zhihu.available() and _age(kid) not in ("toddler", "kid")}


async def start(kid: int, kind: str = "science") -> dict:
    """端上一碗：有熬好的就用熬好的，没有就现熬；同时在后台熬下一碗"""
    if kind not in ("science", "puzzle"):
        raise ValueError("没有这道汤。")
    g = _row(kid, "active")
    if g:
        return public(g)
    ready = _row(kid, "ready", kind)
    if not ready:
        # 后台熬（已经在熬就等那一份，别并行再熬一份），最多等 WAIT 秒
        brew_later(kid, kind)
        t = _BREWING.get((kid, kind))
        if t:
            try:
                await asyncio.wait_for(asyncio.shield(t), WAIT)
            except Exception:  # noqa: BLE001 — 超时 / 出错：下面端写好的那碗；后台那碗熬好了留给下一次
                pass
        else:
            await _brew_into_ready(kid, kind)
        ready = _row(kid, "ready", kind)
    if not ready:
        got = _fallback(kind)
        with db.conn() as c:
            gid = c.execute("insert into soup_game(kanshan_id, status, seed, data, created_at) values(?,?,?,?,?)",
                            (kid, "active", got["seed"], json.dumps(got["data"], ensure_ascii=False), db.now())).lastrowid
        return public({"id": gid, "status": "active", "seed": got["seed"], "data": got["data"]})
    _save(ready["id"], "active", ready["data"])
    ready["status"] = "active"
    brew_later(kid, kind)
    return public(ready)


def _parse_soup(text: str) -> dict | None:
    """不用模型能认出来的格式：我们自己的 JSON（"复制这碗汤"导出的）或者 汤面：……汤底：…… 这种写法"""
    t = text.strip()
    if t.startswith("{"):
        try:
            j = json.loads(t)
        except ValueError:
            j = None
        if isinstance(j, dict):
            surface = j.get("surface") or j.get("汤面") or j.get("谜面")
            bottom = j.get("bottom") or j.get("汤底")
            if isinstance(surface, str) and isinstance(bottom, str):
                out = {"title": str(j.get("title") or j.get("标题") or ""), "surface": surface, "bottom": bottom}
                if isinstance(j.get("facts"), list) and all(isinstance(f, str) for f in j["facts"]):
                    out |= {"facts": j["facts"], "hints": j.get("hints") or [], "kanshan": j.get("kanshan") or []}
                return out
    m = re.search(r"(?:汤面|谜面|题目)\s*[:：]\s*(.+?)\s*(?:汤底|答案|谜底)\s*[:：]\s*(.+)", t, re.S)
    if m:
        title = re.search(r"(?:标题|名字)\s*[:：]\s*(.+)", t[: m.start()])
        return {"title": title.group(1).strip() if title else "", "surface": m.group(1).strip(), "bottom": m.group(2).strip()}
    return None


async def import_soup(kid: int, text: str) -> dict:
    """导入一碗汤（贴文字或者传 .txt / .json）：认出汤面汤底 → 北极熊补要点、提示、看山的问题 → 直接端上桌"""
    t = text.strip()[:3000]
    if len(t) < 10:
        raise ValueError("贴一碗完整的汤来：要有汤面，也要有汤底。")
    if _CRISIS.search(t):
        return {"care": crisis_line(_age(kid))}
    d = _parse_soup(t)
    if d is None and not settings.use_mock:
        try:
            r = await chat_json([{"role": "system", "content": SPLIT_SYSTEM}, {"role": "user", "content": t}], temperature=0.0, max_tokens=900)
            if r.get("ok") and isinstance(r.get("surface"), str) and isinstance(r.get("bottom"), str):
                d = {"title": str(r.get("title") or ""), "surface": r["surface"], "bottom": r["bottom"]}
        except (LLMError, ValueError, AttributeError):
            d = None
    if d is None:
        raise ValueError("没认出哪段是汤面、哪段是汤底。写成「汤面：……汤底：……」再试试。")
    d["surface"], d["bottom"] = d["surface"].strip()[:300], d["bottom"].strip()[:800]
    if len(d["surface"]) < 6 or len(d["bottom"]) < 6:
        raise ValueError("汤面和汤底都要写上几句。")
    if not d.get("facts"):
        fill = None
        if not settings.use_mock:
            try:
                fill = await chat_json([{"role": "system", "content": FILL_SYSTEM},
                                        {"role": "user", "content": f"汤面：{d['surface']}\n汤底：{d['bottom']}"}], temperature=0.3, max_tokens=700)
            except (LLMError, ValueError):
                fill = None
        facts = [f for f in (fill or {}).get("facts", []) if isinstance(f, str) and f][:4] if isinstance(fill, dict) else []
        if len(facts) < 2:  # 模型没补上：把汤底按句子切成要点
            facts = [x.strip() for x in re.split(r"[。！？!?；;]", d["bottom"]) if len(x.strip()) >= 4][:4]
            if len(facts) < 2:
                facts = [x.strip() for x in re.split(r"[，,。！？!?；;]", d["bottom"]) if len(x.strip()) >= 4][:4] or [d["bottom"][:20]]
            fill = {"hints": ["从汤面里最奇怪的那一处问起。", "想想故事里的人为什么要这样做。"], "kanshan": []}
        d |= {"facts": [f[:30] for f in facts], "hints": fill.get("hints", []), "kanshan": fill.get("kanshan", [])}
    d = _tidy(d)
    if not d["title"] or d["title"] == "一碗汤":
        d["title"] = "带来的汤"
    d.update(source=None, asked=[], found=[], hints_used=0, kanshan_i=0, guesses=[], phenomenon=None, imported=True)
    with db.conn() as c:
        c.execute("update soup_game set status='shelved' where kanshan_id=? and status='active'", (kid,))
        cur = c.execute("insert into soup_game(kanshan_id, status, seed, data, created_at) values(?,?,?,?,?)",
                        (kid, "active", "i:import", json.dumps(d, ensure_ascii=False), db.now()))
        gid = cur.lastrowid
    return {"game": public({"id": gid, "status": "active", "seed": "i:import", "data": d})}


def export(kid: int, gid: int) -> dict:
    """喝过的一碗，整理成能分享给朋友导入的 JSON（只导出喝完 / 揭晓了的）"""
    with db.conn() as c:
        r = c.execute("select * from soup_game where id=? and kanshan_id=? and status in ('solved','revealed')", (gid, kid)).fetchone()
    if not r:
        raise ValueError("这碗汤还没喝完。")
    d = json.loads(r["data"])
    return {"format": "kanshan-soup/1", "title": d["title"], "surface": d["surface"], "bottom": d["bottom"],
            "facts": d["facts"], "hints": d["hints"], "kanshan": d["kanshan"]}


def _active(kid: int) -> dict:
    g = _row(kid, "active")
    if not g:
        raise ValueError("锅里还没有汤。")
    return g


def _facts(d: dict) -> str:
    return "\n".join(f"{i}. {f}" for i, f in enumerate(d["facts"]))


def _mock_judge(d: dict, q: str) -> dict:
    """没有模型时：按要点里的字有没有出现粗判（只给测试用）"""
    hits = [i for i, f in enumerate(d["facts"]) if len(set(f) & set(q)) >= max(3, len(f) // 3)]
    return {"a": "是" if hits else "无关", "hits": hits}


async def ask(kid: int, question: str) -> dict:
    q = question.strip()[:80]
    if not q:
        raise ValueError("问一个问题吧。")
    if _CRISIS.search(q):
        return {"care": crisis_line(_age(kid))}
    g = _active(kid)
    d = g["data"]
    res = None
    if not settings.use_mock:
        try:
            res = await chat_json([
                {"role": "system", "content": JUDGE_SYSTEM.format(surface=d["surface"], bottom=d["bottom"], facts=_facts(d))},
                {"role": "user", "content": q},
            ], temperature=0.1, max_tokens=80)
        except (LLMError, ValueError):
            res = None
    if not isinstance(res, dict) or res.get("a") not in ANSWERS:
        res = _mock_judge(d, q) if settings.use_mock else {"a": "无关", "hits": []}
    hits = sorted({int(i) for i in res.get("hits", []) if str(i).isdigit() and int(i) < len(d["facts"])}) if res["a"] in ("是", "是也不是") else []
    new = [i for i in hits if i not in d["found"]]
    d["found"] = sorted(set(d["found"]) | set(hits))
    d["asked"].append({"q": q, "a": res["a"], "hits": new})
    _save(g["id"], "active", d)
    return {"a": res["a"], "new": [d["facts"][i] for i in new], "game": public(g | {"data": d})}


def kanshan_turn(kid: int) -> dict:
    """看山也问一个（生成时写好的，答案也是生成时定好的）"""
    g = _active(kid)
    d = g["data"]
    if d["kanshan_i"] >= len(d["kanshan"]):
        raise ValueError("看山想不出要问什么了。")
    d["kanshan_i"] += 1
    _save(g["id"], "active", d)
    return public(g | {"data": d})


def hint(kid: int) -> dict:
    g = _active(kid)
    d = g["data"]
    if d["hints_used"] >= len(d["hints"]):
        raise ValueError("北极熊不肯再多说了。")
    d["hints_used"] += 1
    _save(g["id"], "active", d)
    return public(g | {"data": d})


async def guess(kid: int, text: str) -> dict:
    """说出你的完整猜测：讲中核心原因 + 一半以上的要点 = 喝完这碗汤"""
    t = text.strip()[:240]
    if not t:
        raise ValueError("说说你的猜测。")
    g = _active(kid)
    d = g["data"]
    covered: list[int] = []
    line = ""
    if settings.use_mock:
        covered = _mock_judge(d, t)["hits"]
    else:
        try:
            r = await chat_json([
                {"role": "system", "content": GUESS_SYSTEM.format(bottom=d["bottom"], facts=_facts(d))},
                {"role": "user", "content": t},
            ], temperature=0.1, max_tokens=120)
            covered = sorted({int(i) for i in r.get("covered", []) if str(i).isdigit() and int(i) < len(d["facts"])})
            line = str(r.get("line") or "")[:30]
        except (LLMError, ValueError, AttributeError, TypeError):
            covered = []
    d["found"] = sorted(set(d["found"]) | set(covered))
    solved = 0 in d["found"] and len(d["found"]) * 2 >= len(d["facts"])
    d["guesses"].append({"text": t, "covered": covered, "solved": solved, "line": line})
    status = "solved" if solved else "active"
    _save(g["id"], status, d)
    if solved:
        interest.signal(kid, _seed_tags(g["seed"]), 0.3, "soup")
        brew_later(kid, kind_of(g["seed"]))
    return {"solved": solved, "line": line, "game": public(g | {"data": d, "status": status})}


async def swap(kid: int) -> dict:
    """这碗不想喝：倒掉（不进喝过的汤），换一碗同一种的。倒掉的那道题短时间内不会再端上来"""
    g = _active(kid)
    kind = kind_of(g["seed"])
    _save(g["id"], "skipped", g["data"])
    return await start(kid, kind if kind in ("science", "puzzle") else "science")


def reveal(kid: int) -> dict:
    """不猜了，直接看汤底"""
    g = _active(kid)
    _save(g["id"], "revealed", g["data"])
    brew_later(kid, kind_of(g["seed"]))
    return public(g | {"status": "revealed"})


def _seed_tags(seed_id: str) -> list[str]:
    return next((s["tags"] for s in SEEDS if s["id"] == seed_id), [])


def history(kid: int, limit: int = 40) -> list[dict]:
    with db.conn() as c:
        rows = c.execute("select * from soup_game where kanshan_id=? and status in ('solved','revealed') order by id desc limit ?",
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
