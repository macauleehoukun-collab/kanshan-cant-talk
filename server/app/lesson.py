"""教学主线：他先讲错，你讲给他听（docs/PRODUCT.md 第六节、计划书 4.1 / 6.4）。

一节课 = 一个北极现象。流程：
  start   → 他说出朴素看法（迷思概念，真心相信）
  explain → 你讲；费曼评估逐条对要点（只看意思，不看术语）
            · 还有没讲到的 → 他针对第一个没懂的点追问
            · 都讲到了     → 他用冰屋生活里的例子复述，等你点"对 / 不太对"
  confirm → 对：学会了，写进"看山的本子"，屋里多一样东西
            不太对：他问哪里不对，回到 explain

他的开场和追问的"意思"是写好的（保证课的结构），说出口的话走角色引擎（保证语气和字数）；
引擎兜底时用写好的那句。没配模型时，费曼评估用关键词匹配，全流程照样能走通。
"""
from __future__ import annotations

import json
from pathlib import Path
import random
import re
from urllib.parse import quote

from . import db, memory
from .config import settings
from .llm import LLMError, chat_json
from .persona.context import build_context
from .persona.engine import speak

SCHEMA = """
create table if not exists lesson_progress(
  kanshan_id integer not null, lesson_id text not null,
  status text not null,                -- active / retell / learned
  covered text not null default '[]',  -- 讲到了的要点 id
  turns integer not null default 0,
  quote text,                          -- 你讲的时候说得最好的一句（写进本子）
  started_at text not null, learned_at text,
  primary key(kanshan_id, lesson_id));
"""
# 后来加的列：说法卡（每个要点的提示 / 划掉的卡）、卡住的次数、用自己的话讲到的要点数
_ADD_COLS = (("cards", "text not null default '{}'"), ("slips", "integer not null default 0"),
             ("own_words", "integer not null default 0"),
             ("dodged", "text not null default '[]'"))  # 他差点信了、被你排除掉的说法（重玩也不清，写进本子）

from .lessons_more import EXTRA_LESSONS  # noqa: E402  第一章后两关 + 第二章
from .lessons_more2 import MORE_LESSONS  # noqa: E402  第四章冰山 + 第五章极光（11-27）
from .lessons_more3 import MORE_LESSONS3  # noqa: E402  化学油灯 + 生物北极熊（11-27）
from .lessons_more4 import MORE_LESSONS4  # noqa: E402  化学钉子 + 生物海豹（11-27）
from .lessons_more5 import MORE_LESSONS5  # noqa: E402  新地图冰下的海：鳕鱼防冻 + 海水为什么咸（11-27）
from .lessons_more6 import MORE_LESSONS6  # noqa: E402  新地图冻土苔原：永久冻土 + 贴地长的植物（11-27）
from .lesson_cards import CARDS  # noqa: E402  多邻国式的说法卡

# 用英语 / 日语上这节课（计划书 6.5）：术语、要点、说法卡、提示的外语版，tools/gen_clil.py 离线生成、看过再用
_CLIL_FILE = Path(__file__).parent / "data" / "clil.json"
CLIL: dict[str, dict] = json.loads(_CLIL_FILE.read_text(encoding="utf-8")) if _CLIL_FILE.exists() else {}
CLIL_LANGS = ("en", "ja")

