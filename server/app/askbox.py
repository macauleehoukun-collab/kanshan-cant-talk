"""问题箱：沙漏边上记下的问题 → 先在知乎找找 → 寄进信箱等回信。

用户 2026-11-26 夜第 12 条"和知乎做强联系"、IDEAS 第三节"想问问题但不知道怎么问"。

一条闭环：
1. 冰沙漏漏完，你记下"这段时间想到的问题"（`focus_log.note`）。
2. 信箱的"寄到知乎"上面，摆着还没处理的这几条。点一条 = 看山先替你在知乎站内搜一遍：
   这个问题是不是已经有人问过？有就列出来（题目 + 赞同最多、**有署名**的那位答主 @ 出来）。
3. 挑一个 → 直接"寄"进信箱（登记成 `zhihu_questions`），以后有新回答就变成一封信。
   都不是 → 复制你的问题、打开知乎搜索页，你自己去问，再把链接投回来。
4. 不想问了也可以划掉。

知乎没接上、幼幼 / 小朋友模式：不开（和冰钓、图书馆一致），沙漏记下的问题照样留在沙漏那一页。
"""

from __future__ import annotations

import re
from urllib.parse import quote

from . import db, mail, teachers, zhihu
from .config import settings
from .llm import LLMError, chat_json

MAX_PENDING = 5


def init() -> None:
    with db.conn() as c:
        cols = [r[1] for r in c.execute("pragma table_info(focus_log)").fetchall()]
        if cols and "asked" not in cols:
            # 0 = 还没处理；1 = 寄进信箱了；2 = 划掉了
            c.execute("alter table focus_log add column asked integer not null default 0")
        if cols and "ask_title" not in cols:
            # 你拿去知乎问了（复制了题目、打开了知乎），还没认出发出去的是哪个问题
            c.execute("alter table focus_log add column ask_title text")


def is_open(kid: int) -> bool:
    return teachers.allowed(kid)


def pending(kid: int) -> list[dict]:
    if not is_open(kid):
        return []
    with db.conn() as c:
        rows = c.execute(
            "select id, note, day, ask_title from focus_log where kanshan_id=? and note != '' and asked=0 order by id desc limit ?",
            (kid, MAX_PENDING),
        ).fetchall()
    return [{"id": r[0], "text": r[1], "day": r[2], "waiting": bool(r[3])} for r in rows]


def wait(kid: int, nid: int, title: str) -> None:
    """登录了知乎：你拿去问以后不用贴链接，下次同步按题目认出来"""
    _note(kid, nid)
    with db.conn() as c:
        c.execute("update focus_log set ask_title=? where id=? and kanshan_id=?", ((title or "").strip()[:60], nid, kid))


def _norm(t: str) -> str:
    return re.sub(r"[\s？?！!。，,、：:“”\"'（）()]+", "", t or "").lower()


def match_posted(kid: int, questions: list[tuple[str, str]]) -> int:
    """账号里的问题和等着的提问按题目对上（一样，或一个包含另一个）→ 寄进信箱。返回对上了几条"""
    if not questions:
        return 0
    with db.conn() as c:
        waiting = c.execute("select id, ask_title from focus_log where kanshan_id=? and asked=0 and ask_title is not null"
                            " and ask_title != ''", (kid,)).fetchall()
    n = 0
    for nid, t in waiting:
        a = _norm(t)
        if len(a) < 4:
            continue
        for url, title in questions:
            b = _norm(title)
            if b and (a == b or (len(b) >= 6 and (a in b or b in a))):
                send(kid, nid, url, title)
                n += 1
                break
    return n


def _note(kid: int, nid: int) -> str:
    with db.conn() as c:
        r = c.execute("select note from focus_log where id=? and kanshan_id=? and note != ''", (nid, kid)).fetchone()
    if not r:
        raise KeyError(nid)
    return r[0]


def zhihu_search_url(text: str) -> str:
    """知乎没有"带好题目的提问"链接，就打开站内搜索：先看有没有人问过，再从那里提问。"""
    return "https://www.zhihu.com/search?type=content&q=" + quote(text)


