"""知乎问题街（用户 2026-11-28）：一条往前无限延长的雪路，看山一直往前走。

路上随机碰到小动物（谁、隔多远都随机，不按规律），打个招呼；它们手里举着知乎上的帖子。
看山对感兴趣的会停下来想一想、说一句自己的想法；不感兴趣的打个招呼就走过去。
- 帖子：知乎热榜（带署名高赞回答）+ 按你的兴趣画像搜的回答 / 文章（只放有署名的），照登、链回原文。
- 知乎没连上、或者幼幼 / 小朋友模式：不出帖子（比赛规则不许假装有知乎内容），小动物只打招呼、聊两句。
- 看山的想法：模型一次给一批帖子写（每条一句，第一人称、只说感受和疑问，不说成事实）；按帖子缓存。
  模型不通就用写好的几句。
"""
from __future__ import annotations

import json
import random

from . import db, fishing, interest, zhihu
from .llm import LLMError, chat_json

SCHEMA = """
create table if not exists street_post(
  kanshan_id integer not null, post_id text not null,
  payload text not null,           -- 帖子（标题、摘要、署名、链接）
  thought text,                    -- 看山的想法
  interested integer not null default 0,
  seen_at text not null,
  kept integer not null default 0,
  primary key(kanshan_id, post_id));
"""

# 路上的小动物：id、名字、打招呼（随机挑一句）
ANIMALS = [
    {"id": "hare", "name": "北极兔", "hi": ["早呀！跑太快差点没看见你。", "嘿，看山！", "今天的雪好软。"]},
    {"id": "owl", "name": "雪鸮", "hi": ["呼——出来散步？", "我在这儿蹲了一上午了。", "嗯，看山。"]},
    {"id": "lemming", "name": "旅鼠", "hi": ["嗨嗨嗨！", "等等我！", "你好呀，大个子。"]},
    {"id": "reindeer", "name": "驯鹿", "hi": ["我们一家要往南走了。", "你也在赶路？", "你好。"]},
    {"id": "walrus", "name": "海象", "hi": ["哟——", "冰上滑过来的，累死了。", "看山！好久不见。"]},
    {"id": "seal", "name": "海豹", "hi": ["我刚从冰洞里钻出来。", "嘿！", "要不要一起晒太阳？"]},
    {"id": "puffin", "name": "海鹦", "hi": ["今天进了点新货。", "看山，早。", "你走得好慢哦。"]},
    {"id": "bear", "name": "北极熊", "hi": ["小看山，去哪儿？", "慢点走，别滑倒。", "唔。你好。"]},
    {"id": "tern", "name": "燕鸥小姐", "hi": ["Hello, little fox!", "我刚从很远的地方飞回来。", "看山！你又长高了。"]},
    {"id": "muskox", "name": "麝牛", "hi": ["……哞。", "风大，往我后面站站。", "慢慢走，不急。"]},
    {"id": "wolf", "name": "北极狼", "hi": ["别怕，我吃过了。", "嗷——呃，你好。", "你一个人出来的？"]},
    {"id": "ptarmigan", "name": "雪雀", "hi": ["咕咕！你差点踩到我。", "我换了冬天的白毛，认不出来吧？", "早上好！"]},
    {"id": "ermine", "name": "白鼬", "hi": ["嘘——我在雪里埋伏呢。", "你好呀，看山！", "看见我的尾巴尖了吗？"]},
    {"id": "archie", "name": "Archie", "hi": ["Morning, 看山！", "我又迷路了，这是哪儿？", "嘿！一起走一段？"]},
    {"id": "kon", "name": "Kon", "hi": ["こんにちは！看山～", "我在找好看的冰柱。", "看山看山，等等我！"]},
]

