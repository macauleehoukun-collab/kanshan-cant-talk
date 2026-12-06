"""雾海的题（用户 11-27："词至少到四级"、"能选课题，比如语法"、"多搞几种题型"、"按自己的学段出题"、"加个收藏"）。

- 词库：data/wordbank.json（开源 KyleBing/english-vocabulary 整理出来的 7400 个词，学段 1 小学 · 2 初中 · 3 高中 · 4 四级 · 5 六级）
- 语法：grammar_bank.py 手写的题
- 题型：看词选义 / 看义选词 / 听音选词 / 拼写 / 配对 / 词组填空 / 语法单选 / 连词成句 / 找错
- 每道题有稳定的 id，收藏和错题本按 id 记

题目连答案一起发给前端（前端当场判、当场讲），房间的奖励按前端报回来的对错算。
"""
from __future__ import annotations

import json
import random
import re
from functools import lru_cache
from pathlib import Path

from . import db
from .grammar_bank import G, TOPIC_FROM, TOPICS

LEVELS = {1: "小学", 2: "初中", 3: "高中", 4: "四级", 5: "六级"}
LEVEL_EN = {1: "PRIMARY", 2: "JUNIOR HIGH", 3: "SENIOR HIGH", 4: "CET-4", 5: "CET-6"}
# 课题：词汇类三种 + 语法课题
STUDY = {"words": "词义", "spelling": "拼写和听音", "phrase": "词组搭配"} | TOPICS
KIND_ZH = {"en2zh": "看词选义", "zh2en": "看义选词", "listen": "听音选词", "spell": "拼写", "match": "配对",
           "phrase": "词组填空", "choice": "语法单选", "order": "连词成句", "error": "找错"}
PARTICLES = ["in", "on", "at", "of", "for", "to", "with", "by", "from", "up", "down", "out", "off", "over", "into",
             "about", "away", "back", "after", "through"]
PROPER = {"I", "Kanshan", "Tom", "Jim", "Archie", "Beijing", "Harbin", "English", "May", "Sunday"}

SCHEMA = """
create table if not exists fogsea_qbook(
  kanshan_id integer not null, qid text not null, kind text not null, data text not null,
  at text not null, times integer not null default 1, primary key(kanshan_id, qid, kind));
"""


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


# ---------------- 词库 ----------------
@lru_cache(maxsize=1)
def bank() -> dict:
    p = Path(__file__).resolve().parent / "data" / "wordbank.json"
    rows = json.loads(p.read_text(encoding="utf-8"))["rows"]
    words = {r[0]: {"w": r[0], "zh": r[1], "pos": r[2], "lv": r[3], "ph": r[4]} for r in rows}
    by_lv_pos: dict[tuple[int, str], list[str]] = {}
    for w, d in words.items():
        by_lv_pos.setdefault((d["lv"], _pos_group(d["pos"])), []).append(w)
    return {"words": words, "by": by_lv_pos}


def _pos_group(p: str) -> str:
    return "v" if p in ("v", "vi") else p


def word(w: str) -> dict | None:
    return bank()["words"].get(w)


def lv_weights(level: int) -> dict[int, float]:
    """这个学段抽词的权重：本学段为主，下面一档复习，偶尔冒一个高一档的"""
    if level <= 1:
        return {1: 1.0}
    w = {level: 0.6, level - 1: 0.28}
    if level - 2 >= 1:
        w[level - 2] = 0.07
    if level + 1 <= 5:
        w[level + 1] = 0.05
    return w


def sample_words(level: int, n: int, rng: random.Random, pos: tuple[str, ...] = ("n", "v", "adj"),
                 avoid: set[str] | None = None, lv_exact: int | None = None, maxlen: int = 14) -> list[str]:
    by = bank()["by"]
    avoid = avoid or set()
    out: list[str] = []
    weights = {lv_exact: 1.0} if lv_exact else lv_weights(level)
    for _ in range(n * 12):
        if len(out) >= n:
            break
        lv = rng.choices(list(weights), list(weights.values()))[0]
        p = rng.choice(pos)
        lst = by.get((lv, p)) or []
        if not lst:
            continue
        w = rng.choice(lst)
        if w in avoid or w in out or len(w) > maxlen:
            continue
        out.append(w)
    return out


