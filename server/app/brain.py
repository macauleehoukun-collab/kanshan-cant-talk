"""看山的大脑（计划书第四部分 C）：他记得的东西画成一张会长大的网。

不加新表，全从已有的数据里拼：
- 他自己：最早的记忆（kanshan.core_memories，第 1 天）
- 学会的课（lesson_progress + lesson_memory 的清晰度；同一科按星图单元顺序连成一串，同一条"螺旋上升"线也连）
- 会的外语词（kanshan.vocab；营地学的连到教的那位，雾海里学的连到 Archie，聊天里教的连到你）
- 认识的人和狐狸（写过信的、营地里见过的、读过他课的知乎答主）
- 关于你的事（你的口头禅被他学去了、你的生日、你好像喜欢的东西）——幼幼 / 小朋友模式不显示

每个点带"哪天记住的"（看山时钟的日期），前端拖时间轴回放。
能删的点（课、词、关于你的事）删了会把底层记忆一起删掉。
"""
from __future__ import annotations

import datetime as dt
import json

from . import curriculum, db, diary, interest, language, lesson, memory, occasions, teachers

KIDS = ("toddler", "kid")
SUBJECT = {"physics": "物理", "chemistry": "化学", "biology": "生物", "earth": "地理"}


def _day_of(iso: str | None, fallback: str) -> str:
    if not iso:
        return fallback
    try:
        t = dt.datetime.fromisoformat(iso)
    except ValueError:
        return fallback
    if t.tzinfo is None:
        t = t.replace(tzinfo=dt.timezone.utc)
    return diary._day(t)


_ZH: dict[str, str] | None = None


def _zh(word: str) -> str | None:
    """词库里查个中文意思（聊天里教的词没有卡）"""
    global _ZH
    if _ZH is None:
        from pathlib import Path
        rows = json.loads((Path(__file__).parent / "data" / "wordbank.json").read_text(encoding="utf-8"))["rows"]
        _ZH = {r[0].lower(): r[1].split("，")[0].split(",")[0] for r in rows}
    return _SMALL.get(word.lower()) or _ZH.get(word.lower())


_SMALL = {"i": "我", "you": "你", "the": "这个", "a": "一个", "an": "一个", "is": "是", "am": "是", "are": "是",
          "and": "和", "it": "它", "me": "我", "my": "我的", "to": "到", "in": "在里面", "on": "在上面"}


def _word_id(lang: str, surface: str) -> str | None:
    s = language.norm(surface)
    for wid, w in language._W.items():
        accept = w[2] if lang == "en" else w[4]
        if s in {language.norm(a) for a in accept}:
            return wid
    return None


