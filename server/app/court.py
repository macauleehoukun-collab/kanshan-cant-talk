"""冰湖法庭（计划书 8.3）：每周一庭，三方辩论，你当法官。

- 一个"开庭周"从周六算起（看山的时钟，演示模式会拨快）：每周一桩案子，周六周日冰屋门边的小旗亮起来；
  平时也能进，判过了就写"下次开庭：周六"。
- 三方：Archie（从苏格兰来，英语圈的看法）、Kon（从北海道来，日语圈的看法）、看山（他自己的想法）。每方 2 条论据。
- **论据必须带来源**：
  - 接了知乎（大人 / 少年 / 长辈）：辩题从热榜里挑一条能分两边说的，论据只能从这个问题下**有署名**的回答里来，@ 作者、链原文；
    三方是"持这种看法的人"，不是假装 Archie 真读过日文网站。
  - 没接知乎 / 小朋友模式：用写好的辩题（小朋友模式叫"小狐狸投票会"），来源如实写"朋友们自己的看法"，不假装检索。
- 你判：支持哪一方（或"各有道理"）+ 一句理由（≥6 字，必填）。看山对判决有一句反应——他输了会不会嘴硬，看他养出来的"主见"。
- 判决记进 `court_case`，日历"这一周"里列一条。
"""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import random
import re

from . import db, diary, zhihu
from .config import settings
from .llm import LLMError, chat_json

SCHEMA = """
create table if not exists court_case(
  kanshan_id integer not null, week text not null,
  data text not null, side text, reason text, reply text,
  created_at text not null, decided_at text,
  primary key(kanshan_id, week));
"""

_KIDS = ("toddler", "kid")
WAIT = 55  # 热榜 → 搜回答 → 模型改写，最多等这么久（不超过 60 秒）
SIDES = ("archie", "kon", "kanshan")
WHO = {
    "archie": {"name": "Archie", "from": "从苏格兰来的赤狐", "img": "/visitors/archie_quiz.webp"},
    "kon": {"name": "Kon", "from": "从北海道来的北狐", "img": "/visitors/kon_quiz.webp"},
    "kanshan": {"name": "看山", "from": "冰屋的主人", "img": "/kanshan/pose/raise.webp"},
}
FRIENDS = "朋友们自己的看法"

# 写好的辩题：每方 stance（≤6 字）+ 2 条论据（≤40 字）。Archie / Kon 带一点各自那边的生活，看山说他自己的。
KIDS_CASES = [
    {"q": "冬天该不该吃冰淇淋？",
     "archie": ("该吃", ["苏格兰的冬天屋里烧着壁炉，坐在火边吃冰淇淋，最香了。", "冬天天黑得早，心情也需要一点甜的。"]),
     "kon": ("不该", ["北海道冬天零下十几度，妈妈说肚子会着凉。", "冬天有热乎乎的红豆汤，为什么要吃冰的呢？"]),
     "kanshan": ("吃一小口", ["我天天踩在冰上，冰没有那么可怕。", "吃一小口，再喝一口热汤，两样都有了。"])},
    {"q": "晚上要不要早点睡？",
     "archie": ("要早睡", ["我奶奶说，睡得早的小狐狸，第二天跑得最快。", "早上的雪还没被踩过，早起才能留下第一串脚印。"]),
     "kon": ("看情况", ["夏天的北海道九点天还亮着，那么早睡不着。", "有星星的晚上，晚睡一会儿看星星也值得。"]),
     "kanshan": ("要早睡", ["北极的冬天一整天都是黑的，我靠睡觉知道一天过完了。", "我睡够了才记得住你教我的东西。"])},
    {"q": "下雪天，出去玩还是待在家里？",
     "archie": ("出去玩", ["雪不会一直在，等它化了就没得玩了。", "在苏格兰，下雪天大家都跑去山坡上滑雪橇。"]),
     "kon": ("待在家里", ["雪下得大的时候，路都看不见，很危险。", "在家里看窗外下雪，喝热牛奶，也很开心。"]),
     "kanshan": ("先看雪多大", ["小雪就出去，大风雪就回冰屋。", "北极熊说过：会躲风雪的狐狸，才能玩一整个冬天。"])},
    {"q": "吵架以后，要不要先去道歉？",
     "archie": ("要先道歉", ["谁先说对不起，谁就先不用难过了。", "我和弟弟吵架，先道歉的那个能先分到饼干。"]),
     "kon": ("等冷静了再说", ["气还没消的时候说对不起，听起来不像真的。", "先各自安静一会儿，想清楚自己哪里不对。"]),
     "kanshan": ("要先道歉", ["我不太会说话，可是我会把我的鱼分一半给他。", "就算不是我错，我也想先和好。"])},
    {"q": "要不要把自己的零食分给朋友？",
     "archie": ("要分", ["分着吃的东西，吃起来更香。", "上次我分了饼干给 Kon，她教了我一个日语词。"]),
     "kon": ("问过再分", ["有的朋友不能吃某些东西，先问一问比较好。", "自己也要留一点，不然会偷偷难过。"]),
     "kanshan": ("要分", ["北极的东西很少，大家都是分着吃才过冬的。", "我分给燕鸥小姐鱼干，她给我带了明信片。"])},
]

