"""用英语 / 日语上这节课（计划书 6.5）：把每节课的要点、说法卡、提示、术语翻成英语和日语，写进 app/data/clil.json。

离线跑一次，结果人工看过再用；运行时不调模型。已有的课会跳过（--force 全部重来，或者跟课 id 只重做那几节）。
用法（项目根目录）：server\\.venv\\Scripts\\python.exe server\\tools\\gen_clil.py [--force] [lesson_id ...]
"""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.lesson import LESSONS  # noqa: E402
from app.lesson_cards import CARDS  # noqa: E402
from app.llm import chat_json  # noqa: E402

OUT = ROOT / "app" / "data" / "clil.json"

SYSTEM = """你在给一个中文学习产品做"用外语上这节课"的版本：小北极狐看山在学一个科学现象，用户挑说法卡讲给他听。
把给你的中文内容翻成英语和日语。要求：
- 意思一个字都不能变。错的说法卡是故意写错的迷思概念，翻译后也必须是同样的错法，不要纠正。
- 英语：简单、自然，初中到高一的课本程度，句子短。不要中式英语。
- 日语：自然的日语，常用汉字可以用，句子短，です/ます 体。
- terms：这节课最关键的 3–5 个术语，必须是单个名词或很短的名词短语（中文 2–5 个字，英语 1–3 个词，日语一个词），不要整句；中文原词 + 外语。日语术语给 kana（平假名读音）。
- points：每个要点一句很短的外语标题（英语不超过 8 个词）。
只输出 JSON，格式：
{"en":{"terms":[{"zh":"","t":""}],"points":{"要点id":""},"cards":{"要点id":{"right":"","wrong":["",""],"hint":""}}},
 "ja":{"terms":[{"zh":"","t":"","kana":""}],"points":{"要点id":""},"cards":{"要点id":{"right":"","wrong":["",""],"hint":""}}}}
wrong 数组的顺序和给你的一样。"""


def _src(lid: str) -> str:
    l = LESSONS[lid]
    lines = [f"现象：{l['title']}", "要点："]
    for p in l["points"]:
        c = CARDS[lid][p["id"]]
        lines.append(f"- id={p['id']} 标题：{p['label']}（说明：{p['text']}）")
        lines.append(f"  对的说法：{c['right']}")
        for w in c["wrong"]:
            lines.append(f"  错的说法：{w['t']}")
        lines.append(f"  提示：{c['hint']}")
    return "\n".join(lines)


def _ok(lid: str, d: dict) -> bool:
    pids = [p["id"] for p in LESSONS[lid]["points"]]
    for lang in ("en", "ja"):
        x = d.get(lang) or {}
        if not (3 <= len(x.get("terms") or []) <= 6):
            return False
        if set(x.get("points") or {}) != set(pids) or set(x.get("cards") or {}) != set(pids):
            return False
        for pid in pids:
            c = x["cards"][pid]
            if not c.get("right") or not c.get("hint") or len(c.get("wrong") or []) != len(CARDS[lid][pid]["wrong"]):
                return False
        if lang == "ja" and not all(t.get("kana") for t in x["terms"]):
            return False
    return True


async def one(lid: str) -> dict:
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": _src(lid)}]
    for _ in range(3):
        d = await chat_json(msgs, temperature=0.2, max_tokens=3000)
        if _ok(lid, d):
            return d
        print(f"  {lid}: 格式不对，重来")
    raise RuntimeError(lid)


async def main(args: list[str]) -> None:
    force = "--force" in args
    only = [a for a in args if not a.startswith("--")]
    data = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    todo = [lid for lid in LESSONS if lid in CARDS and (lid in only or (not only and (force or lid not in data)))]
    for lid in todo:
        print(lid)
        data[lid] = await one(lid)
        OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"共 {len(data)} 节")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
