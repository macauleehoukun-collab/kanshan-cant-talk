"""你把他养成了什么样（计划书 5.3）。

底色永远不变：内向、诚实、想法多但很少说出口、温和、不讨好（写在人设提示词里，这里不动）。
会被养出来的：胆量（敢猜敢错）、主见（嘴硬）、冷幽默、话量（永远不会话痨）、偏爱的领域、学你的口头禅（最多 3 个）。
变化慢、有上下限：每天第一次打开时结算一次（夜间结算），看的是上次结算以来你们一起做了什么。
跨过一格（0.1）就写一句日记，比如"她总让我先猜。我好像没那么怕说错了。"
"""
from __future__ import annotations

import datetime as dt
import json
import re
from collections import Counter

from . import db, diary

SCHEMA = """
create table if not exists trait_state(
  kanshan_id integer primary key, last_day text not null, last_at text not null,
  slips integer not null default 0, soups integer not null default 0);
create table if not exists trait_log(
  id integer primary key autoincrement, kanshan_id integer not null, day text not null,
  trait text not null, before real, after real, line text not null);
"""

# 上下限：话量最多 0.5（永远不会话痨）；胆量、主见再高也留着怕和软
BOUNDS = {"boldness": (0.1, 0.85), "stubbornness": (0.1, 0.75), "humor": (0.05, 0.7), "talkativeness": (0.1, 0.5)}
NAMES = {"boldness": "胆量", "stubbornness": "主见", "humor": "冷幽默", "talkativeness": "话量"}
# 每天每项最多挪这么多（变化慢）
STEP = 0.04

# 跨格往上 / 往下时他写的日记（{u} = 你的名字）
UP = {
    "boldness": ["{u}总让我先猜。我好像没那么怕说错了。", "今天没想好也先说了一句。错了。……也没什么。", "我开始敢举手了。"],
    "stubbornness": ["今天我没马上改口。我想了想，还是觉得我对。……后来发现不对。", "我现在会说「可是」了。", "{u}说的我先不信，自己再想一遍。"],
    "humor": ["今天说了一句好笑的话。{u}笑了。我假装是不小心的。", "我发现冷笑话也是一种知识。", "北极熊说我变贫了。我觉得是夸我。"],
    "talkativeness": ["今天说的话比昨天多三句。", "{u}在的时候，我会多说一点。", "我想把今天的事讲给{u}听。"],
}
DOWN = {
    "boldness": ["最近有点怕说错。我先不说了。"],
    "stubbornness": ["最近{u}说什么我都点头。……我是不是该有点自己的想法。"],
    "humor": ["这几天没怎么笑。"],
    "talkativeness": ["这几天话少了。冰屋里很安静。"],
}

# 口头禅：你常说的 2–5 个字的小短句（"好耶""加油""冲呀"），不收脏话、不收问句
_SPLIT = re.compile(r"[，。！？!?,.、；;：:\s~～…]+")
_STOP = {"看山", "你好", "什么", "为什么", "怎么", "是不是", "可以", "知道", "这个", "那个", "然后", "就是", "不是", "我们", "你们", "他们", "谢谢"}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _clamp(k: str, v: float) -> float:
    lo, hi = BOUNDS[k]
    return round(min(hi, max(lo, v)), 3)


def _signals(kid: int, since_at: str, since_day: str, st: dict) -> dict:
    with db.conn() as c:
        acts = Counter(r[0] for r in c.execute("select kind from activity where kanshan_id=? and day>=?", (kid, since_day)))
        user_msgs = [r[0] for r in c.execute("select content from messages where kanshan_id=? and role='user' and created_at>=?", (kid, since_at))]
        slips = c.execute("select coalesce(sum(slips),0) from lesson_progress where kanshan_id=?", (kid,)).fetchone()[0] if _has(c, "lesson_progress") else 0
        own = c.execute("select count(*) from lesson_progress where kanshan_id=? and own_words>0 and learned_at>=?", (kid, since_at)).fetchone()[0] if _has(c, "lesson_progress") else 0
        soups = sum(c.execute(f"select count(*) from {t} where kanshan_id=? and status in ('solved','revealed')", (kid,)).fetchone()[0]
                    for t in ("soup_game", "mystery_case") if _has(c, t))
        subj = Counter()
        if _has(c, "lesson_progress"):
            from .lesson import LESSONS
            for (lid,) in c.execute("select lesson_id from lesson_progress where kanshan_id=? and learned_at is not null", (kid,)):
                if lid in LESSONS:
                    subj[LESSONS[lid]["subject"]] += 1
    return {"acts": acts, "msgs": user_msgs, "new_slips": max(0, slips - st["slips"]), "slips": slips,
            "own": own, "new_soups": max(0, soups - st["soups"]), "soups": soups, "subj": subj}


def _has(c, t: str) -> bool:
    return bool(c.execute("select 1 from sqlite_master where type='table' and name=?", (t,)).fetchone())


def _catchphrases(msgs: list[str], have: list[str]) -> list[str]:
    from .persona.validate import find_banned
    cnt = Counter()
    for m in msgs:
        try:
            m = json.loads(m) if m.startswith("{") else m
            m = m.get("text", "") if isinstance(m, dict) else m
        except Exception:  # noqa: BLE001
            pass
        for p in _SPLIT.split(str(m)):
            p = p.strip()
            if 2 <= len(p) <= 5 and p not in _STOP and not re.search(r"[吗呢？?a-zA-Z0-9]", p):
                cnt[p] += 1
    out = list(have)
    for p, n in cnt.most_common(5):
        if n >= 3 and p not in out and not find_banned(p):
            out.append(p)
    return out[-3:]  # 最多 3 个，新学的挤掉最老的