# 看山回招呼（他内向，话少）
KS_HI = ["你好。", "嗯，你好。", "早。", "……你好。", "嗨。"]
# 小动物没带帖子的时候，聊两句
SMALL = {
    "hare": ["我在比赛谁跑得快，就我一个人。", "前面有块冰特别滑。"],
    "owl": ["晚上我看见极光了。", "别出声，雪底下有动静。"],
    "lemming": ["我在搬家，第三次了。", "雪底下有好多路。"],
    "reindeer": ["我的角今年长了一点。", "风是从北边来的。"],
    "walrus": ["我的牙又长了。", "海冰今年化得早。"],
    "seal": ["鱼都游到深处去了。", "你会游泳吗？"],
    "puffin": ["我的嘴是彩色的，冬天会褪色。", "海边风好大。"],
    "bear": ["我饿了。", "冰面要结实了才能走。"],
    "tern": ["南边现在是夏天哦。", "我飞了好远好远。"],
    "muskox": ["我们冬天都挤在一起取暖。", "我的毛底下还有一层毛。"],
    "wolf": ["我们一家住在那边山后面。", "晚上听见我叫别害怕。"],
    "ptarmigan": ["我的脚上也长毛，像穿了雪鞋。", "今天的风是甜的。"],
    "ermine": ["夏天我是棕色的。", "我能钻进很小很小的雪洞。"],
    "archie": ["苏格兰现在在下雨。", "我给奶奶寄了一张明信片。"],
    "kon": ["北海道的雪是一粒一粒的，像糖。", "我学会了一个中文词：好冷！"],
}
# 结伴出现的（随机两只走在一起）：后面那只补一句
PAIR_HI = ["我们一起的。", "嗯嗯，一起的！", "我跟着它来的。", "你好！"]
# 模型不通时看山的想法（感兴趣 / 不太懂）
FALLBACK = ["这个我想知道。", "……回去问问。", "原来还有人想这个。", "我也想过差不多的。", "这个看不太懂，先记下来。"]

THINK_SYSTEM = """你是刘看山，一只住在北极冰屋里的小北极狐。性格：内向、诚实、想法多但很少说出口、温和、不讨好。
你在雪路上散步，路上的小动物举着知乎上的帖子给你看。下面每行是一条帖子（编号、标题、一点摘要）。
对每条帖子：
- interested：你会不会停下来多看两眼（好奇的、跟北极 / 动物 / 自然 / 吃的 / 你学过的东西有关的、好玩的问题更容易；吵架、八卦、社会新闻一般不感兴趣）。大约一半感兴趣就好。
- thought：你心里冒出来的一句话，第一人称，口语，12 到 26 个字。只说感受、联想或者你自己的疑问，不要下结论、不要讲知识、不要说"作为"。可以有一点冷幽默。{age}
只输出 JSON：{{"items": [{{"i": 编号, "interested": true/false, "thought": "……"}}]}}"""
AGE = {"toddler": "用很简单的字。", "kid": "用小朋友能懂的话。", "teen": "", "adult": "", "elder": ""}

_KIDS = ("toddler", "kid")


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def zhihu_for(kid: int) -> bool:
    return zhihu.available() and _age(kid) not in _KIDS


def _seen(kid: int) -> set[str]:
    with db.conn() as c:
        return {r[0] for r in c.execute("select post_id from street_post where kanshan_id=?", (kid,))}


async def _pool(kid: int, rng: random.Random) -> list[dict]:
    """能放到路上的帖子：热榜 + 按兴趣搜的（都只要有署名 / 是题目本身的）"""
    items = await fishing._zhihu_items(kid)
    prof = [t["name"] for t in interest.profile(kid)["tags"][:4]]
    # 兴趣里随便挑两个去搜（每天结果有缓存），再加一个随便的话题破茧
    topics = rng.sample(prof, min(2, len(prof))) if prof else []
    topics.append(rng.choice([v for v in interest.TAGS.values()]))
    for t in topics:
        for it in await fishing._search_items(kid, t):
            if it["id"] not in {x["id"] for x in items}:
                items.append(it)
    return items


async def _thoughts(kid: int, posts: list[dict]) -> None:
    """给一批帖子写看山的想法（写进每个 post 的 thought / interested）"""
    if not posts:
        return
    from .config import settings
    rng = random.Random()
    if not settings.use_mock:
        try:
            got = await chat_json([
                {"role": "system", "content": THINK_SYSTEM.format(age=AGE.get(_age(kid), ""))},
                {"role": "user", "content": "\n".join(f"{i}. {p['q']}｜{zhihu.excerpt(p.get('a') or '', 60)}" for i, p in enumerate(posts))},
            ], temperature=0.9, max_tokens=900)
            for it in got.get("items", []):
                i = int(it.get("i", -1))
                t = str(it.get("thought") or "").strip().strip("“”\"")
                if 0 <= i < len(posts) and 4 <= len(t) <= 34 and "AI" not in t and "作为" not in t:
                    posts[i]["thought"] = t
                    posts[i]["interested"] = bool(it.get("interested"))
        except (LLMError, ValueError, TypeError):
            pass
    for p in posts:
        if "thought" not in p:
            p["interested"] = item_like(kid, p) > 0.1 or rng.random() < 0.4
            p["thought"] = rng.choice(FALLBACK)