def _distract_zh(w: str, n: int, rng: random.Random) -> list[str]:
    d = word(w)
    if not d:
        return []
    lv = d["lv"]
    seen = {d["zh"]}
    out: list[str] = []
    for x in sample_words(lv, n * 4, rng, pos=(_pos_group(d["pos"]),), avoid={w}):
        z = word(x)["zh"]
        if z not in seen and not (set(z) & set(d["zh"]) and len(set(z) & set(d["zh"])) >= 2):
            seen.add(z)
            out.append(z)
        if len(out) == n:
            break
    return out


def _distract_en(w: str, n: int, rng: random.Random, look_alike: bool = False) -> list[str]:
    d = word(w)
    lv = d["lv"] if d else 2
    pool = sample_words(lv, n * 30, rng, pos=(_pos_group(d["pos"]),) if d else ("n",), avoid={w})
    if look_alike:
        # 听音：拿长得像的（同一个开头、长度差不多）
        def sim(x: str) -> float:
            same = sum(1 for a, b in zip(x, w) if a == b)
            return same * 2 - abs(len(x) - len(w)) + (3 if x[:2] == w[:2] else 0)
        allw = [x for x in bank()["words"] if x != w and x[0] == w[0] and abs(len(x) - len(w)) <= 2]
        rng.shuffle(allw)
        pool = sorted(allw[:300], key=sim, reverse=True)[:8] + pool
        rng.shuffle(pool[:8])
    out: list[str] = []
    for x in pool:
        if x not in out and x != w:
            out.append(x)
        if len(out) == n:
            break
    return out


def _shuf(opts: list, rng: random.Random) -> tuple[list, int]:
    right = opts[0]
    o = list(opts)
    rng.shuffle(o)
    return o, o.index(right)


def _base(qid: str, kind: str, topic: str, lv: int) -> dict:
    return {"id": qid, "kind": kind, "kind_zh": KIND_ZH[kind], "topic": topic, "topic_zh": STUDY.get(topic, ""), "lv": lv}


# ---------------- 单词题 ----------------
def q_en2zh(w: str, rng: random.Random) -> dict | None:
    d = word(w)
    if not d:
        return None
    wrong = _distract_zh(w, 3, rng)
    if len(wrong) < 2:
        return None
    opts, ans = _shuf([d["zh"]] + wrong, rng)
    return _base(f"w:{w}:en2zh", "en2zh", "words", d["lv"]) | {
        "prompt": w, "say": w, "sub": f"{POS_ZH.get(d['pos'], '')}", "options": opts, "answer": ans,
        "explain": f"{w}：{d['zh']}"}


def q_zh2en(w: str, rng: random.Random) -> dict | None:
    d = word(w)
    if not d:
        return None
    wrong = _distract_en(w, 3, rng)
    if len(wrong) < 2:
        return None
    opts, ans = _shuf([w] + wrong, rng)
    return _base(f"w:{w}:zh2en", "zh2en", "words", d["lv"]) | {
        "prompt": d["zh"], "sub": POS_ZH.get(d["pos"], ""), "options": opts, "answer": ans,
        "explain": f"{d['zh']}：{w}"}


def q_listen(w: str, rng: random.Random) -> dict | None:
    d = word(w)
    if not d:
        return None
    wrong = _distract_en(w, 3, rng, look_alike=True)
    if len(wrong) < 2:
        return None
    opts, ans = _shuf([w] + wrong, rng)
    return _base(f"w:{w}:listen", "listen", "spelling", d["lv"]) | {
        "prompt": "", "say": w, "options": opts, "answer": ans, "explain": f"{w}：{d['zh']}"}


def q_spell(w: str, rng: random.Random, level: int) -> dict | None:
    d = word(w)
    if not d or not 3 <= len(w) <= 11:
        return None
    letters = list(w)
    if level >= 3:
        extra = [c for c in "aeioulnrstdm" if c not in w]
        letters += rng.sample(extra, min(2, len(extra)))
    for _ in range(8):
        rng.shuffle(letters)
        if "".join(letters[: len(w)]) != w:
            break
    return _base(f"w:{w}:spell", "spell", "spelling", d["lv"]) | {
        "prompt": d["zh"], "sub": f"{POS_ZH.get(d['pos'], '')} · {len(w)} 个字母", "say": w,
        "letters": letters, "answer": w, "explain": f"{d['zh']}：{w}"}


