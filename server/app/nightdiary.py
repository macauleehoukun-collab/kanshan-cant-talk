"""夜间日记（计划书 4.2 "晚上他写日记"、提示词 5.9）。

你来过的每一天，夜里他写一篇：3–6 句，只写那天真发生的小事（activity 表），不总结、不升华；
那天性格跨了一格，就把"我好像……"那句也写进去（trait_log，第二天早上结算时记的）。
写法跟着他那时候长到哪儿：刚来只会画、幼年只会单字、童年短句、少年以后整句。小朋友模式用更短的话。
写好的句子拼，不调模型（和留信、成长报告一样），同一天永远是同一篇。
晚上 9 点（看山时钟）以后，当天的那篇就开始写了（还没写完，不定稿）。
"""
from __future__ import annotations

import datetime as dt
import json
import random

from . import db, diary

SCHEMA = """
create table if not exists night_diary(
  kanshan_id integer not null, day text not null, stage text not null,
  lines text not null, doodles text not null, words text not null,
  written_at text not null, seen integer not null default 0,
  primary key(kanshan_id, day));
"""

NIGHT_HOUR = 21
WEEK = "一二三四五六日"
_KIDS = ("toddler", "kid")


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


# ---------- 哪些天有日记 ----------

def _today(kid: int) -> dt.date:
    return diary._now(kid).date()


def _writing_tonight(kid: int) -> bool:
    return diary._now(kid).hour >= NIGHT_HOUR


def days(kid: int) -> list[str]:
    """有日记的日子（旧 → 新）：来过的、已经过去的日子；晚上 9 点以后加上今天"""
    today = _today(kid).isoformat()
    out = sorted(d for d in diary._days(kid) if d < today)
    if _writing_tonight(kid) and today in diary._days(kid):
        out.append(today)
    return out


def unread(kid: int) -> str | None:
    """最近一篇还没看过的（只算昨天和今晚的，太久以前的不催）"""
    ds = days(kid)
    if not ds:
        return None
    last = ds[-1]
    if (_today(kid) - dt.date.fromisoformat(last)).days > 1:
        return None
    with db.conn() as c:
        r = c.execute("select seen from night_diary where kanshan_id=? and day=?", (kid, last)).fetchone()
    return None if r and r["seen"] else last


def month_days(kid: int, y: int, m: int) -> list[int]:
    pre = f"{y:04d}-{m:02d}-"
    return [int(d[-2:]) for d in days(kid) if d.startswith(pre)]


# ---------- 写 ----------

def _stage_on(kid: int, day: str, now_stage: str) -> str:
    """那天他长到哪儿：growth_log 里那天以前最后一次长高；没有记录就当一直是现在这样"""
    from .persona.stages import STAGES
    with db.conn() as c:
        rows = c.execute("select stage, day from growth_log where kanshan_id=? order by day", (kid,)).fetchall() \
            if c.execute("select 1 from sqlite_master where type='table' and name='growth_log'").fetchone() else []
    if not rows:
        return now_stage
    before = [r["stage"] for r in rows if r["day"] <= day]
    if before:
        return before[-1]
    # 第一次长高以前：比第一次长到的那格小一格
    i = STAGES.index(rows[0]["stage"])
    return STAGES[max(0, i - 1)]


def _voice(stage: str, mode: str) -> str:
    if stage == "egg":
        return "draw"
    if stage == "infant":
        return "word"
    if stage == "child" or mode in _KIDS:
        return "short"
    return "full"


def _acts(kid: int, day: str) -> list[tuple[str, str]]:
    with db.conn() as c:
        return [(r["kind"], r["ref"]) for r in c.execute(
            "select kind, ref from activity where kanshan_id=? and day=? order by at", (kid, day))]


def _first_hour(kid: int, day: str) -> int | None:
    with db.conn() as c:
        r = c.execute("select first_at from visit_day where kanshan_id=? and day=?", (kid, day)).fetchone()
    if not r:
        return None
    t = dt.datetime.fromisoformat(r["first_at"])
    t = t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)
    return t.astimezone(diary.CN).hour


def _trait_lines(kid: int, day: str) -> list[str]:
    """那天的事在下一次来时结算成性格，记在下一次来的那天"""
    later = sorted(d for d in diary._days(kid) if d > day)
    if not later:
        return []
    with db.conn() as c:
        return [r["line"] for r in c.execute(
            "select line from trait_log where kanshan_id=? and day=? and trait in ('boldness','stubbornness','humor','talkativeness')"
            " order by id", (kid, later[0]))]