GROWN_CASES = [
    {"q": "学外语，先背语法还是先开口说？",
     "archie": ("先开口", ["在英国，大家在意你敢不敢说，不太挑语法。", "说错了别人会顺手纠正你，这本身就是在学。"]),
     "kon": ("先打基础", ["日语的敬语一说错就很尴尬，先弄懂规则更安心。", "基础背熟了，开口的时候反而更敢说。"]),
     "kanshan": ("一起来", ["我的英语是你一个词一个词教的，会几个词就敢说一句了。", "今天背的，今天就说一遍。背和说可以一起来。"])},
    {"q": "周末该不该睡懒觉？",
     "archie": ("该睡", ["平时起太早了，周末补一补，人才不会垮。", "周末的早上不用赶车，赖床本身就是一种休息。"]),
     "kon": ("不该", ["睡到中午，晚上就睡不着，周一更难起。", "早起的周末好像多出半天，可以慢慢吃早饭。"]),
     "kanshan": ("睡到自然醒", ["北极的冬天没有早上，我都是睡醒了才算早上。", "睡够了就起来，不定闹钟，也不逼自己。"])},
    {"q": "收到消息，要不要马上回？",
     "archie": ("马上回", ["一句「收到」花不了几秒，对方就不用一直等。", "回得快，事情就不会忘。"]),
     "kon": ("想好再回", ["急着回反而容易说错话，晚一点回也是认真。", "一直盯着消息，什么事都做不完整。"]),
     "kanshan": ("看是谁", ["你的消息我会马上回。……别人的我要想一想。", "要紧的马上回，不要紧的攒着一起回。"])},
    {"q": "出去旅行，做详细攻略还是随走随看？",
     "archie": ("随走随看", ["我在路上迷过一次路，结果找到一家最好吃的炸鱼店。", "计划太满，就只是在打卡，不是在玩。"]),
     "kon": ("做好攻略", ["北海道冬天的车很少，不查好时间会在雪里等很久。", "提前查好，到了以后才能安心地慢慢看。"]),
     "kanshan": ("查一半", ["燕鸥小姐每年飞那么远，她只记方向，路上随便停。", "要紧的查清楚，剩下的留给路上。"])},
    {"q": "吃饭的时候，该不该看手机？",
     "archie": ("偶尔可以", ["一个人吃饭的时候，看点东西也挺好。", "和朋友一起看个好玩的视频，饭桌上反而有话聊。"]),
     "kon": ("不该", ["一边看一边吃，吃了什么都不记得。", "我们家吃饭前要说「いただきます」，那一顿饭就专心吃。"]),
     "kanshan": ("和人吃就不看", ["和你一起的时候，我想听你说话。", "一个人的时候……我也会看雪。"])},
]

_INSULT = re.compile(r"傻|蠢|脑残|白痴|弱智|垃圾|滚|有病|废物|smart ?ass|stupid|idiot", re.I)


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def _today(kid: int) -> dt.date:
    return diary._now(kid).date()


