"""外国狐问热梗（计划书 8.5 / 提示词 5.12）：Archie 或 Kon 在网上看到一个中文热梗，看不懂，跑来冰屋窗外问你。

- 你用自己的话解释；他用他们那边的类比复述一遍，**带一处可爱的偏差**；你从三个说法里点出他哪里偏了；
  点对了他用母语道谢，这次误会**进误会博物馆**（跨语言展品，捐赠人是他）。
- 梗是写好的一张表（每条带一句标准解释，模型拿它判断你讲得对不对、偏差该往哪儿偏）；接了知乎就搜一条
  "X 是什么意思"的真问题 / 署名回答放在旁边（@作者），找不到就不放。
- 见过 Archie / Kon（远征路上的营地）、大人 / 少年 / 长辈模式才来；两天最多一次，两位轮流，梗不重复。
- 模型没写好（校验三次不过）就照实说"他说想再想想"，不硬凑。
"""
from __future__ import annotations

import datetime as dt
import json
import random
import re

from . import db, diary, zhihu
from .config import settings
from .llm import LLMError, chat_json, not_longest

SCHEMA = """
create table if not exists meme_visit(
  id integer primary key autoincrement, kanshan_id integer not null, day text not null,
  fox text not null, meme text not null, data text not null, status text not null,
  explain text, created_at text not null);
"""

MEMES = [
    {"w": "班味", "truth": "上班久了身上带出来的疲惫、麻木的气质，像被工作腌入味了"},
    {"w": "City不City", "truth": "「城市不城市」，夸一个地方或一件事够不够洋气、时髦，带点玩笑"},
    {"w": "松弛感", "truth": "不紧绷、不焦虑，事情来了也从容自在的状态"},
    {"w": "情绪价值", "truth": "一个人能让别人心情变好、被理解被接住的那种价值"},
    {"w": "破防", "truth": "心理防线被击穿，被一件事戳中而难过、感动或崩溃"},
    {"w": "躺平", "truth": "不再拼命内卷、降低欲望，按自己的节奏过日子"},
    {"w": "电子榨菜", "truth": "吃饭时看的视频、剧，像下饭的榨菜一样陪着吃饭"},
    {"w": "显眼包", "truth": "爱出风头、行为好笑又显眼的人，多半是亲昵的调侃"},
    {"w": "搭子", "truth": "为某件事临时组队的伙伴，比如饭搭子、旅游搭子，不一定是很熟的朋友"},
    {"w": "i人e人", "truth": "来自性格测试，i人内向、在人多的地方容易累，e人外向、和人在一起会充电"},
    {"w": "嘴替", "truth": "替你把你想说却没说出口的话说出来的人"},
    {"w": "特种兵旅游", "truth": "用极短的时间、极少的钱，一天赶很多景点的高强度旅游"},
]

FOX = {
    "archie": {"name": "Archie", "lang": "en", "lang_name": "英语", "img": "/visitors/archie_quiz.webp", "peek": "/visitors/archie.webp",
               "home": "苏格兰（英国）", "ask": ("I saw \"{w}\" on Zhihu today. What does it mean?", "我今天在知乎上看到「{w}」。这是什么意思？"),
               "skip": ("No worries! I'll ask around.", "没关系！我再去问问别人。")},
    "kon": {"name": "Kon", "lang": "ja", "lang_name": "日语", "img": "/visitors/kon_quiz.webp", "peek": "/visitors/kon.webp",
            "home": "北海道（日本）", "ask": ("知乎で「{w}」って見たの。どういう意味？", "我在知乎上看到「{w}」。是什么意思呀？"),
            "skip": ("だいじょうぶ！また聞くね。", "没关系！下次再问你。")},
}
_KIDS = ("toddler", "kid")
GAP_DAYS = 2

RETELL_SYSTEM = """你是{name}，一只从{home}来的狐狸，在中文网上看到热梗「{w}」，看不懂，来问朋友。
朋友解释给你听了（下面"朋友说"）。这个梗的标准意思是：{truth}。
请你：
1. retell：用你们那边的东西打个类比，把你理解的意思复述一遍，**故意带一处可爱的偏差**（理解对了大半，但有一个地方想岔了，
   比如把调侃当成真的骂人、把临时的当成永远的、把心理的当成身体的）。用{lang_name}写一句（≤80 字符，简单好懂），再给中文翻译（≤50 字）。
   如果朋友的解释本身就不对，就按朋友的说法复述，偏差照样要有。
2. options：三个说法，说"他哪里理解偏了"，恰好一个对（ok:true，正好指出你那处偏差），另外两个指的是你其实理解对了的地方；每个 ≤30 字，中文；三个长短差不多，对的那个别写成最长的。
3. thanks：被纠正以后你说的一句，{lang_name}（≤60 字符）+ 中文（≤30 字），开心、有点不好意思。
不要嘲笑任何人，不要说教。只输出 JSON：
{{"retell":["{lang_name}原文","中文"],"wrong":"≤20 字，你偏在哪","options":[{{"t":"","ok":true}},{{"t":"","ok":false}},{{"t":"","ok":false}}],"thanks":["",""]}}"""


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _today(kid: int) -> dt.date:
    return diary._now(kid).date()


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def _met(kid: int) -> list[str]:
    """见过的外国狐（营地开了、开始学他们的词）"""
    from . import expedition, language
    opened = expedition.opened_camps(kid)
    out = []
    for v in language.VISITORS:
        if v["id"] in FOX and language.visitor_view(kid, v, v["chapter"] in opened)["met"]:
            out.append(v["id"])
    return out


