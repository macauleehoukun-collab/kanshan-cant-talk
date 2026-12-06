"""登录的知乎账号带进来的东西（用户 2026-12-05："一切都要跟登录挂钩"）。

每次同步（登录那一下、token 还活着时打开信箱 / 冰钓）：
1. 拉你在知乎的创作（问题 / 回答 / 文章 / 想法）、近期收藏、关注的人，存一份快照。
2. 兴趣画像：收藏、自己写的、关注的人的介绍 → 标签信号（`interest.signal`），冰钓、问题街、报纸都按它排。
3. 信箱：你在知乎问的问题自动挂上（有新回答就寄来），回答 / 文章 / 想法评论数涨了就寄一封。
   不用再一条条贴链接。
4. 问题箱：看山帮你理好的提问，你在知乎发出去以后，按题目自动认出来，不用贴回链接。
5. 冰钓：按你收藏过的东西去知乎找相近的（"你收藏过「…」"），和知乎按你账号推荐的问题。
6. 书架（12-06，官方新开的收藏夹接口）：你的公开收藏夹 → 本子"教过我的人"那页底下的一排书脊，
   点开是收藏夹里的回答 / 文章（@作者，链回原文）；收藏夹里的东西也会被钓上来（"在你的收藏夹「…」里"）。

token 过期（约 1 小时）就停手：快照照用，下次登录再刷新。
"""
from __future__ import annotations

import asyncio
import datetime as dt
import random
import re

from . import askbox, auth, db, interest, mail, zhihu

SYNC_EVERY = dt.timedelta(minutes=20)
SEED_EVERY = dt.timedelta(hours=20)
_KIND = {"answer": "回答", "article": "文章", "pin": "想法", "zvideo": "视频"}


def _mock_data() -> dict:
    return {
        "contents": [
            {"ContentType": "question", "Url": "https://www.zhihu.com/question/1000000001", "Title": "为什么冰会浮在水面上？",
             "Summary": "", "CommentCount": 0, "LikeCount": 0, "CreatedAt": 1764900000},
            {"ContentType": "pin", "Url": "https://www.zhihu.com/pin/1000000002", "Title": "今天第一次看到极光",
             "Summary": "绿色的，飘来飘去。", "CommentCount": 3, "LikeCount": 12, "CreatedAt": 1764800000},
        ],
        "collections": [
            {"ContentType": "answer", "Url": "https://www.zhihu.com/question/1000000003/answer/1", "Title": "黑洞到底是什么？",
             "Summary": "星星塌缩以后……", "FavTime": 1764700000},
            {"ContentType": "article", "Url": "https://zhuanlan.zhihu.com/p/1000000004", "Title": "在家做一碗好吃的拉面",
             "Summary": "汤底要熬……", "FavTime": 1764600000},
        ],
        "followees": [{"Fullname": "某位天文爱好者", "Headline": "天文、望远镜、星空摄影"}],
        "recs": [],
        "favlists": [{"title": "看星星", "url": "https://www.zhihu.com/collection/1000000005", "items": [
            {"kind": "answer", "url": "https://www.zhihu.com/question/1000000003/answer/1", "title": "黑洞到底是什么？",
             "summary": "星星塌缩以后……", "author": "某位天文爱好者"}]}],
    }


_running: set[int] = set()
_tasks: set[asyncio.Task] = set()


def sync_later(user_id: int, kid: int) -> None:
    """登录那一下：后台同步，不挡跳转"""
    async def run():
        try:
            await sync(user_id, kid, force=True)
        except Exception as e:  # noqa: BLE001 — 同步不上不耽误登录
            print("[account] 登录后同步失败：", type(e).__name__, str(e)[:200])
    t = asyncio.create_task(run())
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


async def sync(user_id: int, kid: int, *, force: bool = False) -> dict:
    """返回 {"ok": bool, "new_letters": n}。token 不在 / 过期：什么都不拉。同一个账号同时只跑一趟"""
    if user_id in _running:
        return {"ok": True, "skipped": True}
    _running.add(user_id)
    try:
        return await _sync(user_id, kid, force=force)
    finally:
        _running.discard(user_id)


