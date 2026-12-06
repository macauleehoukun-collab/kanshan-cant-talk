"""知乎开放平台客户端（唯一出口）。

**调用方式（官方文档 `vendor/zhihu-cli-skill/extracted/zhihu/references/http-api.md`）**

    所有接口都是两个头：
        Authorization: Bearer <ZHIHU_ACCESS_SECRET>
        X-Request-Timestamp: <秒级 Unix 时间戳>
    GET 接口把参数放 query，直答是 POST JSON。
    HTTP 200 也可能失败：看响应体的 Code，0 才是成功。

    | Code  | 意思        | 我们怎么办                     |
    |-------|-------------|--------------------------------|
    | 10001 | 参数错误    | 不改参数重试没意义，直接报      |
    | 20001 | 鉴权失败    | 密钥错了 / 过期，界面上如实提示 |
    | 30001 | 频率或额度  | 退避，别连着重试（红线）        |
    | 90001 | 内部错误    | 当成"这次没拿到"，可重试一次    |

**没配 `ZHIHU_ACCESS_SECRET` 时**：`available()` 是 False，所有接口返回 None / 空列表，
调用方如实降级（比赛规则：不能把 mock 写成已完成）。

**额度**（每个 Access Secret 按自然日，全站共享）：

    hot_list            100 / 天          → 后端每天只拉 1 次，缓存给所有人
    question_discovery  推荐问题 + 回答摘要共用
    zhihu_search        5000 / 天
    global_search       5000 / 天
    zhida_openai        100 / 天          → 只在用户主动触发时用

所以这里自带一层文件缓存（`data/zhihu_cache.json`），别让前端每点一下就打一次接口。
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from datetime import date, datetime
from pathlib import Path
from typing import Any

import httpx

from .config import ROOT, settings

BASE = "https://developer.zhihu.com"
CACHE_PATH = ROOT / "server" / "data" / "zhihu_cache.json"


class ZhihuError(RuntimeError):
    """知乎返回 Code != 0。`code` 原样保留，调用方按它决定退避还是放弃。"""

    def __init__(self, code: int, message: str, api: str = "") -> None:
        super().__init__(f"知乎接口 {api or '?'} 返回 {code}：{message}")
        self.code = code
        self.message = message
        self.api = api

    @property
    def retryable(self) -> bool:
        return self.code in (30001, 90001)


def _secret() -> str:
    """这次请求用的 Access Secret：用户在设置里填了就用他的，没填用服务器的"""
    from . import userkeys

    return userkeys.zhihu_secret() or settings.zhihu_secret


def available() -> bool:
    return bool(_secret())


# ---------------------------------------------------------------- 底层请求


def _spend(kind: str, api: str, oauth_token: str | None = None) -> None:
    """用服务器的 Access Secret 时扣今天的免费额度；读登录用户自己的数据（带 OAuth）不扣——那是他自己的东西，额度也宽"""
    from . import quota, userkeys

    if oauth_token or userkeys.zhihu_secret():
        return
    try:
        quota.take(kind)
    except quota.Out:
        raise ZhihuError(30001, "今天的免费额度用完了", api) from None


def _headers(oauth_token: str | None = None) -> dict[str, str]:
    # 秒级时间戳。系统时钟差太多会被判 20001，所以别手写时间、一律现场取。
    h = {
        "Authorization": f"Bearer {_secret()}",
        "X-Request-Timestamp": str(int(time.time())),
        "Content-Type": "application/json",
    }
    if oauth_token:
        # 代表登录的那个知乎用户读他自己的数据（创作列表 / 关注 / 收藏）。见 references/user-api.md
        h["X-OAuth-Token"] = oauth_token
    return h


async def _request(api: str, method: str, path: str, *, params: dict | None = None, body: dict | None = None,
                   oauth_token: str | None = None) -> Any:
    """发一次请求，返回 Data。失败抛 ZhihuError（30001 / 90001 与网络错误各重试一次）。"""
    if not available():
        raise ZhihuError(20001, "没有配置 ZHIHU_ACCESS_SECRET", api)
    _spend("zhihu", api, oauth_token)

    url = f"{BASE}{path}"
    last: Exception | None = None
    for attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                if method == "GET":
                    r = await client.get(url, params=params or {}, headers=_headers(oauth_token))
                else:
                    r = await client.post(url, json=body or {}, headers=_headers(oauth_token))
            try:
                payload = r.json()
            except ValueError:
                raise ZhihuError(90001, f"返回的不是 JSON（HTTP {r.status_code}）", api) from None
            code = payload.get("Code")
            if code != 0:
                raise ZhihuError(int(code or 90001), str(payload.get("Message") or ""), api)
            return payload.get("Data")
        except ZhihuError as e:
            # 30001 是额度 / 频率，重试只会更糟，直接抛
            if not e.retryable:
                raise
            last = e
        except (httpx.TimeoutException, httpx.TransportError) as e:
            last = e
        if attempt == 0:
            await asyncio.sleep(1.2)
    raise ZhihuError(90001, f"两次都没成功：{last}", api)


# ---------------------------------------------------------------- 缓存


def _cache_read() -> dict:
    try:
        return json.loads(CACHE_PATH.read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def _cache_write(data: dict) -> None:
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = CACHE_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
    tmp.replace(CACHE_PATH)


def _cache_get(key: str, ttl: int) -> Any | None:
    hit = _cache_read().get(key)
    if not hit:
        return None
    if time.time() - hit.get("at", 0) > ttl:
        return None
    return hit.get("v")


def _cache_put(key: str, value: Any) -> None:
    data = _cache_read()
    data[key] = {"at": int(time.time()), "v": value}
    # 只留最近 400 条，别让文件长起来
    if len(data) > 400:
        for k in sorted(data, key=lambda k: data[k].get("at", 0))[: len(data) - 400]:
            data.pop(k, None)
    _cache_write(data)


async def _cached(key: str, ttl: int, fn):
    v = _cache_get(key, ttl)
    if v is not None:
        return v
    v = await fn()
    if v is not None:
        _cache_put(key, v)
    return v


def clear_cache() -> None:
    _cache_write({})


# ---------------------------------------------------------------- 内容接口

_TAG = re.compile(r"<[^>]+>")
_PLACEHOLDER = re.compile(r"\[(?:图片|视频|动图|公式|音频|链接|表格)\]")


def plain(text: str | None) -> str:
    """摘要里的 `<em>` 高亮、`[图片]` 这类占位符去掉，空白压成一个。界面上只显示干净的字。"""
    t = _PLACEHOLDER.sub("", _TAG.sub("", text or ""))
    return re.sub(r"\s+", " ", t).strip()



async def hot_list(limit: int = 30, *, fresh: bool = False) -> list[dict]:
    """热榜。`Limit` 1–30，超出会回退成 30。字段：Title / Url / ThumbnailUrl / Summary。

    额度 100/天/用户，但热榜是**全站同一份**，所以默认缓存 30 分钟、一天只真拉几次。
    """
    limit = max(1, min(30, limit))

    async def go():
        d = await _request("hot_list", "GET", "/api/v1/content/hot_list", params={"Limit": limit})
        return (d or {}).get("Items") or []

    if fresh:
        items = await go()
        _cache_put("hot_list", items)
        return items
    return await _cached("hot_list", 1800, go) or []


async def search(query: str, count: int = 10) -> list[dict]:
    """知乎站内搜索。`Count` 最大 10（超了自动截断）。

    字段：Title / ContentType / ContentID / ContentText（摘要，含 <em> 高亮）/ Url /
    VoteUpCount / AuthorName / AuthorAvatar / AuthorBadgeText / AuthorityLevel。
    """
    if not query.strip():
        return []
    count = max(1, min(10, count))
    d = await _request("zhihu_search", "GET", "/api/v1/content/zhihu_search", params={"Query": query, "Count": count})
    return (d or {}).get("Items") or []


async def global_search(query: str, count: int = 10, *, search_db: str = "all", flt: str = "") -> list[dict]:
    """全网搜索。`Count` 最大 20。英文 / 日文观点走这里（三语报纸用）。

    `flt` 是高级筛选，例如 `host=="bbc.com" AND publish_time>=1778494631`。
    """
    if not query.strip():
        return []
    params: dict[str, Any] = {"Query": query, "Count": max(1, min(20, count)), "SearchDB": search_db}
    if flt:
        params["Filter"] = flt
    d = await _request("global_search", "GET", "/api/v1/content/global_search", params=params)
    return (d or {}).get("Items") or []


async def question_recommendations(query: str | None = None, count: int = 5, *, oauth_token: str | None = None) -> list[dict]:
    """推荐问题。**不传 query = 按账号画像推荐**：带 `oauth_token` 就是登录的那个人，不带是 Access Secret 所属账号。

    传了 query 就是按主题推荐。返回 Title / Url。共用 question_discovery 额度。
    """
    params: dict[str, Any] = {"Count": max(1, min(20, count))}
    if query and query.strip():
        params["Query"] = query.strip()
    d = await _request("question_discovery", "GET", "/api/v1/user/question_recommendations", params=params,
                       oauth_token=oauth_token)
    return (d or {}).get("Items") or []


# ---------------------------------------------------------------- 登录用户自己的数据（OAuth）
# 只读列表：创作（问题 / 回答 / 文章 / 想法）、近期收藏、关注的人。要 Access Secret + 用户的 OAuth token 两样。
# token 过期 / 失效（20001）时调用方停手，绝不退回到 Access Secret 所属账号（hackathon-oauth.md）。


async def user_contents(oauth_token: str | None, content_type: str = "all", limit: int = 30) -> list[dict]:
    d = await _request("user_contents", "GET", "/api/v1/user/contents", oauth_token=oauth_token,
                       params={"ContentType": content_type, "Limit": max(1, min(50, limit)), "SortField": "ts", "SortOrder": "desc"})
    return (d or {}).get("Items") or []


async def user_collections(oauth_token: str | None, limit: int = 30) -> list[dict]:
    d = await _request("user_collections", "GET", "/api/v1/user/collections", oauth_token=oauth_token,
                       params={"Limit": max(1, min(50, limit))})
    return (d or {}).get("Items") or []


async def user_followees(oauth_token: str | None, limit: int = 30) -> list[dict]:
    d = await _request("user_followees", "GET", "/api/v1/user/followees", oauth_token=oauth_token,
                       params={"Limit": max(1, min(50, limit))})
    return (d or {}).get("Items") or []


async def user_favlists(oauth_token: str | None, limit: int = 10) -> list[dict]:
    """登录的人的收藏夹（只给公开范围内的）。每条：UrlToken / Url / Title / Description / IsPublic"""
    d = await _request("user_favlists", "GET", "/api/v1/user/favlists", oauth_token=oauth_token,
                       params={"Limit": max(1, min(50, limit))})
    return (d or {}).get("Items") or []


async def favlist_contents(oauth_token: str | None, token: int | str, limit: int = 10) -> list[dict]:
    """一个收藏夹里的公开内容。每条：ContentType / Url / Title / Summary / Author{Name,…} / LikeCount …"""
    d = await _request("favlist_contents", "GET", "/api/v1/user/favlist_contents", oauth_token=oauth_token,
                       params={"FavlistUrlToken": token, "Offset": 0, "Limit": max(1, min(20, limit))})
    return (d or {}).get("Items") or []


async def kb_search(query: str, limit: int = 3, kb_ids: list[str] | None = None) -> list[dict]:
    """知识库检索（RAG），只查公开知识库：知乎上的回答 / 文章片段，带原文地址。
    每条：`{"lines": [片段…], "title", "url"}`；同一句话缓存 7 天（检索按次收费，别重复打）。"""
    q = query.strip()
    if not q:
        return []
    ids = [str(x) for x in (kb_ids or []) if x]
    key = f"kb:{q[:80]}:{limit}:{','.join(ids)}"
    hit = _cache_get(key, 7 * 86400)
    if hit is not None:
        return hit
    d = await _request("knowledge_search", "POST", "/api/v1/knowledge/search",
                       body={"Query": q[:200], "RecallScopes": ["public"], "KnowledgeBaseIDs": ids,
                             "Limit": max(1, min(10, limit))}) or {}
    out = []
    from . import db as _db  # 我们自己收的文档：原文地址记在 kb_docs（知识库里存的是 md 文件，OriginUrl 是文件地址）
    for it in d.get("Items") or []:
        lines = [plain(x) for x in it.get("Content") or [] if plain(x)]
        url = (it.get("OriginUrl") or "").strip()
        rid = str(it.get("RecallContentID") or "")
        if rid and not url.startswith("https://www.zhihu.com/") and not url.startswith("https://zhuanlan.zhihu.com/"):
            with _db.conn() as c:
                r = c.execute("select url, text, title, author from kb_docs where recall_id=?", (rid,)).fetchone()
            if r:
                url = r[0]
                lines = [r[1]] if r[1] else lines
                it = dict(it, DocName=(it.get("DocName") or "") + (f" {r[2]}" if r[2] else ""), _own=True, _author=r[3])
        # 只要知乎站内的原文（文件类的下载地址不放给用户）
        if lines and url.startswith(("https://www.zhihu.com/", "https://zhuanlan.zhihu.com/")):
            out.append({"lines": lines, "title": plain(it.get("DocName"))[:80], "url": url,
                        "own": bool(it.get("_own")), "author": it.get("_author")})
    _cache_put(key, out)
    return out


PPT_URL = re.compile(r"^https://(?:www\.zhihu\.com/(?:question/\d+/)?answer/\d+|zhuanlan\.zhihu\.com/p/\d+)$")


async def ppt_create(url: str, pages: int = 8) -> dict:
    """知乎回答 / 文章 → PPT（异步任务）。返回 {task_id, task_status}。和 PDF 解析共用每天 10 次的小工具额度。"""
    d = await _request("ppt_generation", "POST", "/api/v1/ppt-generation/tasks",
                       body={"resource_url": url, "num_pages": max(6, min(21, pages))}) or {}
    return {"task_id": str(d.get("task_id") or ""), "task_status": str(d.get("task_status") or "pending")}


async def ppt_task(task_id: str) -> dict:
    """查 PPT 任务：{task_status, progress, url}；成功时 url 是 PPTX 下载地址"""
    d = await _request("ppt_generation", "GET", f"/api/v1/ppt-generation/tasks/{task_id}") or {}
    res = d.get("result") or {}
    return {"task_status": str(d.get("task_status") or ""), "progress": float(d.get("progress") or 0),
            "url": str(res.get("url") or "") if isinstance(res, dict) else ""}


async def question_answers(url: str, limit: int = 20, offset: int = 0) -> tuple[list[dict], bool]:
    """一个问题下的回答摘要。返回 (items, is_end)。

    items 字段：ContentType / ContentToken / Url / Summary（服务端的摘要或截取，不是全文）。
    无效或无摘要的回答会被过滤，一页可能不足 Limit，甚至为空 —— 用 `Paging.IsEnd` 判结束，
    翻页用 `Paging.NextOffset`，不要按条数算。
    """
    d = await _request(
        "question_discovery",
        "GET",
        "/api/v1/content/question_answers",
        params={"QuestionUrl": url, "Offset": offset, "Limit": max(1, min(50, limit))},
    ) or {}
    paging = d.get("Paging") or {}
    return d.get("Items") or [], bool(paging.get("IsEnd", True))


_QID = re.compile(r"zhihu\.com/question/(\d+)")


def _qid(url: str | None) -> str | None:
    m = _QID.search(url or "")
    return m.group(1) if m else None


def _author(it: dict) -> dict | None:
    """搜索结果里的答主。**界面上出现知乎上任何人写的内容，都要 @ 到这个人**（用户定的规矩）。"""
    name = (it.get("AuthorName") or "").strip()
    if not name or name in ("匿名用户", "知乎用户"):
        return None
    return {
        "name": name,
        "headline": (it.get("Headline") or "").strip(),
        "badge": (it.get("AuthorBadgeText") or "").strip(),
        "avatar": (it.get("AuthorAvatar") or "").strip(),
        "votes": int(it.get("VoteUpCount") or 0),
    }


async def answers_by_search(question_url: str, title: str, count: int = 10) -> list[dict]:
    """用标题搜，留下属于这个问题、有署名的回答，按赞同数排。

    `question_answers` 不返回答主，所以署名只能从站内搜索来（zhihu_search 额度 5000/天，宽）。
    每条：`{"text", "url", "author": {name, headline, badge, avatar, votes}}`。缓存 1 天。
    """
    qid = _qid(question_url)
    if not qid or not title.strip():
        return []
    key = f"sa2:{qid}"
    hit = _cache_get(key, 86400)
    if hit is not None:
        return hit
    out: list[dict] = []
    seen: set[str] = set()
    # 一次搜索最多 10 条，混着文章、别的问题，落到这个问题下的常常只有两三条。
    # 不够 5 条就换个说法再搜一次（去掉标点只留前半句、加"回答"），合在一起去重。
    short = re.split(r"[，,？?！!。：:（(]", title.strip())[0][:24]
    for q in dict.fromkeys([title.strip(), f"{short} 回答", short]):
        if len(out) >= 5:
            break
        try:
            items = await search(q, count)
        except ZhihuError:
            if out:
                break
            raise
        for it in items:
            if (it.get("ContentType") or "").lower() != "answer" or _qid(it.get("Url")) != qid:
                continue
            cid = str(it.get("ContentID") or it.get("Url") or "")
            who = _author(it)
            text = plain(it.get("ContentText"))
            if who and text and cid not in seen:
                seen.add(cid)
                out.append({"text": text, "url": it.get("Url") or question_url, "author": who, "id": str(it.get("ContentID") or "")})
    out.sort(key=lambda x: -x["author"]["votes"])
    _cache_put(key, out)
    return out


async def top_answer(question_url: str, title: str) -> dict | None:
    """这个问题下赞同最多、**有署名**的一条回答；找不到署名就不给（宁可不显示，也不放没署名的别人的话）。"""
    got = await answers_by_search(question_url, title)
    return got[0] if got else None


def question_id(url: str | None) -> str | None:
    return _qid(url)


# ---------------------------------------------------------------- 你自己发的东西下面的评论（creator 创作能力）
# 文档：vendor/.../references/creator.md。只能读 **Access Secret 所属账号** 自己发的回答 / 文章 / 想法 / 视频，
# 别人的内容返回 10001 "content is unavailable"；OAuth Token 换不了身份。评论只带 AuthorToken，没有昵称。

POST_URL = re.compile(
    r"^https://(?:www\.zhihu\.com/(?:question/\d+/)?answer/(\d+)|zhuanlan\.zhihu\.com/p/(\d+)"
    r"|www\.zhihu\.com/pin/(\d+)|www\.zhihu\.com/zvideo/(\d+))"
)
POST_KIND = {1: "回答", 2: "文章", 3: "想法", 4: "视频"}


def post_kind(url: str) -> str | None:
    m = POST_URL.match(url or "")
    if not m:
        return None
    return next(POST_KIND[i] for i in range(1, 5) if m.group(i))


async def content_comments(url: str, limit: int = 20) -> list[dict]:
    """一条自己发的内容下面的评论（按时间倒序），根评论和附带的楼中楼摊平。
    每条：id / text / at（秒）/ likes / reply（是不是回复别人的）。"""
    d = await _request(
        "creator", "GET", "/api/v1/user/content_comments",
        params={"ContentUrl": url, "Limit": max(1, min(50, limit)), "Order": "reverse"},
    ) or {}
    out: list[dict] = []
    for it in d.get("Items") or []:
        for cm, child in [(it.get("Comment") or {}, False)] + [(ch, True) for ch in it.get("Children") or []]:
            text = plain(cm.get("Content"))
            if cm.get("ID") is None or not text:
                continue
            out.append({"id": str(cm["ID"]), "text": text, "at": int(cm.get("CreatedAt") or 0),
                        "likes": int(cm.get("LikeCount") or 0), "reply": child})
    return out


async def content_title(url: str) -> str | None:
    """自己发的那条的标题（想法没有标题就取正文开头）。"""
    d = await _request("creator", "GET", "/api/v1/user/content_detail", params={"ContentUrl": url}) or {}
    t = plain(d.get("Title")) or plain(d.get("Body"))
    return t[:40] if t else None


def _norm(text: str) -> str:
    return re.sub(r"[\W_]+", "", text)


def match_found(summary: str, found: list[dict]) -> int | None:
    """`question_answers` 的摘要（开头 200 字）和搜索结果（约 1000 字的片段）对上：
    摘要里任意一段 10 个字出现在搜索片段里，就是同一条回答。返回 found 的下标。"""
    st = _norm(summary)
    if len(st) < 12:
        return None
    wins = [st[i:i + 10] for i in range(0, len(st) - 10, 5)]
    for k, f in enumerate(found):
        ft = _norm(f["text"])
        if any(w in ft for w in wins):
            return k
    return None


def match_author(summary: str, found: list[dict]) -> dict | None:
    k = match_found(summary, found)
    return found[k]["author"] if k is not None else None


def excerpt(text: str, n: int = 320) -> str:
    """长片段截到 n 字附近的句号，后面加省略号"""
    t = plain(text)
    if len(t) <= n:
        return t
    cut = max(t.rfind(p, 0, n) for p in "。！？!?")
    return (t[: cut + 1] if cut > n * 0.5 else t[:n]) + "……"


# ---------------------------------------------------------------- 直答 / 额度 / 诊断


async def zhida(messages: list[dict], model: str = "zhida-fast-1p5") -> str:
    """知乎直答（OpenAI 兼容，非流式）。返回 assistant 的 content。

    额度 100/天，只在用户主动触发时用。错误不是 Code 包装，而是 `{"error": {...}}`。
    """
    if not available():
        raise ZhihuError(20001, "没有配置 ZHIHU_ACCESS_SECRET", "zhida_openai")
    _spend("zhida", "zhida_openai")
    last: Exception | None = None
    for attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                r = await client.post(
                    f"{BASE}/v1/chat/completions",
                    json={"model": model, "messages": messages, "stream": False},
                    headers=_headers(),
                )
            try:
                d = r.json()
            except ValueError:
                raise ZhihuError(90001, f"返回的不是 JSON（HTTP {r.status_code}）", "zhida_openai") from None
            if d.get("error") or r.status_code >= 400:
                err = d.get("error") or {}
                code = 30001 if r.status_code == 429 else (90001 if r.status_code >= 500 else 10001)
                raise ZhihuError(code, str(err.get("message") or f"HTTP {r.status_code}"), "zhida_openai")
            return ((d.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
        except ZhihuError as e:
            if not e.retryable or e.code == 30001:
                raise
            last = e
        except (httpx.TimeoutException, httpx.TransportError) as e:
            last = e
        if attempt == 0:
            await asyncio.sleep(1.2)
    raise ZhihuError(90001, f"两次都没成功：{last}", "zhida_openai")



async def quota(api_ids: list[str] | None = None) -> list[dict]:
    """今日剩余额度。不消耗业务额度。字段：APIID / APIName / TotalQuota / TotalUsed / RemainingQuota。"""
    params = {"APIIDs": ",".join(api_ids)} if api_ids else {}
    d = await _request("quota", "GET", "/api/v1/quota", params=params)
    return d or []


PROBES: list[tuple[str, str]] = [
    ("hot_list", "热榜"),
    ("question_recommendations", "按画像推荐问题"),
    ("zhihu_search", "知乎搜索"),
    ("global_search", "全网搜索"),
    ("quota", "额度查询"),
]


async def probe() -> dict:
    """挨个打一遍，给开发者一个"到底通没通"的答案。`?dev=1` 和 tools/zhihu_check.py 都用它。"""
    if not available():
        return {"available": False, "hint": "没有配 ZHIHU_ACCESS_SECRET（developer.zhihu.com/profile 领）", "results": []}
    results = []
    for api, label in PROBES:
        t0 = time.time()
        try:
            if api == "hot_list":
                items = await hot_list(10, fresh=True)
                note = f"{len(items)} 条"
                if items:
                    note += f"，首条：{str(items[0].get('Title') or '')[:28]}"
            elif api == "question_recommendations":
                items = await question_recommendations(count=3)
                note = f"{len(items)} 条"
                if items:
                    note += f"，首条：{str(items[0].get('Title') or '')[:28]}"
            elif api == "zhihu_search":
                items = await search("冰为什么浮在水上", 3)
                note = f"{len(items)} 条"
            elif api == "global_search":
                items = await global_search("why does ice float", 3)
                note = f"{len(items)} 条"
            else:
                qs = await quota(["hot_list", "question_discovery", "zhihu_search"])
                note = "、".join(f"{q.get('APIName')} {q.get('RemainingQuota')}/{q.get('TotalQuota')}" for q in qs) or "空"
            results.append({"api": api, "label": label, "ok": True, "ms": int((time.time() - t0) * 1000), "note": note})
        except ZhihuError as e:
            results.append({"api": api, "label": label, "ok": False, "ms": int((time.time() - t0) * 1000),
                            "note": f"[{e.code}] {e.message}"})
        except Exception as e:  # noqa: BLE001 — 诊断工具，什么错都要显示出来
            results.append({"api": api, "label": label, "ok": False, "ms": int((time.time() - t0) * 1000), "note": str(e)})
    return {"available": True, "results": results}


def status() -> dict:
    """给前端 / dev 面板的一句话状态。不联网。"""
    cache = _cache_read()
    last = max((v.get("at", 0) for v in cache.values()), default=0)
    return {
        "enabled": available(),
        "cached": len(cache),
        "last_fetch": datetime.fromtimestamp(last).isoformat(timespec="seconds") if last else None,
        "today": date.today().isoformat(),
        "doc": str(Path("vendor/zhihu-cli-skill/extracted/zhihu/references/http-api.md")),
    }