def _lesson(lid: str) -> dict | None:
    from .lesson import LESSONS
    return LESSONS.get(lid)


def _dodged(kid: int, lid: str) -> str | None:
    with db.conn() as c:
        r = c.execute("select * from lesson_progress where kanshan_id=? and lesson_id=?", (kid, lid)).fetchone()
    if not r or "dodged" not in r.keys():
        return None
    d = json.loads(r["dodged"] or "[]")
    return d[0] if d else None


def _deck(ref: str) -> tuple[str, str, list[str]] | None:
    from .language import DECKS, LANGS
    lg, _, did = ref.partition(".")
    for d in DECKS:
        if d["id"] == did and lg in LANGS:
            return LANGS[lg]["name"], d["title"], d["words"]
    return None


def _bottle(ref: str) -> dict | None:
    from .fishing import BOTTLES
    return next((b for b in BOTTLES if b["id"] == ref), None)


def _level_title(ref: str) -> str | None:
    if ref.startswith("boss_"):
        return None
    l = _lesson(ref)
    return l["title"] if l else None


def _strip(s: str) -> str:
    return s.rstrip("。！？!?….")


# 每种事：完整句（少年以后）、短句（童年 / 小朋友模式）、单字（幼年）、画（刚来），和一个小涂鸦
# 优先级从高到低，一篇最多写三件
ORDER = ["occasion", "learn", "court", "meme", "clear", "paper", "fogsea_won", "lang", "fogsea_word", "keep", "review",
         "ledger", "focus"]
DOODLE = {"learn": "bulb", "review": "book", "lang": "speech", "keep": "bottle", "clear": "flag", "court": "gavel",
          "focus": "hourglass", "fogsea_word": "wave", "fogsea_won": "boat", "ledger": "coin", "meme": "window",
          "occasion": "cake", "paper": "paper"}
DRAW = {"bulb": "一个灯泡", "book": "一本书", "speech": "一个说话的气泡", "bottle": "一个瓶子", "flag": "一面小旗",
        "gavel": "一把小锤子", "hourglass": "一个沙漏", "wave": "几道浪", "boat": "一块浮冰，上面两只狐狸",
        "coin": "一枚硬币", "window": "一扇圆窗", "cake": "一个蛋糕", "paper": "一张报纸", "snow": "一片雪花", "you": "一个人"}
WORD = {"learn": "懂了", "review": "记得", "lang": "说", "keep": "瓶子", "clear": "走", "court": "吵", "focus": "安静",
        "fogsea_word": "海", "fogsea_won": "船", "ledger": "钱", "meme": "窗", "occasion": "蛋糕", "paper": "报纸"}