def _week_of(d: dt.date) -> dt.date:
    """这个开庭周的周六（周六、周日算本周，周一到周五算上一个周六开始的那一周）"""
    return d - dt.timedelta(days=(d.weekday() - 5) % 7)


def _row(kid: int, week: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from court_case where kanshan_id=? and week=?", (kid, week)).fetchone()
    if not r:
        return None
    d = dict(r)
    d["data"] = json.loads(d["data"])
    return d


def _used(kid: int) -> set[str]:
    with db.conn() as c:
        return {json.loads(r[0]).get("q", "") for r in c.execute("select data from court_case where kanshan_id=?", (kid,))}


def _preset(kid: int, week: str, kids: bool) -> dict:
    pool = KIDS_CASES if kids else GROWN_CASES
    used = _used(kid)
    fresh = [p for p in pool if p["q"] not in used] or pool
    p = fresh[random.Random(f"{kid}:{week}").randrange(len(fresh))]
    sides = []
    for s in SIDES:
        stance, args = p[s]
        sides.append({"id": s, **WHO[s], "stance": stance, "args": [{"t": a, "src": None} for a in args]})
    return {"kind": "friends", "title": "小狐狸投票会" if kids else "冰湖法庭", "q": p["q"], "url": None,
            "source": FRIENDS, "sides": sides}


PICK_SYSTEM = """下面是今天知乎热榜上的问题（编号从 0 开始）。挑**一条**适合拿来"辩一辩"的：
能分成两三种站得住的看法（"该不该 / 要不要 / 好不好 / 哪个更好"那种），不涉及具体的人受伤、违法案件、政治、宗教、两性对立。{age}
都不合适就返回 -1。只输出 JSON：{{"pick":0,"q":"把它改写成一句简短的辩题，≤20 字，问号结尾"}}"""

ARGUE_SYSTEM = """冰湖法庭要辩一个题：「{q}」。下面是知乎上这个问题下的回答节选（编号从 0 开始，都是真人写的）。
请把这些回答里的看法分成三方：
- archie：一种看法（比如"支持"）
- kon：另一种看法（比如"反对"）
- kanshan：第三种、折中或者换个角度的看法；没有就选和前两方都不完全一样的
每方：stance（≤6 字，这一方的立场）+ args 两条论据。**每条论据必须来自某一条回答**（src 写那条回答的编号），
用自己的话概括那条回答里的理由，≤40 字，不许编回答里没有的事实，不许人身攻击、不许嘲讽持另一种看法的人。
同一条回答最多用两次。只输出 JSON：
{{"archie":{{"stance":"","args":[{{"t":"","src":0}},{{"t":"","src":1}}]}},"kon":{{...}},"kanshan":{{...}}}}"""


def _valid_args(r: dict, n: int) -> bool:
    try:
        uses: dict[int, int] = {}
        for s in SIDES:
            side = r[s]
            if not (isinstance(side["stance"], str) and 1 <= len(side["stance"]) <= 8):
                return False
            if len(side["args"]) != 2:
                return False
            for a in side["args"]:
                t, i = a["t"], int(a["src"])
                if not (isinstance(t, str) and 6 <= len(t) <= 48 and 0 <= i < n) or _INSULT.search(t):
                    return False
                uses[i] = uses.get(i, 0) + 1
        return max(uses.values()) <= 2
    except (KeyError, TypeError, ValueError):
        return False


def _same_topic(q: str, orig: str) -> bool:
    """改写的辩题和原题至少有一个相同的实词双字（中文没有空格，用相邻两字粗略比）"""
    grams = lambda t: {t[k:k + 2] for k in range(len(t) - 1) if not re.search(r"[\s，。？！、,.?!：:“”\"（）()]", t[k:k + 2])}
    common = {"什么", "怎么", "可以", "是否", "应该", "还是", "真的", "为什", "有没", "没有", "会不", "不会", "是不", "不是", "一个", "如何", "觉得"}
    return len((grams(q) & grams(orig)) - common) >= 1


async def _zhihu_case(kid: int) -> dict | None:
    """热榜 → 挑一条能辩的 → 拉这个问题下有署名的回答 → 分成三方（每条论据 @ 一位答主）"""
    from .paper import AGE_RULE, _Q_URL
    try:
        raw = await zhihu.hot_list(20)
    except zhihu.ZhihuError:
        return None
    qs = [{"title": (h.get("Title") or "").strip(), "url": (h.get("Url") or "").strip()} for h in raw]
    qs = [q for q in qs if q["title"] and _Q_URL.match(q["url"])][:20]
    if not qs:
        return None
    try:
        got = await chat_json([
            {"role": "system", "content": PICK_SYSTEM.format(age=AGE_RULE.get(_age(kid), AGE_RULE["adult"]))},
            {"role": "user", "content": "\n".join(f"{i}. {q['title']}" for i, q in enumerate(qs))},
        ], temperature=0.5, max_tokens=200)
        i = int(got.get("pick", -1))
    except (LLMError, ValueError, TypeError):
        return None
    if not 0 <= i < len(qs):
        return None
    q = qs[i]
    title = str(got.get("q") or "")[:24]
    if not _same_topic(title, q["title"]):
        # 模型偶尔编号和改写对不上（辩题写的是第 i+1 条）：只给它这一条，重写一次；还对不上就不用热榜
        try:
            again = await chat_json([
                {"role": "system", "content": '把下面这个知乎问题改写成一句简短的辩题，≤20 字，问号结尾。只输出 JSON：{"q":""}'},
                {"role": "user", "content": q["title"]},
            ], temperature=0.3, max_tokens=80)
            title = str(again.get("q") or "")[:24]
        except (LLMError, ValueError, TypeError):
            return None
        if not _same_topic(title, q["title"]):
            return None
    try:
        answers = (await zhihu.answers_by_search(q["url"], q["title"], 10))[:8]
    except zhihu.ZhihuError:
        return None
    if len(answers) < 3:  # 署名回答太少（每条最多用两次，3 条刚好 6 条论据），凑不齐有出处的论据：今天不用热榜
        return None
    listing = "\n".join(f"{k}. {zhihu.excerpt(a['text'], 220)}" for k, a in enumerate(answers))
    r = None
    for _ in range(3):  # 校验不过重写，最多 3 次；还不行就用写好的辩题
        try:
            cand = await chat_json([
                {"role": "system", "content": ARGUE_SYSTEM.format(q=title)},
                {"role": "user", "content": listing},
            ], temperature=0.6, max_tokens=900)
        except (LLMError, ValueError):
            continue
        if _valid_args(cand, len(answers)):
            r = cand
            break
    if r is None:
        return None
    sides = []
    for s in SIDES:
        args = []
        for a in r[s]["args"]:
            ans = answers[int(a["src"])]
            args.append({"t": str(a["t"])[:48], "src": {"name": ans["author"]["name"], "url": ans.get("url") or q["url"],
                                                         "votes": ans["author"]["votes"]}})
        sides.append({"id": s, **WHO[s], "stance": str(r[s]["stance"])[:8], "args": args})
    # 模型改写的辩题可能和原题有出入：原题照登，链到知乎
    return {"kind": "zhihu", "title": "冰湖法庭", "q": title, "orig": q["title"], "url": q["url"].split("?")[0], "source": "知乎热榜", "sides": sides}


def _reply(kid: int, d: dict, side: str, reason: str) -> str:
    """判决书上已经写着你的理由了，他不再复述，只说他自己的反应"""
    st = db.get_state(kid)
    stub = float(((st[0].get("traits") or {}) if st else {}).get("stubbornness", 0.3))
    if side == "kanshan":
        return "……我赢了？你写的那句理由，我要抄在本子上。"
    if side == "tie":
        return "各有道理。那我也算赢了三分之一。……我会再想想的。"
    name = WHO[side]["name"]
    ta = "她" if side == "kon" else "他"
    if stub >= 0.45:  # 养出了主见：输了会嘴硬
        return f"……好吧，这回算 {name} 赢。可我那条也不是没道理。下周我准备得更好。"
    return f"嗯，你说得对。我去跟 {name} 说一声，{ta}讲得比我好。"


def _public(kid: int, row: dict, today: dt.date) -> dict:
    d = row["data"]
    week = dt.date.fromisoformat(row["week"])
    out = {"week": row["week"], "next": (week + dt.timedelta(days=7)).isoformat(),
           "weekend": today.weekday() >= 5, "status": "judged" if row["side"] else "open", **d}
    if row["side"]:
        out["verdict"] = {"side": row["side"], "reason": row["reason"], "reply": row["reply"], "at": (row["decided_at"] or "")[:10]}
    with db.conn() as c:
        past = c.execute("select week, data, side, reason from court_case where kanshan_id=? and side is not null and week<>? "
                         "order by week desc limit 12", (kid, row["week"])).fetchall()
    out["history"] = []
    for p in past:
        pd = json.loads(p["data"])
        who = "各有道理" if p["side"] == "tie" else next((s["name"] for s in pd["sides"] if s["id"] == p["side"]), "")
        out["history"].append({"week": p["week"], "q": pd["q"], "side": p["side"], "who": who, "reason": p["reason"]})
    return out


_making: dict[tuple[int, str], asyncio.Task] = {}


def _start(kid: int, week: str) -> asyncio.Task:
    t = _making.get((kid, week))
    if t is None:
        t = asyncio.create_task(_file(kid, week))
        _making[(kid, week)] = t
        t.add_done_callback(lambda _t: _making.pop((kid, week), None))
    return t


def warm(kid: int) -> None:
    """进冰屋（门边小旗看一眼）就先在后台立案：现立要十几秒，别让人点开以后干等"""
    week = _week_of(_today(kid)).isoformat()
    if not _row(kid, week):
        _start(kid, week)


async def current(kid: int) -> dict:
    """这一周的案子；第一次打开时立案（之后存着，不重复花额度）。后台正在立的话等它"""
    today = _today(kid)
    week = _week_of(today).isoformat()
    if not _row(kid, week):
        await asyncio.shield(_start(kid, week))
    row = _row(kid, week)
    assert row
    return _public(kid, row, today)


async def _file(kid: int, week: str) -> None:
    row = _row(kid, week)
    if not row:
        kids = _age(kid) in _KIDS
        d = None
        if not kids and not settings.use_mock and zhihu.available():
            try:  # 最多等 40 秒（热榜 + 两次模型 + 站内搜索），超时就用写好的辩题
                d = await asyncio.wait_for(_zhihu_case(kid), WAIT)
            except asyncio.TimeoutError:
                d = None
        if d is None:  # 没接知乎 / 热榜里没有能辩的 / 模型没写好：用写好的辩题，来源照实写
            d = _preset(kid, week, kids)
        with db.conn() as c:
            c.execute("insert or ignore into court_case(kanshan_id, week, data, created_at) values(?,?,?,?)",
                      (kid, week, json.dumps(d, ensure_ascii=False), db.now()))


def peek(kid: int) -> dict:
    """门边的小旗：这周的案子判了没（不立案，不花额度）"""
    today = _today(kid)
    row = _row(kid, _week_of(today).isoformat())
    return {"status": "judged" if row and row["side"] else "open", "weekend": today.weekday() >= 5}


def judge(kid: int, side: str, reason: str) -> dict:
    from .persona.engine import _CRISIS, crisis_line
    reason = re.sub(r"\s+", " ", reason or "").strip()
    if side not in (*SIDES, "tie"):
        raise ValueError("没有这一方。")
    if len(reason) < 6:
        raise ValueError("法官要写一句理由（至少 6 个字）。")
    if _CRISIS.search(reason):
        return {"crisis": crisis_line(_age(kid))}
    today = _today(kid)
    week = _week_of(today).isoformat()
    row = _row(kid, week)
    if not row:
        raise ValueError("这周还没开庭。")
    if row["side"]:
        return _public(kid, row, today)
    reply = _reply(kid, row["data"], side, reason[:80])
    with db.conn() as c:
        c.execute("update court_case set side=?, reason=?, reply=?, decided_at=? where kanshan_id=? and week=?",
                  (side, reason[:80], reply, db.now(), kid, week))
    diary.log(kid, "court", row["data"]["q"][:40])
    row = _row(kid, week)
    assert row
    return _public(kid, row, today)
