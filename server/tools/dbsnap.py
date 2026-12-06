"""测试前给开发库拍个快照、测完还原（11-27 深夜踩过：一个 0 字节的"备份"被还原回去，开发库被清空）。

用法（项目根目录）：
  server\\.venv\\Scripts\\python.exe server\\tools\\dbsnap.py save <名字>
  server\\.venv\\Scripts\\python.exe server\\tools\\dbsnap.py load <名字>
  server\\.venv\\Scripts\\python.exe server\\tools\\dbsnap.py list
快照放在 server/data/snap/（不进 git）。save 完会打开快照核一遍行数；load 前也核一遍，空的、缺表的一律拒绝。
还原后要重启 api：快照里没有的新表（比如后加的 guide_seen）要靠启动时 init 建出来。
"""
from __future__ import annotations

import sqlite3
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
DB = DATA / "kanshan.db"
SNAP = DATA / "snap"
MUST = ("kanshan", "users", "messages")


def _count(p: Path) -> dict[str, int]:
    c = sqlite3.connect(p)
    try:
        names = {r[0] for r in c.execute("select name from sqlite_master where type='table'")}
        missing = [t for t in MUST if t not in names]
        if missing:
            raise SystemExit(f"{p.name} 缺表：{missing}")
        return {t: c.execute(f"select count(*) from {t}").fetchone()[0] for t in MUST}
    finally:
        c.close()


def save(name: str) -> None:
    SNAP.mkdir(exist_ok=True)
    out = SNAP / f"{name}.db"
    src = sqlite3.connect(DB)
    dst = sqlite3.connect(out)
    src.backup(dst)
    dst.close()
    src.close()
    a, b = _count(DB), _count(out)
    if a != b or out.stat().st_size == 0:
        raise SystemExit(f"快照不对：库 {a}，快照 {b}")
    print(f"存好了 {out}（{b}）")


def load(name: str) -> None:
    p = SNAP / f"{name}.db"
    if not p.exists() or p.stat().st_size == 0:
        raise SystemExit(f"没有这个快照，或者是空的：{p}")
    n = _count(p)
    if n["kanshan"] == 0:
        raise SystemExit(f"快照里一只看山都没有，不还原：{n}")
    src = sqlite3.connect(p)
    dst = sqlite3.connect(DB)
    src.backup(dst)
    dst.close()
    src.close()
    print(f"还原了 {name}（{_count(DB)}）。记得重启 api。")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "list"
    if cmd == "save" and len(sys.argv) > 2:
        save(sys.argv[2])
    elif cmd == "load" and len(sys.argv) > 2:
        load(sys.argv[2])
    else:
        for p in sorted(SNAP.glob("*.db")) if SNAP.exists() else []:
            print(p.stem, p.stat().st_size)