def _event(kid: int, kind: str, refs: list[str], voice: str, u: str, rng: random.Random,
           learned: tuple[str, ...] = ()) -> tuple[str | None, list[str]]:
    """一件事写成一句（或两句）。返回 (句子, 用到的外语词)"""
    ref = refs[0]
    words: list[str] = []
    full = voice == "full"
    if kind == "learn":
        l = _lesson(ref)
        if not l:
            return None, words
        b = _dodged(kid, ref) or l.get("belief")
        if full and b:
            return f"{u}今天教我「{_strip(l['title'])}」。我本来以为{_strip(b)}。……不是的。", words
        if full:
            return f"{u}今天教我「{_strip(l['title'])}」。{l.get('learned_inner') or ''}".strip(), words
        return f"今天学会了「{_strip(l['title'])}」。{l['item']}放到架子上了。", words
    if kind == "review":
        l = _lesson(ref)
        if not l:
            return None, words
        if full:
            return rng.choice([f"「{_strip(l['title'])}」我差点忘了。{u}没说什么，又讲了一遍。",
                               f"今天又想起「{_strip(l['title'])}」。冰架上的{l['item']}好像亮了一点。"]), words
        return f"差点忘了「{_strip(l['title'])}」。现在记住了。", words
    if kind == "lang":
        d = _deck(ref)
        if not d:
            return None, words
        lang, title, ws = d
        words = ws[:2]
        if full:
            return f"学了几句{lang}。「{ws[0]}」。我在被子里小声念了好几遍。", words
        return f"会说「{ws[0]}」了。", words
    if kind == "fogsea_word":
        words = refs[:3]
        if full:
            return f"雾里又学会了「{'」「'.join(refs[:3])}」。Archie 说我发音像海豹。", words
        return f"雾里学会了「{refs[0]}」。", words
    if kind == "fogsea_won":
        return ("我们漂到了。Archie 一直在挥手。浮冰回来的路上我睡着了。" if full else "我们漂到了！"), words
    if kind == "keep":
        b = _bottle(ref)
        if not b:
            return None, words
        if full:
            return f"钓到一个瓶子，是{b['from']}写的：{_strip(b['q'])}？我把它摆在窗台上了。", words
        return f"钓到{b['from']}的瓶子。", words
    if kind == "clear":
        t = _level_title(ref)
        if ref.startswith("boss_"):
            return ("今天闯过了最难的那一关。腿还在抖。" if full else "最难的一关，过了！"), words
        if not t:
            return None, words
        if ref in learned:
            return ("后来去远征把它又考了一遍。没答错。" if full else "又去远征考了一遍。"), words
        return (f"去远征走了一站。「{_strip(t)}」那道题，我答对了。" if full else "去远征了。走了好远。"), words
    if kind == "court":
        q = _strip(ref)
        if full:
            return f"冰湖开庭了，吵「{q}」。我说完以后有点后悔，又有点不后悔。", words
        return f"冰湖开庭了。大家吵了好久。", words
    if kind == "meme":
        if full:
            return f"窗外的朋友问「{ref}」是什么意思。{u}讲给他听了。我在旁边也偷偷记下了。", words
        return f"朋友来问「{ref}」是什么。", words
    if kind == "occasion":
        from .occasions import NAME
        n = NAME.get(ref, "")
        if ref == "ks_birthday":
            return ("今天我生日。帽子有点紧。没摘。" if full else "今天我生日！"), words
        if ref == "tern_visit":
            return ("燕鸥小姐来了。这次她问我学会了什么，我说出来了。" if full else "燕鸥小姐来了。"), words
        if ref == "user_birthday":
            return (f"今天是{u}的生日。我用会的词写了一张卡片。字不多。" if full else f"今天是{u}的生日。"), words
        return (f"今天是{n}。" if n else None), words
    if kind == "paper":
        if full:
            return f"读报的时候，「{_strip(ref)}」那条我读歪了。{u}给我掰回来了。", words
        return "读报，读错了一个地方。", words
    if kind == "ledger":
        return (f"{u}的账本上又多了一笔{ref}。我算了两遍。" if full else "帮忙记账了。"), words
    if kind == "focus":
        m = sum(int(r) for r in refs if r.isdigit())
        if full:
            return f"{u}专心做事的时候，我在旁边看沙漏，一共{m}分钟。我一句话都没说。", words
        return "陪着翻了沙漏。很安静。", words
    return None, words


_OPEN_FULL = {
    "late": ["{u}今天来得很晚。我本来已经要睡了。", "很晚了{u}才来。外面黑透了。"],
    "early": ["{u}今天一大早就来了。我还没洗脸。", "天还没亮{u}就来了。"],
    "plain": ["今天{w}。", "今天{w}。冰屋里很暖和。", "今天{w}。北极熊在外面打了个喷嚏。"],
}
_OPEN_SHORT = {"late": ["{u}来得好晚。"], "early": ["{u}来得好早。"], "plain": ["今天{w}。"]}
_EMPTY_FULL = ["{u}来了一下就走了。也好，我今天也没什么要讲的。", "今天{u}只是来看了看我。我也看了看{u}。",
               "什么都没做。就是一起待了一会儿。"]
_EMPTY_SHORT = ["{u}来看我了。", "今天{u}来了一下。"]
_CLOSE_FULL = ["睡了。", "明天再写。", "就写到这儿。", "灯关了。"]
_CLOSE_SHORT = ["睡觉了。", "晚安。"]


def _weather(day: dt.date, rng: random.Random) -> str:
    m = day.month
    if m in (12, 1):
        return rng.choice(["天一整天都没亮", "又是一整天的夜", "窗外有一点极光"])
    if m in (11, 2):
        return rng.choice(["太阳只露了一下头", "白天很短", "下了一点雪"])
    if m in (6, 7):
        return rng.choice(["太阳一直不落", "半夜还是亮的"])
    return rng.choice(["刮了一天的风", "下了一点雪", "天很蓝"])