async def similar(kid: int, nid: int) -> dict:
    """这条问题在知乎上是不是已经有人问过：按问题合并，最多 4 个，每个带赞同最多的署名答主。"""
    text = _note(kid, nid)
    out: dict[str, dict] = {}
    ok = True  # 搜到了（哪怕一条都不像）；知乎没连上时为 False，前端不能说"还没人问过"
    if is_open(kid):
        try:
            items = await zhihu.search(text, 10)
        except Exception:  # noqa: BLE001 — 知乎一时连不上，就只给"自己去问"
            items, ok = [], False
        for it in items:
            qid = zhihu.question_id(it.get("Url"))
            title = re.sub(r"\s*[-|]\s*知乎\s*$", "", zhihu.plain(it.get("Title")))  # 搜索结果的标题带" - 知乎"
            if not qid or not title:
                continue
            q = out.setdefault(qid, {"url": f"https://www.zhihu.com/question/{qid}", "title": title, "top": None})
            who = zhihu._author(it) if (it.get("ContentType") or "").lower() == "answer" else None
            if who and (not q["top"] or who["votes"] > q["top"]["author"]["votes"]):
                q["top"] = {"author": who, "text": zhihu.excerpt(zhihu.plain(it.get("ContentText")), 80), "url": it.get("Url")}
    return {"id": nid, "text": text, "questions": list(out.values())[:4], "ask_url": zhihu_search_url(text), "searched": ok and is_open(kid)}


# ---------- 提问草稿（计划书 12："看山和你都答不上来的问题，整理成一个知乎提问草稿，你确认后发出"）----------
DRAFT_SYSTEM = """你在帮一个人把他随手记下的一个问题，整理成知乎提问的草稿。
- title：一句完整的问句，以"？"结尾，不超过 40 个字。把他想问的说清楚、说具体，不加"请问""求解""大佬们"。
- detail：问题描述，最多 2 句，写他原话里有、但题目没装下的东西（比如他觉得奇怪的地方、他的猜测）。不要把题目换个说法再说一遍；不加任何他没写的事实、知识或经历。没有可补的就给空字符串——大多数短问题都应该留空。
- 题目和描述都是他自己要发的，描述用第一人称"我"，口吻像他自己写的，不要 emoji。
只输出 JSON：{"title":"","detail":""}"""


def _plain_title(text: str) -> str:
    t = re.sub(r"\s+", " ", text).strip().rstrip("。.!！~～")
    return (t if t.endswith(("？", "?")) else t + "？")[:60]


async def draft(kid: int, nid: int) -> dict:
    """把记下的问题理成一个知乎提问：题目 + 描述。只理顺，你改完自己去知乎问（知乎没有发布接口）"""
    text = _note(kid, nid)
    title, detail, by = _plain_title(text), "", "plain"
    if not settings.use_mock:
        try:
            d = await chat_json([
                {"role": "system", "content": DRAFT_SYSTEM},
                {"role": "user", "content": f"他记下的问题：{text}"},
            ], temperature=0.3, max_tokens=400)
            t = str(d.get("title") or "").strip()
            if 4 <= len(t) <= 60:
                title, detail, by = _plain_title(t), str(d.get("detail") or "").strip()[:300], "model"
        except (LLMError, AttributeError, TypeError, ValueError):
            pass
    return {"id": nid, "text": text, "title": title, "detail": detail, "by": by, "ask_url": zhihu_search_url(title.rstrip("？?"))}


def send(kid: int, nid: int, url: str, title: str | None) -> None:
    _note(kid, nid)
    mail.add_question(kid, url, title)
    with db.conn() as c:
        c.execute("update focus_log set asked=1 where id=? and kanshan_id=?", (nid, kid))


def drop(kid: int, nid: int) -> None:
    with db.conn() as c:
        c.execute("update focus_log set asked=2 where id=? and kanshan_id=?", (nid, kid))
