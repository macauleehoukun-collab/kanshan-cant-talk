"""看山成长报告（计划书 5.3："每满 30 天出一张《看山成长报告》，可以分享到知乎"）。

- 从看山来的那天算，每 30 天一期。一期满了就**定稿**（存进 growth_report，以后不再变），墙上日历挂一条橙色小签。
- 内容全是真的记录，没有一句是模型现编的：来了几天、学会了哪几课、你讲的时候说得最好的一句、
  他差点信了的说法、外语、性格从哪儿到哪儿（每天第一次来记一份快照）、他写的日记、学你的口头禅、
  他学会以后去读的知乎答主（@ 作者；小朋友 / 幼幼、没接知乎时不出现）。
- 最后一页是他写给你的几句话：按记录挑写好的句子拼，不调模型（所以不挂 AI 标识）。
- 评委 / 演示（?demo=1 / ?judge=1）能"提前看看这一期"：只算到今天，不定稿、不记已读，画面上写明。
"""
from __future__ import annotations

import datetime as dt
import json

from . import db, diary

SCHEMA = """
create table if not exists trait_daily(
  kanshan_id integer not null, day text not null, traits text not null, stage text not null,
  primary key(kanshan_id, day));
create table if not exists growth_report(
  kanshan_id integer not null, n integer not null, data text not null,
  made_at text not null, seen_at text,
  primary key(kanshan_id, n));
"""

PERIOD = 30


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def snapshot(kid: int) -> None:
    """每天第一次来、性格结算之前记一份：这一天开始时他是什么样（一天只记一次）"""
    s = db.get_state(kid)
    if not s:
        return
    k, _ = s
    with db.conn() as c:
        c.execute("insert or ignore into trait_daily(kanshan_id, day, traits, stage) values(?,?,?,?)",
                  (kid, diary._day(diary._now(kid)), json.dumps(k["traits"], ensure_ascii=False), k["life_stage"]))


def _born(kid: int) -> dt.date:
    with db.conn() as c:
        r = c.execute("select created_at from kanshan where id=?", (kid,)).fetchone()
        first = c.execute("select min(day) from visit_day where kanshan_id=?", (kid,)).fetchone()[0]
    born = dt.datetime.fromisoformat(r["created_at"]).astimezone(diary.CN).date()
    if first:  # 演示存档拨过时钟：以最早来的那天为准（不会比真的出生日早）
        born = min(born, dt.date.fromisoformat(first))
    return born


def _today(kid: int) -> dt.date:
    return diary._now(kid).date()


def _has(c, t: str) -> bool:
    return bool(c.execute("select 1 from sqlite_master where type='table' and name=?", (t,)).fetchone())


def _period(kid: int, n: int) -> tuple[dt.date, dt.date]:
    b = _born(kid)
    return b + dt.timedelta(days=PERIOD * (n - 1)), b + dt.timedelta(days=PERIOD * n)


