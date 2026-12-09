"""冰窟：每次进去都不一样的复习冒险（主界面的第三个板块，docs/PLAN.md 2026-11-25）。

冰窟里的"回声"全是你教过他的东西。他快忘的那一课最先冒出来（memory.py 的 FSRS 记忆卡），
你帮他想起来 = 一次复习。不考你，考的还是"你能不能把他教明白"。

一趟冒险：
- 地图：Slay the Spire 式的分层分叉图（参考开源实现 yurkth/stsmapgen、oelna/Slay-the-Spire-Map：
  固定列数的网格，几条路径从上往下走，每步只能去下一层相邻的三列，路径之间不交叉）。
  5 层 + 最深处的回声墙；第一层一定是回声，倒数第一层一定是温泉。
- 房间：回声（他想不起一点，你讲给他听）/ 冰壁上的题（他答，你判）/ 温泉（暖回来）/ 冰晶匣（捡到一样小东西）
- 体温：判错、想不起来各掉 1 点；掉到 0 他冻得受不了，今天就先回家（不惩罚：带回的冰晶和复习照样算）
- 结果：走到第几层、带回几颗冰晶、帮他想起了哪几课
"""
from __future__ import annotations

import json
import random
import re

from . import db, expedition, language, lesson, memory
from .persona.engine import _CRISIS, crisis_reply

SCHEMA = """
create table if not exists cave_runs(
  kanshan_id integer primary key, data text not null, updated_at text not null);
create table if not exists cave_stats(
  kanshan_id integer primary key, runs integer not null default 0, wins integer not null default 0,
  best_floor integer not null default 0, crystals integer not null default 0, last_result text);
-- 走过的每一趟（用户 2026-11-26："怎么还不能回看或者是重置"）：结果 + 每个房间里发生了什么
create table if not exists cave_history(
  id integer primary key, kanshan_id integer not null, at text not null, result text not null, rooms text not null);
create index if not exists cave_history_k on cave_history(kanshan_id, id);
"""

FLOORS = 5        # 普通层数（再往下是最深处）
COLS = 5          # 每层最多几个房间（手机竖屏放得下）
PATHS = 3         # 几条路
WARMTH = 4

ROOM_NAME = {"echo": "回声", "quiz": "冰壁上的题", "rest": "温泉", "treasure": "冰晶匣", "boss": "回声墙", "quiet": "安静的冰洞"}

RELICS = {
    "hand_warmer": {"name": "暖手炉", "note": "体温上限多 1 点，现在就暖回来 1 点。"},
    "magnifier": {"name": "放大镜碎片", "note": "回声里他想不起来的是哪一点，一开始就看得见。"},
    "feather": {"name": "燕鸥羽毛", "note": "下一次失手，不掉体温。"},
    "whistle": {"name": "北极熊的哨子", "note": "冰壁上的题判对了，多一颗冰晶。"},
}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
    language.init()  # 回声里也有外语词


# ---------- 地图 ----------
def _crosses(edges: set[tuple[tuple[int, int], tuple[int, int]]], f: int, a: int, b: int) -> bool:
    """从第 f 层 a 列连到第 f+1 层 b 列，会不会和已有的线交叉"""
    for (f1, c1), (_, d1) in edges:
        if f1 == f and ((a < c1 and b > d1) or (a > c1 and b < d1)):
            return True
    return False