def _rows(kid: int) -> list[dict]:
    with db.conn() as c:
        return [dict(r) for r in c.execute("select * from meme_visit where kanshan_id=? order by id desc", (kid,))]


def _public(r: dict) -> dict:
    d = json.loads(r["data"])
    f = FOX[r["fox"]]
    out = {"id": r["id"], "fox": r["fox"], "name": f["name"], "img": f["img"], "peek": f["peek"], "lang": f["lang"], "lang_name": f["lang_name"],
           "meme": r["meme"], "ask": [s.format(w=r["meme"]) for s in f["ask"]], "status": r["status"], "ref": d.get("ref"),
           "explain": r["explain"]}
    if r["status"] in ("retold", "fixed"):
        out |= {"retell": d["retell"], "options": [{"t": o["t"], "crossed": i in d.get("tried", [])} for i, o in enumerate(d["options"])]}
    if r["status"] == "fixed":
        out |= {"thanks": d["thanks"], "right": next(i for i, o in enumerate(d["options"]) if o["ok"]), "wrong": d.get("wrong")}
    if r["status"] == "skipped":
        out |= {"thanks": list(f["skip"])}
    return out


async def _ref(meme: str) -> dict | None:
    """知乎上有没有人问过这个梗：一条真问题或署名回答"""
    if settings.use_mock or not zhihu.available():
        return None
    try:
        items = await zhihu._cached(f"meme:{meme}", 86400, lambda: zhihu.search(f"{meme}是什么意思", 10))
    except zhihu.ZhihuError:
        return None
    for it in items or []:
        t = re.sub(r"\s*[-|]\s*知乎\s*$", "", zhihu.plain(it.get("Title")))
        if meme.lower() not in t.lower():
            continue
        who = zhihu._author(it) if (it.get("ContentType") or "").lower() in ("answer", "article") else None
        url = (it.get("Url") or "").split("?")[0]
        if who:
            return {"title": t, "url": url, "by": who["name"], "votes": who["votes"]}
        if (it.get("ContentType") or "").lower() == "question":
            return {"title": t, "url": url, "by": None, "votes": 0}
    return None


async def today(kid: int) -> dict:
    """窗外有没有狐狸：有没做完的就是它；否则隔够两天、见过、年龄合适才来一位新的"""
    if _age(kid) in _KIDS:
        return {"visit": None}
    rows = _rows(kid)
    if rows and rows[0]["status"] in ("asked", "retold"):
        return {"visit": _public(rows[0])}
    t = _today(kid)
    if rows and (t - dt.date.fromisoformat(rows[0]["day"])).days < GAP_DAYS:
        return {"visit": None}
    met = _met(kid)
    if not met:
        return {"visit": None}
    last = rows[0]["fox"] if rows else None
    fox = next((f for f in met if f != last), met[0])
    used = {r["meme"] for r in rows}
    pool = [m for m in MEMES if m["w"] not in used]
    if not pool:
        return {"visit": None}
    m = pool[random.Random(f"{kid}:{t}").randrange(len(pool))]
    data = {"ref": await _ref(m["w"]), "tried": []}
    with db.conn() as c:
        cur = c.execute("insert into meme_visit(kanshan_id, day, fox, meme, data, status, created_at) values(?,?,?,?,?,?,?)",
                        (kid, t.isoformat(), fox, m["w"], json.dumps(data, ensure_ascii=False), "asked", db.now()))
        rid = cur.lastrowid
    return {"visit": _public(next(r for r in _rows(kid) if r["id"] == rid))}


def _valid(r: dict) -> bool:
    try:
        rt, th, opts = r["retell"], r["thanks"], r["options"]
        return (len(rt) == 2 and all(isinstance(x, str) and 2 <= len(x) <= 120 for x in rt)
                and len(th) == 2 and all(isinstance(x, str) and 1 <= len(x) <= 90 for x in th)
                and len(opts) == 3 and sum(1 for o in opts if o.get("ok") is True) == 1
                and all(isinstance(o.get("t"), str) and 2 <= len(o["t"]) <= 40 for o in opts)
                and not_longest(opts))
    except (KeyError, TypeError):
        return False


