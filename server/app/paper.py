"""每日报纸：冰原日报（docs/IDEAS.md 第四节 4、排期第 6 条）。

每天一份，送到冰屋门口（信箱旁边地上卷着的那份）。
- 大人 / 少年 / 长辈：知乎热榜上的 3 条。每条是一个真问题 + 这个问题下**有署名**的高赞回答节选（@作者，链到原文）；
  认不出作者的只放题目本身（标"题目"，那是提问，不是谁的回答）。
- 看山读报：他把其中一条**读歪了**（照字面理解、想当然），你从三个说法里点出它真正在说什么——反着教的又一个场景。
  点对了他把这条记下来；点错了他会说"是吗？"，那个说法划掉，再点。
- 小朋友 / 幼幼：热榜什么都有，不给；换成朋友们写的《冰原小报》（写好的，按日期轮换），照样有一条他读歪了。
- 热榜全站共享缓存 30 分钟，选题 + 读歪只用一次模型调用；一天一份，存下来，不会每次打开都重新花额度。
"""
from __future__ import annotations

import datetime as dt
import asyncio
import json
import random
import re

from . import db, zhihu
from .config import settings
from .llm import LLMError, chat_json, not_longest

SCHEMA = """
create table if not exists paper(
  kanshan_id integer not null, day text not null,
  data text not null, status text not null,   -- unread / read / fixed
  created_at text not null,
  primary key(kanshan_id, day));
"""

_KIDS = ("toddler", "kid")
_Q_URL = re.compile(r"^https://www\.zhihu\.com/question/(\d+)")

PICK_SYSTEM = """你在给一只小北极狐（看山）编今天的《冰原日报》。下面是今天知乎热榜上的问题（编号从 0 开始）。
1. picks：挑 3 条放进报纸。要互相不一样（别三条都是同一类新闻），{age}
2. 看山会把 picks 里的第一条**读歪**：他是一只刚学认字、很认真的小北极狐，会照字面理解、望文生义、想当然
   （比如把"内卷"读成"把被子卷进去"，把"破防"读成"冰屋的防风墙破了"）。读歪要好笑、可爱，但不能嘲笑任何人。
   - misread：他读歪以后说的一句话，≤36 字，第一人称，像小孩。
   - options：三个说法，讲"这条其实在说什么"。恰好一个是对的（ok:true），≤26 字；另外两个**意思上明显是错的**
     （是看山或者没看懂的人会想岔的方向，比如照字面理解），不能和对的那个只差一点、不能也算半对。
     三个说法长短差不多，对的那个别写成最长、最完整的。
   - fixed：被纠正以后他说的一句，≤30 字，第一人称，带一点不好意思。
只输出 JSON：{{"picks":[0,1,2],"misread":"","options":[{{"t":"","ok":true}},{{"t":"","ok":false}},{{"t":"","ok":false}}],"fixed":""}}"""

AGE_RULE = {
    "teen": "读者是中学生：别选暴力、色情、自杀、恶性案件、纠纷撕扯的。",
    "elder": "读者是长辈：别选色情、恶性案件；民生、健康、生活、科技都好。",
    "adult": "读者是大人：别选色情的；别的都可以，但尽量有一条轻松的。",
}