async def _sync(user_id: int, kid: int, *, force: bool = False) -> dict:
    a = auth.account(user_id)
    if not a:
        return {"ok": False, "reason": "no_account"}
    if not force and a["synced_at"]:
        try:
            if dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(a["synced_at"]) < SYNC_EVERY:
                return {"ok": True, "skipped": True}
        except ValueError:
            pass
    token = auth.live_token(user_id)
    if not token:
        return {"ok": False, "reason": "token"}
    if auth.mock() and not zhihu.available():
        data = _mock_data()
    else:
        if not zhihu.available():
            return {"ok": False, "reason": "no_secret"}
        # 假登录（录片 / 本地联调）时不带 OAuth token：读的是 Access Secret 所属的那个真账号自己的公开数据，
        # 屏幕上出现的知乎内容都是真的，不编
        tok = None if auth.mock() else token
        data: dict = {}
        for key, fn in (("contents", lambda: zhihu.user_contents(tok, "all", 50)),
                        ("collections", lambda: zhihu.user_collections(tok, 30)),
                        ("followees", lambda: zhihu.user_followees(tok, 30))):
            try:
                data[key] = await fn()
            except zhihu.ZhihuError as e:
                if e.code == 20001:  # token 失效：停手，不换身份
                    auth.token_dead(user_id)
                    return {"ok": False, "reason": "token"}
            except Exception:  # noqa: BLE001 — 这一样没拿到，别的照常
                pass
        try:
            data["favlists"] = await _favlists(tok)
        except zhihu.ZhihuError as e:
            if e.code == 20001:
                auth.token_dead(user_id)
                return {"ok": False, "reason": "token"}
        except Exception:  # noqa: BLE001
            pass
        # 知乎按这个账号的画像推荐的问题（一天拉一次就够）
        old = auth.snapshot(user_id)
        if force or not old.get("recs"):
            try:
                data["recs"] = await zhihu.question_recommendations(None, 8, oauth_token=tok)
            except Exception:  # noqa: BLE001
                pass
    auth.save_snapshot(user_id, **data)
    _seed_interest(user_id, kid, data, force=force)
    new = await _wire_mail(kid, data.get("contents") or [])
    return {"ok": True, "new_letters": new}


async def _favlists(tok: str | None) -> list[dict]:
    """公开收藏夹 → 书架：最多 6 个收藏夹，每个最多 8 条（只留有标题、链回知乎的）"""
    out = []
    for f in (await zhihu.user_favlists(tok, 10))[:6]:
        title = zhihu.plain(f.get("Title"))[:20]
        token = f.get("UrlToken")
        if not title or not token or f.get("IsPublic") is False:
            continue
        items = []
        try:
            got = await zhihu.favlist_contents(tok, token, 8)
        except zhihu.ZhihuError:
            got = []
        for it in got:
            url, t = _clean(it.get("Url") or ""), zhihu.plain(it.get("Title"))[:60]
            if not url.startswith(("https://www.zhihu.com/", "https://zhuanlan.zhihu.com/")) or not t:
                continue
            items.append({"kind": (it.get("ContentType") or "").lower(), "url": url, "title": t,
                          "summary": zhihu.plain(it.get("Summary"))[:120],
                          "author": zhihu.plain((it.get("Author") or {}).get("Name"))[:20]})
        out.append({"title": title, "url": _clean(f.get("Url") or ""), "items": items})
    return out


def shelf(kid: int) -> list[dict]:
    """本子里的书架：登录的人的公开收藏夹（没登录 / 没收藏夹就是空的）"""
    uid = auth.user_of_kid(kid)
    if uid is None or not auth.account(uid):
        return []
    return [f for f in auth.snapshot(uid).get("favlists") or [] if f.get("items")]


# ---------------------------------------------------------------- 兴趣画像

def _seed_interest(user_id: int, kid: int, data: dict, *, force: bool) -> None:
    a = auth.account(user_id) or {}
    if not force and a.get("seeded_at"):
        try:
            if dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(a["seeded_at"]) < SEED_EVERY:
                return
        except ValueError:
            pass
    for it in data.get("collections") or []:
        interest.signal_text(kid, f"{it.get('Title', '')} {it.get('Summary', '')}", "zhihu_fav", 0.35)
    for it in data.get("contents") or []:
        interest.signal_text(kid, f"{it.get('Title', '')} {it.get('Summary', '')}", "zhihu_own", 0.3)
    for it in data.get("followees") or []:
        interest.signal_text(kid, it.get("Headline") or "", "zhihu_follow", 0.12)
    for f in data.get("favlists") or []:
        for it in f.get("items") or []:
            interest.signal_text(kid, f"{f.get('title', '')} {it.get('title', '')} {it.get('summary', '')}", "zhihu_fav", 0.3)
    interest.signal_text(kid, f"{a.get('headline') or ''} {a.get('description') or ''}", "zhihu_profile", 0.3)
    with db.conn() as c:
        c.execute("update zhihu_accounts set seeded_at=? where user_id=?", (db.now(), user_id))


# ---------------------------------------------------------------- 信箱

def _clean(url: str) -> str:
    return (url or "").strip().split("?")[0].split("#")[0].rstrip("/")


