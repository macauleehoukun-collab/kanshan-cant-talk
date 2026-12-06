"""一年里的几个日子（计划书 17、人设"年度事件"）。

- **4 月 1 日，看山的生日**（官方设定）。也是愚人节——"今天我生日。不是骗你的。……爸爸每年都不信。"
  你送他一样东西（鱼 / 围巾 / 写一句话给他）；妈妈和北极熊的信寄到信箱。那天没来，之后两天还能补过（他会说"你不在。没关系"）。
- **燕鸥小姐夏末来访**（8 月 20 日到 9 月 5 日之间你第一次来的那天）。去年她在冰屋顶上停了一晚，问他"你呢？"，他什么都没说出来。
  今年他想跟她说说——说什么，你帮他挑，选项全是**真的**：他学会的课、他会说的外语句子。她留下一张明信片。
- **你的生日**（你在日历里告诉他以后才有）。他只会你教过的词，所以写给你的卡片上是那些词拼起来的"生日快乐"；卡片寄到信箱。

每样一年一次（`occasion_log`），日子按看山的时钟算（演示模式拨快也跟着走）。
评委 / 调试时可以"提前看看那天"（preview）：只给内容，不记、不寄信。
"""
from __future__ import annotations

import datetime as dt
import json
import re

from . import db, diary

SCHEMA = """
create table if not exists occasion_log(
  kanshan_id integer not null, year integer not null, kind text not null,
  choice text, note text, at text not null,
  primary key(kanshan_id, year, kind));
create table if not exists occasion_pref(
  kanshan_id integer primary key, user_bday text);
"""

KINDS = ("ks_birthday", "tern_visit", "user_birthday")
NAME = {"ks_birthday": "看山的生日", "tern_visit": "燕鸥小姐来访", "user_birthday": "你的生日"}
_MMDD = re.compile(r"^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")

KS_GIFTS = [
    {"key": "fish", "text": "一条鱼", "sub": "刚从冰洞里钓上来的",
     "reply": "……是鱼。我最喜欢鱼。你怎么知道的。", "pose": "aha"},
    {"key": "scarf", "text": "一条围巾", "sub": "知乎蓝的，织得有点歪",
     "reply": "围巾。我围上了。……有点歪。我很喜欢。", "pose": "shy"},
    {"key": "words", "text": "写一句话给他", "sub": "他会抄在本子第一页",
     "reply": "……我念了三遍。抄在本子第一页了。", "pose": "book"},
]
USER_GIFTS = [
    {"key": "thanks", "text": "谢谢你，看山", "sub": "收下这张卡片",
     "reply": "……不用谢。你教我的词，我都用上了。", "pose": "shy"},
    {"key": "teach", "text": "教他说「生日快乐」", "sub": "明年他就会了",
     "reply": "生日……快乐。生日快乐。……我记住了。明年第一个跟你说。", "pose": "aha"},
    {"key": "hug", "text": "抱抱他", "sub": "他会僵住一秒",
     "reply": "…………（他没动。耳朵红了。）", "pose": "shy"},
]


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _today(kid: int) -> dt.date:
    return diary._now(kid).date()


def user_bday(kid: int) -> str | None:
    with db.conn() as c:
        r = c.execute("select user_bday from occasion_pref where kanshan_id=?", (kid,)).fetchone()
    return r[0] if r and r[0] else None


def set_user_bday(kid: int, mmdd: str | None) -> str | None:
    if mmdd is not None:
        mmdd = mmdd.strip()
        if not _MMDD.match(mmdd):
            raise ValueError("日子不对。")
        m, d = (int(x) for x in mmdd.split("-"))
        try:
            dt.date(2024, m, d)  # 闰年，2 月 29 日也算
        except ValueError:
            raise ValueError("这一天不存在。")
    with db.conn() as c:
        c.execute("insert into occasion_pref(kanshan_id, user_bday) values(?,?) "
                  "on conflict(kanshan_id) do update set user_bday=excluded.user_bday", (kid, mmdd))
    return mmdd


def _on(year: int, mmdd: str) -> dt.date:
    m, d = (int(x) for x in mmdd.split("-"))
    if m == 2 and d == 29:
        try:
            return dt.date(year, 2, 29)
        except ValueError:
            return dt.date(year, 2, 28)
    return dt.date(year, m, d)


def _window(kind: str, year: int, kid: int) -> tuple[dt.date, dt.date] | None:
    """这件事在这一年的哪几天里会发生（第一天是正日子）"""
    if kind == "ks_birthday":
        d = dt.date(year, 4, 1)
        return d, d + dt.timedelta(days=2)
    if kind == "tern_visit":
        return dt.date(year, 8, 20), dt.date(year, 9, 5)
    if kind == "user_birthday":
        b = user_bday(kid)
        if not b:
            return None
        d = _on(year, b)
        return d, d + dt.timedelta(days=2)
    return None