def q_match(ws: list[str], rng: random.Random) -> dict | None:
    pairs = []
    seen = set()
    for w in ws:
        d = word(w)
        if d and d["zh"] not in seen:
            seen.add(d["zh"])
            pairs.append([w, d["zh"]])
    if len(pairs) < 4:
        return None
    pairs = pairs[:4]
    right = [p[1] for p in pairs]
    rng.shuffle(right)
    lv = max(word(p[0])["lv"] for p in pairs)
    return _base("w:" + "+".join(sorted(p[0] for p in pairs)) + ":match", "match", "words", lv) | {
        "prompt": "", "pairs": pairs, "right": right, "answer": [right.index(p[1]) for p in pairs],
        "explain": "　".join(f"{a} {b}" for a, b in pairs)}


def q_phrase(w: str, rng: random.Random) -> dict | None:
    d = word(w)
    if not d or not d["ph"]:
        return None
    good = [x for x in d["ph"] if any(t in PARTICLES for t in x[0].split())]
    if not good:
        return None
    ph, zh = rng.choice(good)
    toks = ph.split()
    parts = [i for i, t in enumerate(toks) if t in PARTICLES]
    if parts:
        i = rng.choice(parts)
        # 这个词别的词组里用到的小词不拿来当干扰项（不然 press on / press down 都对）
        taken = {x[0].split()[i] for x in d["ph"] if len(x[0].split()) == len(toks) and x[0].split()[:i] == toks[:i]}
        wrong = [p for p in PARTICLES if p != toks[i] and p not in taken]
        rng.shuffle(wrong)
        opts, ans = _shuf([toks[i]] + wrong[:3], rng)
    else:
        i = toks.index(w)
        wrong = _distract_en(w, 3, rng)
        if len(wrong) < 2:
            return None
        opts, ans = _shuf([w] + wrong, rng)
    shown = " ".join("___" if j == i else t for j, t in enumerate(toks))
    return _base(f"p:{ph}", "phrase", "phrase", d["lv"]) | {
        "prompt": shown, "sub": zh, "options": opts, "answer": ans, "explain": f"{ph}：{zh}", "say": ph}


POS_ZH = {"n": "名词", "v": "动词", "vi": "动词", "adj": "形容词", "adv": "副词", "prep": "介词", "pron": "代词", "conj": "连词"}


# ---------------- 语法题 ----------------
def _gid(i: int) -> str:
    t = G[i]
    return f"g:{t[0]}:{i}"


def _tokens(sentence: str) -> tuple[list[str], str]:
    s = sentence.strip()
    end = s[-1] if s[-1] in ".!?" else ""
    body = s[:-1] if end else s
    return body.split(), end


def grammar_items(level: int, topics: list[str] | None = None) -> list[int]:
    ok = []
    for i, (t, lo, hi, *_rest) in enumerate(G):
        if topics and t not in topics:
            continue
        if lo <= level <= hi:
            ok.append(i)
    return ok


def q_grammar(i: int, rng: random.Random, kind: str = "choice") -> dict | None:
    topic, lo, hi, q, opts0, x = G[i]
    lv = lo
    if kind == "choice" or q.count("___") != 1:
        opts, ans = _shuf(list(opts0), rng)
        return _base(_gid(i) + ":choice", "choice", topic, lv) | {
            "prompt": q, "options": opts, "answer": ans, "explain": x, "full": _fill(q, opts0[0])}
    right = opts0[0]
    if any(ch in right for ch in ";/()") or "—" in q:
        return q_grammar(i, rng, "choice")
    full = _fill(q, right)
    if kind == "order":
        toks, end = _tokens(full)
        if not 3 <= len(toks) <= 11:
            return q_grammar(i, rng, "choice")
        shown = list(toks)
        if shown[0] not in PROPER and not shown[0].isupper():
            shown[0] = shown[0][0].lower() + shown[0][1:]
        for _ in range(8):
            rng.shuffle(shown)
            if [s.lower() for s in shown] != [t.lower() for t in toks]:
                break
        return _base(_gid(i) + ":order", "order", topic, lv) | {
            "prompt": "", "tokens": shown, "end": end, "answer": toks, "explain": x, "full": full, "say": full}
    if kind == "error":
        wrongs = [o for o in opts0[1:] if not any(ch in o for ch in ";/()") and o != "/" and o.lower() != right.lower()]
        if not wrongs:
            return q_grammar(i, rng, "choice")
        bad = rng.choice(wrongs)
        pre = q.split("___")[0]
        toks, end = _tokens(_fill(q, bad))
        start = len(pre.split())
        span = list(range(start, start + len(bad.split())))
        if not span or span[-1] >= len(toks):
            return q_grammar(i, rng, "choice")
        return _base(_gid(i) + ":error", "error", topic, lv) | {
            "prompt": "", "tokens": toks, "end": end, "answer": span, "wrong": bad, "right": right,
            "explain": f"{bad} → {right}。{x}", "full": full, "say": full}
    return None


