"""说法卡长度去偏：以前 60 组里对的那张永远最长，玩的人挑最长的就能过（知乎评论 12-08）。

每组按 lesson/point 的哈希定一个目标：对卡最长 / 居中 / 最短 各约三分之一。
需要变长的错卡，让模型在不改迷思本身的前提下补半句"学生会顺口说的理由"，中英日一起出。
结果写到 server/tools/out/cards_balanced.json，人看过以后用 --apply 写回 lesson_cards*.py 和 clil.json。

    python server/tools/balance_cards.py            # 生成草稿
    python server/tools/balance_cards.py --apply    # 写回
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app import llm  # noqa: E402
from app.config import settings  # noqa: E402
from app.lesson_cards import CARDS  # noqa: E402

OUT = ROOT / "tools" / "out" / "cards_balanced.json"
CLIL = ROOT / "app" / "data" / "clil.json"


def plan(lid: str, pid: str) -> str:
    h = int(hashlib.md5(f"{lid}/{pid}".encode()).hexdigest(), 16) % 3
    return ("longest", "middle", "shortest")[h]


PROMPT = """你在改一套给中学生的选择卡。一张对的说法，两张错的说法（都是学生真会有的迷思概念）。
现在的问题：对的那张总是最长，学生挑最长的就能蒙对。请把指定的错卡改长，让它看起来和对卡一样"像回事"。

规则：
- 迷思本身不能变（错在哪里不变），只补半句学生会顺口说的理由、例子或后果，让它更像真话。
- 口语、像小孩会说的话；不要书面语，不要感叹号，不要"其实""因为……所以……"堆砌。
- 不要变成对的，也不要变得明显离谱。
- 每张给出中文、英文、日文三版，意思一致。
- 长度目标（中文字数，含标点）：{targets}

对卡：{right}
错卡：
{wrongs}

只输出 JSON：{{"wrong":[{{"i":0,"zh":"","en":"","ja":""}}]}}，只包含需要改的那几张。"""


async def one(lid: str, pid: str, c: dict) -> dict | None:
    r = len(c["right"])
    mode = plan(lid, pid)
    lens = [len(w["t"]) for w in c["wrong"]]
    # 每张错卡的目标长度
    want: dict[int, tuple[int, int]] = {}
    if mode == "shortest":
        want = {0: (r + 4, r + 12), 1: (r + 2, r + 9)}
    elif mode == "middle":
        k = 0 if hashlib.md5(pid.encode()).digest()[0] % 2 else 1
        want = {k: (r + 3, r + 12)}
        if lens[1 - k] < r - 10:
            want[1 - k] = (r - 8, r - 2)
    else:  # longest：对卡还是最长，但错卡别短太多
        for i, n in enumerate(lens):
            if n < r - 10:
                want[i] = (r - 8, r - 3)
    if not want:
        return {"lid": lid, "pid": pid, "mode": mode, "wrong": []}
    targets = "；".join(f"错卡 {i}：{a}–{b} 字" for i, (a, b) in want.items())
    wrongs = "\n".join(f"{i}. {w['t']}（看山的反驳：{w['why']}）" for i, w in enumerate(c["wrong"]))
    msg = PROMPT.format(targets=targets, right=c["right"], wrongs=wrongs)
    p = settings.providers[0]
    for _ in range(3):
        try:
            text = await llm._call(p, [{"role": "user", "content": msg}], p.model, 0.7, 900)
            d = llm.parse_json(text)
            got = [w for w in d.get("wrong", []) if w.get("i") in want and w.get("zh")]
            ok = all(want[w["i"]][0] - 3 <= len(w["zh"]) <= want[w["i"]][1] + 6 for w in got) and len(got) == len(want)
            if ok:
                return {"lid": lid, "pid": pid, "mode": mode, "right": c["right"],
                        "wrong": [{**w, "old": c["wrong"][w["i"]]["t"], "why": c["wrong"][w["i"]]["why"]} for w in got]}
        except Exception as e:  # noqa: BLE001
            print("retry", lid, pid, e)
    print("FAILED", lid, pid)
    return None


async def draft() -> None:
    have = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else []
    done = {(o["lid"], o["pid"]) for o in have}
    jobs = [one(lid, pid, c) for lid, pts in CARDS.items() for pid, c in pts.items() if (lid, pid) not in done]
    out = list(have)
    for i in range(0, len(jobs), 8):
        out += await asyncio.gather(*jobs[i:i + 8])
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps([o for o in out if o], ensure_ascii=False, indent=1), encoding="utf-8")
    print("wrote", OUT, sum(1 for o in out if o), "/", len(have) + len(jobs))


def apply() -> None:
    rows = json.loads(OUT.read_text(encoding="utf-8"))
    clil = json.loads(CLIL.read_text(encoding="utf-8"))
    files = sorted((ROOT / "app").glob("lesson_cards*.py"))
    src = {f: f.read_text(encoding="utf-8") for f in files}
    n = 0
    for r in rows:
        for w in r["wrong"]:
            old = json.dumps(w["old"], ensure_ascii=False)
            new = json.dumps(w["zh"], ensure_ascii=False)
            hit = [f for f in files if src[f].count(f'"t": {old}') == 1]
            if len(hit) != 1:
                print("skip (not unique)", r["lid"], r["pid"], w["old"])
                continue
            src[hit[0]] = src[hit[0]].replace(f'"t": {old}', f'"t": {new}')
            for lang in ("en", "ja"):
                try:
                    clil[r["lid"]][lang]["cards"][r["pid"]]["wrong"][w["i"]] = w[lang]
                except (KeyError, IndexError):
                    print("no clil", r["lid"], lang)
            n += 1
    for f, s in src.items():
        f.write_text(s, encoding="utf-8")
    CLIL.write_text(json.dumps(clil, ensure_ascii=False, indent=1), encoding="utf-8")
    print("applied", n)


if __name__ == "__main__":
    apply() if "--apply" in sys.argv else asyncio.run(draft())