def compose(kid: int, day: str) -> dict:
    s = db.get_state(kid)
    assert s
    k, u_row = s
    u = u_row.get("name") or "你"
    mode = u_row.get("age_mode") or "adult"
    stage = _stage_on(kid, day, k.get("life_stage") or "child")
    voice = _voice(stage, mode)
    d = dt.date.fromisoformat(day)
    rng = random.Random(f"night:{kid}:{day}")
    acts = _acts(kid, day)
    by: dict[str, list[str]] = {}
    for kind, ref in acts:
        by.setdefault(kind, []).append(ref)
    kinds = [x for x in ORDER if x in by][:3]
    doodles = [DOODLE[x] for x in kinds] or ["snow"]

    if voice == "draw":
        # 刚来：还不会写字，只会画
        draws = [DRAW[x] for x in doodles] + ["一个人"]
        lines = [f"（画了{draws[0]}。）"] + [f"（旁边画了{x}。）" for x in draws[1:3]]
        return {"stage": stage, "voice": voice, "lines": lines, "doodles": doodles + ["you"], "words": []}
    if voice == "word":
        ws = [WORD[x] for x in kinds] or ["雪"]
        lines = [f"{u}。", "。".join(ws) + "。", rng.choice(["开心。", "暖。", "困。"])]
        return {"stage": stage, "voice": voice, "lines": lines, "doodles": doodles, "words": []}

    full = voice == "full"
    hour = _first_hour(kid, day)
    slot = "late" if hour is not None and (hour >= 22 or hour < 3) else "early" if hour is not None and 4 <= hour < 7 else "plain"
    opens = _OPEN_FULL if full else _OPEN_SHORT
    lines = [rng.choice(opens[slot]).format(u=u, w=_weather(d, rng))]
    words: list[str] = []
    for x in kinds:
        line, ws = _event(kid, x, by[x], voice, u, rng, tuple(by.get("learn", [])))
        if line:
            lines.append(line)
            words += ws
    if len(lines) == 1:
        lines.append(rng.choice(_EMPTY_FULL if full else _EMPTY_SHORT).format(u=u))
    if full:
        for t in _trait_lines(kid, day)[:1]:
            lines.append(t.format(u=u) if "{u}" in t else t)
    lines.append(rng.choice(_CLOSE_FULL if full else _CLOSE_SHORT))
    return {"stage": stage, "voice": voice, "lines": lines[:6], "doodles": doodles, "words": words[:3]}


def _row(kid: int, day: str) -> dict:
    """过去的日子写一次就定稿；今晚的还在写，每次现拼"""
    today = _today(kid).isoformat()
    with db.conn() as c:
        r = c.execute("select * from night_diary where kanshan_id=? and day=?", (kid, day)).fetchone()
    if r and day < today:
        return {"stage": r["stage"], "lines": json.loads(r["lines"]), "doodles": json.loads(r["doodles"]),
                "words": json.loads(r["words"]), "voice": None, "seen": bool(r["seen"])}
    e = compose(kid, day)
    with db.conn() as c:
        c.execute("insert into night_diary(kanshan_id, day, stage, lines, doodles, words, written_at, seen) values(?,?,?,?,?,?,?,0)"
                  " on conflict(kanshan_id, day) do update set stage=excluded.stage, lines=excluded.lines,"
                  " doodles=excluded.doodles, words=excluded.words, written_at=excluded.written_at",
                  (kid, day, e["stage"], json.dumps(e["lines"], ensure_ascii=False), json.dumps(e["doodles"]),
                   json.dumps(e["words"], ensure_ascii=False), db.now()))
        seen = c.execute("select seen from night_diary where kanshan_id=? and day=?", (kid, day)).fetchone()["seen"]
    return {**e, "seen": bool(seen)}


def get(kid: int, day: str) -> dict | None:
    ds = days(kid)
    if day not in ds:
        return None
    from .persona.stages import STAGE_NAME
    e = _row(kid, day)
    d = dt.date.fromisoformat(day)
    i = ds.index(day)
    with db.conn() as c:
        c.execute("update night_diary set seen=1 where kanshan_id=? and day=?", (kid, day))
    return {
        "day": day, "month": d.month, "date": d.day, "weekday": WEEK[d.weekday()],
        "tonight": day == _today(kid).isoformat(),
        "stage": e["stage"], "stage_name": STAGE_NAME.get(e["stage"], ""),
        "lines": e["lines"], "doodles": e["doodles"], "words": e["words"],
        "prev": ds[i - 1] if i > 0 else None, "next": ds[i + 1] if i + 1 < len(ds) else None,
        "count": len(ds), "n": i + 1,
    }