def completed(kid: int) -> int:
    """满了几期"""
    return max(0, (_today(kid) - _born(kid)).days // PERIOD)


# ---------- 拼一期 ----------

def build(kid: int, n: int, preview: bool = False) -> dict:
    from .language import DECKS, LANGS
    from .lesson import LESSONS
    from .persona.stages import STAGE_HEIGHT, STAGE_NAME
    from . import teachers, traits as tr

    start, end = _period(kid, n)
    today = _today(kid)
    stop = min(end, today + dt.timedelta(days=1)) if preview else end  # 预览：算到今天
    s0, s1 = start.isoformat(), stop.isoformat()
    k, u = db.get_state(kid)  # type: ignore[misc]
    name = u.get("name") or "你"
    deck_title = {f"{lg}.{d['id']}": f"{LANGS[lg]['name']} · {d['title']}" for lg in LANGS for d in DECKS}

    with db.conn() as c:
        days = sorted(r[0] for r in c.execute(
            "select day from visit_day where kanshan_id=? and day>=? and day<?", (kid, s0, s1)))
        acts = c.execute("select kind, ref, day from activity where kanshan_id=? and day>=? and day<? order by at",
                         (kid, s0, s1)).fetchall()
        prog = {r["lesson_id"]: dict(r) for r in c.execute(
            "select * from lesson_progress where kanshan_id=?", (kid,))} if _has(c, "lesson_progress") else {}
        snaps = c.execute("select day, traits, stage from trait_daily where kanshan_id=? order by day", (kid,)).fetchall() \
            if _has(c, "trait_daily") else []
        notes = [dict(r) for r in c.execute(
            "select day, trait, line from trait_log where kanshan_id=? and day>=? and day<? order by id",
            (kid, s0, s1))] if _has(c, "trait_log") else []
        fun = 0
        for t in ("soup_game", "mystery_case"):
            if _has(c, t):
                fun += c.execute(f"select count(*) from {t} where kanshan_id=? and status in ('solved','revealed') "
                                 "and substr(created_at,1,10)>=? and substr(created_at,1,10)<?", (kid, s0, s1)).fetchone()[0]

    # 学会的课（按学会的先后）
    learned, seen = [], set()
    for kind, ref, day in acts:
        if kind == "learn" and ref in LESSONS and ref not in seen:
            seen.add(ref)
            p = prog.get(ref) or {}
            learned.append({"id": ref, "title": LESSONS[ref]["title"], "subject": LESSONS[ref]["subject"], "day": day,
                            "quote": p.get("quote"), "dodged": json.loads(p.get("dodged") or "[]")})
    langs = []
    for kind, ref, _ in acts:
        if kind == "lang" and deck_title.get(ref, ref) not in langs:
            langs.append(deck_title.get(ref, ref))
    cnt = lambda kk: sum(1 for kind, _, _ in acts if kind == kk)  # noqa: E731

    # 你说过最好的一句：这一期学会的课里，你讲得最好的那句（太长的不要，挑最像"自己的话"的：中等长度）
    quotes = [e for e in learned if e["quote"] and 6 <= len(e["quote"]) <= 80]
    quotes.sort(key=lambda e: abs(len(e["quote"]) - 30))
    best = {"text": quotes[0]["quote"], "lesson": quotes[0]["title"]} if quotes else None
    dodged = next(({"belief": e["dodged"][0], "lesson": e["title"]} for e in learned if e["dodged"]), None)

    # 性格：这一期开头那份快照 → 结尾（定稿时是期末那天的快照；没有就用现在）
    cur = {**k["traits"]}
    first = next((r for r in snaps if r["day"] >= s0), None)
    last = next((r for r in reversed(snaps) if r["day"] < s1), None)
    t0 = json.loads(first["traits"]) if first else cur
    t1 = cur if (preview or not last or end > today) else json.loads(last["traits"])
    stage0 = first["stage"] if first else k["life_stage"]
    stage1 = k["life_stage"] if (preview or not last) else last["stage"]
    trait_rows = []
    for key in tr.BOUNDS:
        a, b = float(t0.get(key, 0.3)), float(t1.get(key, 0.3))
        trait_rows.append({"id": key, "name": tr.NAMES[key], "from": round(a, 3), "to": round(b, 3), "max": tr.BOUNDS[key][1]})

    # 知乎答主：这一期学会的课，他学会以后去读的
    people = []
    if teachers.allowed(kid):
        people = [{"author": p["author"], "lessons": [x["title"] for x in p["lessons"]], "url": p["lessons"][0]["url"]}
                  for p in teachers.teachers(kid, learned)["people"][:4]]

    data = {
        "n": n, "start": s0, "end": (end - dt.timedelta(days=1)).isoformat(), "preview": preview,
        "upto": (stop - dt.timedelta(days=1)).isoformat(),
        "span": (stop - start).days,
        "visited": [(dt.date.fromisoformat(d) - start).days for d in days],
        "days": len(days),
        "learned": [{kk: e[kk] for kk in ("id", "title", "subject", "day")} for e in learned],
        "langs": langs,
        "reviews": cnt("review"), "kept": cnt("keep"), "clears": cnt("clear"), "papers": cnt("paper"),
        "court": cnt("court"), "fun": fun, "focus": cnt("focus"),
        "best_quote": best, "dodged": dodged,
        "traits": trait_rows,
        "favorite": k["traits"].get("favorite"),
        # 这一期新学会的你的口头禅（从他的日记里认出来；出厂自带的"我想想。"不算你的）
        "catchphrases": [ln["line"].split("「", 1)[1].split("」", 1)[0] for ln in notes
                         if ln["trait"] == "catchphrase" and "「" in ln["line"]][-3:],
        "notes": [ln for ln in notes if ln["trait"] != "catchphrase"][-4:],
        "stage": {"from": {"key": stage0, "name": STAGE_NAME[stage0], "cm": STAGE_HEIGHT[stage0]},
                  "to": {"key": stage1, "name": STAGE_NAME[stage1], "cm": STAGE_HEIGHT[stage1]}},
        "people": people,
        "user": name,
    }
    data["letter"] = letter(data)
    data["pose"] = _pose(data)
    return data


_GROW = {
    "boldness": "我现在敢先猜了。猜错了也没那么怕。",
    "stubbornness": "我现在会说「可是」了。",
    "humor": "我好像会说一点好笑的话了。一点。",
    "talkativeness": "我话变多了一点。就一点。",
}


def letter(d: dict) -> list[str]:
    """他写给你的几句话。只用记录里有的事，挑写好的句子拼起来（他的口气：短、慢、不讨好、不煽情）"""
    out: list[str] = []
    span = "三十天" if not d["preview"] else ("今天是第一天" if d["span"] <= 1 else f"{_cn(d['span'])}天")
    out.append(f"{span}。你来了 {d['days']} 天。" if d["days"] else f"{span}。")
    if d["days"] and d["days"] < d["span"] // 3:
        out.append("好些天你没来。我在窗边坐着看雪。没关系。")
    elif d["days"] and d["days"] < d["span"] * 2 // 3:
        out.append("有几天你没来。我在窗边坐着看雪。没关系。")
    L = d["learned"]
    if len(L) >= 2:
        out.append(f"我学会了 {len(L)} 样东西。最难的是「{L[0]['title']}」。")
    elif L:
        out.append(f"我学会了「{L[0]['title']}」。")
    if d["best_quote"]:
        out.append(f"你说「{_clause(d['best_quote']['text'], 24)}」的时候，我一下就懂了。我抄在本子里了。")
    elif L:
        out.append("你讲的话，我都记在本子里了。")
    if d["dodged"]:
        out.append(f"以前我以为{_clip(d['dodged']['belief'].rstrip('。'), 18)}。现在不这么想了。")
    up = max(d["traits"], key=lambda t: t["to"] - t["from"])
    if up["to"] - up["from"] >= 0.03:
        out.append(_GROW[up["id"]])
    if d["catchphrases"]:
        out.append(f"我还学会了你说「{d['catchphrases'][-1].rstrip('。')}」。")
    if d["stage"]["to"]["cm"] > d["stage"]["from"]["cm"]:
        out.append(f"我长高了 {d['stage']['to']['cm'] - d['stage']['from']['cm']} 厘米。门框上划了一道。")
    if len(out) <= 1:
        out.append("这些天没学什么新东西。我把以前学的又想了一遍。")
    out.append("下一个三十天，你想教我什么。")
    return out


def _clause(s: str, n: int) -> str:
    """引一句话：先按分号 / 句号断，取第一分句；还长就按逗号再断；实在太长才截"""
    import re
    s = s.strip()
    for sep in (r"[；;。！？!?]", r"[，,]"):
        if len(s) <= n:
            break
        s = re.split(sep, s)[0] or s
    return _clip(s, n)


def _clip(s: str, n: int) -> str:
    s = s.strip().rstrip("。")
    return s if len(s) <= n else s[: n - 1] + "……"


def _cn(n: int) -> str:
    """1–30 写成中文（他写字的样子）"""
    D = "零一二三四五六七八九"
    if n < 10:
        return D[n]
    if n < 20:
        return "十" + (D[n % 10] if n % 10 else "")
    return D[n // 10] + "十" + (D[n % 10] if n % 10 else "")


def _pose(d: dict) -> str:
    if d["learned"] and d["best_quote"]:
        return "book"
    up = max(d["traits"], key=lambda t: t["to"] - t["from"])
    return {"boldness": "raise", "stubbornness": "point", "humor": "aha", "talkativeness": "aha"}.get(up["id"], "shy") \
        if up["to"] - up["from"] >= 0.03 else "shy"


# ---------- 定稿、列表 ----------

def ensure(kid: int) -> None:
    """满了的期还没定稿的，定稿（只看最近 3 期，太早的不补）"""
    m = completed(kid)
    if m <= 0:
        return
    with db.conn() as c:
        have = {r[0] for r in c.execute("select n from growth_report where kanshan_id=?", (kid,))}
    for n in range(max(1, m - 2), m + 1):
        if n not in have:
            d = build(kid, n)
            with db.conn() as c:
                c.execute("insert or ignore into growth_report(kanshan_id, n, data, made_at) values(?,?,?,?)",
                          (kid, n, json.dumps(d, ensure_ascii=False), db.now()))


def listing(kid: int) -> dict:
    ensure(kid)
    with db.conn() as c:
        rows = c.execute("select n, data, seen_at from growth_report where kanshan_id=? order by n desc", (kid,)).fetchall()
    items = []
    for r in rows:
        d = json.loads(r["data"])
        items.append({"n": r["n"], "start": d["start"], "end": d["end"], "learned": len(d["learned"]),
                      "days": d["days"], "seen": bool(r["seen_at"])})
    born = _born(kid)
    m = completed(kid)
    nxt = born + dt.timedelta(days=PERIOD * (m + 1))
    return {"items": items, "unseen": sum(not x["seen"] for x in items),
            "next": {"n": m + 1, "date": nxt.isoformat(), "left": (nxt - _today(kid)).days}}


def get(kid: int, n: int) -> dict | None:
    ensure(kid)
    with db.conn() as c:
        r = c.execute("select data from growth_report where kanshan_id=? and n=?", (kid, n)).fetchone()
    return json.loads(r["data"]) if r else None


def seen(kid: int, n: int) -> None:
    with db.conn() as c:
        c.execute("update growth_report set seen_at=coalesce(seen_at, ?) where kanshan_id=? and n=?", (db.now(), kid, n))


def preview(kid: int) -> dict:
    """还没满的这一期，算到今天（评委 / 演示用，不定稿）"""
    return build(kid, completed(kid) + 1, preview=True)
