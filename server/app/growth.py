"""看山慢慢长大（计划书 5.2：相处天数 + 里程碑，永不退步）。

**睡一觉长大**：只在每天第一次来的时候结算（visit 里调），所以长高总发生在"今天早上"——
那天的"第 N 天"开场动画里身高尺往上涨、写新阶段名。一天最多长一格。

条件（和计划书的差别：串门还没做，"串门 1 次"换成"见过一位外国朋友"；
"三门语言各 L2"换成"两门外语各学会两组"——现在只有英语、日语）：
  刚来 → 幼年：第 2 天起，教会他第一样东西
  幼年 → 童年：7 天，学会 20 样
  童年 → 少年：30 天，读过 10 份报纸，见过一位外国朋友
  少年 → 青年：90 天，学会 100 样
  青年 → 成年礼：180 天，两门外语各学会两组
"学会的东西" = 学会的课 + 外语里教会的词 + 他自己记下的词和道理。
"""
from __future__ import annotations

import json

from . import db, diary
from .persona.stages import STAGE_HEIGHT, STAGE_NAME, STAGES

SCHEMA = """
create table if not exists growth_log(
  kanshan_id integer not null, stage text not null,
  day text not null, at text not null,
  primary key(kanshan_id, stage));
"""

NEED: dict[str, dict] = {
    "infant": {"days": 2, "items": 1},
    "child": {"days": 7, "items": 20},
    "teen": {"days": 30, "papers": 10, "friends": 1},
    "youth": {"days": 90, "items": 100},
    "adult": {"days": 180, "langs": 2},
}
LABEL = {"days": "一起过的天数", "items": "学会的东西", "papers": "读过的报纸", "friends": "见过的外国朋友", "langs": "学会两组的外语"}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _has(c, table: str) -> bool:
    return bool(c.execute("select 1 from sqlite_master where type='table' and name=?", (table,)).fetchone())


def counts(kid: int) -> dict:
    with db.conn() as c:
        k = c.execute("select vocab, learned_concepts from kanshan where id=?", (kid,)).fetchone()
        vocab = json.loads(k["vocab"] or "{}") if k else {}
        concepts = json.loads(k["learned_concepts"] or "[]") if k else []
        items = sum(len(v) for v in vocab.values()) + len(concepts)
        if _has(c, "lesson_progress"):
            items += c.execute("select count(*) from lesson_progress where kanshan_id=? and status='learned'", (kid,)).fetchone()[0]
        friends = langs = 0
        if _has(c, "lang_progress"):
            rows = c.execute("select deck_id, status, taught from lang_progress where kanshan_id=?", (kid,)).fetchall()
            items += sum(len(json.loads(r["taught"] or "{}")) for r in rows)
            friends = len({r["deck_id"].split(".")[0] for r in rows})
            done: dict[str, int] = {}
            for r in rows:
                if r["status"] == "learned":
                    lg = r["deck_id"].split(".")[0]
                    done[lg] = done.get(lg, 0) + 1
            langs = sum(1 for n in done.values() if n >= 2)
        papers = 0
        if _has(c, "paper"):
            papers = c.execute("select count(*) from paper where kanshan_id=? and status in ('read','fixed')", (kid,)).fetchone()[0]
    return {"days": diary._streak(kid)["total"], "items": items, "papers": papers, "friends": friends, "langs": langs}


def _next(stage: str) -> str | None:
    i = STAGES.index(stage)
    return STAGES[i + 1] if i + 1 < len(STAGES) else None


def progress(kid: int, stage: str, have: dict | None = None) -> dict | None:
    """下一格还差什么（开场动画身高尺底下那几格）"""
    nxt = _next(stage)
    if not nxt:
        return None
    have = have or counts(kid)
    need = NEED[nxt]
    return {
        "stage": nxt, "name": STAGE_NAME[nxt], "cm": STAGE_HEIGHT[nxt],
        "need": [{"key": k, "label": LABEL[k], "have": min(have[k], v), "need": v} for k, v in need.items()],
    }


def check(kid: int) -> dict | None:
    """每天第一次来时调：够了就长一格（永不退步）。返回 {from, to, ...} 或 None"""
    with db.conn() as c:
        stage = c.execute("select life_stage from kanshan where id=?", (kid,)).fetchone()["life_stage"]
    nxt = _next(stage)
    if not nxt:
        return None
    have = counts(kid)
    if any(have[k] < v for k, v in NEED[nxt].items()):
        return None
    t = diary._now(kid)
    with db.conn() as c:
        c.execute("update kanshan set life_stage=? where id=?", (nxt, kid))
        c.execute("insert or replace into growth_log(kanshan_id, stage, day, at) values(?,?,?,?)",
                  (kid, nxt, diary._day(t), t.isoformat(timespec="seconds")))
    return {"from": stage, "from_name": STAGE_NAME[stage], "from_cm": STAGE_HEIGHT[stage],
            "to": nxt, "to_name": STAGE_NAME[nxt], "to_cm": STAGE_HEIGHT[nxt]}


def history(kid: int) -> list[dict]:
    with db.conn() as c:
        if not _has(c, "growth_log"):
            return []
        return [{"stage": r["stage"], "name": STAGE_NAME[r["stage"]], "cm": STAGE_HEIGHT[r["stage"]], "day": r["day"]}
                for r in c.execute("select * from growth_log where kanshan_id=? order by at, rowid", (kid,))]


def today(kid: int, grew: dict | None) -> dict:
    """开场动画要的全部：第几天、最近 7 天来没来、今天长没长、下一格还差什么"""
    import datetime as dt
    days = diary._days(kid)
    now = diary._now(kid).date()
    strip = []
    for off in range(-5, 3):
        d = now + dt.timedelta(days=off)
        strip.append({"day": d.isoformat(), "dom": d.day, "dow": d.weekday(), "came": d.isoformat() in days, "today": off == 0})
    with db.conn() as c:
        stage = c.execute("select life_stage from kanshan where id=?", (kid,)).fetchone()["life_stage"]
    st = diary._streak(kid)
    return {"n": st["total"], "streak": st["streak"], "date": now.isoformat(), "strip": strip,
            "stage": stage, "stage_name": STAGE_NAME[stage], "cm": STAGE_HEIGHT[stage],
            "grew": grew, "next": progress(kid, stage)}
