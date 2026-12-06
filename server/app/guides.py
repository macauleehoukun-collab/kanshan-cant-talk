"""新手引导看过没有（用户 2026-11-27 深夜："每点进一个新功能都要介绍一下……适用整个项目全局"）。

每个板块第一次打开时前端放一段引导，看过就记在这里（跟着这只看山走，换设备也不会再出一遍）；设置里能"重看"。
"""
from __future__ import annotations

import re

from . import db

SCHEMA = """
create table if not exists guide_seen (
    kanshan_id integer not null,
    guide_id text not null,
    seen_at text not null,
    primary key (kanshan_id, guide_id)
);
"""

_ID = re.compile(r"^[a-z][a-z0-9_-]{0,40}$")


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def seen(kid: int) -> list[str]:
    with db.conn() as c:
        return [r[0] for r in c.execute("select guide_id from guide_seen where kanshan_id=?", (kid,)).fetchall()]


def mark(kid: int, gid: str) -> list[str]:
    if not _ID.match(gid):
        raise ValueError("bad guide id")
    with db.conn() as c:
        c.execute("insert or ignore into guide_seen(kanshan_id, guide_id, seen_at) values(?,?,?)", (kid, gid, db.now()))
    return seen(kid)


def reset(kid: int) -> list[str]:
    with db.conn() as c:
        c.execute("delete from guide_seen where kanshan_id=?", (kid,))
    return []
