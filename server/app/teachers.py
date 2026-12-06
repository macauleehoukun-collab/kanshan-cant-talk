"""课的出处 + 教过我的人（docs/IDEAS.md 第四节 3、排期第 4 条：主线讲课里的知乎痕迹从 0 变成有）。

看山学会一课以后，自己去知乎找了找：这件事谁讲得最好？——挑一篇**有署名**、和这课真的相关、赞同最多的回答，
记成这一课的出处。本子上那一课多一行"知乎上 @某某 也是这么讲的"，本子里多一页"教过我的人"：
第一个永远是你（你教会了他），后面是他读过的知乎答主。

诚实的边界：
- 说的是"看山学会以后去读的"，不说"你从这位答主那儿学的"（用户可能没读过）。
- 规矩照旧：知乎上谁的话就 @ 谁；认不出作者的不放；小朋友 / 幼幼模式不接知乎（和冰钓、海龟汤一致）。
- 找不到合适的就不放（记一个"没找到"，3 天以后再找），不拿不相干的回答凑数。
"""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import re

from . import db, zhihu

SCHEMA = """
create table if not exists lesson_source(
  kanshan_id integer not null, lesson_id text not null,
  data text not null,            -- {"author":{…},"url","title","excerpt","kind"} 或 {"none":true}
  fetched_at text not null,
  primary key(kanshan_id, lesson_id));
"""

RETRY_NONE = dt.timedelta(days=3)


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def allowed(kid: int) -> bool:
    return zhihu.available() and _age(kid) not in ("toddler", "kid")


def _bigrams(t: str) -> set[str]:
    t = re.sub(r"[\W_a-zA-Z0-9]+", "", t)
    for w in ("为什么", "什么", "怎么", "是不是", "会不会"):
        t = t.replace(w, "")
    return {t[i:i + 2] for i in range(len(t) - 1)}


def related(title: str, points: list[str], text: str) -> bool:
    """和这一课真的有关：标题里的两字词至少中两组，并且至少一条要点里的两字词也出现"""
    tb = _bigrams(text)
    if len(_bigrams(title) & tb) < 2:
        return False
    return any(len(_bigrams(p) & tb) >= 2 for p in points)


def loosely_related(points: list[str], text: str) -> bool:
    """先粗筛：内容里至少有一条要点的三组两字词（中文换个说法很常见，所以不看标题字面）"""
    tb = _bigrams(text)
    return any(len(_bigrams(p) & tb) >= 3 for p in points)


JUDGE_SYSTEM = """你在帮一只小北极狐挑知乎上的好回答。他刚学会了一个现象：{title}
要点：{points}
下面是几条知乎内容（编号、标题、开头）。哪几条是**在正面解释这个现象**、而且解释和要点一致的？
只是沾边（讲别的现象、讲新闻、讲冷知识合集、讲反了）的都不要。
只输出 JSON：{{"ok":[0,2]}}"""


async def _judge(title: str, points: list[str], cands: list[dict]) -> set[int] | None:
    """模型判断哪些真的在讲这件事；没有模型 / 调用失败 → None（退回严格的字面规则）"""
    if not cands:
        return set()
    from .config import settings
    from .llm import LLMError, chat_json
    if settings.use_mock:
        return None
    lines = "\n".join(f"{i}. 标题：{c['title']}｜开头：{c['_text'][:220]}" for i, c in enumerate(cands))
    try:
        r = await chat_json([{"role": "system", "content": JUDGE_SYSTEM.format(title=title, points="；".join(points))},
                             {"role": "user", "content": lines}], temperature=0.0, max_tokens=80)
        return {int(i) for i in r.get("ok", []) if str(i).isdigit() and int(i) < len(cands)}
    except (LLMError, ValueError, AttributeError, TypeError):
        return None