def _get(kid: int, vid: int) -> dict:
    r = next((x for x in _rows(kid) if x["id"] == vid), None)
    if not r:
        raise ValueError("窗外没有人了。")
    return r


async def explain(kid: int, vid: int, text: str) -> dict:
    from .persona.engine import _CRISIS, crisis_line
    r = _get(kid, vid)
    if r["status"] != "asked":
        return {"visit": _public(r)}
    text = re.sub(r"\s+", " ", text or "").strip()[:120]
    if len(text) < 4:
        raise ValueError("多讲两句，他才听得懂。")
    if _CRISIS.search(text):
        return {"crisis": crisis_line(_age(kid))}
    f = FOX[r["fox"]]
    m = next((x for x in MEMES if x["w"] == r["meme"]), {"w": r["meme"], "truth": ""})
    got = None
    if settings.use_mock:
        got = {"retell": ["(mock) like a tea break that never ends?", "（mock）就像永远不结束的下午茶？"], "wrong": "当成了永远",
               "options": [{"t": "他把临时的当成永远的了", "ok": True}, {"t": "他把意思整个弄反了", "ok": False}, {"t": "他以为这是一种吃的，还想尝一口", "ok": False}],
               "thanks": ["(mock) Thanks!", "（mock）谢谢！"]}
    else:
        for _ in range(3):
            try:
                cand = await chat_json([
                    {"role": "system", "content": RETELL_SYSTEM.format(name=f["name"], home=f["home"], w=m["w"], truth=m["truth"], lang_name=f["lang_name"])},
                    {"role": "user", "content": f"朋友说：{text}"},
                ], temperature=0.8, max_tokens=600)
            except (LLMError, ValueError):
                continue
            if _valid(cand):
                got = cand
                break
    if got is None:
        return {"later": True, "line": "他歪着头想了很久：「让我再想想……明天告诉你我懂了没有。」"}
    d = json.loads(r["data"])
    opts = [{"t": str(o["t"])[:40], "ok": bool(o["ok"])} for o in got["options"]]
    random.Random(f"{kid}:{vid}").shuffle(opts)
    d |= {"retell": [str(x)[:120] for x in got["retell"]], "wrong": str(got.get("wrong") or "")[:24], "options": opts,
          "thanks": [str(x)[:90] for x in got["thanks"]], "tried": []}
    with db.conn() as c:
        c.execute("update meme_visit set data=?, status='retold', explain=? where id=?", (json.dumps(d, ensure_ascii=False), text, vid))
    return {"visit": _public(_get(kid, vid))}


def fix(kid: int, vid: int, i: int) -> dict:
    r = _get(kid, vid)
    if r["status"] == "fixed":
        return {"right": True, "visit": _public(r)}
    if r["status"] != "retold":
        raise ValueError("他还没复述。")
    d = json.loads(r["data"])
    if not 0 <= i < len(d["options"]):
        raise ValueError("没有这个说法。")
    if d["options"][i]["ok"]:
        with db.conn() as c:
            c.execute("update meme_visit set status='fixed' where id=?", (vid,))
        diary.log(kid, "meme", r["meme"])
        return {"right": True, "visit": _public(_get(kid, vid))}
    if i not in d["tried"]:
        d["tried"].append(i)
    with db.conn() as c:
        c.execute("update meme_visit set data=? where id=?", (json.dumps(d, ensure_ascii=False), vid))
    return {"right": False, "visit": _public(_get(kid, vid))}


def skip(kid: int, vid: int) -> dict:
    r = _get(kid, vid)
    if r["status"] == "asked":
        with db.conn() as c:
            c.execute("update meme_visit set status='skipped' where id=?", (vid,))
    return {"visit": _public(_get(kid, vid))}


def exhibits(kid: int) -> list[dict]:
    """给误会博物馆：纠正过的热梗误会（跨语言，捐赠人是那位外国狐）"""
    init()  # 博物馆可能比这里先初始化（冒烟、老库）
    out = []
    for r in _rows(kid):
        if r["status"] != "fixed":
            continue
        d = json.loads(r["data"])
        f = FOX[r["fox"]]
        out.append({"id": f"m_{r['id']}", "kind": "跨语言", "tag": f"{f['lang_name']} · 热梗", "img": f["peek"], "donor": f["name"],
                    "word": r["meme"], "wrong": f"{d['retell'][1]}（{d.get('wrong') or '他想岔了一处'}）",
                    "truth": r["explain"] or "", "ks": f"{f['name']}来窗外问的。我在旁边听着，也记下了。",
                    "quote": r["explain"], "at": r["day"],
                    "by": f"@{d['ref']['by']}" if d.get("ref") and d["ref"].get("by") else None,
                    "url": d["ref"]["url"] if d.get("ref") else None})
    return out