def build(kid: int) -> dict:
    st = db.get_state(kid)
    assert st
    k, u = st
    kids = u["age_mode"] in KIDS
    first = _day_of(k["created_at"], diary._day(diary._now(kid)))
    today = diary._day(diary._now(kid))
    nodes: list[dict] = []
    edges: list[dict] = []

    def node(**n) -> dict:
        n.setdefault("deletable", False)
        nodes.append(n)
        return n

    def edge(a: str, b: str, kind: str) -> None:
        if a != b and not any(e["a"] == a and e["b"] == b for e in edges):
            edges.append({"a": a, "b": b, "kind": kind})

    node(id="me", kind="self", label="看山", day=first)
    node(id="you", kind="person", label=u["name"] or "你", sub="你", day=first, img=None, you=True)
    edge("me", "you", "know")

    # 最早的记忆
    for i, m in enumerate(k.get("core_memories") or []):
        nid = f"core.{i}"
        node(id=nid, kind="memory", label=m, day=first)
        edge("me", nid, "core")

    # 学会的课
    learned = lesson.notebook(kid)
    mem = {m["id"]: m for m in memory.status(kid, learned)}
    unit_index = {u2["id"]: i for i, u2 in enumerate(curriculum.UNITS)}
    by_subj: dict[str, list[tuple[int, str]]] = {}
    for e in learned:
        nid = f"lesson.{e['id']}"
        m = mem.get(e["id"])
        node(id=nid, kind="lesson", label=e["title"], sub=SUBJECT.get(e["subject"], e["subject"]), group=e["subject"],
             day=_day_of(e["learned_at"], first), r=m["r"] if m else 1.0, level=m["level"] if m else "clear",
             level_name=m["level_name"] if m else memory.LEVEL_NAME["clear"], item=e.get("item"), lesson=e["id"],
             quote=e.get("quote") or "", deletable=True)
        edge("you", nid, "taught")
        unit = curriculum.LESSON_UNIT.get(e["id"])
        if unit:
            by_subj.setdefault(e["subject"], []).append((unit_index.get(unit, 999), nid))
    # 同一科按星图单元先后连成一串（前置关系）
    for chain in by_subj.values():
        chain.sort()
        for (_, a), (_, b) in zip(chain, chain[1:]):
            edge(a, b, "prereq")
    # 同一条"螺旋上升"的线
    unit_of = {f"lesson.{e['id']}": curriculum.LESSON_UNIT.get(e["id"]) for e in learned}
    for th in curriculum.THREADS:
        on = [nid for nid, un in unit_of.items() if un in th["units"]]
        for a, b in zip(on, on[1:]):
            edge(a, b, "thread")

    # 知乎答主（他学会以后去读的）
    t = teachers.teachers(kid, learned)
    for p in t["people"]:
        a = p["author"]
        pid = f"zhihu.{a['name']}"
        days = [n["day"] for n in nodes if n["id"] in {f"lesson.{x['id']}" for x in p["lessons"]}]
        node(id=pid, kind="person", label=a["name"], sub="知乎答主", day=max(days) if days else today,
             img=a.get("avatar") or None, url=p["lessons"][0]["url"] if p["lessons"] else None)
        for x in p["lessons"]:
            edge(pid, f"lesson.{x['id']}", "taught")

    # 写过信的朋友
    with db.conn() as c:
        letters = [dict(r) for r in c.execute(
            "select sender, min(created_at) at from letters where kanshan_id=? group by sender", (kid,))]
        prog = {r["deck_id"]: dict(r) for r in c.execute(
            "select deck_id, status, learned_at, taught from lang_progress where kanshan_id=?", (kid,))}
        fog_words = {r["ref"].lower(): r["day"] for r in c.execute(
            "select ref, min(day) day from activity where kanshan_id=? and kind='fogsea_word' group by ref", (kid,))}
        user_msgs = [dict(r) for r in c.execute(
            "select content, created_at from messages where kanshan_id=? and role='user' order by id", (kid,))]
    FRIEND = {"妈妈": ("mom", None), "北极熊": ("bear", "/expedition/bear.webp"), "燕鸥小姐": ("tern", "/words/tern.webp")}
    for L in letters:
        s = L["sender"]
        if s not in FRIEND:
            continue
        fid, img = FRIEND[s]
        nid = f"friend.{fid}"
        node(id=nid, kind="person", label=s, sub="写过信", day=_day_of(L["at"], first), img=img)
        edge("me", nid, "know")

    # 营地里见过的外国狐
    met_day: dict[str, str] = {}
    for deck_id, p in prog.items():
        v = language.VISITOR_OF.get(deck_id)
        if not v:
            continue
        d = _day_of(p["learned_at"], today) if p["learned_at"] else today
        met_day[v["id"]] = min(met_day.get(v["id"], d), d)
    for v in language.VISITORS:
        if v["id"] not in met_day:
            continue
        nid = f"friend.{v['id']}"
        if any(n["id"] == nid for n in nodes):
            continue
        node(id=nid, kind="person", label=v["name"], sub=v["who"], day=met_day[v["id"]], img=v["img"])
        edge("me", nid, "know")

    # 外语词
    deck_of: dict[tuple[str, str], str] = {}
    for d in language.DECKS:
        for lang in language.LANGS:
            for w in d["words"]:
                deck_of.setdefault((lang, w), f"{lang}.{d['id']}")
    for lang, words in (k.get("vocab") or {}).items():
        for surface in words:
            wid = _word_id(lang, surface)
            info = language._W.get(wid) if wid else None
            deck = deck_of.get((lang, wid)) if wid else None
            p = prog.get(deck) if deck else None
            by = None
            if p and deck and language.VISITOR_OF.get(deck):
                by = f"friend.{language.VISITOR_OF[deck]['id']}"
                day = _day_of(p["learned_at"], today) if p["learned_at"] else today
            elif lang == "en" and surface.lower() in fog_words:
                by, day = ("friend.archie" if any(n["id"] == "friend.archie" for n in nodes) else "you"), fog_words[surface.lower()]
            else:
                by = "you"
                day = first
                low = surface.lower()
                for mm in user_msgs:
                    if low and low in mm["content"].lower():
                        day = _day_of(mm["created_at"], first)
                        break
            nid = f"word.{lang}.{surface}"
            node(id=nid, kind="word", label=surface, sub=info[0] if info else (_zh(surface) if lang == "en" else None), lang=lang,
                 img=info[1] if info else None, day=day, deletable=True)
            edge(by if any(n["id"] == by for n in nodes) else "you", nid, "taught")

    # 关于你的事（大孩子以上才有）
    if not kids:
        for cp in (k.get("catchphrases") or [])[:3]:
            nid = f"you.say.{cp}"
            node(id=nid, kind="you", label=f"“{cp}”", sub="你的口头禅，他学去了", day=today, deletable=True, fact="catchphrase", value=cp)
            edge("you", nid, "about")
        bday = occasions.user_bday(kid)
        if bday:
            m, d = bday.split("-")
            nid = "you.bday"
            node(id=nid, kind="you", label=f"{int(m)} 月 {int(d)} 日", sub="你的生日", day=today, deletable=True, fact="bday")
            edge("you", nid, "about")
        prof = interest.profile(kid)
        for tg in prof["tags"][:3]:
            if tg["w"] < 0.12:
                continue
            nid = f"you.like.{tg['tag']}"
            node(id=nid, kind="you", label=tg["name"], sub="你好像喜欢", day=today, deletable=True, fact="interest", value=tg["tag"])
            edge("you", nid, "about")

    # 最近一天记住的（看山时钟的今天 / 昨天）会亮一下
    yday = (dt.date.fromisoformat(today) - dt.timedelta(days=1)).isoformat()
    for n in nodes:
        if n["kind"] not in ("self",) and n["day"] >= yday and n["day"] > first:
            n["fresh"] = True
        n["day"] = min(max(n["day"], first), today)

    span = (dt.date.fromisoformat(today) - dt.date.fromisoformat(first)).days + 1
    return {"first": first, "today": today, "days": span, "kids": kids,
            "nodes": nodes, "edges": edges,
            "count": {"lessons": sum(n["kind"] == "lesson" for n in nodes),
                      "words": sum(n["kind"] == "word" for n in nodes),
                      "people": sum(n["kind"] == "person" and not n.get("you") for n in nodes)}}


