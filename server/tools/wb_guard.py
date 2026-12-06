"""看护线上站点（12-06）：在这台电脑上一直开着。

- 每 5 分钟访问一次线上 /api/health：WorkBuddy 沙箱闲置会休眠，休眠时后台的"每 20 分钟替用户同步知乎"会停；一直叫醒它。
- 每小时把线上数据库整份拉回来（/api/admin/backup，口令是 runtime.env 的 ADMIN_TOKEN），存到 server/data/wb_backup/，留最近 72 份；
  每天另存一份到 wb_backup/daily/（不删）；同时把它灌进 server/data/prod.db，让备用站（本机上线.bat）的数据最多差一小时。
  以后要重新部署：先跑一次 `wb_guard.py --once` 拉最新的，再 `make_deploy.py ... --db <最新那份>`，线上数据就不会被重置丢掉。

用法：server/.venv/Scripts/python.exe server/tools/wb_guard.py "<带 sharecode 的线上链接>" [--once]
"""
from __future__ import annotations

import datetime as dt
import sqlite3
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "server" / "data" / "wb_backup"
KEEP = 72


def token() -> str:
    for f in (ROOT / "server" / "runtime.env", ROOT / ".env"):
        if f.exists():
            for line in f.read_text(encoding="utf-8").splitlines():
                if line.startswith("ADMIN_TOKEN="):
                    return line.split("=", 1)[1].strip()
    raise SystemExit("runtime.env 里没有 ADMIN_TOKEN")


def client(entry: str) -> tuple[httpx.Client, str]:
    u = urlsplit(entry)
    base = f"{u.scheme}://{u.netloc}"
    c = httpx.Client(timeout=60, follow_redirects=True, headers={"User-Agent": "kanshan-guard"})
    c.get(entry)  # 带 sharecode 先进一次，拿到放行的 Cookie
    return c, base


def ping(c: httpx.Client, base: str) -> str:
    r = c.get(f"{base}/api/health")
    return f"{r.status_code}"


def pull(c: httpx.Client, base: str) -> Path | None:
    r = c.get(f"{base}/api/admin/backup", headers={"x-admin-token": token()})
    if r.status_code != 200 or not r.content.startswith(b"SQLite format 3"):
        print(f"[guard] 备份没拉到：HTTP {r.status_code}", flush=True)
        return None
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / f"live_{dt.datetime.now():%Y%m%d_%H%M}.db"
    p.write_bytes(r.content)
    with sqlite3.connect(p) as db:  # 确认是个完整的库
        n = db.execute("select count(*) from kanshan").fetchone()[0]
    for old in sorted(OUT.glob("live_*.db"))[:-KEEP]:
        old.unlink(missing_ok=True)
    # 每天留一份永久的（12-06 用户：只留三天太少）
    daily = OUT / "daily" / f"live_{dt.date.today():%Y%m%d}.db"
    if not daily.exists():
        daily.parent.mkdir(parents=True, exist_ok=True)
        daily.write_bytes(r.content)
    # 备用站（本机 本机上线.bat）的库跟上线上：正式站挂了它就地接住时，数据最多差一小时
    try:
        with sqlite3.connect(p) as src, sqlite3.connect(ROOT / "server" / "data" / "prod.db") as dst:
            src.backup(dst)
    except Exception as e:  # noqa: BLE001
        print(f"[guard] 备用站的库没更新：{type(e).__name__} {str(e)[:80]}", flush=True)
    print(f"[guard] 备份好了：{p.name}（{len(r.content) // 1024} KB，{n} 只看山）", flush=True)
    return p


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    entry = sys.argv[1]
    once = "--once" in sys.argv
    c, base = client(entry)
    if once:
        print("health", ping(c, base))
        pull(c, base)
        return
    last_pull = 0.0
    while True:
        try:
            h = ping(c, base)
            if h != "200":
                c, base = client(entry)
                h = ping(c, base)
            print(f"[guard] {dt.datetime.now():%m-%d %H:%M} health {h}", flush=True)
            if time.time() - last_pull > 3600:
                if pull(c, base):
                    last_pull = time.time()
        except Exception as e:  # noqa: BLE001 — 网络抖一下，下一轮再来
            print(f"[guard] 出错：{type(e).__name__} {str(e)[:120]}", flush=True)
        time.sleep(300)


if __name__ == "__main__":
    main()
