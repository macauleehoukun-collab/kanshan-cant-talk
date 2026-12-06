"""把前端构建产物拷到 `server/static`，让发布时能跟着源码一起上传。

为什么需要这一步：发布沙箱上传源码时会跳过构建产物目录（`dist` / `build`），
而 `server/app/main.py` 是用 `StaticFiles` 把前端挂在 `/` 上的。所以发布前跑一次：

    npm --prefix web run build
    server\\.venv\\Scripts\\python.exe server\\tools\\pack_static.py

`settings.web_dist` 会优先用 `server/static`。
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "web" / "dist"
DST = ROOT / "server" / "static"


def main() -> int:
    if not (SRC / "index.html").exists():
        print(f"没有构建产物：{SRC} 不存在。先跑 npm --prefix web run build")
        return 1
    if DST.exists():
        shutil.rmtree(DST)
    shutil.copytree(SRC, DST)
    n = sum(1 for p in DST.rglob("*") if p.is_file())
    size = sum(p.stat().st_size for p in DST.rglob("*") if p.is_file()) / 1e6
    print(f"已拷贝 {n} 个文件（{size:.1f} MB）→ {DST}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