def _done(kid: int, year: int, kind: str) -> bool:
    with db.conn() as c:
        return c.execute("select 1 from occasion_log where kanshan_id=? and year=? and kind=?", (kid, year, kind)).fetchone() is not None


def _user_name(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("name") if st else None) or "你"


def _first_year(kid: int) -> int:
    with db.conn() as c:
        r = c.execute("select min(day) from visit_day where kanshan_id=?", (kid,)).fetchone()
    return int(r[0][:4]) if r and r[0] else _today(kid).year


# ---------- 每件事的内容（只用真的数据） ----------

def _things_he_learned(kid: int) -> list[dict]:
    """燕鸥小姐问"你呢？"时他能说的：学会的课（最近的在前）+ 会说的外语句子"""
    from .language import LANGS, SAY, learned_decks
    from .lesson import LESSONS
    out = []
    with db.conn() as c:
        rows = c.execute("select lesson_id from lesson_progress where kanshan_id=? and learned_at is not null order by learned_at desc",
                         (kid,)).fetchall()
    for r in rows[:2]:
        l = LESSONS.get(r[0])
        if not l:
            continue
        core = next((p for p in l["points"] if p.get("core")), l["points"][0])
        out.append({"key": f"lesson:{l['id']}", "text": f"我学会了：{l['title']}", "sub": core["text"],
                    "say": f"我学会了一件事：{core['text']}。是{{name}}教我的。",
                    "tern": "……你以前不是这样的。你以前只会看着我。"})
    for d in learned_decks(kid):
        did = d["deck"]
        s = SAY.get(did)
        if not s:
            continue
        lang = did.split(".")[0]
        out.append({"key": f"lang:{did}", "text": f"用{LANGS[lang]['name']}跟她说一句", "sub": s["show"],
                    "say": s["show"], "tern": f"{s['reply'][0]}（{s['reply'][1]}）你会说{LANGS[lang]['name']}了！"})
        if len(out) >= 3:
            break
    return out[:3]


def _his_words(kid: int) -> list[str]:
    """他会的外语短句（给你的生日卡用）：只用你教过的"""
    from .language import SAY, learned_decks
    got = []
    for d in learned_decks(kid):
        did = d["deck"]
        if did in SAY:
            got.append(SAY[did]["show"])
    return got[:2]


def _content(kid: int, kind: str, late: bool, year: int) -> dict:
    name = _user_name(kid)
    if kind == "ks_birthday":
        n = year - _first_year(kid) + 1
        lines = (["前两天是我生日。", "……你不在。没关系，蛋糕我给你留了一块。"] if late else
                 ["今天我生日。不是骗你的。", "……爸爸每年都不信。"])
        return {"kind": kind, "title": "生日", "en": "HAPPY BIRTHDAY", "ghost": "04.01", "hero": "/kanshan/pose/birthday.webp",
                "count": f"和{name}过的第 {n} 个生日", "lines": lines, "ask": "送他什么？",
                "options": [{k: g[k] for k in ("key", "text", "sub")} for g in KS_GIFTS], "write": "words"}
    if kind == "tern_visit":
        things = _things_he_learned(kid)
        lines = ["燕鸥小姐落在冰屋顶上了。", "去年她问我「你呢？」，我什么都没说出来。", "今年……我想跟她说说。说哪个？"]
        opts = [{k: t[k] for k in ("key", "text", "sub")} for t in things]
        if not opts:
            opts = [{"key": "nothing", "text": "「我还在学」", "sub": "他还没学会什么，就照实说"}]
        return {"kind": kind, "title": "夏末", "en": "SHE IS BACK", "ghost": "TERN", "hero": "/visitors/tern_quiz.webp", "heroClass": "wide",
                "count": "燕鸥小姐一年来一次", "lines": lines, "ask": "让他先说哪一件？", "options": opts}
    if kind == "user_birthday":
        words = _his_words(kid)
        card = (" ".join(words) + "……" if words else "") + f"{name}，生日快乐。"
        lines = ["今天是你的生日。", "我写了一张卡片。我不会说「生日快乐」的外语，就用了你教过的词。" if words else "我写了一张卡片。字有点歪。"]
        return {"kind": kind, "title": "你的生日", "en": "FOR YOU", "ghost": "CARD", "hero": "/kanshan/pose/book.webp",
                "count": "他记得", "lines": lines, "card": card, "ask": "收下卡片",
                "options": [{k: g[k] for k in ("key", "text", "sub")} for g in USER_GIFTS]}
    raise ValueError(kind)