LESSONS: dict[str, dict] = {
    "lake_fish": {
        "id": "lake_fish",
        "chapter": "lake",
        "subject": "物理",
        "title": "湖底的鱼为什么没冻住",
        "place": "冰钓的洞",
        "item": "温度计",
        "item_note": "插在冰钓的洞边上。你教会他湖底的水是 4 度。",
        "opening": {
            "short": {"line": "冷水沉下去。湖底最冷。", "inner": "那鱼应该冻住了。可它在游。", "action": "point", "emotion": "confused"},
            "long": {"line": "冷水会沉下去的，所以湖底应该最冷。……可是鱼还活着。", "inner": "是鱼特别耐冻吗。还是我哪里想错了。", "action": "point", "emotion": "confused"},
        },
        "belief": "冷的水会沉下去，所以湖底最冷，鱼应该冻住才对",
        "points": [
            {
                "id": "density",
                "label": "4 度最重",  # 讲到以后本子和课卡上显示
                "core": True,  # 本子上优先记讲到这一点的那句话
                "text": "水在 4°C 左右最重（密度最大），会沉到湖底；比 4°C 更冷的水反而轻，浮在上面",
                "keywords": ["4度", "四度", "4°", "4 度", "4℃", "密度", "最重", "最沉"],
                "ask": {"short": "冷水不是最重吗。", "long": "可冷水不是会沉下去吗。湖底的水到底多冷。"},
            },
            {
                "id": "ice_floats",
                "label": "冰浮在上面",  # 讲到以后本子和课卡上显示
                "text": "结冰以后冰比水轻，浮在水面上，所以湖是从上往下冻的，不是从底下冻",
                "keywords": ["浮", "漂", "冰比水轻", "冰轻", "上面先冻", "从上往下"],
                "ask": {"short": "冰为什么在上面。", "long": "那冰为什么在上面，不沉下去。"},
            },
            {
                "id": "lid",
                "label": "冰是盖子",  # 讲到以后本子和课卡上显示
                "text": "冰层像盖子（被子），把下面的水和外面的冷空气隔开，下面的水就不容易再冻",
                "keywords": ["盖", "被子", "隔开", "隔热", "保温", "挡住", "挡着"],
                "ask": {"short": "冰上面那么冷呢。", "long": "外面这么冷，冰下面的水为什么不接着冻。"},
            },
        ],
        "retell": {"short": "湖盖了冰被子。鱼睡下面。", "long": "所以……湖给自己盖了一层冰被子。鱼睡在被子下面，底下是四度。"},
        "prereq": "冰和水是怎么变来变去的",
        "learned_inner": "下次冰钓的时候要看看温度计。",
    },
    **EXTRA_LESSONS,
    **MORE_LESSONS,
    **MORE_LESSONS3,
    **MORE_LESSONS4,
    **MORE_LESSONS5,
    **MORE_LESSONS6,
}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        have = {r[1] for r in c.execute("pragma table_info(lesson_progress)")}
        for col, decl in _ADD_COLS:
            if col not in have:
                c.execute(f"alter table lesson_progress add column {col} {decl}")
    memory.init()  # 学会一课就要建记忆卡


def _size(ctx: dict) -> str:
    return "short" if ctx["max_chars"] <= 15 else "long"