def _fill(q: str, a: str) -> str:
    if a == "/":
        return re.sub(r"\s*___\s*", " ", q).replace("  ", " ").strip()
    if ";" in a:
        parts = [p.strip() for p in a.split(";")]
        for p in parts:
            q = q.replace("___", p, 1)
        return q
    return q.replace("___", a.replace("(should) ", "should "), 1)


# ---------------- 出一组 ----------------
def kinds_for(level: int, topics: list[str]) -> list[tuple[str, float]]:
    """这个学段 + 课题能出哪些题型，各占多少"""
    want_words = not topics or "words" in topics
    want_spell = not topics or "spelling" in topics
    want_phrase = (not topics or "phrase" in topics) and level >= 2
    gram = [t for t in (topics or list(TOPICS)) if t in TOPICS and TOPIC_FROM[t] <= level]
    out: list[tuple[str, float]] = []
    if want_words:
        out += [("en2zh", 3), ("zh2en", 2.5), ("match", 1.2)]
    if want_spell:
        out += [("spell", 2), ("listen", 2)]
    if want_phrase:
        out += [("phrase", 2)]
    if gram and grammar_items(level, gram):
        out += [("choice", 4 if topics else 2.5)]
        if level >= 2:
            out += [("order", 1.6 if topics else 1)]
        if level >= 3:
            out += [("error", 1.6 if topics else 1)]
    return out or [("en2zh", 1), ("zh2en", 1)]


def make(level: int, topics: list[str] | None, n: int, rng: random.Random, avoid: set[str] | None = None,
         words: list[str] | None = None, kinds: list[str] | None = None) -> list[dict]:
    """出 n 道题。words 给了就优先拿这些词出单词题（比如卡组里的词）"""
    level = max(1, min(5, level))
    topics = [t for t in (topics or []) if t in STUDY]
    avoid = set(avoid or ())
    kw = kinds_for(level, topics)
    if kinds:
        kw = [(k, w) for k, w in kw if k in kinds] or [(k, 1.0) for k in kinds]
    gram_topics = [t for t in (topics or list(TOPICS)) if t in TOPICS and TOPIC_FROM[t] <= level]
    gpool = grammar_items(level, gram_topics)
    # 越贴近这个学段的题越容易抽到：高中生不该老碰到小学的题
    gpool.sort(key=lambda i: rng.random() ** (1 / (1 + 3 * (G[i][1] == level) + (G[i][1] == level - 1))))
    own = [w for w in (words or []) if word(w)]
    rng.shuffle(own)
    out: list[dict] = []
    used_kinds: dict[str, int] = {}
    for _ in range(n * 6):
        if len(out) >= n:
            break
        # 同一种题型别连着出太多
        weights = [w / (1 + used_kinds.get(k, 0)) for k, w in kw]
        k = rng.choices([k for k, _ in kw], weights)[0]
        q = None
        if k in ("choice", "order", "error"):
            while gpool and q is None:
                i = gpool.pop()
                q = q_grammar(i, rng, k)
                if q and q["id"] in avoid:
                    q = None
        elif k == "match":
            ws = sample_words(level, 6, rng)
            q = q_match(ws, rng)
        else:
            src = own.pop() if own and rng.random() < 0.5 else None
            w = src or (sample_words(level, 1, rng, maxlen=11 if k == "spell" else 14) or [None])[0]
            if k == "phrase":
                cands = [x for x in sample_words(level, 30, rng) if any(t in PARTICLES for p in word(x)["ph"] for t in p[0].split())]
                w = cands[0] if cands else None
            if w:
                q = {"en2zh": q_en2zh, "zh2en": q_zh2en, "listen": q_listen, "phrase": q_phrase}.get(k, lambda w, r: q_spell(w, r, level))(w, rng)
        if q and q["id"] not in avoid:
            avoid.add(q["id"])
            used_kinds[q["kind"]] = used_kinds.get(q["kind"], 0) + 1
            out.append(q)
    return out


