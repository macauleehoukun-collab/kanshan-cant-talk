"""看山的图书馆（IDEAS 第四节 5）。

讲课时卡住了（要过一次提示以后），看山可以"去图书馆问问"：
- 书 = **知乎直答**（`zhihu.zhida`），只问现在这一点（不把整课的答案都翻出来）；
- 模型把直答那一大段抄成一张**借书条**：两三行、白话、只留跟这一点有关的；
- 借书条落款是"@答主 也写过"——直答本身不带出处，出处用 `teachers.find`（站内搜索 → 模型判断 → 取赞同最多的署名回答），
  和本子里"他学会以后去知乎找了找"是同一条记录。

借来的书还是要**你**讲给他听：借书条只是帮你想起来，卡片照样由你挑。
幼幼 / 小朋友模式不开（和冰钓、报纸一样不接知乎）；没配知乎也不开——不拿模型冒充直答。

直答额度 100 / 天（全站共享）：借书条按"课 + 要点"缓存给所有人；每只看山一天最多借 DAILY 次。

12-06 加了第二本书 = **知乎知识库检索**（官方新开的 RAG 接口，只查公开知识库）：
- 同一个问题先在知识库里检索，命中的是知乎上真实的回答 / 文章片段，带原文链接 → 借书条底下多一行"书上的原话"，点了去知乎看原文；
- 直答没额度 / 不通时，借书条就只从知识库片段抄（还是你讲给他听），图书馆不至于关门。
"""

from __future__ import annotations

import datetime as dt
import json
import re

from . import db, teachers, zhihu
from .llm import LLMError, chat_json

DAILY = 6

SCHEMA = """
create table if not exists library_slip (
  lesson_id text not null,
  point_id text not null,
  data text not null,
  fetched_at text not null,
  primary key (lesson_id, point_id)
);
create table if not exists library_use (
  kanshan_id integer not null,
  day text not null,
  n integer not null default 0,
  primary key (kanshan_id, day)
);
"""


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


SLIP_SYSTEM = """你在帮一只小北极狐「看山」把图书馆里借来的一段话，抄成一张随身的借书条。
他正在学：{title}
他现在卡住的那一点，是他问的这句：「{ask}」
图书馆的书（知乎直答）原文在下面。

只输出 JSON：{{"lines": ["…", "…"], "say": "…"}}
- lines：2–3 行，每行不超过 36 个字。只抄**跟他卡住的这一点直接有关**的内容，别的点一个字都不要抄。
  用大白话，像小学课本里的句子；可以保留关键数字；不要 markdown、不要编号、不要"总之"。
- say：看山从图书馆回来说的一句话（不超过 30 字）。他读了但还没完全懂，要请对方讲给他听。
  语气像小孩，句子短，不要感叹号堆叠，不要"亲爱的"。例："书上是这么写的。可我还是有点糊涂，你讲给我听？"
"""


def _today() -> str:
    return dt.date.today().isoformat()


def is_open(kid: int) -> bool:
    return teachers.allowed(kid)


def _used(kid: int) -> int:
    with db.conn() as c:
        r = c.execute("select n from library_use where kanshan_id=? and day=?", (kid, _today())).fetchone()
    return r[0] if r else 0


def _use(kid: int) -> None:
    with db.conn() as c:
        c.execute("insert into library_use(kanshan_id, day, n) values(?,?,1) "
                  "on conflict(kanshan_id, day) do update set n = n + 1", (kid, _today()))