def gen_map(rng: random.Random) -> dict:
    edges: set[tuple[tuple[int, int], tuple[int, int]]] = set()
    starts: list[int] = []
    for p in range(PATHS):
        c = rng.randrange(COLS)
        if p == 1:  # 至少两个不同的入口，第一步就有得选
            while c == starts[0]:
                c = rng.randrange(COLS)
        starts.append(c)
        for f in range(FLOORS - 1):
            opts = [x for x in (c - 1, c, c + 1) if 0 <= x < COLS and not _crosses(edges, f, c, x)]
            nxt = rng.choice(opts) if opts else c
            edges.add(((f, c), (f + 1, nxt)))
            c = nxt
    cells = {(f, c) for e in edges for (f, c) in e} | {(0, s) for s in starts}
    # 房间类型
    types: dict[tuple[int, int], str] = {}
    for f, c in sorted(cells):
        if f == 0:
            t = "echo"
        elif f == FLOORS - 1:
            t = "rest"
        else:
            parents = [types.get(a) for a, b in edges if b == (f, c)]
            pool = ["echo"] * 4 + ["quiz"] * 4 + ["treasure"] * 2
            t = rng.choice(pool)
            if t == "treasure" and "treasure" in parents:
                t = rng.choice(["echo", "quiz"])
        types[(f, c)] = t
    nid = lambda f, c: f"{f}-{c}"  # noqa: E731
    nodes = [{"id": nid(f, c), "f": f, "c": c, "type": types[(f, c)]} for f, c in sorted(cells)]
    nodes.append({"id": "boss", "f": FLOORS, "c": COLS // 2, "type": "boss"})
    links = [[nid(*a), nid(*b)] for a, b in sorted(edges)]
    links += [["start", nid(0, s)] for s in sorted(set(starts))]
    links += [[nid(f, c), "boss"] for f, c in sorted(cells) if f == FLOORS - 1]
    return {"nodes": nodes, "links": links}


# ---------- 存取 ----------
def _load(kid: int) -> dict | None:
    with db.conn() as c:
        r = c.execute("select data from cave_runs where kanshan_id=?", (kid,)).fetchone()
    return json.loads(r["data"]) if r else None


def _store(kid: int, run: dict) -> None:
    with db.conn() as c:
        c.execute("insert or replace into cave_runs(kanshan_id, data, updated_at) values(?,?,?)",
                  (kid, json.dumps(run, ensure_ascii=False), db.now()))


def _stats(kid: int) -> dict:
    with db.conn() as c:
        r = c.execute("select * from cave_stats where kanshan_id=?", (kid,)).fetchone()
    if not r:
        return {"runs": 0, "wins": 0, "best_floor": 0, "crystals": 0, "last_result": None}
    d = dict(r)
    d["last_result"] = json.loads(d["last_result"]) if d["last_result"] else None
    return d


def _learned(kid: int) -> list[dict]:
    return lesson.notebook(kid)


def overview(kid: int) -> dict:
    """进冰窟之前看到的：能不能进、他记得多牢、上一趟走到哪、有没有没走完的一趟"""
    learned = _learned(kid)
    decks = language.learned_decks(kid)
    mem = memory.status(kid, learned + decks)
    run = _load(kid)
    return {
        "locked": not learned and not decks,
        "memory": mem,
        "fading": sum(m["level"] != "clear" for m in mem),
        "stats": _stats(kid),
        "run": public(run) if run and run["status"] == "active" else None,
        "relics": RELICS,
    }


# ---------- 一趟 ----------
def start(kid: int) -> dict:
    learned = _learned(kid)
    if not learned and not language.learned_decks(kid):
        raise ValueError("他还什么都没学会，冰窟里没有回声。先去远征教他一课。")
    rng = random.Random()
    seed = rng.randrange(1 << 30)
    rng.seed(seed)
    run = {
        "seed": seed, "map": gen_map(rng), "pos": "start", "visited": ["start"],
        "warmth": WARMTH, "max_warmth": WARMTH, "relics": [], "crystals": 0,
        "room": None, "status": "active", "floor": -1,
        "echoed": {},            # lid -> [good / hard / again, ...]（这一趟里每次的结果）
        "used_points": [], "used_quiz": [],
    }
    _store(kid, run)
    return public(run)


def _next_ids(run: dict) -> list[str]:
    return [b for a, b in run["map"]["links"] if a == run["pos"]]


def public(run: dict) -> dict:
    out = {k: v for k, v in run.items() if k not in ("used_points", "used_quiz", "seed")}
    room = run.get("room")
    if room:
        out["room"] = _public_room(room)
    out["next"] = _next_ids(run) if run["status"] == "active" and (not room or room.get("done")) else []
    out["relic_info"] = [{"id": r, **RELICS[r]} for r in run["relics"]]
    return out


def _public_room(room: dict) -> dict:
    if room["type"] == "boss":
        return {**room, "stages": [_public_room(s) for s in room["stages"]]}
    hidden = {"truth", "point_text", "keywords", "quote"}
    if room["type"] == "quiz" and room.get("verdict") is None:
        hidden |= {"why"}
    return {k: v for k, v in room.items() if k not in hidden}


def _node(run: dict, nid: str) -> dict:
    return next(n for n in run["map"]["nodes"] if n["id"] == nid)


async def go(kid: int, nid: str) -> dict:
    run = _load(kid)
    if not run or run["status"] != "active":
        raise ValueError("这一趟已经结束了")
    if run["room"] and not run["room"].get("done"):
        raise ValueError("这个房间还没走完")
    if nid not in _next_ids(run):
        raise ValueError("那边走不过去")
    node = _node(run, nid)
    _keep(run)
    run["pos"] = nid
    run["visited"].append(nid)
    run["floor"] = node["f"]
    t = node["type"]
    # 学会的课还不多：回声 / 题都用过了就换一种；都用完了就是一个安静的冰洞（不重复问同一件事）
    if t in ("echo", "quiz"):
        left = {"echo": bool(_fresh_points(kid, run)) or bool(_fresh_words(kid, run)), "quiz": bool(_fresh_quiz(kid, run))}
        if not left[t]:
            t = "quiz" if t == "echo" and left["quiz"] else "echo" if t == "quiz" and left["echo"] else "quiet"
    if t == "echo":
        # 学过外语词卡：回声有时候是一个他忘了的词
        words = _fresh_words(kid, run)
        pts = _fresh_points(kid, run)
        run["room"] = _word_room(kid, run) if words and (not pts or random.random() < 0.4) else await _echo_room(kid, run)
    elif t == "quiz":
        run["room"] = _quiz_room(kid, run)
    elif t == "quiet":
        run["crystals"] += 1
        run["room"] = {"type": "quiet", "done": True, "crystals": 1,
                       "line": random.choice(["这里很安静。他在冰壁上画了一条小鱼。", "没有回声。他把耳朵贴在冰上听了一会儿。",
                                              "冰壁上有一颗小冰晶。他抠下来了。"])}
    elif t == "rest":
        gain = min(2, run["max_warmth"] - run["warmth"])
        run["warmth"] += gain
        run["room"] = {"type": "rest", "gain": gain, "done": True,
                       "line": "……好暖。" if gain else "泡一会儿。尾巴都暖了。"}
    elif t == "treasure":
        have = set(run["relics"])
        left = [r for r in RELICS if r not in have]
        if left:
            r = random.choice(left)
            run["relics"].append(r)
            if r == "hand_warmer":
                run["max_warmth"] += 1
                run["warmth"] = min(run["max_warmth"], run["warmth"] + 1)
            run["room"] = {"type": "treasure", "relic": {"id": r, **RELICS[r]}, "done": True}
        else:
            run["crystals"] += 2
            run["room"] = {"type": "treasure", "relic": None, "crystals": 2, "done": True}
    else:  # boss：回声墙。一段回声 + 两道冰壁上的题，一段一段来
        stages = [await _echo_room(kid, run), _quiz_room(kid, run), _quiz_room(kid, run)]
        run["room"] = {"type": "boss", "stages": stages, "i": 0, "done": False}
    _store(kid, run)
    return public(run)


def _fresh_points(kid: int, run: dict) -> list[str]:
    return [f"{e['id']}:{p['id']}" for e in _learned(kid) for p in lesson.LESSONS[e["id"]]["points"]
            if f"{e['id']}:{p['id']}" not in run["used_points"]]


def _fresh_words(kid: int, run: dict) -> list[str]:
    return [f"{d['deck']}:{w}" for d in language.learned_decks(kid) for w in language._deck(d["deck"])[1]["words"]
            if f"{d['deck']}:{w}" not in run["used_points"]]


def _word_room(kid: int, run: dict) -> dict:
    """回声：他忘了一个外语词。最快忘的那一组优先"""
    decks = language.learned_decks(kid)
    mem = {m["id"]: m for m in memory.status(kid, decks)}
    decks.sort(key=lambda d: mem.get(d["id"], {}).get("r", 1))
    for d in decks:
        got = language.echo_pick(d["deck"], run["used_points"])
        if got:
            wid, info = got
            run["used_points"].append(f"{d['deck']}:{wid}")
            m = mem.get(d["id"], {})
            return {
                "ask": info["ask"],
                "type": "echo", "kind": "word", "lid": d["id"], "deck": d["deck"], "word_id": wid,
                "title": d["title"], "subject": info["lang"], "item": None, "img": info["img"],
                "memory": m.get("level", "clear"), "memory_name": m.get("level_name", "记得很牢"),
                "point_id": wid, "label": f"{info['zh']} → {info['word']}", "point_text": f"「{info['zh']}」是 {info['word']}",
                "keywords": [], "quote": None,
                "reply": {"line": info["ask"], "action": "tilt", "emotion": "confused", "inner": "就在嘴边。"},
                "tries": 0, "hint": None, "done": False, "outcome": None, "answer": None,
                "show_label": False,
            }
    return {"type": "quiet", "done": True, "crystals": 1, "line": "没有回声。他把耳朵贴在冰上听了一会儿。"}


def _fresh_quiz(kid: int, run: dict) -> list[str]:
    return [f"{e['id']}:{i}" for e in _learned(kid) for i, _ in enumerate(expedition.QUIZ.get(e["id"], []))
            if f"{e['id']}:{i}" not in run["used_quiz"]]


def _pick_lesson(kid: int, run: dict) -> dict:
    learned = _learned(kid)
    mem = memory.status(kid, learned)  # 最快忘的在前面
    has_pts = {k.split(":")[0] for k in _fresh_points(kid, run)}
    mem = [m for m in mem if m["id"] in has_pts] or mem
    fresh = [m for m in mem if m["id"] not in run["echoed"]]
    pool = fresh or mem
    # 前两个里挑一个：快忘的优先，但不总是同一课
    pick = random.choice(pool[:2]) if len(pool) > 1 and random.random() < 0.35 else pool[0]
    return lesson.LESSONS[pick["id"]] | {"_level": pick["level"], "_level_name": pick["level_name"]}


async def _echo_room(kid: int, run: dict) -> dict:
    L = _pick_lesson(kid, run)
    pts = [p for p in L["points"] if f"{L['id']}:{p['id']}" not in run["used_points"]] or L["points"]
    p = random.choice(pts)
    run["used_points"].append(f"{L['id']}:{p['id']}")
    st = db.get_state(kid)
    assert st
    size = lesson._size(lesson.build_context(*st))
    # 他问的就是课里写好的那一句追问：保证问的正是要复习的那一点、不把答案说漏。
    # （试过让模型现编：会把"冰窟里的回声"当成对方的名字、问到别的课上去。判断你讲没讲到仍然由模型做）
    reply = {"line": p["ask"][size], "action": "tilt", "emotion": "confused",
             "inner": "你教过我的。只记得一半。"}
    quote = next((e["quote"] for e in _learned(kid) if e["id"] == L["id"]), None)
    return {
        "ask": reply["line"],
        "type": "echo", "lid": L["id"], "title": L["title"], "subject": L["subject"], "item": L["item"],
        "memory": L["_level"], "memory_name": L["_level_name"],
        "point_id": p["id"], "label": p["label"], "point_text": p["text"], "keywords": p["keywords"], "quote": quote,
        "reply": reply, "tries": 0, "hint": None, "done": False, "outcome": None, "answer": None,
        "show_label": "magnifier" in run["relics"],
    }


def _quiz_room(kid: int, run: dict) -> dict:
    learned = [e["id"] for e in _learned(kid)]
    pool = [(lid, i) for lid in learned for i, _ in enumerate(expedition.QUIZ.get(lid, []))]
    fresh = [x for x in pool if f"{x[0]}:{x[1]}" not in run["used_quiz"]]
    lid, i = random.choice(fresh or pool)
    run["used_quiz"].append(f"{lid}:{i}")
    q = expedition.QUIZ[lid][i]
    return {"type": "quiz", "lid": lid, "title": lesson.LESSONS[lid]["title"], "q": q["q"], "a": q["a"],
            "truth": q["truth"], "why": q["why"], "verdict": None, "right": None, "done": False}


def _current(run: dict) -> dict:
    room = run["room"]
    if not room:
        raise ValueError("现在不在房间里")
    return room["stages"][room["i"]] if room["type"] == "boss" else room


def _hurt(run: dict) -> bool:
    """失手：掉 1 点体温（有燕鸥羽毛就用掉羽毛）。返回是不是被羽毛挡住了"""
    if "feather" in run["relics"]:
        run["relics"].remove("feather")
        return True
    run["warmth"] -= 1
    return False


def _after_stage(kid: int, run: dict) -> None:
    """一个房间（或回声墙的一段）结束以后：体温见底就回家；回声墙每段都过了就是走到底了"""
    room = run["room"]
    if run["warmth"] <= 0:
        room["done"] = True
        _finish(kid, run, "cold")
        return
    if room["type"] == "boss":
        if room["i"] < len(room["stages"]) - 1:
            room["i"] += 1
        else:
            room["done"] = True
            run["crystals"] += 3
            _finish(kid, run, "won")
    else:
        room["done"] = True


async def echo_answer(kid: int, text: str | None) -> dict:
    """回声：你讲给他听。text 为空 = "我也想不起来了，翻本子吧\""""
    run = _load(kid)
    if not run or run["status"] != "active":
        raise ValueError("这一趟已经结束了")
    room = _current(run)
    if room["type"] != "echo" or room["done"]:
        raise ValueError("这里没有回声")
    word = room.get("kind") == "word"
    L = None if word else lesson.LESSONS[room["lid"]]
    if text and _CRISIS.search(text):
        # 安全优先：放下游戏，用固定的求助话术；不掉体温、不算失手
        st = db.get_state(kid)
        assert st
        room["reply"] = crisis_reply(st[1].get("age_mode", "adult"))
        room["safety"] = True
        _store(kid, run)
        return public(run)
    covered = False
    lid = room["lid"]
    if text:
        room["answer"] = text[:200]
        if word:
            covered = language.check(room["deck"].split(".")[0], room["word_id"], text) == "right"
        else:
            pt = next(p for p in L["points"] if p["id"] == room["point_id"])
            covered = await lesson.judge_point(L, pt, room.get("ask") or "", text) == "covered"
    if covered:
        how = "good" if room["tries"] == 0 else "hard"
        memory.review(kid, lid, how)
        run["echoed"].setdefault(lid, []).append(how)
        gain = 2 if how == "good" else 1
        run["crystals"] += gain
        room.update(done=True, outcome=how, gained=gain, reply={
            "line": "啊。对。想起来了。" if how == "good" else "……对，就是这个。差点忘了。",
            "action": "ears_up", "emotion": "happy", "inner": f"{room['label']}。这回记牢一点。"})
        _after_stage(kid, run)
    elif text and room["tries"] == 0:
        # 没讲到那一点：他给你一点线索（你当时说的那句话的开头）
        room["tries"] = 1
        q = room.get("quote") or ""
        if word:
            room["hint"] = room["label"].split("→")[-1].strip()[:1] + "……"  # 第一个字母 / 假名
        else:
            room["hint"] = (q[:9] + "……") if q else room["label"]
        room["reply"] = {"line": "嗯……好像不是这个。你那时候是不是说过……", "action": "tilt", "emotion": "confused",
                         "inner": "就在嘴边。"}
    else:
        # 还是想不起来 / 你也不记得了：他翻开本子，把要点念一遍（又学了一次，记忆卡记 Again）
        memory.review(kid, lid, "again")
        run["echoed"].setdefault(lid, []).append("again")
        saved = _hurt(run)
        room.update(done=True, outcome="again", saved=saved, reveal=room["point_text"], reply={
            "line": "我翻了本子。原来是这样。", "action": "nod", "emotion": "calm", "inner": "这回记住。"})
        _after_stage(kid, run)
    _store(kid, run)
    return public(run)


def quiz_judge(kid: int, verdict: bool) -> dict:
    run = _load(kid)
    if not run or run["status"] != "active":
        raise ValueError("这一趟已经结束了")
    room = _current(run)
    if room["type"] != "quiz" or room["verdict"] is not None:
        raise ValueError("这里没有要判的题")
    right = verdict == room["truth"]
    room.update(verdict=verdict, right=right, done=True)
    if right:
        gain = 2 if "whistle" in run["relics"] else 1
        run["crystals"] += gain
        room["gained"] = gain
    else:
        room["saved"] = _hurt(run)
    _after_stage(kid, run)
    _store(kid, run)
    return public(run)


def leave(kid: int) -> dict:
    run = _load(kid)
    if not run or run["status"] != "active":
        raise ValueError("这一趟已经结束了")
    _finish(kid, run, "left")
    _store(kid, run)
    return public(run)


def _digest(room: dict) -> dict:
    """一个走完的房间，留给"回看"的样子：问了什么、你怎么答的、结果"""
    t = room["type"]
    if t == "boss":
        return {"type": "boss", "stages": [_digest(s) for s in room["stages"][: room.get("i", 0) + 1]]}
    if t == "echo":
        return {"type": "echo", "title": room.get("title"), "ask": room.get("ask"), "answer": room.get("answer"),
                "outcome": room.get("outcome"), "point": room.get("point_text") or room.get("label")}
    if t == "quiz":
        return {"type": "quiz", "title": room.get("title"), "q": room.get("q"), "a": room.get("a"),
                "verdict": room.get("verdict"), "right": room.get("right"), "truth": room.get("truth"), "why": room.get("why")}
    if t == "treasure":
        rel = room.get("relic")
        return {"type": "treasure", "line": f"捡到了{rel['name']}：{rel['note']}" if rel else f"冰晶匣里是 {room.get('crystals', 0)} 颗冰晶。"}
    return {"type": t, "line": room.get("line")}


def _keep(run: dict) -> None:
    room = run.get("room")
    if room and (room.get("done") or room["type"] == "boss"):
        run.setdefault("past", {})[run["pos"]] = _digest(room)


def _finish(kid: int, run: dict, how: str) -> None:
    _keep(run)
    run["status"] = how
    depth = FLOORS + 1 if how == "won" else max(0, run["floor"] + 1)
    deck_title = {d["id"]: d["title"] for d in language.learned_decks(kid)}
    titles = {lid: deck_title.get(lid) or lesson.LESSONS[lid]["title"] for lid in run["echoed"]}
    result = {"how": how, "depth": depth, "crystals": run["crystals"],
              "echoed": [{"id": lid, "title": titles[lid], "how": hs[-1], "times": len(hs),
                          "recalled": sum(h != "again" for h in hs)} for lid, hs in run["echoed"].items()]}
    from . import care
    result["loot"] = care.give_safe(kid, fish=2, toy=1) if how == "won" else care.give_safe(kid, fish=1)
    run["result"] = result
    with db.conn() as c:
        c.execute("insert or ignore into cave_stats(kanshan_id) values(?)", (kid,))
        c.execute("update cave_stats set runs=runs+1, wins=wins+?, best_floor=max(best_floor, ?), crystals=crystals+?, "
                  "last_result=? where kanshan_id=?",
                  (1 if how == "won" else 0, depth, run["crystals"], json.dumps(result, ensure_ascii=False), kid))
        rooms = [{"node": nid, **run.get("past", {})[nid]} for nid in run["visited"] if nid in run.get("past", {})]
        c.execute("insert into cave_history(kanshan_id, at, result, rooms) values(?,?,?,?)",
                  (kid, db.now(), json.dumps(result, ensure_ascii=False), json.dumps(rooms, ensure_ascii=False)))


# ---------- 回看 / 重来 / 清空 ----------
def history(kid: int, limit: int = 60) -> list[dict]:
    """走过的每一趟，最近的在前"""
    with db.conn() as c:
        rows = c.execute("select id, at, result, rooms from cave_history where kanshan_id=? order by id desc limit ?",
                         (kid, limit)).fetchall()
    return [{"id": r["id"], "at": r["at"], "result": json.loads(r["result"]), "rooms": json.loads(r["rooms"])} for r in rows]


def restart(kid: int) -> dict:
    """这一趟不走了，马上重新进一趟（这一趟按"先回家"记）"""
    run = _load(kid)
    if run and run["status"] == "active":
        _finish(kid, run, "left")
        _store(kid, run)
    return start(kid)


def reset_records(kid: int) -> dict:
    """清空冰窟的记录（走过几趟、最深到哪、每一趟的回看）。他学会的东西和记忆不动。"""
    with db.conn() as c:
        c.execute("delete from cave_history where kanshan_id=?", (kid,))
        c.execute("delete from cave_stats where kanshan_id=?", (kid,))
        c.execute("delete from cave_runs where kanshan_id=?", (kid,))
    return overview(kid)