def item_like(kid: int, p: dict) -> float:
    return interest.item_score(interest.scores(kid), p.get("tags", []))


def _public(p: dict) -> dict:
    keep = ("id", "kind", "q", "a", "url", "author", "tags", "thought", "interested")
    return {k: p[k] for k in keep if k in p}


async def walk(kid: int, n: int = 5, rng: random.Random | None = None) -> dict:
    """往前走一段：n 次相遇。谁来、隔多远、带不带帖子都随机"""
    rng = rng or random.Random()
    n = max(1, min(8, n))
    on = zhihu_for(kid)
    posts: list[dict] = []
    if on:
        pool = await _pool(kid, rng)
        seen = _seen(kid)
        fresh = [p for p in pool if p["id"] not in seen] or pool
        want = sum(1 for _ in range(n) if rng.random() < 0.82)
        posts = interest.rank(kid, fresh, min(want, len(fresh)), rng=rng) if fresh else []
        await _thoughts(kid, posts)
        with db.conn() as c:
            for p in posts:
                c.execute("insert or ignore into street_post(kanshan_id, post_id, payload, thought, interested, seen_at) values(?,?,?,?,?,?)",
                          (kid, p["id"], json.dumps(_public(p), ensure_ascii=False), p["thought"], int(p["interested"]), db.now()))
    # 帖子随机塞进这几次相遇里
    slots = list(range(n))
    rng.shuffle(slots)
    by_slot = {s: posts[i] for i, s in enumerate(slots[: len(posts)])}
    out = []
    last = None
    for k in range(n):
        a = rng.choice([x for x in ANIMALS if x["id"] != last])
        last = a["id"]
        p = by_slot.get(k)
        e = {
            "animal": a["id"], "name": a["name"],
            "gap": rng.randint(380, 1100),           # 离上一个多远（路上的单位）；空路段前端会小跑过去
            "hi": rng.choice(a["hi"]), "ks_hi": rng.choice(KS_HI),
            "post": _public(p) if p else None,
        }
        if not p:
            e["small"] = rng.choice(SMALL[a["id"]]) if rng.random() < 0.6 else None
        if rng.random() < 0.22:
            b = rng.choice([x for x in ANIMALS if x["id"] != a["id"]])
            e["pair"] = {"animal": b["id"], "name": b["name"], "hi": rng.choice(PAIR_HI + b["hi"])}
        out.append(e)
    # 串门：今天还没聊过的话，第二次相遇换成一只别人家的看山（kin.py）
    from . import kin
    try:
        k = kin.encounter(kid, rng)
    except Exception:  # 串门出错不能拖垮整条街
        k = None
    if k and out:
        at = min(1, len(out) - 1)
        out[at] = k | {"gap": out[at]["gap"], "post": None}
    return {"zhihu": on, "kids_off": zhihu.available() and not on, "encounters": out}


def pocket(kid: int) -> list[dict]:
    with db.conn() as c:
        return [json.loads(r[0]) for r in c.execute(
            "select payload from street_post where kanshan_id=? and kept=1 order by seen_at desc", (kid,))]


def keep(kid: int, post_id: str, on: bool = True) -> list[dict]:
    with db.conn() as c:
        r = c.execute("select payload from street_post where kanshan_id=? and post_id=?", (kid, post_id)).fetchone()
        if not r:
            raise KeyError(post_id)
        c.execute("update street_post set kept=? where kanshan_id=? and post_id=?", (int(on), kid, post_id))
    interest.signal(kid, json.loads(r[0]).get("tags", []), 0.5 if on else -0.2, "street_keep")
    if on:
        from . import diary
        diary.log(kid, "street", post_id)
    return pocket(kid)


def touch(kid: int, post_id: str) -> None:
    with db.conn() as c:
        r = c.execute("select payload from street_post where kanshan_id=? and post_id=?", (kid, post_id)).fetchone()
    if r:
        interest.signal(kid, json.loads(r[0]).get("tags", []), 0.15, "street_open")
