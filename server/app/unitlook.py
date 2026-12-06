"""星图上的知乎（计划书第三部分："单元里去知乎看看" + "热榜即课本"）。

- **去知乎看看**：点一颗星，拿单元名在知乎站内搜，留**有署名**的回答 / 文章，按赞同排，最多 3 条（@作者、认证、赞同、链原文）。
  认不出作者的不放（用户定的规矩）。同一个单元缓存 1 天（站内搜索全站共享额度）。
- **热榜即课本**：今天的知乎热榜里，哪几条其实在问星图上的某个单元（比如"为什么今年冬天这么冷"→ 地理 · 天气与气候）。
  模型一天只挑一次（全站共享缓存 6 小时），只认真的相关，不硬凑；最多 6 颗星挂上"热"。
- 幼幼 / 小朋友模式不接知乎（和冰钓、报纸一致）；没接知乎时这两样都不出现，不假装。
"""
from __future__ import annotations

import datetime as dt
import re

from . import db, zhihu
from .config import settings
from .curriculum import SUBJECTS, UNITS
from .llm import LLMError, chat_json

_KIDS = ("toddler", "kid")
_SUBJ = {s["id"]: s["name"] for s in SUBJECTS}
_UNIT = {u["id"]: u for u in UNITS}


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def _off(kid: int) -> str | None:
    if _age(kid) in _KIDS:
        return "kids"
    if settings.use_mock or not zhihu.available():
        return "zhihu"
    return None


def pick_signed(items: list[dict], n: int = 3) -> list[dict]:
    """站内搜索结果 → 有署名的回答 / 文章，按赞同排，同一位答主只留一条"""
    out, seen = [], set()
    for it in items:
        if (it.get("ContentType") or "").lower() not in ("answer", "article"):
            continue
        who = zhihu._author(it)
        text = zhihu.plain(it.get("ContentText"))
        # 公式源码（\mathbf{...}、\color{Red}）在摘要里是一堆乱码：去掉命令和花括号
        text = re.sub(r"\\(?:color|textcolor)\{[^}]*\}", "", text)
        text = re.sub(r"\\[a-zA-Z]+|[{}$]", "", text)
        text = re.sub(r"\s{2,}", " ", text).strip()
        if not who or not text or who["name"] in seen:
            continue
        seen.add(who["name"])
        title = zhihu.plain(it.get("Title"))
        title = re.sub(r"\s*[-|]\s*知乎\s*$", "", title)
        out.append({"title": title, "text": zhihu.excerpt(text, 120), "url": (it.get("Url") or "").split("?")[0], "author": who,
                    "kind": "文章" if (it.get("ContentType") or "").lower() == "article" else "回答"})
    out.sort(key=lambda x: -x["author"]["votes"])
    return out[:n]


async def look(kid: int, unit_id: str) -> dict:
    u = _UNIT.get(unit_id)
    if not u:
        raise ValueError("没有这颗星。")
    off = _off(kid)
    if off:
        return {"off": off, "items": []}
    q = u["title"] if u["subject"] in ("start", "uni") else f"{u['title']} {_SUBJ[u['subject']]}"
    try:
        raw = await zhihu._cached(f"look:{unit_id}", 86400, lambda: zhihu.search(q, 10))
    except zhihu.ZhihuError:
        return {"off": "down", "items": []}
    return {"off": None, "q": q, "items": pick_signed(raw or [])}


HOT_SYSTEM = """下面有两张表。
A：今天知乎热榜上的问题（编号）。
B：一张理科知识星图的单元（id：学科 · 单元名）。
找出 A 里**真的在问 B 某个单元的科学知识**的问题（比如"为什么今年冬天这么冷"→ 天气与气候；"电动车冬天续航为什么掉"→ 电池 / 化学能）。
社会新闻、娱乐、体育比赛结果、人物八卦、产品质量纠纷都不算；只是沾了一个词也不算。没有就返回空数组。最多 6 对，一个单元只配一条。
fit 打分：3 = 想答好这个问题，必须用到这一课的原理；2 = 有关系但不是核心；1 = 牵强。
只输出 JSON：{"pairs":[{"hot":0,"unit":"phy.S4.3","fit":3,"why":"≤20 字，这条热榜和这一课的关系"}]}"""


async def _hot_pairs() -> dict:
    raw = await zhihu.hot_list(30)
    qs = [{"title": (h.get("Title") or "").strip(), "url": (h.get("Url") or "").split("?")[0]} for h in raw]
    qs = [q for q in qs if q["title"] and q["url"]]
    if not qs:
        return {}
    units = "\n".join(f"{u['id']}：{_SUBJ[u['subject']]} · {u['title']}" for u in UNITS)
    hot = "\n".join(f"{i}. {q['title']}" for i, q in enumerate(qs))
    try:
        got = await chat_json([{"role": "system", "content": HOT_SYSTEM},
                               {"role": "user", "content": f"A：\n{hot}\n\nB：\n{units}"}], temperature=0.2, max_tokens=700)
    except (LLMError, ValueError):
        return {}
    out: dict = {}
    for p in (got.get("pairs") or [])[:6]:
        try:
            i, uid = int(p["hot"]), str(p["unit"])
        except (KeyError, TypeError, ValueError):
            continue
        try:
            fit = int(p.get("fit") or 0)
        except (TypeError, ValueError):
            fit = 0
        if fit >= 3 and uid in _UNIT and 0 <= i < len(qs) and uid not in out:  # 只挂"必须用到这一课"的，牵强的不挂
            out[uid] = {"title": qs[i]["title"], "url": qs[i]["url"], "why": str(p.get("why") or "")[:24]}
    return out


async def hot(kid: int) -> dict:
    off = _off(kid)
    if off:
        return {"off": off, "units": {}}
    try:
        units = await zhihu._cached(f"hotunits2:{dt.date.today().isoformat()}", 6 * 3600, _hot_pairs)
    except zhihu.ZhihuError:
        return {"off": "down", "units": {}}
    return {"off": None, "units": units or {}}