async def _wire_mail(kid: int, contents: list[dict]) -> int:
    new = 0
    questions = []
    for it in contents:
        kind = (it.get("ContentType") or "").lower()
        url = _clean(it.get("Url") or "")
        title = zhihu.plain(it.get("Title"))[:60] or None
        if not url:
            continue
        if kind == "question" and mail.QUESTION_URL.match(url):
            mail.add_question(kid, url, title)
            questions.append((url, title or ""))
        elif kind in _KIND:
            new += mail.track_count(kid, url, _KIND[kind], title, int(it.get("CommentCount") or 0),
                                    int(it.get("LikeCount") or 0), int(it.get("FavoriteCount") or 0))
    askbox.match_posted(kid, questions)
    # 评论原文只有 Access Secret 主人自己的帖子读得到（官方"我的创作评论"不接受 OAuth 换身份）。
    # 登录的正好是这个号（他的帖子和开放平台本人的帖子对得上）→ 帖子自动挂进信箱，评论一条一封寄来
    await _wire_owner_posts(kid, contents)
    return new + await mail.check_zhihu(kid)


async def _wire_owner_posts(kid: int, contents: list[dict]) -> None:
    mine = {_clean(it.get("Url") or "") for it in contents if (it.get("ContentType") or "").lower() in _KIND}
    if not mine or not zhihu.available():
        return
    try:
        owner = await zhihu._cached("owner_contents", 3600, lambda: zhihu.user_contents(None, "all", 50)) or []
    except Exception:  # noqa: BLE001
        return
    own = {_clean(it.get("Url") or "") for it in owner}
    if not (mine & own):
        return
    for it in contents[:20]:
        kind = (it.get("ContentType") or "").lower()
        url = _clean(it.get("Url") or "")
        if kind in _KIND and url in own:
            mail.add_post(kid, url, _KIND[kind], zhihu.plain(it.get("Title"))[:60] or None)


# ---------------------------------------------------------------- 云端：人不在也同步

CLOUD_EVERY = 20 * 60


async def sync_all() -> int:
    """所有 token 还活着的账号挨个同步一遍（服务器后台每 20 分钟跑）。返回寄出几封信"""
    import time

    with db.conn() as c:
        rows = c.execute("select a.user_id, k.id from zhihu_accounts a join kanshan k on k.user_id = a.user_id"
                         " where a.token is not null and coalesce(a.token_expires, 0) > ?", (int(time.time()) + 60,)).fetchall()
    sent = 0
    for uid, kid in rows:
        try:
            got = await sync(uid, kid, force=True)
            sent += int(got.get("new_letters") or 0)
        except Exception as e:  # noqa: BLE001 — 一个人出错不耽误别人
            print("[cloud] 同步失败", uid, type(e).__name__, str(e)[:120])
        await asyncio.sleep(2)
    return sent


# ---------------------------------------------------------------- 冰钓

async def fishing_items(kid: int, rng: random.Random | None = None) -> list[dict]:
    """按账号来的鱼：收藏过的东西在知乎上的近亲 + 知乎按账号推荐的问题。每条带 note 说为什么是它"""
    from . import fishing  # 避免循环引用

    uid = auth.user_of_kid(kid)
    if uid is None or not auth.account(uid):
        return []
    snap = auth.snapshot(uid)
    if not snap:
        return []
    rng = rng or random.Random(f"{kid}:{dt.date.today().isoformat()}")
    out: list[dict] = []
    favs = [f for f in snap.get("collections") or [] if zhihu.plain(f.get("Title"))]
    own_urls = {_clean(f.get("Url") or "") for f in favs}
    for f in rng.sample(favs, min(2, len(favs))):
        title = zhihu.plain(f.get("Title"))
        short = title if len(title) <= 16 else title[:15] + "…"
        for it in await fishing._search_items(kid, re.sub(r"[？?！!。]+$", "", title)):
            if _clean(it["url"]) in own_urls:
                continue
            out.append(dict(it, id="a" + it["id"], note=f"你收藏过「{short}」"))
    # 书架：收藏夹里的回答 / 文章本身（作者有名字的才放，照规矩 @ 到人）
    shelf_items = [(f["title"], it) for f in snap.get("favlists") or [] for it in f.get("items") or []
                   if it.get("author") and it.get("kind") in ("answer", "article")]
    for ftitle, it in rng.sample(shelf_items, min(2, len(shelf_items))):
        if it["url"] in own_urls:
            continue
        out.append({"id": "f:" + it["url"].rsplit("/", 1)[-1], "source": "zhihu", "from": "知乎", "q": it["title"],
                    "a": it.get("summary") or "", "kind": it["kind"], "author": {"name": it["author"]}, "tags": interest.tags_in(it["title"]),
                    "url": it["url"], "note": f"在你的收藏夹「{ftitle}」里"})
    for r in (snap.get("recs") or [])[:6]:
        url, title = _clean(r.get("Url") or ""), zhihu.plain(r.get("Title"))
        qid = zhihu.question_id(url)
        if not qid or not title:
            continue
        out.append({"id": f"r:{qid}", "source": "zhihu", "from": "知乎", "q": title, "a": "",
                    "tags": interest.tags_in(title), "url": url, "note": "知乎按你的账号推荐的"})
    return out


def logged_in(kid: int) -> bool:
    uid = auth.user_of_kid(kid)
    return bool(uid and auth.account(uid))