def _pending(kid: int, today: dt.date) -> tuple[str, bool] | None:
    for kind in KINDS:
        w = _window(kind, today.year, kid)
        if w and w[0] <= today <= w[1] and not _done(kid, today.year, kind):
            return kind, today > w[0] and kind != "tern_visit"
    return None


def upcoming(kid: int) -> list[dict]:
    """日历上：接下来的几个日子还有几天"""
    today = _today(kid)
    out = []
    for kind in KINDS:
        best = None
        for y in (today.year, today.year + 1):
            w = _window(kind, y, kid)
            if w and w[1] >= today:
                best = w
                break
        if not best:
            continue
        start = best[0]
        out.append({"kind": kind, "name": NAME[kind], "date": start.isoformat(), "days": max(0, (start - today).days),
                    "now": best[0] <= today <= best[1]})
    out.sort(key=lambda x: x["days"])
    return out


def today(kid: int, preview: str | None = None) -> dict:
    t = _today(kid)
    ev = None
    if preview in KINDS:
        if preview == "user_birthday" and not user_bday(kid):
            ev = None
        else:
            ev = _content(kid, preview, False, t.year) | {"preview": True}
    else:
        p = _pending(kid, t)
        if p:
            ev = _content(kid, p[0], p[1], t.year) | {"preview": False}
    return {"event": ev, "upcoming": upcoming(kid), "user_bday": user_bday(kid)}


def answer(kid: int, kind: str, choice: str, text: str | None = None, preview: bool = False) -> dict:
    """你选了一样（送他的、让他说的、收卡片的方式）→ 他（和燕鸥小姐）的反应；不是预演就记下来、寄信"""
    from .persona.engine import _CRISIS, crisis_line
    if kind not in KINDS:
        raise ValueError("没有这件事。")
    t = _today(kid)
    name = _user_name(kid)
    if not preview:
        p = _pending(kid, t)
        if not p or p[0] != kind:
            raise ValueError("今天不是这个日子。")
    text = re.sub(r"\s+", " ", text or "").strip()[:60] or None
    if kind == "ks_birthday":
        g = next((x for x in KS_GIFTS if x["key"] == choice), None)
        if not g:
            raise ValueError("没有这样东西。")
        if choice == "words":
            if not text or len(text) < 2:
                raise ValueError("写一句话给他。")
            if _CRISIS.search(text):
                st = db.get_state(kid)
                return {"crisis": crisis_line((st[1].get("age_mode") if st else None) or "adult")}
        out = {"reply": g["reply"], "pose": g["pose"], "quote": text if choice == "words" else None}
        letters = [("妈妈", "北极大学", "生日快乐", f"看山：\n生日快乐。今天早点回家，晚饭还是鱼，比平时大一条。\n{name}在你身边吧？替我谢谢{name}。\n——妈妈"),
                   ("北极熊", "湖边", "给你的", "看山，\n生日快乐。我在湖边给你堆了一个雪人，它的鼻子是用你的样子捏的，有点大。\n——北极熊")]
    elif kind == "tern_visit":
        things = {x["key"]: x for x in _things_he_learned(kid)}
        if choice == "nothing" and not things:
            out = {"reply": "我还在学。……明年，我一定说给你听。", "tern": "那我明年再来问你。说好了哦。", "pose": "shy"}
        elif choice in things:
            th = things[choice]
            out = {"reply": th["say"].replace("{name}", name), "tern": th["tern"], "pose": "aha"}
        else:
            raise ValueError("他没学过这个。")
        letters = [("燕鸥小姐", "冰屋顶上", "又一张明信片",
                    f"看山：\n今年你跟我说话了。我飞了那么远，最高兴的是这件事。\n明年我会带一门新的语言回来，你先跟{name}把今年的学好。\n——燕鸥")]
    else:
        g = next((x for x in USER_GIFTS if x["key"] == choice), None)
        if not g:
            raise ValueError("没有这个。")
        out = {"reply": g["reply"], "pose": g["pose"]}
        card = _content(kid, kind, False, t.year)["card"]
        letters = [("看山", "冰屋", "生日卡片", f"{card}\n\n（字是我自己写的。歪的那几个，是因为手冷。）\n——看山")]
    if not preview:
        with db.conn() as c:
            c.execute("insert or ignore into occasion_log(kanshan_id, year, kind, choice, note, at) values(?,?,?,?,?,?)",
                      (kid, t.year, kind, choice, text, db.now()))
            for sender, note, title, body in letters:
                c.execute("insert or ignore into letters(kanshan_id,kind,sender,sender_note,title,body,ext_id,created_at)"
                          " values(?,?,?,?,?,?,?,?)",
                          (kid, "friend", sender, note, title, body, f"occasion:{kind}:{t.year}:{sender}", db.now()))
        diary.log(kid, "occasion", kind)
    out["letters"] = 0 if preview else len(letters)
    return out
