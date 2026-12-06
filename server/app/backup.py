"""云端存储的保底：每小时把数据库完整备份一份（sqlite 在线备份，不停服务），留最近 48 份。

备份在 server/data/backup/，文件名带时间。要恢复：停服务 → 把某一份拷回 settings.db_path → 再起服务。
"""
from __future__ import annotations

import datetime as dt
import sqlite3

from .config import settings

KEEP = 48


def run() -> str:
    out_dir = settings.db_path.parent / "backup"
    out_dir.mkdir(parents=True, exist_ok=True)
    name = f"{settings.db_path.stem}_{dt.datetime.now():%Y%m%d_%H%M}.db"
    src = sqlite3.connect(settings.db_path)
    dst = sqlite3.connect(out_dir / name)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    olds = sorted(out_dir.glob(f"{settings.db_path.stem}_*.db"))
    for p in olds[:-KEEP]:
        p.unlink(missing_ok=True)
    return name