def settle(kid: int, force: bool = False) -> list[dict]:
    """每天第一次打开时结算。返回这次写下的日记（可能是空的）"""
    s = db.get_state(kid)
    if not s:
        return []
    k, u = s
    today = diary._day(diary._now(kid))
    with db.conn() as c:
        row = c.execute("select * from trait_state where kanshan_id=?", (kid,)).fetchone()
    if row is None:
        # 第一次：只记下起点，不结算（不然一上来就把以前所有的事算一遍）
        with db.conn() as c:
            sl = c.execute("select coalesce(sum(slips),0) from lesson_progress where kanshan_id=?", (kid,)).fetchone()[0] if _has(c, "lesson_progress") else 0
            c.execute("insert into trait_state(kanshan_id, last_day, last_at, slips, soups) values(?,?,?,?,0)", (kid, today, db.now(), sl))
        return []
    st = dict(row)
    if st["last_day"] == today and not force:
        return []
    sig = _signals(kid, st["last_at"], st["last_day"], st)
    a = sig["acts"]
    t = dict(k["traits"])
    before = dict(t)
    busy = sum(a.values()) + len(sig["msgs"])
    # 胆量：让他先猜、猜错了也接着教（讲课里说错的次数）、一起闯关；什么都没做就慢慢回落一点
    d_b = 0.015 * min(sig["new_slips"], 4) + 0.01 * min(a["clear"], 3) + 0.01 * min(a["paper"], 1)
    # 主见：学会的东西多了就有自己的想法；你让他用自己的话讲（own_words）更快
    d_s = 0.012 * min(a["learn"], 3) + 0.015 * min(sig["own"], 2) + 0.006 * min(a["review"], 3)
    # 冷幽默：一起喝汤、破案、钓漂流瓶
    d_h = 0.015 * min(sig["new_soups"], 3) + 0.006 * min(a["keep"], 3)
    # 话量：你跟他说的话
    d_t = 0.003 * min(len(sig["msgs"]), 12)
    for key, d in (("boldness", d_b), ("stubbornness", d_s), ("humor", d_h), ("talkativeness", d_t)):
        cur = float(t.get(key, 0.3))
        if busy == 0:
            d = -0.01  # 好几天没人陪：慢慢缩回去
        t[key] = _clamp(key, cur + max(-STEP, min(STEP, d)))
    # 偏爱的领域：学会最多的那一科
    if sig["subj"]:
        t["favorite"] = sig["subj"].most_common(1)[0][0]
    cps = _catchphrases(sig["msgs"], list(k.get("catchphrases") or []))
    name = u.get("name") or "你"
    lines: list[dict] = []
    for key in BOUNDS:
        b0, b1 = float(before.get(key, 0.3)), float(t[key])
        if int(b1 * 10) != int(b0 * 10):
            pool = UP[key] if b1 > b0 else DOWN[key]
            n = _count_lines(kid, key)
            lines.append({"trait": key, "before": b0, "after": b1, "line": pool[n % len(pool)].format(u=name)})
    if before.get("favorite") != t.get("favorite") and t.get("favorite"):
        lines.append({"trait": "favorite", "before": None, "after": None, "line": f"我最近最喜欢{t['favorite']}。想知道的东西越来越多。"})
    for p in cps:
        if p not in (k.get("catchphrases") or []):
            lines.append({"trait": "catchphrase", "before": None, "after": None, "line": f"{name}老说「{p}」。我今天也说了一次。"})
    with db.conn() as c:
        c.execute("update kanshan set traits=?, catchphrases=? where id=?",
                  (json.dumps(t, ensure_ascii=False), json.dumps(cps, ensure_ascii=False), kid))
        c.execute("update trait_state set last_day=?, last_at=?, slips=?, soups=? where kanshan_id=?",
                  (today, db.now(), sig["slips"], sig["soups"], kid))
        for ln in lines:
            c.execute("insert into trait_log(kanshan_id, day, trait, before, after, line) values(?,?,?,?,?,?)",
                      (kid, today, ln["trait"], ln["before"], ln["after"], ln["line"]))
    return lines


def _count_lines(kid: int, key: str) -> int:
    with db.conn() as c:
        return c.execute("select count(*) from trait_log where kanshan_id=? and trait=?", (kid, key)).fetchone()[0]


def profile(kid: int) -> dict:
    """给日历"这一周"那页：四条性格 + 偏爱 + 口头禅 + 最近的日记"""
    s = db.get_state(kid)
    assert s
    k, _ = s
    t = k["traits"]
    with db.conn() as c:
        log = [dict(r) for r in c.execute("select day, trait, line from trait_log where kanshan_id=? order by id desc limit 8", (kid,))]
    return {
        "base": ["内向", "诚实", "想法多但很少说出口", "温和", "不讨好"],
        "traits": [{"id": key, "name": NAMES[key], "value": float(t.get(key, 0.3)), "max": BOUNDS[key][1]} for key in BOUNDS],
        "favorite": t.get("favorite"),
        "catchphrases": (k.get("catchphrases") or [])[:3],
        "diary": log,
    }


def _days_since(day: str, today: str) -> int:
    return (dt.date.fromisoformat(today) - dt.date.fromisoformat(day)).days
