"""看山自己在做的事（PRODUCT 痛点 5："回来时看到他在做自己的事"——之前只有一句泛泛的问候，画面没做）。

你一进冰屋，先看到他在忙自己的：摆弄你教会他那一课留下的东西、小声念你教的外语词、练他在雾海里说过的句子，
夜里（看山的时钟）就是在打瞌睡。过两三秒他才发现你来了，说一句刚才在干什么。

只用真东西：没教会过的课、没教过的词不会出现；什么都还没学，就不演（照常打招呼）。
同一个时段（看山时钟每两小时一段）结果固定，刷新不会换来换去。不调模型。
"""

from __future__ import annotations

import json
import random

from . import db, diary


def _learned(kid: int) -> list[dict]:
    from .lesson import LESSONS
    with db.conn() as c:
        if not c.execute("select 1 from sqlite_master where type='table' and name='lesson_progress'").fetchone():
            return []
        rows = c.execute("select lesson_id from lesson_progress where kanshan_id=? and learned_at is not null "
                         "order by learned_at desc limit 12", (kid,)).fetchall()
    return [LESSONS[r[0]] for r in rows if r[0] in LESSONS]


def _sentences(kid: int) -> list[str]:
    with db.conn() as c:
        if not c.execute("select 1 from sqlite_master where type='table' and name='fogsea_sentences'").fetchone():
            return []
        return [r[0] for r in c.execute("select text from fogsea_sentences where kanshan_id=? order by at desc limit 8", (kid,))]


def _label(L: dict, rng: random.Random) -> str:
    pts = [p for p in L.get("points", []) if p.get("label")]
    if not pts:
        return ""
    core = [p for p in pts if p.get("core")]
    return rng.choice(core or pts)["label"]


def now(kid: int) -> dict | None:
    st = db.get_state(kid)
    if not st:
        return None
    k = st[0]
    t = diary._now(kid)
    slot = f"{t.date().isoformat()}:{t.hour // 2}"
    rng = random.Random(f"pastime:{kid}:{slot}")
    lessons = _learned(kid)
    vocab = k.get("vocab") or {}
    words = [("en", w) for w in vocab.get("en", []) if len(w) > 1] + [("ja", w) for w in vocab.get("ja", [])]
    sents = _sentences(kid)

    night = t.hour >= 22 or t.hour < 6
    if night and (lessons or words):
        if lessons:
            L = rng.choice(lessons[:4])
            dream = f"{L['item']}……"
        else:
            dream = f"{words[0][1]}……"
        return {"kind": "sleep", "clip": "sleepy", "think": dream, "doing": "在打瞌睡", "lesson": lessons[0]["id"] if lessons else None,
                "say": rng.choice(["……嗯？你来了。我刚才睡着了。", "……我没睡。就闭了一下眼睛。"])}

    opts: list[tuple[str, int]] = []
    if lessons:
        opts.append(("lesson", 4))
    if words:
        opts.append(("word", 3))
    if sents:
        opts.append(("sentence", 2))
    if not opts:
        return None
    kind = rng.choices([o[0] for o in opts], [o[1] for o in opts])[0]

    if kind == "lesson":
        L = rng.choice(lessons[:5])
        label = _label(L, rng)
        item = L["item"]
        think = f"{label}……" if label else f"{item}……"
        say = rng.choice([
            f"你来了。我刚才在摆弄{item}。{label}，我还记得。" if label else f"你来了。我刚才在摆弄{item}。",
            f"我在想{L['title']}。{label}。……对吧。" if label else f"我在想{L['title']}。",
            f"{item}我又看了一会儿。你教的那个，我没忘。",
        ])
        return {"kind": "lesson", "clip": "sway", "think": think, "lesson": L["id"], "say": say, "doing": f"在摆弄{item}，没发现你进来"}

    if kind == "word":
        lang, w = rng.choice(words[-8:])
        think = f"{w}……{w}……"
        say = (f"你教我的 {w}，我刚才自己念了好几遍。" if lang == "en"
               else f"「{w}」。我自己念了几遍，不知道念得对不对。")
        return {"kind": "word", "clip": "sway", "think": think, "word": w, "lang": lang, "say": say, "doing": f"在小声念 {w}"}

    s = rng.choice(sents[:5])
    return {"kind": "sentence", "clip": "sway", "think": s, "word": s, "lang": "en", "doing": "在对着墙练一句英语",
            "say": rng.choice([f"我在练这句。{s}", f"{s}……Archie 说我念得还行。"])}


def dump(kid: int) -> str:
    return json.dumps(now(kid), ensure_ascii=False)


def thoughts(kid: int) -> list[dict]:
    """点他一下，问"你刚才在想什么"：一次说一件，都是真东西（想学的、刚学会的、你教的词、雾海里的句子）。
    每条：line（说出口的）/ inner（心里话泡泡，短）/ action。同一个时段顺序固定，点一次换下一件。"""
    from . import wish as _wish
    st = db.get_state(kid)
    if not st:
        return []
    t = diary._now(kid)
    rng = random.Random(f"thoughts:{kid}:{t.date().isoformat()}:{t.hour // 2}")
    out: list[dict] = []
    w = _wish.now(kid)
    if w:
        out.append({"line": f"{w['note']}……我在想这个。你知道吗？", "inner": w["note"], "action": "tilt"})
    lessons = _learned(kid)
    if lessons:
        L = lessons[0]
        label = _label(L, rng)
        out.append({"line": f"在想{L['title'].rstrip('？?')}。{label + '，' if label else ''}是你教我的。我又想了一遍，还是对的。",
                    "inner": f"{label or L['item']}……", "action": "ears_up"})
    vocab = (st[0].get("vocab") or {})
    words = [w for w in vocab.get("en", []) if len(w) > 2][-6:]
    if words:
        x = rng.choice(words)
        out.append({"line": f"{x}。{x}……我在想这个词还能用在哪儿。", "inner": f"{x}……", "action": "tilt"})
    sents = _sentences(kid)
    if sents:
        s = rng.choice(sents[:5])
        out.append({"line": f"雾海里说过的那句。{s}……我想再说一遍。", "inner": s, "action": "point"})
    rng.shuffle(out)
    out.append({"line": "……没在想什么。就是在看你。", "inner": "", "action": "tail_curl"})
    return out