def _progress(kid: int, lid: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from lesson_progress where kanshan_id=? and lesson_id=?", (kid, lid)).fetchone()
    if not r:
        return None
    d = dict(r)
    d["covered"] = json.loads(d["covered"])
    d["cards"] = json.loads(d.get("cards") or "{}")
    d["dodged"] = json.loads(d.get("dodged") or "[]")
    return d


def _save(kid: int, lid: str, **kw) -> None:
    if "covered" in kw:
        kw["covered"] = json.dumps(kw["covered"])
    if "cards" in kw:
        kw["cards"] = json.dumps(kw["cards"], ensure_ascii=False)
    if "dodged" in kw:
        kw["dodged"] = json.dumps(kw["dodged"], ensure_ascii=False)
    cols = ", ".join(f"{k}=?" for k in kw)
    with db.conn() as c:
        c.execute(f"update lesson_progress set {cols} where kanshan_id=? and lesson_id=?", (*kw.values(), kid, lid))


def public(lesson: dict, prog: dict | None) -> dict:
    pts = lesson["points"]
    covered = set(prog["covered"]) if prog else set()
    return {
        "id": lesson["id"],
        "title": lesson["title"],
        "subject": lesson["subject"],
        "item": lesson["item"],
        "status": prog["status"] if prog else "new",
        "points_total": len(pts),
        "points_done": sum(p["id"] in covered for p in pts),
        # 没讲到的要点只给占位，不剧透
        "points": [{"id": p["id"], "label": p["label"] if p["id"] in covered else None,
                    "tr": _tr(lesson["id"], "points", p["id"]) if p["id"] in covered else None} for p in pts],
        "terms": {lang: CLIL[lesson["id"]][lang]["terms"] for lang in CLIL_LANGS if lesson["id"] in CLIL},
        "place": lesson["place"],
        "learned_at": prog.get("learned_at") if prog else None,
        "own_words": (prog or {}).get("own_words") or 0,
    }


def _tr(lid: str, *path) -> dict[str, str] | None:
    """外语版的一段：{"en": ..., "ja": ...}；没有就 None"""
    if lid not in CLIL:
        return None
    out = {}
    for lang in CLIL_LANGS:
        x = CLIL[lid].get(lang)
        for k in path:
            x = x[k] if isinstance(x, list) else (x or {}).get(k)
        if x:
            out[lang] = x
    return out or None


# ---------- 说法卡 ----------
def _target(lesson: dict, covered: list[str]) -> dict | None:
    return next((p for p in lesson["points"] if p["id"] not in covered), None)


def _deck(lid: str, pid: str) -> list[tuple[str, dict]]:
    """这个要点的三张卡，顺序固定打乱（同一个要点每次看到的顺序一样，id 不暴露对错）"""
    c = CARDS[lid][pid]
    deck = [("right", {"t": c["right"]})] + [(f"w{i}", w) for i, w in enumerate(c["wrong"])]
    random.Random(f"{lid}:{pid}").shuffle(deck)
    return deck


def cards_view(lesson: dict, prog: dict | None) -> dict | None:
    """现在该讲的那一个要点：看山问的那句 + 三张说法卡（划掉的标出来）+ 用过的提示"""
    if not prog or prog["status"] != "active" or lesson["id"] not in CARDS:
        return None
    p = _target(lesson, prog["covered"])
    if not p:
        return None
    st = (prog.get("cards") or {}).get(p["id"], {})
    out = set(st.get("out", []))
    c = CARDS[lesson["id"]][p["id"]]
    return {
        "point": p["id"],
        "options": [{"id": str(i), "text": card["t"], "out": i in out,
                     "tr": _tr(lesson["id"], "cards", p["id"], "right") if kind == "right" else _tr(lesson["id"], "cards", p["id"], "wrong", int(kind[1:]))}
                    for i, (kind, card) in enumerate(_deck(lesson["id"], p["id"]))],
        "hint": c["hint"] if st.get("hints", 0) > 0 else None,
        "hint_tr": _tr(lesson["id"], "cards", p["id"], "hint") if st.get("hints", 0) > 0 else None,
        "hints": st.get("hints", 0),
        "index": lesson["points"].index(p),
    }


def list_lessons(kid: int) -> list[dict]:
    return [public(l, _progress(kid, l["id"])) for l in LESSONS.values()]


def _scene(lesson: dict, belief: str, prompt: str) -> dict:
    return {"current_belief": belief, "prompt": prompt, "prereq_title": lesson["prereq"]}


async def _say(kid: int, ctx_scene: dict, user_text: str, planned: dict) -> tuple[dict, dict]:
    """说出口的话走角色引擎；引擎兜底了就用写好的那句（写好的那句本身符合人设）"""
    st = db.get_state(kid)
    assert st
    ctx = build_context(*st, ctx_scene)
    history = db.recent_messages(kid, 8)
    reply, meta = await speak(ctx, user_text, history)
    if meta.get("fallback") or not reply.get("line"):
        reply = {**reply, **planned}
        meta = {**meta, "planned": True}
    return reply, meta


# ---------- 前置课：新课开讲前，先帮他想起来要用到的那一点（知乎评论 12-08：前置课忘了，后面的课不跟着补） ----------
# 新课 → [(前置课, 用到的那个要点)]。只连意思上真用得上的（课里写的 prereq 是一句话，对不上就不连）
NEEDS: dict[str, list[tuple[str, str]]] = {
    "iceberg_tip": [("lake_fish", "ice_floats")],
    "iceberg_blue": [("snow_white", "bounce")],
    "iceberg_fresh": [("sea_ice", "lattice")],
    "sea_ice": [("salt_ice", "freeze_point")],
    "cod_antifreeze": [("salt_ice", "freeze_point")],
    "tern_feet": [("bear_warm", "small_parts")],
    "snow_white": [("white_breath", "scatter")],
}


def recall_need(kid: int, lid: str) -> dict | None:
    """要用到的前置课学过、但快忘了（记忆卡不是"清楚"）：返回那一点的三张卡；不用补就 None"""
    from . import memory
    needs = [(a, b) for a, b in NEEDS.get(lid, []) if a in LESSONS]
    if not needs:
        return None
    learned = [e for e in notebook(kid) if e["id"] in {a for a, _ in needs}]
    weak = {m["id"]: m for m in memory.status(kid, learned) if m["level"] != "clear"}
    for a, pid in needs:
        if a not in weak:
            continue
        L = LESSONS[a]
        p = next(x for x in L["points"] if x["id"] == pid)
        return {"lid": a, "pid": pid, "title": L["title"], "label": p["label"], "level": weak[a]["level_name"],
                "options": [{"id": str(i), "text": card["t"]} for i, (_k, card) in enumerate(_deck(a, pid))]}
    return None


def _recall_line(need: dict, size: str) -> dict:
    if size == "short":
        line = f"等等。「{need['label']}」……是哪个来着？"
    else:
        line = f"等一下，讲这个之前……你上次教我的「{need['title']}」，我有点想不起来了。「{need['label']}」是哪个来着？"
    return {"line": line, "action": "tilt", "emotion": "confused", "inner": "要用到那个。"}


def recall(kid: int, lid: str, card: str) -> dict:
    """前置那一点：挑对了 = 想起来了（记一次复习），挑错了 = 他翻本子念一遍。然后照常开讲"""
    from . import memory
    need = recall_need(kid, lid)
    if not need:
        return start(kid, lid, skip_recall=True)
    deck = _deck(need["lid"], need["pid"])
    try:
        kind, c = deck[int(card)]
    except (ValueError, IndexError):
        raise ValueError("没有这张卡")
    p = next(x for x in LESSONS[need["lid"]]["points"] if x["id"] == need["pid"])
    if kind == "right":
        memory.review(kid, need["lid"], "good")
        said = {"line": "对，是这个。想起来了。那今天这个就好懂了。", "action": "ears_up", "emotion": "happy", "inner": "还在。"}
    else:
        memory.review(kid, need["lid"], "again")
        said = {"line": f"{c.get('why', '好像不是这个。')}……我翻一下本子。噢，是「{p['text']}」", "action": "nod", "emotion": "calm",
                "inner": "这回记住。"}
    db.add_message(kid, "kanshan", said, {"lesson": lid, "step": "recall"})
    out = start(kid, lid, skip_recall=True)
    return {**out, "recalled": {"ok": kind == "right", "reply": said}}


def start(kid: int, lid: str, skip_recall: bool = False) -> dict:
    lesson = LESSONS[lid]
    st = db.get_state(kid)
    assert st
    ctx = build_context(*st)
    prog = _progress(kid, lid)
    if not prog:
        with db.conn() as c:
            c.execute(
                "insert into lesson_progress(kanshan_id,lesson_id,status,covered,turns,started_at)"
                " values(?,?,?,?,?,?)", (kid, lid, "active", "[]", 0, db.now()))
        prog = _progress(kid, lid)
    elif prog["status"] == "learned":
        # 重玩一关：从头再讲一遍，但学会过的不能丢——本子上的那一条、原话、学会的日期都留着
        _save(kid, lid, status="active", covered=[], turns=0, cards={}, slips=0, own_words=0)
        prog = _progress(kid, lid)
    # 刚开讲（还没讲到任何一点）、要用到的前置课快忘了：先帮他想起来
    if not skip_recall and prog["status"] == "active" and not prog["covered"]:
        need = recall_need(kid, lid)
        if need:
            reply = _recall_line(need, _size(ctx))
            db.add_message(kid, "kanshan", reply, {"lesson": lid, "step": "recall"})
            return {"lesson": public(lesson, prog), "reply": reply, "step": "recall", "cards": None, "recall": need}
    # 开场是写好的：这是这节课的"问题"，要保证每次都在
    opening = dict(lesson["opening"][_size(ctx)])
    db.add_message(kid, "kanshan", opening, {"lesson": lid, "step": "opening"})
    step = "confirm" if prog["status"] == "retell" else "explain"
    return {"lesson": public(lesson, prog), "reply": opening, "step": step, "cards": cards_view(lesson, prog)}


# ---------- 费曼评估 ----------
JUDGE_SYSTEM = """你在帮一个学习产品判断：用户给一只小北极狐讲一个科学现象，讲到了哪些要点。
规则：
- 只看意思，不看用词专不专业。小朋友说"冰像个盖子"就算讲到了"冰层隔开冷空气"。
- 讲到了 = 说出了这个要点的核心意思（哪怕不完整、用比喻）。
- 讲错了 = 说了和要点相反的东西（比如说"湖底最冷"）。
- 没提到就是没讲到。不要替用户补全。
- 用户可能用英语或日语讲（在练外语），一样只看意思。
只输出 JSON：{"points":[{"id":"要点id","status":"covered|missing|wrong","evidence":"用户原话里最能说明的一小段，没有就空"}]}"""


def _kw_judge(lesson: dict, text: str) -> dict[str, dict]:
    t = text.replace(" ", "")
    out = {}
    for p in lesson["points"]:
        hit = next((k for k in p["keywords"] if k.replace(" ", "") in t), None)
        out[p["id"]] = {"status": "covered" if hit else "missing", "evidence": hit or ""}
    return out


async def judge(lesson: dict, text: str, history: list[str]) -> tuple[dict[str, dict], str]:
    if settings.use_mock:
        return _kw_judge(lesson, text), "keywords"
    pts = "\n".join(f"- {p['id']}：{p['text']}" for p in lesson["points"])
    before = "\n".join(f"- {h}" for h in history[-4:]) or "（无）"
    msgs = [
        {"role": "system", "content": JUDGE_SYSTEM},
        {"role": "user", "content": f"现象：{lesson['title']}\n要点：\n{pts}\n\n用户之前讲过：\n{before}\n\n用户这次讲的：\n{text}"},
    ]
    try:
        data = await chat_json(msgs, temperature=0.1, max_tokens=500)
        res = {p["id"]: {"status": "missing", "evidence": ""} for p in lesson["points"]}
        for item in data.get("points", []):
            if item.get("id") in res and item.get("status") in ("covered", "missing", "wrong"):
                res[item["id"]] = {"status": item["status"], "evidence": str(item.get("evidence", ""))[:80]}
        return res, "model"
    except (LLMError, AttributeError, TypeError, ValueError):
        return _kw_judge(lesson, text), "keywords"


POINT_SYSTEM = """你在帮一个学习产品判断：一只小北极狐忘了一件事，问了用户一句，用户回答了。判断用户有没有答到点子上。
规则：
- 只看这一个要点，别的不管。只看意思，不看用词专不专业；用比喻、说半句、口语都算。
- 答到点子上 = 说出了这个要点的核心意思，能回答他问的那句话，哪怕不完整。从宽判。
- 讲错了 = 说了和要点相反的东西。
- 用户可能用英语或日语回答，一样只看意思。
只输出 JSON：{"status":"covered|missing|wrong","evidence":"用户原话里最能说明的一小段，没有就空"}"""


async def judge_point(lesson: dict, point: dict, asked: str, text: str) -> str:
    """复习时只判一个要点（冰窟回声）：问的和判的是同一件事。以前拿整课要点去判，答对了也常被算到别的点上"""
    if settings.use_mock:
        return _kw_judge({"points": [point]}, text)[point["id"]]["status"]
    msgs = [
        {"role": "system", "content": POINT_SYSTEM},
        {"role": "user", "content": f"现象：{lesson['title']}\n要点：{point['text']}\n他问的：{asked}\n\n用户回答：{text}"},
    ]
    try:
        data = await chat_json(msgs, temperature=0.1, max_tokens=200)
        st = data.get("status")
        if st in ("covered", "missing", "wrong"):
            return st
    except (LLMError, AttributeError, TypeError, ValueError):
        pass
    return _kw_judge({"points": [point]}, text)[point["id"]]["status"]


_QUESTION = re.compile(r"[？?]|吗|呢|什么|为什么|怎么|哪")
_SENT = re.compile(r"[^。！？!?\n]+[。！？!?]?")


def _best_quote(text: str, evidence: list[str]) -> str:
    """本子上记你讲得最好的一句：优先包含评估证据的那句"""
    sents = [s.strip() for s in _SENT.findall(text) if s.strip()]
    for ev in evidence:
        for s in sents:
            if ev and ev[:6] in s:
                return s[:60]
    return (sents[0] if sents else text)[:60]


async def explain(kid: int, lid: str, text: str) -> dict:
    """用自己的话讲（加分）：费曼评估看讲到了哪些要点"""
    lesson = LESSONS[lid]
    prog = _progress(kid, lid)
    if not prog or prog["status"] != "active":
        raise ValueError("这节课还没开始")
    with db.conn() as c:
        prev = [r["content"] for r in c.execute(
            "select content from messages where kanshan_id=? and role='user' order by id desc limit 4", (kid,))]
    db.add_message(kid, "user", text, {"lesson": lid, "own": True})  # 自己的话：以后能整理成知乎回答
    res, by = await judge(lesson, text, list(reversed(prev)))
    covered = list(prog["covered"])
    newly = [pid for pid, r in res.items() if r["status"] == "covered" and pid not in covered]
    wrong = [pid for pid, r in res.items() if r["status"] == "wrong" and pid not in covered]
    quote = prog.get("quote")
    if newly:
        q = _best_quote(text, [res[p]["evidence"] for p in newly])
        core = {p["id"] for p in lesson["points"] if p.get("core")}
        if not quote or core & set(newly) or not prog.get("own_words"):
            quote = q  # 自己的话比卡上的话更值得记进本子
    _save(kid, lid, quote=quote, own_words=(prog.get("own_words") or 0) + len(newly),
          slips=(prog.get("slips") or 0) + (0 if newly else 1))
    return await _advance(kid, lid, text, newly, wrong, by)


async def choose(kid: int, lid: str, card: str) -> dict:
    """点选一张说法卡：对的那张 = 讲到了这个要点；错的那张 = 他指出哪里说不通，这张划掉"""
    lesson = LESSONS[lid]
    prog = _progress(kid, lid)
    if not prog or prog["status"] != "active":
        raise ValueError("这节课还没开始")
    p = _target(lesson, prog["covered"])
    if not p:
        raise ValueError("都讲完了")
    deck = _deck(lid, p["id"])
    try:
        kind, c = deck[int(card)]
    except (ValueError, IndexError):
        raise ValueError("没有这张卡")
    db.add_message(kid, "user", c["t"], {"lesson": lid, "card": True})
    if kind == "right":
        if not prog.get("quote") or (p.get("core") and not prog.get("own_words")):
            _save(kid, lid, quote=c["t"])
        return await _advance(kid, lid, c["t"], [p["id"]], [], "card")
    cards = dict(prog.get("cards") or {})
    stp = dict(cards.get(p["id"], {}))
    stp["out"] = sorted(set(stp.get("out", [])) | {int(card)})
    cards[p["id"]] = stp
    dodged = list(prog.get("dodged") or [])
    if c["t"] not in dodged:
        dodged.append(c["t"])
    _save(kid, lid, cards=cards, slips=(prog.get("slips") or 0) + 1, turns=prog["turns"] + 1, dodged=dodged)
    st = db.get_state(kid)
    assert st
    short = _size(build_context(*st)) == "short"
    reply = {"line": "……好像不对。" if short else c["why"], "action": "tilt", "emotion": "confused",
             "inner": c["why"] if short else "是不是还有别的说法。"}
    db.add_message(kid, "kanshan", reply, {"lesson": lid, "step": "card_wrong"})
    prog = _progress(kid, lid)
    return {"lesson": public(lesson, prog), "reply": reply, "step": "explain", "newly": [], "miss": True,
            "cards": cards_view(lesson, prog)}


def hint(kid: int, lid: str) -> dict:
    """提示：第一次给一句思路；再要，就划掉一张错的（最多剩对的和一张错的）"""
    lesson = LESSONS[lid]
    prog = _progress(kid, lid)
    if not prog or prog["status"] != "active":
        raise ValueError("这节课还没开始")
    p = _target(lesson, prog["covered"])
    if not p:
        raise ValueError("都讲完了")
    cards = dict(prog.get("cards") or {})
    stp = dict(cards.get(p["id"], {}))
    n = stp.get("hints", 0)
    out = set(stp.get("out", []))
    wrong_left = [i for i, (k, _) in enumerate(_deck(lid, p["id"])) if k != "right" and i not in out]
    if n == 0:
        stp["hints"] = 1
    elif len(wrong_left) > 1:
        stp["hints"] = n + 1
        out.add(wrong_left[0])
        stp["out"] = sorted(out)
    else:
        return {"lesson": public(lesson, prog), "cards": cards_view(lesson, prog), "more": False}
    cards[p["id"]] = stp
    _save(kid, lid, cards=cards, slips=(prog.get("slips") or 0) + (1 if n == 0 else 0))
    prog = _progress(kid, lid)
    cv = cards_view(lesson, prog)
    left = sum(1 for o in (cv or {}).get("options", []) if not o["out"])
    return {"lesson": public(lesson, prog), "cards": cv, "more": left > 2}


async def _advance(kid: int, lid: str, text: str, newly: list[str], wrong: list[str], by: str) -> dict:
    """讲到了新东西以后：还有没懂的就追问下一个，都懂了就复述"""
    lesson = LESSONS[lid]
    prog = _progress(kid, lid)
    assert prog
    covered = list(prog["covered"]) + [n for n in newly if n not in prog["covered"]]
    turns = prog["turns"] + 1
    st = db.get_state(kid)
    assert st
    size = _size(build_context(*st))
    pts = {p["id"]: p for p in lesson["points"]}
    learned_text = "；".join(pts[p]["text"] for p in covered)

    missing = [p for p in lesson["points"] if p["id"] not in covered]
    if missing:
        target = next((pts[w] for w in wrong), missing[0])
        belief = (f"{user_name(st)}刚教你：{learned_text}。但这一点你还没懂：{target['text']}。原来你以为：{lesson['belief']}"
                  if covered else f"{lesson['belief']}（{user_name(st)}在给你讲，你还没被说服）")
        prompt = (f"{lesson['place']}。{user_name(st)}在给你讲「{lesson['title']}」。"
                  f"你听懂了一部分，但还有一点没懂。针对没懂的那一点，用你自己的话问一个具体的问题，比如「{target['ask'][size]}」。"
                  "先简单回应一下对方刚讲的（嗯 / 哦 / 原来……），再问。不要复述全部。这一轮台词必须以问句结尾。")
        planned = {"line": target["ask"][size], "action": "tilt", "emotion": "curious", "inner": "还差一点就懂了。"}
        if by == "card":
            # 点卡要快（多邻国的节奏）：不等模型，先"嗯"一声再问写好的那句
            ack = random.choice(("嗯。", "哦。", "原来是这样。", "嗯……"))
            st_ctx = build_context(*st)
            if len(ack) + len(planned["line"]) <= st_ctx["max_chars"]:
                planned = {**planned, "line": ack + planned["line"]}
            reply, meta = planned, {"planned": True, "fast": True}
        else:
            reply, meta = await _say(kid, _scene(lesson, belief, prompt), text, planned)
        if not _QUESTION.search(reply.get("line", "")):
            # 他只附和没发问，课就停住了：把写好的追问接在后面（放不下就只说追问）
            st_ctx = build_context(*st)
            joined = f"{reply['line'].rstrip('。')}。{planned['line']}"
            reply = {**reply, "line": joined if len(joined) <= st_ctx["max_chars"] else planned["line"]}
            meta = {**meta, "patched": "ask"}
        _save(kid, lid, covered=covered, turns=turns)
        step = "explain"
    else:
        belief = f"你刚弄懂了：{learned_text}"
        prompt = (f"{lesson['place']}。你刚刚弄懂了「{lesson['title']}」。"
                  f"用冰屋或北极生活里的东西，用你自己的话复述一遍。参考这个意思但不要照抄：「{lesson['retell'][size]}」。"
                  "你已经懂了，这一轮不要再提疑问。台词以「所以」开头，最后可以问一句对不对。")
        planned = {"line": lesson["retell"][size], "action": "ears_up", "emotion": "happy", "inner": "是这样吧。"}
        if by == "card":
            reply, meta = planned, {"planned": True, "fast": True}
        else:
            reply, meta = await _say(kid, _scene(lesson, belief, prompt), text, planned)
        if "所以" not in reply.get("line", ""):
            reply, meta = {**reply, **planned}, {**meta, "patched": "retell"}
        _save(kid, lid, covered=covered, turns=turns, status="retell")
        step = "confirm"
    db.add_message(kid, "kanshan", reply, {**meta, "lesson": lid, "judge_by": by})
    prog = _progress(kid, lid)
    return {"lesson": public(lesson, prog), "reply": reply, "step": step, "newly": newly, "ai_generated": True,
            "cards": cards_view(lesson, prog)}


def user_name(st: tuple[dict, dict]) -> str:
    return st[1]["name"]


async def confirm(kid: int, lid: str, ok: bool, point: str | None = None) -> dict:
    """他复述完：对 → 学会；不太对 → 指出哪一点不对就只退回那一点（知乎评论 12-08：别整课重来），没指就从头讲"""
    lesson = LESSONS[lid]
    prog = _progress(kid, lid)
    if not prog or prog["status"] != "retell":
        raise ValueError("他还没复述")
    st = db.get_state(kid)
    assert st
    size = _size(build_context(*st))
    if ok:
        if prog.get("learned_at"):
            _save(kid, lid, status="learned")  # 重玩又讲会了一遍：日期不变，算一次复习
            memory.review(kid, lid, "good")
        else:
            _save(kid, lid, status="learned", learned_at=db.now())
            memory.learn(kid, lid)  # 学会那一刻 = 第一次复习（FSRS 记忆卡）
            from . import diary, teachers
            diary.log(kid, "learn", lid)
            # 学会以后，看山自己去知乎找找谁把这件事讲得最好（本子上的出处、"教过我的人"）
            teachers.find_later(kid, lid, lesson["title"], [p["text"] for p in lesson["points"]])
        k = st[0]
        concepts = [c for c in k["learned_concepts"] if c != lesson["title"]] + [lesson["title"]]
        with db.conn() as c:
            c.execute("update kanshan set learned_concepts=? where id=?",
                      (json.dumps(concepts, ensure_ascii=False), kid))
        reply = {"line": "嗯。记住了。" if size == "short" else "嗯。这个我记住了。写到本子上。",
                 "action": "nod", "emotion": "happy", "inner": lesson.get("learned_inner", "记住了。")}
        db.add_message(kid, "kanshan", reply, {"lesson": lid, "step": "learned"})
        return {"lesson": public(lesson, _progress(kid, lid)), "reply": reply, "step": "learned",
                "item": {"name": lesson["item"], "note": lesson["item_note"]}}
    pt = next((p for p in lesson["points"] if p["id"] == point), None)
    if pt:
        cards = dict(prog.get("cards") or {})
        cards.pop(pt["id"], None)
        _save(kid, lid, status="active", covered=[c for c in prog["covered"] if c != pt["id"]], cards=cards)
        reply = {"line": "……这里不对？" if size == "short" else f"……「{pt['label']}」那里我想岔了？你再讲讲这个，别的我记着。",
                 "action": "ears_down", "emotion": "confused", "inner": "就差一点。"}
    else:
        _save(kid, lid, status="active", covered=[], cards={})
        reply = {"line": "……哪里不对。" if size == "short" else "……哪里不对。你再讲一遍，我从头听。",
                 "action": "ears_down", "emotion": "confused", "inner": "我以为懂了。"}
    db.add_message(kid, "kanshan", reply, {"lesson": lid, "step": "retry"})
    prog = _progress(kid, lid)
    return {"lesson": public(lesson, prog), "reply": reply, "step": "explain", "cards": cards_view(lesson, prog)}


def notebook(kid: int) -> list[dict]:
    """看山的本子：学会的东西、哪天、你怎么讲的"""
    out = []
    with db.conn() as c:
        rows = c.execute("select * from lesson_progress where kanshan_id=? and learned_at is not null order by learned_at desc",
                         (kid,)).fetchall()
    for r in rows:
        l = LESSONS.get(r["lesson_id"])
        if not l:
            continue
        out.append({"id": l["id"], "title": l["title"], "subject": l["subject"], "item": l["item"],
                    "learned_at": r["learned_at"], "quote": r["quote"],
                    "dodged": json.loads(r["dodged"] or "[]") if "dodged" in r.keys() else [],
                    "own_words": r["own_words"] if "own_words" in r.keys() else 0,
                    "points": [p["text"] for p in l["points"]]})
    return out


def forget(kid: int, lid: str) -> None:
    """本子里划掉一条（用户能改能删）"""
    st = db.get_state(kid)
    assert st
    with db.conn() as c:
        c.execute("delete from lesson_progress where kanshan_id=? and lesson_id=?", (kid, lid))
        c.execute("delete from lesson_memory where kanshan_id=? and lesson_id=?", (kid, lid))
        concepts = [x for x in st[0]["learned_concepts"] if x != LESSONS[lid]["title"]]
        c.execute("update kanshan set learned_concepts=? where id=?", (json.dumps(concepts, ensure_ascii=False), kid))



# ---------- 讲给看山，也讲给知乎（docs/ZHIHU.md 第 4 条） ----------
DRAFT_SYSTEM = """你在帮一个人把他讲给小北极狐听的话，整理成一篇知乎回答的草稿。
规则：
- 只能用他自己说过的意思。不加新观点、新事实、新例子，不改结论。
- 可以调整顺序、合并重复、补上"因为 / 所以 / 另外"这类连接词，让它读起来通顺。
- 语气保持他自己的口吻，像真人写的，不要"首先其次最后"，不要小标题，不要 emoji。
- 2 到 4 段，每段 1 到 3 句。
只输出 JSON：{"body": "整理好的正文，段落之间用 \n\n 分开"}"""


def _own_words(kid: int, lid: str) -> list[str]:
    with db.conn() as c:
        rows = c.execute("select content, meta from messages where kanshan_id=? and role='user' and meta like ? order by id",
                         (kid, f'%"lesson": "{lid}"%')).fetchall()
    out = []
    for r in rows:
        meta = json.loads(r["meta"] or "{}")
        if meta.get("own") and r["content"].strip() and r["content"].strip() not in out:
            out.append(r["content"].strip())
    return out


async def zhihu_draft(kid: int, lid: str) -> dict:
    """你用自己的话讲过的，整理成一篇知乎回答草稿。只整理，不替你写观点；你确认后自己去知乎发"""
    lesson = LESSONS[lid]
    st = db.get_state(kid)
    assert st
    if st[1].get("age_mode") in ("toddler", "kid"):
        raise PermissionError("小朋友模式下不往外发东西。")
    said = _own_words(kid, lid)
    prog = _progress(kid, lid)
    if not said and prog and prog.get("quote") and (prog.get("own_words") or 0) > 0:
        said = [prog["quote"]]
    if not said:
        raise ValueError("这一课你还没用自己的话讲过。")
    body, by = "\n\n".join(said), "plain"
    if not settings.use_mock:
        try:
            listed = "\n".join(f"- {x}" for x in said)
            data = await chat_json([
                {"role": "system", "content": DRAFT_SYSTEM},
                {"role": "user", "content": f"问题：{lesson['title']}\n\n他讲过的话（按时间顺序）：\n{listed}"},
            ], temperature=0.3, max_tokens=700)
            if isinstance(data.get("body"), str) and len(data["body"].strip()) >= 10:
                body, by = data["body"].strip(), "model"
        except (LLMError, AttributeError, TypeError, ValueError):
            pass
    title = lesson["title"].rstrip("？?") + "？"
    note = "（这是我讲给家里的刘看山听的。整理段落时用了 AI 辅助，意思都是我自己的。）"
    return {"title": title, "body": body, "note": note, "said": said, "by": by,
            "search_url": "https://www.zhihu.com/search?type=content&q=" + quote(lesson["title"])}