def forget(kid: int, nid: str) -> dict:
    """删一个点，底层记忆一起删。只有课、词、关于你的事能删"""
    st = db.get_state(kid)
    assert st
    k, _ = st
    if nid.startswith("lesson."):
        lid = nid.split(".", 1)[1]
        if lid not in lesson.LESSONS:
            raise KeyError(nid)
        lesson.forget(kid, lid)
    elif nid.startswith("word."):
        _, lang, surface = nid.split(".", 2)
        vocab = k.get("vocab") or {}
        if surface not in vocab.get(lang, []):
            raise KeyError(nid)
        vocab[lang] = [w for w in vocab[lang] if w != surface]
        with db.conn() as c:
            c.execute("update kanshan set vocab=? where id=?", (json.dumps(vocab, ensure_ascii=False), kid))
    elif nid.startswith("you.say."):
        cp = nid[len("you.say."):]
        cps = [x for x in (k.get("catchphrases") or []) if x != cp]
        with db.conn() as c:
            c.execute("update kanshan set catchphrases=? where id=?", (json.dumps(cps, ensure_ascii=False), kid))
    elif nid == "you.bday":
        occasions.set_user_bday(kid, None)
    elif nid.startswith("you.like."):
        tag = nid[len("you.like."):]
        with db.conn() as c:
            c.execute("delete from interest_signal where kanshan_id=? and tag=?", (kid, tag))
    else:
        raise KeyError(nid)
    return build(kid)