# 小朋友 / 幼幼模式：朋友们写的《冰原小报》（写好的，不接知乎）
KIDS_ISSUES = [
    {"stories": [
        {"title": "燕鸥小姐飞回来了", "by": "北极熊", "text": "燕鸥小姐从南边飞了一整个夏天，昨天落在冰屋顶上，羽毛有点乱，精神很好。"},
        {"title": "冰钓洞又冻上了", "by": "海象大叔", "text": "夜里太冷，冰钓的洞结了一层新冰。要钓鱼的朋友，记得先敲一敲。"},
        {"title": "今晚有极光", "by": "雪鸮婆婆", "text": "我在木桩上看了一晚上的天，今晚的极光是绿色的，像一条会动的围巾。"},
    ], "misread": "极光是一条围巾？那我也要一条！会动的围巾一定很暖和。",
     "options": [{"t": "极光在天上，看起来像围巾", "ok": True}, {"t": "雪鸮婆婆织了一条绿围巾，挂在天上晾着", "ok": False}, {"t": "围巾被风吹到天上去了", "ok": False}],
     "fixed": "哦……是像围巾，不是真的围巾。那我看看就好。"},
    {"stories": [
        {"title": "旅鼠小弟搬家了", "by": "白狐阿姨", "text": "旅鼠小弟把家从雪坡左边搬到右边，他说右边的雪更软，挖洞不累。"},
        {"title": "北极熊的汤锅", "by": "北极熊", "text": "我的汤锅修好了，今晚煮海带汤。谁来都有一碗，自己带碗。"},
        {"title": "海豹宝宝会游泳了", "by": "环斑海豹", "text": "我家宝宝今天第一次从冰洞里钻出去，又自己游回来了。"},
    ], "misread": "自己带碗……那碗是自己走过来的吗？我的碗不会走路。",
     "options": [{"t": "去喝汤的人要自己拿着碗去", "ok": True}, {"t": "碗会自己排着队走到北极熊家里去", "ok": False}, {"t": "北极熊没有碗了要借碗", "ok": False}],
     "fixed": "原来是我拿着碗去！我现在就去找我的碗。"},
    {"stories": [
        {"title": "雪下了一整夜", "by": "雪鸮婆婆", "text": "昨晚的雪下了一整夜，早上门口的雪到了看山的肚子那么高。"},
        {"title": "妈妈的来信", "by": "看山的妈妈", "text": "看山，妈妈在南边的冰原上都好。天冷了，记得把尾巴盖在鼻子上睡。"},
        {"title": "冰屋要补墙", "by": "北极熊", "text": "冰屋东边的墙有一条小缝，风钻进来呼呼响。明天大家一起来补。"},
    ], "misread": "雪到我肚子那么高……雪是不是在跟我比个子？我要踮脚。",
     "options": [{"t": "雪积得很厚，有看山的肚子那么深", "ok": True}, {"t": "雪长高了，比看山高", "ok": False}, {"t": "看山睡着了，肚子上落了厚厚一层雪", "ok": False}],
     "fixed": "是雪积得厚，不是比个子。我不踮脚了。"},
]

MOCK_ZHIHU = {
    "stories": [
        {"title": "为什么年轻人开始流行「city walk」？", "url": "https://www.zhihu.com/question/1", "author": None, "text": "题目：为什么年轻人开始流行「city walk」？"},
        {"title": "冬天怎么判断自己是不是真的冷？", "url": "https://www.zhihu.com/question/2", "author": None, "text": "题目：冬天怎么判断自己是不是真的冷？"},
        {"title": "有哪些让你后背发凉的冷知识？", "url": "https://www.zhihu.com/question/3", "author": None, "text": "题目：有哪些让你后背发凉的冷知识？"},
    ],
    "misread": "city walk 是不是在城市里走路的鸭子？鸭子的英文是 duck，不是 walk……",
    "options": [{"t": "在城市里随便走走、慢慢逛", "ok": True}, {"t": "一种城市里的鸭子", "ok": False}, {"t": "城市里的走路比赛，看谁走得最远", "ok": False}],
    "fixed": "是慢慢逛街啊。那我也想在冰原上 city walk。",
}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def _today() -> str:
    return dt.date.today().isoformat()


