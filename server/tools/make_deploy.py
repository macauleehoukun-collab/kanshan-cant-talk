"""打一个可以直接交给 WorkBuddy 部署的干净目录（12-06）。

用法：server/.venv/Scripts/python.exe server/tools/make_deploy.py https://kanshan-igloo.app.workbuddy.host [输出目录]
- 只放运行要的：server/app、server/static（前端产物）、server/media（视频页，小版视频）、requirements、
  server/data/live.db（从 prod.db 在线备份一份，线上 Linux 默认用 live.db）、.env / runtime.env（回调地址换成给的网址）。
- 不放：.venv、node_modules、vendor、promo、web 源码、旧数据库。
- 部署前记得先 `npm --prefix web run build` + `pack_static.py`；部署后在知乎提交页把回调改成 <网址>/api/auth/zhihu/callback。
"""
from __future__ import annotations

import re
import shutil
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHARECODE = "47GJFLRVSQ"  # WorkBuddy 站点的访问码（已经写在公开的计划书里）


def main() -> None:
    if len(sys.argv) < 2 or not sys.argv[1].startswith("https://"):
        raise SystemExit("用法：make_deploy.py https://线上网址 [输出目录]")
    site = sys.argv[1].rstrip("/")
    args = [a for a in sys.argv[2:] if not a.startswith("--")]
    out = Path(args[0]) if args else ROOT.parent / "hks_deploy"
    # --db <文件>：用这份库当线上库（重新部署时用 wb_guard 刚拉回来的线上备份，数据不丢）；不给就用本机 prod.db
    db_src = Path(sys.argv[sys.argv.index("--db") + 1]) if "--db" in sys.argv else ROOT / "server" / "data" / "prod.db"
    if "--db" in sys.argv:
        args = [a for a in args if Path(a) != db_src]
        out = Path(args[0]) if args else ROOT.parent / "hks_deploy"
    if out.exists():
        for sub in ("server/app", "server/static", "server/media"):
            shutil.rmtree(out / sub, ignore_errors=True)
    (out / "server" / "data").mkdir(parents=True, exist_ok=True)
    ignore = shutil.ignore_patterns("__pycache__", "*.pyc")
    for sub in ("server/app", "server/static", "server/media"):
        shutil.copytree(ROOT / sub, out / sub, ignore=ignore)
    shutil.copy2(ROOT / "server" / "requirements.txt", out / "server" / "requirements.txt")
    src = sqlite3.connect(db_src)
    dst = sqlite3.connect(out / "server" / "data" / "live.db")
    src.backup(dst)
    dst.close()
    src.close()
    cb = f"{site}/api/auth/zhihu/callback"
    for name, path in ((".env", ROOT / ".env"), ("server/runtime.env", ROOT / "server" / "runtime.env")):
        text = path.read_text(encoding="utf-8")
        text = re.sub(r"(?m)^ZHIHU_OAUTH_REDIRECT_URI=.*$", f"ZHIHU_OAUTH_REDIRECT_URI={cb}", text)
        text = re.sub(r"(?m)^ELEVENLABS_API_KEY=.*\n?", "", text)  # 线上用不到
        if name == "server/runtime.env":
            # 线上自己每 4 分钟敲一下自己的公开地址，防休眠（带 sharecode，不然网关回 403）
            text = re.sub(r"(?m)^KEEPALIVE_URL=.*\n?", "", text).rstrip("\n") + f"\nKEEPALIVE_URL={site}/api/health?sharecode={SHARECODE}\n"
            # 用户自己 key 的加密主密钥（userkeys.py）：没有就生成一把，同时写回本机 runtime.env——
            # 以后每次部署都得是同一把，换了已存的 key 就解不开
            if not re.search(r"(?m)^KEYS_SECRET=\S", text):
                import base64
                import secrets
                ks = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode()
                text = text.rstrip("\n") + f"\nKEYS_SECRET={ks}\n"
                path.write_text(path.read_text(encoding="utf-8").rstrip("\n") + f"\nKEYS_SECRET={ks}\n", encoding="utf-8")
        (out / name).write_text(text, encoding="utf-8")
    size = sum(f.stat().st_size for f in out.rglob("*") if f.is_file())
    print(f"好了：{out}（{size / 1e6:.0f} MB），回调 {cb}，数据库来自 {db_src.name}")


if __name__ == "__main__":
    main()
