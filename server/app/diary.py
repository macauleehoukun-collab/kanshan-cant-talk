"""冰屋墙上的日历 + 家长看的"这一周"（docs/PRODUCT.md 第七节 #3 #4）。

- 来过的日子：打开一次记一天（按看山的时钟走，演示拨快时间时日历也跟着走）
- 这一周：学会了什么、复习了几次、外语、冰钓留下的瓶子、卡住最多的那一课
日期按北京时间分天（比赛在国内）。
"""
from __future__ import annotations

import datetime as dt
import json

from . import db

SCHEMA = """
create table if not exists visit_day(
  kanshan_id integer not null, day text not null, first_at text not null,
  primary key(kanshan_id, day));
create table if not exists activity(
  id integer primary key autoincrement, kanshan_id integer not null,
  kind text not null,                  -- learn / review / lang / keep / clear
  ref text not null, at text not null, day text not null);
create index if not exists activity_k on activity(kanshan_id, day);
"""

CN = dt.timezone(dt.timedelta(hours=8))


def _now(kid: int) -> dt.datetime:
    from .memory import clock  # 演示拨快的时钟
    return clock(kid).astimezone(CN)


def _day(t: dt.datetime) -> str:
    return t.astimezone(CN).date().isoformat()


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        empty = c.execute("select count(*) from activity").fetchone()[0] == 0
    if empty:
        _backfill()


def _backfill() -> None:
    """第一次建表：从已有记录里补出以前的活动（只补一次）"""
    rows: list[tuple] = []
    with db.conn() as c:
        def has(table: str) -> bool:
            return bool(c.execute("select 1 from sqlite_master where type='table' and name=?", (table,)).fetchone())
        if has("lesson_progress"):
            rows += [(r[0], "learn", r[1], r[2]) for r in c.execute(
                "select kanshan_id, lesson_id, learned_at from lesson_progress where learned_at is not null")]
        if has("lang_progress"):
            rows += [(r[0], "lang", r[1], r[2]) for r in c.execute(
                "select kanshan_id, deck_id, learned_at from lang_progress where learned_at is not null")]
        if has("fish_log"):
            rows += [(r[0], "keep", r[1], r[2]) for r in c.execute(
                "select kanshan_id, item_id, at from fish_log where status='kept'")]
        if has("level_result"):
            rows += [(r[0], "clear", r[1], r[2]) for r in c.execute(
                "select kanshan_id, level_id, cleared_at from level_result where cleared_at is not null")]
        for kid, kind, ref, at in rows:
            t = dt.datetime.fromisoformat(at)
            t = t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)
            c.execute("insert into activity(kanshan_id, kind, ref, at, day) values(?,?,?,?,?)", (kid, kind, ref, at, _day(t)))
            c.execute("insert or ignore into visit_day(kanshan_id, day, first_at) values(?,?,?)", (kid, _day(t), at))


def log(kid: int, kind: str, ref: str) -> None:
    t = _now(kid)
    with db.conn() as c:
        c.execute("insert into activity(kanshan_id, kind, ref, at, day) values(?,?,?,?,?)",
                  (kid, kind, ref, t.isoformat(timespec="seconds"), _day(t)))
        c.execute("insert or ignore into visit_day(kanshan_id, day, first_at) values(?,?,?)",
                  (kid, _day(t), t.isoformat(timespec="seconds")))
    if kind in LOOT:  # 12-07：各个玩法做成一件事，口袋里就多一点鱼 / 玩具（喂他、陪他玩用），可以重复拿
        from . import care
        care.give_safe(kid, **LOOT[kind])


# 做成一件事 → 口袋里放什么（闯关、雾海、冰窟在各自结算里给，因为它们每打一次都给，不只第一次）
LOOT: dict[str, dict] = {
    "learn": {"fish": 1, "toy": 1}, "lang": {"fish": 1, "toy": 1}, "court": {"fish": 1, "toy": 1},
    "review": {"fish": 1}, "paper": {"fish": 1}, "keep": {"fish": 1}, "focus": {"fish": 1},
    "ledger": {"fish": 1}, "street": {"fish": 1}, "fogsea_word": {"fish": 1},
    "meme": {"toy": 1}, "occasion": {"toy": 1},
}