def _cached(lid: str, pid: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select data from library_slip where lesson_id=? and point_id=?", (lid, pid)).fetchone()
    return json.loads(r[0]) if r else None


def _store(lid: str, pid: str, slip: dict) -> None:
    with db.conn() as c:
        c.execute("insert or replace into library_slip(lesson_id, point_id, data, fetched_at) values(?,?,?,?)",
                  (lid, pid, json.dumps(slip, ensure_ascii=False), dt.datetime.now().isoformat(timespec="seconds")))


def _sentences(text: str) -> list[str]:
    t = re.sub(r"\*\*|__|`|#+\s*", "", text)
    t = re.sub(r"^\s*(\d+[.、)]|[-•])\s*", "", t, flags=re.M)
    parts = [p.strip() for p in re.split(r"(?<=[。！？；])|\n+", t) if p and p.strip()]
    return [p for p in parts if len(p) >= 8]


def _rough(answer: str, keywords: list[str]) -> list[str]:
    """模型不在时：从直答里挑和这一点的关键词沾边的句子，最多两句"""
    ss = _sentences(answer)
    hit = [s for s in ss if any(k in s for k in keywords)] or ss
    return [s[:60] for s in hit[:2]]


def _ref_title(f: dict) -> str:
    if f.get("own"):
        return f"看山们的图书馆 · @{f['author']}" if f.get("author") else "看山们的图书馆"
    return f["title"]


def _ref(found: list[dict], keywords: list[str]) -> dict | None:
    """知识库命中里挑一段当"书上的原话"：优先含这一点关键词的那句"""
    for f in found:
        for line in f["lines"]:
            if any(k in line for k in keywords) and 12 <= len(line):
                return {"quote": zhihu.excerpt(line, 90), "title": _ref_title(f), "url": f["url"]}
    if found and found[0]["lines"]:
        f = found[0]
        return {"quote": zhihu.excerpt(f["lines"][0], 90), "title": _ref_title(f), "url": f["url"]}
    return None


async def _slip(lesson: dict, point: dict) -> dict:
    ask = (point.get("ask") or {}).get("long") or point.get("label") or lesson["title"]
    q = f"{lesson['title']}？我卡在这一点：{ask}请用简短的话讲清楚这一点。"
    found: list[dict] = []
    try:
        # 公开知识库什么都有（问"冰为什么浮"会捞到奶茶粉），只留和这一课真的有关的（和"教过我的人"同一把尺子）
        pts = [p["text"] for p in lesson.get("points") or [] if p.get("text")]
        from . import kbook
        from . import userkeys
        mine = None if userkeys.zhihu_secret() else await kbook.kb_id()
        got = await zhihu.kb_search(lesson["title"], 5, kb_ids=[mine] if mine else None)
        # 看山们自己的图书馆：文档是按课收的，文档名里有这一课的题目就是它；公开知识库照旧严格判
        found = [f for f in got if f.get("own") and lesson["title"] in f["title"]]
        found += [f for f in got if not f.get("own") and f["url"]
                  and len(teachers._bigrams(lesson["title"]) & teachers._bigrams(f["title"])) >= 2
                  and teachers.related(lesson["title"], pts, f["title"] + " ".join(f["lines"]))]
    except zhihu.ZhihuError:
        found = []
    ref = _ref(found, point.get("keywords") or [])
    book = "知乎直答"
    try:
        answer = await zhihu.zhida([{"role": "user", "content": q}])
    except zhihu.ZhihuError:
        if not found:
            raise
        answer, book = "", "知乎知识库"
    if not answer.strip():
        if not found:
            raise zhihu.ZhihuError(90001, "直答没有内容", "zhida_openai")
        answer, book = "\n".join(line for f in found for line in f["lines"]), "知乎知识库"
    lines: list[str] = []
    say = ""
    try:
        got = await chat_json([
            {"role": "system", "content": SLIP_SYSTEM.format(title=lesson["title"], ask=ask)},
            {"role": "user", "content": answer[:2400]},
        ], temperature=0.4, max_tokens=300)
        lines = [str(x).strip() for x in (got.get("lines") or []) if str(x).strip()][:3]
        lines = [x if len(x) <= 48 else x[:46] + "……" for x in lines]
        say = str(got.get("say") or "").strip()[:40]
    except (LLMError, ValueError, TypeError, AttributeError):
        pass
    if not lines:
        lines = _rough(answer, point.get("keywords") or [])
    slip = {"lines": lines, "say": say or "书上是这么写的。可我还是有点糊涂，你讲给我听？", "book": book}
    if ref:
        slip["ref"] = ref
    return slip


async def borrow(kid: int, lid: str, lesson: dict, point: dict) -> dict:
    """借一张这一点的借书条。返回 {slip, source, left}；不开 / 借完了 / 知乎不通时 raise ValueError（说人话）"""
    if not is_open(kid):
        raise ValueError("图书馆今天没开门。")
    slip = _cached(lid, point["id"])
    if not slip:
        if _used(kid) >= DAILY:
            raise ValueError("今天借的书够多了。图书馆的燕鸥说，明天再来。")
        try:
            slip = await _slip(lesson, point)
        except zhihu.ZhihuError as e:
            if e.code == 30001:
                raise ValueError("今天来借书的人太多了，书架空了。明天再来。") from None
            raise ValueError("路上风太大，没走到图书馆。等一下再去？") from None
        _store(lid, point["id"], slip)
        _use(kid)  # 只有真去问了直答才算一次；别人借过的那张直接给
    source = None
    try:
        source = await teachers.find(kid, lid, lesson["title"], [p["text"] for p in lesson["points"]])
    except Exception:  # 出处找不到不影响借书条
        source = None
    return {"slip": slip, "source": source, "left": max(0, DAILY - _used(kid))}
