"""讲义：把看山学会以后去读的那篇知乎回答 / 文章，做成一份 PPT（官方 12-06 新开的「PPT 生成」小工具）。

在本子"教过我的人"那页，每篇回答旁边有"做成讲义"：点了交给知乎去做（异步任务，一两分钟），
做好了变成"下载讲义"。拿去复习、或者讲给别人听。

额度很紧：PPT 生成和 PDF 解析**共用每天 10 次**（全站，成功才算一次）。所以：
- 同一篇回答全站只做一次（做好的大家都能下载，失败的 6 小时后才能再试）；
- 全站每天最多开 GLOBAL_DAILY 个新任务，每只看山每天 KID_DAILY 个；
- 只给知乎站内的回答 / 文章链接；幼幼 / 小朋友模式不开（不接知乎）。
"""
from __future__ import annotations

import datetime as dt
from urllib.parse import quote

from . import db, teachers, zhihu

GLOBAL_DAILY = 8
KID_DAILY = 2
RETRY_FAILED = dt.timedelta(hours=6)

SCHEMA = """
create table if not exists handout(
  url text primary key,
  task_id text not null,
  status text not null,          -- pending / running / succeeded / failed
  file_url text,
  kanshan_id integer,
  created_at text not null,
  checked_at text);
"""


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _today() -> str:
    return dt.date.today().isoformat()


def _row(url: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from handout where url=?", (url,)).fetchone()
    return dict(r) if r else None


def _count(kid: int | None = None) -> int:
    with db.conn() as c:
        if kid is None:
            r = c.execute("select count(*) from handout where substr(created_at,1,10)=?", (_today(),)).fetchone()
        else:
            r = c.execute("select count(*) from handout where substr(created_at,1,10)=? and kanshan_id=?",
                          (_today(), kid)).fetchone()
    return r[0]


def _view(r: dict | None) -> dict:
    if not r:
        return {"status": "none"}
    st = r["status"]
    if st in ("succeeded", "success", "done"):
        # 知乎给的下载地址带签名、20 分钟就过期 → 前端一律走我们的跳转（每次现取一个新的）
        return {"status": "done", "file": "/api/handout/file?url=" + quote(r["url"], safe="")}
    if st in ("failed", "error", "canceled", "cancelled"):
        return {"status": "failed"}
    return {"status": "working"}


def clean(url: str) -> str | None:
    u = (url or "").strip().split("?")[0].split("#")[0].rstrip("/")
    return u if zhihu.PPT_URL.match(u) else None


async def status(kid: int, url: str) -> dict:
    """查一篇的讲义；还在做就顺手问一次知乎（最多 8 秒一问）"""
    u = clean(url)
    if not u:
        return {"status": "none"}
    r = _row(u)
    if r and _view(r)["status"] == "working":
        last = dt.datetime.fromisoformat(r["checked_at"] or r["created_at"])
        if dt.datetime.now() - last >= dt.timedelta(seconds=8):
            try:
                got = await zhihu.ppt_task(r["task_id"])
                with db.conn() as c:
                    c.execute("update handout set status=?, file_url=?, checked_at=? where url=?",
                              (got["task_status"] or r["status"], got["url"] or r["file_url"],
                               dt.datetime.now().isoformat(timespec="seconds"), u))
                r = _row(u)
            except zhihu.ZhihuError:
                pass
    return _view(r)


async def file_url(url: str) -> str | None:
    """做好的讲义现取一个下载地址（签名 20 分钟过期，所以每次点都重新问知乎）"""
    u = clean(url)
    r = _row(u) if u else None
    if not r or _view(r)["status"] != "done":
        return None
    try:
        got = await zhihu.ppt_task(r["task_id"])
        if got["url"]:
            with db.conn() as c:
                c.execute("update handout set file_url=?, checked_at=? where url=?",
                          (got["url"], dt.datetime.now().isoformat(timespec="seconds"), u))
            return got["url"]
    except zhihu.ZhihuError:
        pass
    return r["file_url"]


async def make(kid: int, url: str) -> dict:
    """开始做一份讲义。不开 / 额度满 / 链接不对：raise ValueError（说人话）"""
    if not teachers.allowed(kid):
        raise ValueError("这个模式下不做讲义。")
    u = clean(url)
    if not u:
        raise ValueError("这一篇做不了讲义。")
    r = _row(u)
    if r:
        v = _view(r)
        if v["status"] != "failed":
            return await status(kid, u)
        if dt.datetime.now() - dt.datetime.fromisoformat(r["created_at"]) < RETRY_FAILED:
            raise ValueError("这一篇刚才没做成，过一会儿再试。")
    if _count(kid) >= KID_DAILY:
        raise ValueError("今天做了两份讲义了，明天再做。")
    if _count() >= GLOBAL_DAILY:
        raise ValueError("今天做讲义的人太多了，明天再来。")
    try:
        got = await zhihu.ppt_create(u, 8)
    except zhihu.ZhihuError as e:
        if e.code in (30001, 30002):
            raise ValueError("今天做讲义的人太多了，明天再来。") from None
        raise ValueError("知乎那边一时没接上，等一下再试。") from None
    if not got["task_id"]:
        raise ValueError("知乎那边一时没接上，等一下再试。")
    now = dt.datetime.now().isoformat(timespec="seconds")
    with db.conn() as c:
        c.execute("insert or replace into handout(url, task_id, status, file_url, kanshan_id, created_at, checked_at) "
                  "values(?,?,?,?,?,?,?)", (u, got["task_id"], got["task_status"] or "pending", None, kid, now, now))
    return {"status": "working"}