def _row(kid: int, lid: str) -> tuple[dict, str] | None:
    with db.conn() as c:
        r = c.execute("select data, fetched_at from lesson_source where kanshan_id=? and lesson_id=?", (kid, lid)).fetchone()
    return (json.loads(r["data"]), r["fetched_at"]) if r else None


def get(kid: int, lid: str) -> dict | None:
    """已经找好的出处（没找过 / 没找到 / 小朋友模式 → None）"""
    if _age(kid) in ("toddler", "kid"):
        return None
    got = _row(kid, lid)
    if not got or got[0].get("none"):
        return None
    return got[0]


async def find(kid: int, lid: str, title: str, points: list[str]) -> dict | None:
    """去知乎找这一课的出处；找过的不再找（没找到的 3 天后再试）"""
    if not allowed(kid):
        return None
    got = _row(kid, lid)
    if got:
        data, at = got
        if not data.get("none"):
            return data
        try:
            if dt.datetime.fromisoformat(at).replace(tzinfo=None) > dt.datetime.now() - RETRY_NONE:
                return None
        except ValueError:
            pass
    cands: list[dict] = []
    try:
        for it in await zhihu.search(title, 10):
            kind = (it.get("ContentType") or "").lower()
            if kind not in ("answer", "article"):
                continue
            who = zhihu._author(it)
            text = zhihu.plain(it.get("ContentText"))
            head = zhihu.plain(it.get("Title"))
            if not who or len(text) < 60 or not loosely_related(points, head + text[:600]):
                continue
            cands.append({"author": who, "url": it.get("Url"), "title": re.sub(r"\s*-\s*知乎$", "", head),
                          "excerpt": zhihu.excerpt(text, 120), "kind": kind, "_text": text[:500],
                          "_strict": related(title, points, head + text[:600])})
    except zhihu.ZhihuError:
        return None  # 知乎这会儿连不上：不记"没找到"，下次再找
    ok = await _judge(title, points, cands)
    pool = [c for i, c in enumerate(cands) if (i in ok if ok is not None else c["_strict"])]
    best = max(pool, key=lambda c: c["author"]["votes"], default=None)
    if best:
        text = best.get("_text") or best.get("excerpt") or ""
        best = {k: v for k, v in best.items() if not k.startswith("_")}
        from . import kbook  # 收进"看山们的图书馆"（知乎知识库），后台做，不等
        kbook.add_later(lid, title, best, text)
    with db.conn() as c:
        c.execute("insert or replace into lesson_source(kanshan_id, lesson_id, data, fetched_at) values(?,?,?,?)",
                  (kid, lid, json.dumps(best or {"none": True}, ensure_ascii=False), dt.datetime.now().isoformat(timespec="seconds")))
    return best


_FINDING: dict[tuple[int, str], asyncio.Task] = {}


def find_later(kid: int, lid: str, title: str, points: list[str]) -> None:
    """学会一课 / 打开本子时在后台找，不等"""
    if not allowed(kid):
        return
    t = _FINDING.get((kid, lid))
    if t and not t.done():
        return
    try:
        _FINDING[(kid, lid)] = asyncio.get_running_loop().create_task(find(kid, lid, title, points))
    except RuntimeError:
        pass


def teachers(kid: int, learned: list[dict]) -> dict:
    """教过我的人：你（教会了他几课）+ 他学会以后去读的知乎答主（按答主合并，一位答主可能"教"了好几课）"""
    by: dict[str, dict] = {}
    for e in learned:
        s = get(kid, e["id"])
        if not s:
            continue
        a = s["author"]
        t = by.setdefault(a["name"], {"author": a, "lessons": []})
        if a["votes"] > t["author"]["votes"]:
            t["author"] = a
        t["lessons"].append({"id": e["id"], "title": e["title"], "url": s["url"], "excerpt": s["excerpt"], "kind": s.get("kind", "answer")})
    people = sorted(by.values(), key=lambda x: (-len(x["lessons"]), -x["author"]["votes"]))
    return {"you": len(learned), "people": people, "zhihu": allowed(kid)}
