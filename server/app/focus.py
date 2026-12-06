"""冰沙漏：陪你专注（IDEAS 第五节"陪你专注"）。

窗台上一只冰做的沙漏。翻过来 = 开始一段专注（25 / 15 / 5 分钟），看山在旁边安静看书，不打扰你。
沙漏漏完，他问你："这段时间你想到什么问题了吗？"——想到的就记下来（以后进问题箱，可以拿去知乎问）。

计时在前端（按结束时刻算，切走再回来也准）；后端只记"完成了一段"：时长、你记下的问题。
没漏完就停下的不记——不惩罚，也不算数。
"""

from __future__ import annotations

import datetime as dt

from . import db, diary

SCHEMA = """
create table if not exists focus_log (
  id integer primary key autoincrement,
  kanshan_id integer not null,
  day text not null,
  minutes integer not null,
  note text not null default '',
  done_at text not null
);
"""

ALLOWED = (5, 15, 25)


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _today(kid: int) -> str:
    return diary._day(diary._now(kid))  # 和日历同一个"今天"（演示时间加速也跟着走）


def summary(kid: int) -> dict:
    """今天专注了几段、多少分钟；最近记下的问题（最多 20 条，新的在前）"""
    with db.conn() as c:
        r = c.execute("select count(*), coalesce(sum(minutes), 0) from focus_log where kanshan_id=? and day=?", (kid, _today(kid))).fetchone()
        total = c.execute("select count(*), coalesce(sum(minutes), 0) from focus_log where kanshan_id=?", (kid,)).fetchone()
        notes = c.execute(
            "select note, minutes, day from focus_log where kanshan_id=? and note != '' order by id desc limit 20", (kid,)
        ).fetchall()
    return {
        "today": {"sessions": r[0], "minutes": r[1]},
        "all": {"sessions": total[0], "minutes": total[1]},
        "notes": [{"text": n[0], "minutes": n[1], "day": n[2]} for n in notes],
    }


def _line(minutes: int, sessions: int, note: str) -> str:
    """看山说的一句（人写的）"""
    if note:
        return "我记下来了。这个问题我也想知道。"
    if sessions >= 3:
        return f"今天第 {sessions} 次了。你好厉害。我书都看完一本了。"
    if minutes >= 25:
        return "沙漏漏完了。你一直没抬头。"
    if minutes >= 15:
        return "漏完了。我刚好看完一章。"
    return "五分钟也算。你歇一会儿吧。"


def done(kid: int, minutes: int, note: str = "") -> dict:
    if minutes not in ALLOWED:
        raise ValueError("沙漏只有 5、15、25 分钟三种。")
    note = (note or "").strip()[:120]
    with db.conn() as c:
        c.execute("insert into focus_log(kanshan_id, day, minutes, note, done_at) values(?,?,?,?,?)",
                  (kid, _today(kid), minutes, note, dt.datetime.now().isoformat(timespec="seconds")))
    diary.log(kid, "focus", str(minutes))
    s = summary(kid)
    return {"line": _line(minutes, s["today"]["sessions"], note), **s}