def _row(kid: int, day: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from paper where kanshan_id=? and day=?", (kid, day)).fetchone()
    if not r:
        return None
    d = dict(r)
    d["data"] = json.loads(d["data"])
    return d


def _save(kid: int, day: str, data: dict, status: str) -> None:
    with db.conn() as c:
        c.execute("insert or replace into paper(kanshan_id, day, data, status, created_at) values(?,?,?,?,?)",
                  (kid, day, json.dumps(data, ensure_ascii=False), status, db.now()))


def _valid_misread(r: dict, n: int) -> bool:
    try:
        picks = [int(i) for i in r["picks"]]
        opts = r["options"]
        return (len(picks) == 3 and len(set(picks)) == 3 and all(0 <= i < n for i in picks)
                and isinstance(r["misread"], str) and 4 <= len(r["misread"]) <= 60
                and isinstance(opts, list) and len(opts) == 3 and sum(1 for o in opts if o.get("ok") is True) == 1
                and all(isinstance(o.get("t"), str) and o["t"] for o in opts) and isinstance(r.get("fixed"), str)
                and not_longest(opts))
    except (KeyError, TypeError, ValueError):
        return False


async def _zhihu_issue(kid: int, avoid: set[str] | None = None) -> dict | None:
    """今天的知乎版：热榜 → 模型挑 3 条 + 写读歪 → 每条补有署名的高赞回答。avoid：今天已经登过的题目（再印一份时跳过）"""
    try:
        raw = await zhihu.hot_list(20)
    except zhihu.ZhihuError:
        return None
    qs = [{"title": (h.get("Title") or "").strip(), "url": (h.get("Url") or "").strip()} for h in raw]
    qs = [q for q in qs if q["title"] and _Q_URL.match(q["url"]) and q["title"] not in (avoid or ())][:16]
    if len(qs) < 3:
        return None
    r = None
    for _ in range(2):
        try:
            got = await chat_json([
                {"role": "system", "content": PICK_SYSTEM.format(age=AGE_RULE.get(_age(kid), AGE_RULE["adult"]))},
                {"role": "user", "content": "\n".join(f"{i}. {q['title']}" for i, q in enumerate(qs))},
            ], temperature=0.8, max_tokens=500)
        except (LLMError, ValueError):
            continue
        if _valid_misread(got, len(qs)):
            r = got
            break
    if r is None:
        return None
    stories = []
    for i in [int(x) for x in r["picks"]]:
        q = qs[i]
        st = {"title": q["title"], "url": q["url"], "author": None, "text": ""}
        try:
            ans = await zhihu.top_answer(q["url"], q["title"])
        except zhihu.ZhihuError:
            ans = None
        if ans:  # 规矩：谁的话就 @ 谁；认不出作者的不放回答，只放题目
            st |= {"author": ans["author"], "text": zhihu.excerpt(ans["text"], 110), "url": ans.get("url") or q["url"]}
        stories.append(st)
    return {"kind": "zhihu", "stories": stories, "misread": r["misread"][:60],
            "options": [{"t": str(o["t"])[:30], "ok": bool(o.get("ok"))} for o in r["options"]], "fixed": str(r["fixed"])[:40]}


def _kids_issue(offset: int = 0) -> dict:
    d = json.loads(json.dumps(KIDS_ISSUES[(dt.date.today().toordinal() + offset) % len(KIDS_ISSUES)], ensure_ascii=False))
    for s in d["stories"]:
        s |= {"url": None, "author": None}
    return {"kind": "friends", **d}


def _public(day: str, status: str, d: dict) -> dict:
    opts = d["options"]
    out = {"day": day, "status": status, "kind": d["kind"], "stories": d["stories"], "misread": d["misread"],
           "options": [{"t": o["t"], "crossed": i in d.get("tried", [])} for i, o in enumerate(opts)],
           "misread_at": 0, "more_left": _more_cap(d) - d.get("ed", 0)}
    if status == "fixed":
        out |= {"fixed": d["fixed"], "right": next(i for i, o in enumerate(opts) if o["ok"])}
    return out


_making: dict[tuple[int, str], asyncio.Task] = {}


def warm(kid: int) -> None:
    """进冰屋（看一眼报纸在不在）就先在后台把今天的编好：现编要十秒上下，别让人点开以后干等"""
    day = _today()
    if _row(kid, day) or (kid, day) in _making:
        return
    t = asyncio.create_task(_make(kid, day))
    _making[(kid, day)] = t
    t.add_done_callback(lambda _t: _making.pop((kid, day), None))


async def today(kid: int) -> dict:
    """今天的报纸；第一次打开时现编（之后存着）。后台正在编的话等它，不另编一份"""
    day = _today()
    row = _row(kid, day)
    if row:
        return _public(day, row["status"], row["data"])
    t = _making.get((kid, day))
    if t is None:
        t = asyncio.create_task(_make(kid, day))
        _making[(kid, day)] = t
        t.add_done_callback(lambda _t: _making.pop((kid, day), None))
    return await asyncio.shield(t)


async def _make(kid: int, day: str) -> dict:
    row = _row(kid, day)
    if row:
        return _public(day, row["status"], row["data"])
    d = None
    if _age(kid) in _KIDS:
        d = _kids_issue()
    elif settings.use_mock:
        d = json.loads(json.dumps(MOCK_ZHIHU, ensure_ascii=False)) | {"kind": "zhihu"}
    elif zhihu.available():
        d = await _zhihu_issue(kid)
    if d is None:  # 知乎连不上 / 模型没写好：今天先看朋友们的小报，不假装有知乎
        d = _kids_issue()
    # 三个说法打乱（对的那个不总在第一个）
    rng = random.Random(f"{kid}:{day}")
    rng.shuffle(d["options"])
    d["tried"] = []
    _save(kid, day, d, "unread")
    return _public(day, "unread", d)


MORE_PER_DAY = 3  # 一天最多再印 3 份：每份要一次模型 + 几次知乎调用


def _more_cap(d: dict) -> int:
    return len(KIDS_ISSUES) - 1 if d.get("kind") == "friends" else MORE_PER_DAY


async def more(kid: int) -> dict:
    """再印一份：换一批（知乎版跳过今天已经登过的题目；小报换另一期）。读歪、纠正都重新来"""
    day = _today()
    row = _row(kid, day)
    if not row:
        return await today(kid)
    old = row["data"]
    ed = old.get("ed", 0)
    if ed >= _more_cap(old):
        raise ValueError("今天的报纸都印完了，明天再看。")
    seen = (old.get("seen") or []) + [s["title"] for s in old["stories"]]
    d = None
    if _age(kid) in _KIDS:
        d = _kids_issue(ed + 1)
    elif settings.use_mock:
        d = json.loads(json.dumps(MOCK_ZHIHU, ensure_ascii=False)) | {"kind": "zhihu"}
    elif zhihu.available():
        d = await _zhihu_issue(kid, set(seen))
    if d is None and old.get("kind") == "friends":
        d = _kids_issue(ed + 1)
    if d is None:
        raise ValueError("热榜上暂时没有别的新鲜事，过一会儿再来。")
    random.Random(f"{kid}:{day}:{ed + 1}").shuffle(d["options"])
    d |= {"tried": [], "ed": ed + 1, "seen": seen[-40:]}
    _save(kid, day, d, "unread")
    return _public(day, "unread", d)


def peek(kid: int) -> dict:
    """冰屋里那份报纸：今天有没有、看过没（不现编，不花额度）"""
    row = _row(kid, _today())
    return {"status": row["status"] if row else "new"}


def fix(kid: int, i: int) -> dict:
    """你点了一个说法：对 → 他明白了；错 → 那个说法划掉，再点"""
    day = _today()
    row = _row(kid, day)
    if not row:
        raise ValueError("今天的报纸还没送到。")
    d = row["data"]
    if row["status"] == "fixed":
        return {"right": True, "paper": _public(day, "fixed", d)}
    if not 0 <= i < len(d["options"]):
        raise ValueError("没有这个说法。")
    if d["options"][i]["ok"]:
        _save(kid, day, d, "fixed")
        from . import diary
        diary.log(kid, "paper", d["stories"][0]["title"][:40])
        return {"right": True, "paper": _public(day, "fixed", d)}
    if i not in d["tried"]:
        d["tried"].append(i)
    _save(kid, day, d, "read")
    return {"right": False, "line": "……是吗？我再想想。", "paper": _public(day, "read", d)}
