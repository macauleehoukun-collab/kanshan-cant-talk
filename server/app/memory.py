"""看山记得多牢：每学会一课就是一张 FSRS 记忆卡（docs/PRODUCT.md 痛点 1：学了就忘）。

用开源的 FSRS（open-spaced-repetition/py-fsrs，MIT）算"他现在还想得起来的概率"：
- 学会那一刻 = 第一次复习（Good）
- 冰窟里帮他想起来 = 又复习了一次：一次就想起来 Good，提示了才想起来 Hard，最后还是你告诉他的 Again
- 不显示百分比（PRODUCT 第五节），只分三档：记得很牢 / 有点模糊 / 快忘了

演示账号可以"拨快时钟"（?demo=1 的设置里："过了一周"），让评委不用真的等一周就能看到他开始忘。
"""
from __future__ import annotations

import datetime as dt
import json

from fsrs import Card, Rating, Scheduler

from . import db

SCHEMA = """
create table if not exists lesson_memory(
  kanshan_id integer not null, lesson_id text not null,
  card text not null,                  -- FSRS Card.to_dict()
  reviews integer not null default 1,  -- 复习过几次（学会那次算一次）
  lapses integer not null default 0,   -- 想不起来、要你告诉他的次数
  primary key(kanshan_id, lesson_id));
create table if not exists memory_clock(
  kanshan_id integer primary key, offset_days real not null default 0);
"""

# 学一样东西本来就不需要几个月后的提醒；把期望留存率定高一点，几天不碰就会开始模糊
_sched = Scheduler(desired_retention=0.9, enable_fuzzing=False)

# 三档的分界（想得起来的概率）
CLEAR, FADING = 0.9, 0.75  # 学会一次：2 天后开始模糊，两周左右快忘了
LEVEL_NAME = {"clear": "记得很牢", "fading": "有点模糊", "faint": "快忘了"}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
    from . import diary  # 复习、学会都要记进日历的活动里
    diary.init()


def clock(kid: int) -> dt.datetime:
    """看山的"现在"：真实时间 + 演示拨快的天数"""
    with db.conn() as c:
        r = c.execute("select offset_days from memory_clock where kanshan_id=?", (kid,)).fetchone()
    off = r["offset_days"] if r else 0.0
    return dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=off)


def advance(kid: int, days: float) -> float:
    """演示：把时钟往后拨。返回现在一共拨了多少天"""
    with db.conn() as c:
        c.execute("insert into memory_clock(kanshan_id, offset_days) values(?, ?) "
                  "on conflict(kanshan_id) do update set offset_days = offset_days + excluded.offset_days", (kid, days))
        return c.execute("select offset_days from memory_clock where kanshan_id=?", (kid,)).fetchone()["offset_days"]


def reset_clock(kid: int) -> None:
    with db.conn() as c:
        c.execute("delete from memory_clock where kanshan_id=?", (kid,))


def _parse_time(s: str | None) -> dt.datetime:
    if not s:
        return dt.datetime.now(dt.timezone.utc)
    t = dt.datetime.fromisoformat(s)
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def learn(kid: int, lid: str, at: str | None = None) -> None:
    """学会了：建一张卡，学会那一刻算第一次复习"""
    when = _parse_time(at) if at else clock(kid)
    card, _ = _sched.review_card(Card(), Rating.Good, review_datetime=when)
    with db.conn() as c:
        c.execute("insert or replace into lesson_memory(kanshan_id, lesson_id, card, reviews, lapses) values(?,?,?,1,0)",
                  (kid, lid, json.dumps(card.to_dict())))


def drop(kid: int, lid: str) -> None:
    with db.conn() as c:
        c.execute("delete from lesson_memory where kanshan_id=? and lesson_id=?", (kid, lid))


def _rows(kid: int) -> dict[str, dict]:
    with db.conn() as c:
        rows = c.execute("select * from lesson_memory where kanshan_id=?", (kid,)).fetchall()
    return {r["lesson_id"]: dict(r) for r in rows}


def _ensure(kid: int, learned: list[dict]) -> dict[str, dict]:
    """以前学会、还没有记忆卡的课（这个功能上线前学的）：按学会的时间补一张"""
    rows = _rows(kid)
    missing = [l for l in learned if l["id"] not in rows]
    for l in missing:
        learn(kid, l["id"], l.get("learned_at"))
    return _rows(kid) if missing else rows


def level_of(r: float) -> str:
    return "clear" if r >= CLEAR else "fading" if r >= FADING else "faint"


def status(kid: int, learned: list[dict]) -> list[dict]:
    """每一课现在记得多牢（learned = lesson.notebook() 的条目）。按最快忘的排在前面"""
    rows = _ensure(kid, learned)
    now = clock(kid)
    out = []
    for l in learned:
        row = rows.get(l["id"])
        if not row:
            continue
        card = Card.from_dict(json.loads(row["card"]))
        r = float(_sched.get_card_retrievability(card, current_datetime=now))
        lvl = level_of(r)
        out.append({"id": l["id"], "title": l["title"], "item": l.get("item"), "level": lvl,
                    "level_name": LEVEL_NAME[lvl], "r": round(r, 3),
                    "reviews": row["reviews"], "lapses": row["lapses"]})
    out.sort(key=lambda x: x["r"])
    return out


def review(kid: int, lid: str, how: str) -> dict:
    """冰窟里复习了一次。how: good（一次就想起来）/ hard（提示后想起来）/ again（你告诉他的）"""
    rating = {"good": Rating.Good, "hard": Rating.Hard, "again": Rating.Again}[how]
    rows = _rows(kid)
    if lid not in rows:
        learn(kid, lid)
        rows = _rows(kid)
    row = rows[lid]
    now = clock(kid)
    before = float(_sched.get_card_retrievability(Card.from_dict(json.loads(row["card"])), current_datetime=now))
    card, _ = _sched.review_card(Card.from_dict(json.loads(row["card"])), rating, review_datetime=now)
    with db.conn() as c:
        c.execute("update lesson_memory set card=?, reviews=reviews+1, lapses=lapses+? where kanshan_id=? and lesson_id=?",
                  (json.dumps(card.to_dict()), 1 if how == "again" else 0, kid, lid))
    from . import diary  # 日历上"这一周复习了几次"
    diary.log(kid, "review", lid)
    return {"before": level_of(before), "after": "clear"}