def visit(kid: int) -> dict:
    """打开一次：今天记一天。返回今天是不是第一次来、连续几天"""
    t = _now(kid)
    with db.conn() as c:
        cur = c.execute("insert or ignore into visit_day(kanshan_id, day, first_at) values(?,?,?)",
                        (kid, _day(t), t.isoformat(timespec="seconds")))
        first = cur.rowcount == 1
    return {"first_today": first, **_streak(kid)}


def _days(kid: int) -> set[str]:
    with db.conn() as c:
        return {r[0] for r in c.execute("select day from visit_day where kanshan_id=?", (kid,))}


def _streak(kid: int) -> dict:
    days = _days(kid)
    today = _now(kid).date()
    # 今天还没来也不算断：从今天或昨天往回数
    d = today if today.isoformat() in days else today - dt.timedelta(days=1)
    n = 0
    while d.isoformat() in days:
        n += 1
        d -= dt.timedelta(days=1)
    best = run = 0
    prev = None
    for s in sorted(days):
        cur = dt.date.fromisoformat(s)
        run = run + 1 if prev and (cur - prev).days == 1 else 1
        best = max(best, run)
        prev = cur
    return {"streak": n, "best": best, "total": len(days)}


def week(kid: int) -> dict:
    """最近 7 天（含今天）：给家长看的一页"""
    from .language import DECKS, LANGS
    from .lesson import LESSONS
    deck_title = {f"{lg}.{d['id']}": f"{LANGS[lg]['name']} · {d['title']}" for lg in LANGS for d in DECKS}
    today = _now(kid).date()
    since = (today - dt.timedelta(days=6)).isoformat()
    with db.conn() as c:
        acts = c.execute("select kind, ref, day from activity where kanshan_id=? and day>=? order by at",
                         (kid, since)).fetchall()
        days = [r[0] for r in c.execute("select day from visit_day where kanshan_id=? and day>=?", (kid, since))]
        stuck_rows = c.execute(
            "select lesson_id, slips, dodged from lesson_progress where kanshan_id=? and slips>0 order by slips desc",
            (kid,)).fetchall() if _has_col(c, "lesson_progress", "slips") else []
    learned, langs, seen = [], [], set()
    for k, ref, _ in acts:
        if k == "learn" and ref in LESSONS and ref not in seen:
            seen.add(ref)
            learned.append({"id": ref, "title": LESSONS[ref]["title"], "subject": LESSONS[ref]["subject"]})
        elif k == "lang" and ref not in seen:
            seen.add(ref)
            langs.append(deck_title.get(ref, ref))
    stuck = None
    for r in stuck_rows:
        if r["lesson_id"] in LESSONS:
            dodged = json.loads(r["dodged"] or "[]")
            stuck = {"title": LESSONS[r["lesson_id"]]["title"], "slips": r["slips"], "belief": dodged[0] if dodged else None}
            break
    return {
        "since": since, "today": today.isoformat(),
        "days": len(set(days)),
        "learned": learned,
        "reviews": sum(k == "review" for k, _, _ in acts),
        "langs": langs,
        "kept": sum(k == "keep" for k, _, _ in acts),
        "stuck": stuck,
        "court": [ref for k, ref, _ in acts if k == "court"],
    }


def _has_col(c, table: str, col: str) -> bool:
    return any(r[1] == col for r in c.execute(f"pragma table_info({table})"))


def month(kid: int, ym: str | None = None) -> dict:
    """日历上一个月：来过的日子画雪花"""
    today = _now(kid).date()
    if ym:
        y, m = (int(x) for x in ym.split("-"))
    else:
        y, m = today.year, today.month
    first = dt.date(y, m, 1)
    nxt = dt.date(y + (m == 12), m % 12 + 1, 1)
    days = sorted(d for d in _days(kid) if first.isoformat() <= d < nxt.isoformat())
    return {"year": y, "month": m, "first_weekday": first.isoweekday() % 7, "length": (nxt - first).days,
            "today": today.isoformat(), "visited": [int(d[-2:]) for d in days]}


def overview(kid: int, ym: str | None = None) -> dict:
    return {**month(kid, ym), **_streak(kid), "week": week(kid)}
