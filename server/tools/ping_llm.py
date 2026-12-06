"""检查 .env 里配的模型能不能用：每家单独发一句很短的话，打印耗时和回复。

会消耗极少量 token（每家一次，几十个 token）。
用法（在 server 目录）：  .venv\\Scripts\\python.exe tools\\ping_llm.py
"""
from __future__ import annotations

import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings  # noqa: E402
from app.llm import LLMError, _call, parse_json  # noqa: E402

PROMPT = [
    {"role": "system", "content": '只输出一个 JSON 对象：{"line":"一句不超过 8 个字的问候"}'},
    {"role": "user", "content": "你好"},
]


async def main() -> int:
    for err in settings.config_errors:
        print(f"配置有误：{err}")
    if not settings.providers:
        print("没有可用的模型配置（现在会走 mock）。照 .env.example 填好 .env 再试。")
        return 1
    bad = 0
    for i, p in enumerate(settings.providers):
        role = "主力" if i == 0 else "备用"
        t0 = time.perf_counter()
        try:
            text = await _call(p, PROMPT, p.model, 0.2, 100)
            data = parse_json(text)
            print(f"✓ {role} {p.label}  {int((time.perf_counter() - t0) * 1000)} ms  → {data.get('line', data)}")
        except LLMError as e:
            bad += 1
            print(f"✗ {role} {p.label}  {e}")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
