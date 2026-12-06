"""检查知乎开放平台接不接得通：把每个接口都打一遍，打印耗时和拿到几条。

会消耗少量额度（热榜 1 次、推荐 1 次、搜索 2 次、额度查询不消耗）。
用法（在 server 目录）：

    .venv\\Scripts\\python.exe tools\\zhihu_check.py
    .venv\\Scripts\\python.exe tools\\zhihu_check.py --quota     # 只查今日额度
    .venv\\Scripts\\python.exe tools\\zhihu_check.py --clear     # 清掉本地缓存后再试

没配 ZHIHU_ACCESS_SECRET 时不会报错，只会告诉你去哪领。
"""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import zhihu  # noqa: E402


async def main(argv: list[str]) -> int:
    if "--clear" in argv:
        zhihu.clear_cache()
        print("缓存已清空\n")

    if "--quota" in argv:
        if not zhihu.available():
            print("没有配 ZHIHU_ACCESS_SECRET（developer.zhihu.com/profile 领）")
            return 1
        for q in await zhihu.quota():
            print(f"  {q.get('APIName'):<8} {q.get('RemainingQuota')}/{q.get('TotalQuota')}（已用 {q.get('TotalUsed')}）")
        return 0

    print(f"知乎开放平台 · {zhihu.BASE}")
    print(f"Access Secret：{'已配置' if zhihu.available() else '未配置'}\n")

    res = await zhihu.probe()
    if not res["available"]:
        print(f"跳过所有接口：{res['hint']}")
        print("\n拿到密钥后写进项目根目录 .env 的 ZHIHU_ACCESS_SECRET=...，再跑一次这个脚本。")
        return 1

    bad = 0
    for r in res["results"]:
        mark = "✓" if r["ok"] else "✗"
        bad += 0 if r["ok"] else 1
        print(f"{mark} {r['label']:<8} {r['ms']:>5} ms  {r['note']}")
    print()
    if bad:
        print("有接口不通。20001 = 密钥错/过期；30001 = 今日额度用完或太快，别重试。")
    else:
        print("全部通了。")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main(sys.argv[1:])))
