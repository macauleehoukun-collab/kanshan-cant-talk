"""SQLite 存储。表结构按计划书第六部分第 9 章逐步补，现在只有用户、看山和对话。"""
from __future__ import annotations

import datetime as dt
import json
import sqlite3
from contextlib import contextmanager

from .config import settings

SCHEMA = """
create table if not exists users(
  id integer primary key, name text not null, age_mode text not null default 'adult',
  native_lang text not null default 'zh', created_at text not null);
create table if not exists kanshan(
  id integer primary key, user_id integer not null references users(id),
  life_stage text not null, traits text not null, catchphrases text not null,
  vocab text not null, learned_concepts text not null, core_memories text not null,
  created_at text not null, last_seen_at text);
create table if not exists messages(
  id integer primary key autoincrement, kanshan_id integer not null references kanshan(id),
  role text not null, content text not null, meta text, created_at text not null);
"""

DEMO_KANSHAN_ID = 1


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


@contextmanager
def conn():
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(settings.db_path)
    c.row_factory = sqlite3.Row
    try:
        yield c
        c.commit()
    finally:
        c.close()


def init() -> None:
    with conn() as c:
        c.executescript(SCHEMA)
        if c.execute("select 1 from kanshan where id=?", (DEMO_KANSHAN_ID,)).fetchone():
            return
        # 评委通道用的演示看山：少年阶段（2026-11-24 定，见 docs/PLAN.md；计划书原定童年后期，台词上限太紧）
        c.execute("insert into users(id,name,age_mode,created_at) values(1,'小舟','adult',?)", (now(),))
        c.execute(
            "insert into kanshan(id,user_id,life_stage,traits,catchphrases,vocab,learned_concepts,core_memories,created_at)"
            " values(?,?,?,?,?,?,?,?,?)",
            (
                DEMO_KANSHAN_ID, 1, "teen",
                json.dumps({"boldness": 0.45, "stubbornness": 0.55, "humor": 0.3, "talkativeness": 0.2}),
                json.dumps(["我想想。"], ensure_ascii=False),
                json.dumps({"en": ["snow", "fish", "ice", "cold", "hello", "welcome", "bear", "book", "museum", "music"],
                            "ja": ["ゆき", "さかな"]}, ensure_ascii=False),
                json.dumps(["冰浮在水面上", "北极熊的毛是透明的"], ensure_ascii=False),
                json.dumps(["第一次说出的词是“雪”", "第一次见面那天在下雪"], ensure_ascii=False),
                now(),
            ),
        )


def _kanshan_row(r: sqlite3.Row) -> dict:
    d = dict(r)
    for k in ("traits", "catchphrases", "vocab", "learned_concepts", "core_memories"):
        d[k] = json.loads(d[k])
    return d


def get_state(kid: int) -> tuple[dict, dict] | None:
    with conn() as c:
        k = c.execute("select * from kanshan where id=?", (kid,)).fetchone()
        if not k:
            return None
        u = c.execute("select * from users where id=?", (k["user_id"],)).fetchone()
        return _kanshan_row(k), dict(u)


def update_state(kid: int, *, life_stage: str | None = None, age_mode: str | None = None,
                 user_name: str | None = None) -> None:
    with conn() as c:
        if life_stage:
            c.execute("update kanshan set life_stage=? where id=?", (life_stage, kid))
        uid = c.execute("select user_id from kanshan where id=?", (kid,)).fetchone()["user_id"]
        if age_mode:
            c.execute("update users set age_mode=? where id=?", (age_mode, uid))
        if user_name:
            c.execute("update users set name=? where id=?", (user_name, uid))


def add_message(kid: int, role: str, content: dict | str, meta: dict | None = None) -> None:
    with conn() as c:
        c.execute(
            "insert into messages(kanshan_id,role,content,meta,created_at) values(?,?,?,?,?)",
            (kid, role, json.dumps(content, ensure_ascii=False) if isinstance(content, dict) else content,
             json.dumps(meta, ensure_ascii=False) if meta else None, now()),
        )
        c.execute("update kanshan set last_seen_at=? where id=?", (now(), kid))


def touch(kid: int) -> None:
    """记下"用户来过"（打开 App、发消息都算）"""
    with conn() as c:
        c.execute("update kanshan set last_seen_at=? where id=?", (now(), kid))


def recent_messages(kid: int, limit: int = 20) -> list[dict]:
    with conn() as c:
        rows = c.execute(
            "select role,content,created_at from messages where kanshan_id=? order by id desc limit ?", (kid, limit)
        ).fetchall()
    out = []
    for r in reversed(rows):
        if r["role"] == "user":
            out.append({"role": "user", "text": r["content"], "at": r["created_at"]})
        else:
            out.append({"role": "kanshan", "reply": json.loads(r["content"]), "at": r["created_at"]})
    return out


def clear_messages(kid: int) -> None:
    with conn() as c:
        c.execute("delete from messages where kanshan_id=?", (kid,))