def teach_q(w: str, zh: str, pos: str, rng: random.Random, level: int, others: list[tuple[str, str]]) -> dict:
    """教看山一个词（卡）：大多是看词选义；学段高一点时偶尔换成看义选词 / 听音 / 拼写。
    others：同词性的别的卡（词, 中文），给手写的卡出干扰项用"""
    kinds = ["en2zh"] * 5 + (["zh2en", "listen"] if level >= 2 else ["listen"]) + (["spell"] if level >= 2 and 3 <= len(w) <= 9 else [])
    k = rng.choice(kinds)
    q = None
    if word(w) and word(w)["zh"] == zh:
        q = {"en2zh": q_en2zh, "zh2en": q_zh2en, "listen": q_listen}.get(k, lambda x, r: q_spell(x, r, level))(w, rng)
    if q is None:
        # 手写卡：干扰项从别的卡里拿
        o = [z for _, z in others if z != zh]
        rng.shuffle(o)
        opts, ans = _shuf([zh] + o[:2], rng)
        q = _base(f"w:{w}:en2zh", "en2zh", "words", 1) | {"prompt": w, "say": w, "sub": POS_ZH.get(pos, ""),
                                                          "options": opts, "answer": ans, "explain": f"{w}：{zh}"}
    return q


def check(q: dict, a) -> bool:
    k = q["kind"]
    if k == "spell":
        return str(a).strip().lower() == q["answer"].lower()
    if k == "order":
        return [str(x).lower() for x in (a or [])] == [x.lower() for x in q["answer"]]
    if k == "error":
        return isinstance(a, int) and a in q["answer"]
    if k == "match":
        return list(a or []) == q["answer"]
    return a == q["answer"]


# ---------------- 收藏 / 错题 ----------------
def book(kid: int) -> dict:
    with db.conn() as c:
        rows = c.execute("select qid, kind, data, at, times from fogsea_qbook where kanshan_id=? order by at desc", (kid,)).fetchall()
    out = {"fav": [], "wrong": []}
    for r in rows:
        out[r["kind"]].append({"q": json.loads(r["data"]), "at": r["at"], "times": r["times"]})
    return out


def fav(kid: int, q: dict, on: bool) -> dict:
    qid = str(q.get("id", ""))[:200]
    if not qid:
        raise ValueError("这道题没有编号")
    with db.conn() as c:
        if on:
            c.execute("insert or replace into fogsea_qbook(kanshan_id, qid, kind, data, at, times) values(?,?,?,?,?,1)",
                      (kid, qid, "fav", json.dumps(q, ensure_ascii=False), db.now()))
        else:
            c.execute("delete from fogsea_qbook where kanshan_id=? and qid=? and kind='fav'", (kid, qid))
    return {"ok": True, "on": on}


def answered(kid: int, q: dict, ok: bool, review: bool = False) -> None:
    """答错了进错题本；在错题本里重做答对了就拿出来"""
    qid = str(q.get("id", ""))[:200]
    if not qid:
        return
    with db.conn() as c:
        if not ok:
            r = c.execute("select times from fogsea_qbook where kanshan_id=? and qid=? and kind='wrong'", (kid, qid)).fetchone()
            if r:
                c.execute("update fogsea_qbook set times=times+1, at=?, data=? where kanshan_id=? and qid=? and kind='wrong'",
                          (db.now(), json.dumps(q, ensure_ascii=False), kid, qid))
            else:
                c.execute("insert into fogsea_qbook(kanshan_id, qid, kind, data, at, times) values(?,?,?,?,?,1)",
                          (kid, qid, "wrong", json.dumps(q, ensure_ascii=False), db.now()))
        elif review:
            c.execute("delete from fogsea_qbook where kanshan_id=? and qid=? and kind='wrong'", (kid, qid))


def fav_ids(kid: int) -> list[str]:
    with db.conn() as c:
        return [r["qid"] for r in c.execute("select qid from fogsea_qbook where kanshan_id=? and kind='fav'", (kid,))]


def study_catalog() -> dict:
    return {"levels": LEVELS, "levels_en": LEVEL_EN, "study": STUDY, "topic_from": TOPIC_FROM | {"words": 1, "spelling": 1, "phrase": 2},
            "kinds": KIND_ZH, "count": {lv: sum(1 for d in bank()["words"].values() if d["lv"] <= lv) for lv in LEVELS},
            "grammar_count": {t: sum(1 for g in G if g[0] == t) for t in TOPICS}}
