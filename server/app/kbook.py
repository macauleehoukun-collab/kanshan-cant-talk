"""看山们的图书馆（12-06，官方新开的知识库接口）。

每只看山学会一课以后，会去知乎找把这件事讲得最好的回答（teachers.find）。找到的那篇——节选、@作者、原文链接——
**收进项目的知乎知识库**（知识库文件上传），一课一份 markdown。学的人越多，图书馆越厚：这是所有用户一起攒的一个知乎知识库。

图书馆借书条（library._slip）检索时先查这个知识库（知识库检索，KnowledgeBaseIDs），再查公开知识库；
本子"教过我的人"那页显示现在收了多少篇（知识库内容列表）。

诚实的边界：
- 只收已经在产品里展示过的内容（同一段节选、同一个署名、链回原文），不收全文；
- 一课同一篇回答只收一次（kb_docs 记着）；上传失败下次再试，不阻塞学习。
"""
from __future__ import annotations

import asyncio
import datetime as dt
import time

import httpx

from . import db, userkeys, zhihu

SCHEMA = """
create table if not exists kb_docs(
  lesson_id text not null, url text not null, recall_id text, created_at text not null,
  primary key (lesson_id, url));
"""

_KB_ID: str | None = None
_tasks: set[asyncio.Task] = set()


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        cols = {r[1] for r in c.execute("pragma table_info(kb_docs)")}
        for col in ("text", "title", "author"):
            if col not in cols:
                c.execute(f"alter table kb_docs add column {col} text")


async def kb_id() -> str | None:
    """项目账号的默认知识库 ID（第一次用时问一次，记在内存）。图书馆是项目的：一律用服务器的 key"""
    global _KB_ID
    if _KB_ID:
        return _KB_ID
    tok = userkeys.CURRENT.set(None)
    try:
        return await _kb_id()
    finally:
        userkeys.CURRENT.reset(tok)


async def _kb_id() -> str | None:
    global _KB_ID
    if not zhihu.available():
        return _KB_ID
    try:
        d = await zhihu._request("knowledge_bases", "GET", "/api/v1/knowledge/bases", params={"Scope": "created"}) or {}
    except zhihu.ZhihuError:
        return None
    items = d.get("Items") or []
    pick = next((x for x in items if x.get("IsDefault")), items[0] if items else None)
    _KB_ID = str(pick["KnowledgeBaseID"]) if pick else None
    return _KB_ID


def _doc(lesson_title: str, src: dict, text: str) -> str:
    who = (src.get("author") or {}).get("name") or "知乎用户"
    kind = "文章" if src.get("kind") == "article" else "回答"
    url = (src.get("url") or "").split("?")[0]
    # 正文放最前面：知识库检索按段落召回，开头是介绍语的话召回的就是介绍语
    return (f"# {src.get('title') or lesson_title}\n\n"
            f"{text.strip()}\n\n"
            f"---\n\n作者：@{who}（知乎{kind}）\n\n原文：{url}\n\n"
            f"看山学会「{lesson_title}」以后读到的。\n")


async def add(lesson_id: str, lesson_title: str, src: dict, text: str) -> bool:
    """把一篇收进图书馆（已经收过就跳过）。返回这次有没有新收。图书馆是项目的：一律用服务器的 key"""
    tok = userkeys.CURRENT.set(None)
    try:
        return await _add(lesson_id, lesson_title, src, text)
    finally:
        userkeys.CURRENT.reset(tok)


async def _add(lesson_id: str, lesson_title: str, src: dict, text: str) -> bool:
    url = (src.get("url") or "").split("?")[0]
    if not url or not text.strip() or not zhihu.available():
        return False
    with db.conn() as c:
        if c.execute("select 1 from kb_docs where lesson_id=? and url=?", (lesson_id, url)).fetchone():
            return False
    kid = await kb_id()
    if not kid:
        return False
    body = _doc(lesson_title, src, text).encode("utf-8")
    name = f"看山读过·{lesson_title}·{(src.get('author') or {}).get('name') or '知乎'}.md"[:80]
    headers = {"Authorization": f"Bearer {zhihu._secret()}", "X-Request-Timestamp": str(int(time.time()))}
    try:
        async with httpx.AsyncClient(timeout=60) as cl:
            r = await cl.post(f"{zhihu.BASE}/api/v1/knowledge/files", headers=headers,
                              files={"File": (name, body, "text/markdown")}, data={"KnowledgeBaseID": kid})
        d = r.json()
    except Exception as e:  # noqa: BLE001 — 收不进去下次再说
        print("[kbook] 上传失败", type(e).__name__, str(e)[:120])
        return False
    if d.get("Code") not in (0, 40005):  # 40005 = 同一份正在处理
        print("[kbook] 上传被拒", d.get("Code"), str(d.get("Message"))[:120])
        return False
    rid = str((d.get("Data") or {}).get("RecallContentID") or "")
    with db.conn() as c:
        c.execute("insert or ignore into kb_docs(lesson_id, url, recall_id, created_at, text, title, author) values(?,?,?,?,?,?,?)",
                  (lesson_id, url, rid, dt.datetime.now().isoformat(timespec="seconds"), text.strip()[:800],
                   src.get("title") or lesson_title, (src.get("author") or {}).get("name")))
    return True


def add_later(lesson_id: str, lesson_title: str, src: dict, text: str) -> None:
    try:
        t = asyncio.get_running_loop().create_task(add(lesson_id, lesson_title, src, text))
        _tasks.add(t)
        t.add_done_callback(_tasks.discard)
    except RuntimeError:
        pass


async def count() -> int | None:
    """图书馆现在收了多少篇（知识库内容列表的 Total，缓存 10 分钟）"""
    kid = await kb_id()
    if not kid:
        return None

    async def go():
        d = await zhihu._request("knowledge_base_items", "GET", f"/api/v1/knowledge/bases/{kid}/items", params={"Limit": 1}) or {}
        return int(d.get("Total") or 0)

    tok = userkeys.CURRENT.set(None)
    try:
        return await zhihu._cached(f"kbcount:{kid}", 600, go)
    except Exception:  # noqa: BLE001
        return None
    finally:
        userkeys.CURRENT.reset(tok)


def local_count() -> int:
    with db.conn() as c:
        return c.execute("select count(*) from kb_docs").fetchone()[0]
