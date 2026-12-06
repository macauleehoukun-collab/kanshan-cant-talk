"""账号：每个人有自己的看山。

- 浏览器只拿一个随机会话号（HttpOnly Cookie `ks_sid`），库里只存它的 sha256。
- 没登录也能玩：第一次来就给这个浏览器一只自己的看山（从蛋开始），不和别人共用。
- 用知乎登录（黑客松 OAuth，`vendor/zhihu-cli-skill/extracted/zhihu/references/hackathon-oauth.md`）：
  - 这个知乎账号第一次来：把你在这个浏览器里养的那只带上（进度不丢），名字换成知乎昵称；
  - 来过：换到账号名下那只。换手机、换电脑登录，都是同一只。
- 知乎的 OAuth token 只在服务端；过期（约 1 小时）或失效就停手，不拿 Access Secret 所属账号顶上。
  账号身份（会话）不跟 token 一起过期：token 过期后已经同步下来的东西照用，下次登录再刷新。
- 评委 / 宣传用的演示看山（id=1）谁都能看，`?judge=1` / `?demo=1` 走它。

`ZHIHU_OAUTH_MOCK=1` 时整条登录走本地假数据（只给自动测试和本地联调用，线上不要开）。
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import secrets
import sqlite3
import time
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

from . import db
from .config import settings

DEMO_KID = db.DEMO_KANSHAN_ID
COOKIE = "ks_sid"
NONCE_COOKIE = "ks_oauth"
NONCE_TTL = 1800  # 授权页上停半小时也认（知乎那边点得慢）
SESSION_DAYS = 180
DEFAULT_NAME = "你"

AUTHORIZE_URL = "https://openapi.zhihu.com/authorize"
TOKEN_URL = "https://openapi.zhihu.com/access_token"
USER_URL = "https://openapi.zhihu.com/user"

SCHEMA = """
create table if not exists sessions(
  sid_hash text primary key, user_id integer not null, kanshan_id integer not null,
  created_at text not null, seen_at text not null);
create table if not exists zhihu_accounts(
  user_id integer primary key, uid text not null unique, hash_id text, name text, avatar text,
  headline text, description text, token text, token_expires integer,
  created_at text not null, login_at text not null, synced_at text, seeded_at text, owner integer);
create table if not exists zhihu_snapshot(
  user_id integer primary key, contents text, collections text, followees text, recs text, at text not null,
  favlists text);
create table if not exists login_nonce(nonce text primary key, next text not null, created_at integer not null);
"""


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        cols = {r[1] for r in c.execute("pragma table_info(zhihu_snapshot)")}
        if "favlists" not in cols:  # 12-06 加的：收藏夹（书架）
            c.execute("alter table zhihu_snapshot add column favlists text")


def _hash(sid: str) -> str:
    return hashlib.sha256(sid.encode()).hexdigest()


@dataclass
class Session:
    user_id: int
    kid: int
    sid: str | None = None  # 只有刚发的新会话才带原文（要写进 Cookie）


# ---------------------------------------------------------------- 看山和会话

def new_kanshan(name: str = DEFAULT_NAME) -> tuple[int, int]:
    """一只新的看山：从蛋开始，什么都还不会。返回 (user_id, kanshan_id)"""
    with db.conn() as c:
        cur = c.execute("insert into users(name,age_mode,created_at) values(?,?,?)", ((name or DEFAULT_NAME)[:12], "adult", db.now()))
        uid = cur.lastrowid
        cur = c.execute(
            "insert into kanshan(user_id,life_stage,traits,catchphrases,vocab,learned_concepts,core_memories,created_at)"
            " values(?,?,?,?,?,?,?,?)",
            (uid, "egg",
             json.dumps({"boldness": 0.4, "stubbornness": 0.5, "humor": 0.3, "talkativeness": 0.3}),
             "[]", json.dumps({"en": [], "ja": []}), "[]", "[]", db.now()),
        )
        return uid, cur.lastrowid


def kanshan_of(user_id: int) -> int | None:
    with db.conn() as c:
        r = c.execute("select id from kanshan where user_id=? order by id limit 1", (user_id,)).fetchone()
    return r[0] if r else None


def _issue(user_id: int, kid: int) -> Session:
    sid = secrets.token_urlsafe(32)
    with db.conn() as c:
        c.execute("insert into sessions(sid_hash,user_id,kanshan_id,created_at,seen_at) values(?,?,?,?,?)",
                  (_hash(sid), user_id, kid, db.now(), db.now()))
    return Session(user_id, kid, sid)


def new_guest() -> Session:
    uid, kid = new_kanshan()
    try:
        return _issue(uid, kid)
    except sqlite3.OperationalError:
        init()
        return _issue(uid, kid)


def lookup(sid: str | None) -> Session | None:
    try:
        return _lookup(sid)
    except sqlite3.OperationalError:
        # 库被整个换掉了（还原备份 / 换库）：表补上再查一次
        init()
        return _lookup(sid)


def _lookup(sid: str | None) -> Session | None:
    if not sid or len(sid) > 200:
        return None
    h = _hash(sid)
    with db.conn() as c:
        r = c.execute("select user_id, kanshan_id, seen_at from sessions where sid_hash=?", (h,)).fetchone()
        if not r:
            return None
        try:
            seen = dt.datetime.fromisoformat(r["seen_at"])
        except ValueError:
            seen = dt.datetime.now(dt.timezone.utc)
        if dt.datetime.now(dt.timezone.utc) - seen > dt.timedelta(days=SESSION_DAYS):
            c.execute("delete from sessions where sid_hash=?", (h,))
            return None
        # 一小时内只记一次"来过"，别每个请求都写库
        if dt.datetime.now(dt.timezone.utc) - seen > dt.timedelta(hours=1):
            c.execute("update sessions set seen_at=? where sid_hash=?", (db.now(), h))
    return Session(r["user_id"], r["kanshan_id"])


def drop(sid: str | None) -> None:
    if sid:
        with db.conn() as c:
            c.execute("delete from sessions where sid_hash=?", (_hash(sid),))


def cookie_kw(secure: bool) -> dict:
    return {"httponly": True, "samesite": "lax", "secure": secure, "max_age": SESSION_DAYS * 86400, "path": "/"}


# ---------------------------------------------------------------- 知乎账号

def login_ready() -> bool:
    return mock() or bool(settings.zhihu_oauth_app_id and settings.zhihu_oauth_app_key)


def mock() -> bool:
    return settings.zhihu_oauth_mock


def account(user_id: int) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from zhihu_accounts where user_id=?", (user_id,)).fetchone()
    return dict(r) if r else None


def live_token(user_id: int) -> str | None:
    """还能用的 OAuth token；过期 / 失效就是 None（调用方停手，不换别的身份）"""
    a = account(user_id)
    if not a or not a["token"] or (a["token_expires"] or 0) < time.time() + 30:
        return None
    return a["token"]


def token_dead(user_id: int) -> None:
    with db.conn() as c:
        c.execute("update zhihu_accounts set token=null, token_expires=null where user_id=?", (user_id,))


def public_me(s: Session) -> dict:
    a = account(s.user_id)
    return {
        "kid": s.kid,
        "login_ready": login_ready(),
        "account": None if not a else {
            "name": a["name"], "avatar": a["avatar"], "headline": a["headline"],
            "live": live_token(s.user_id) is not None,
            "synced_at": a["synced_at"],
        },
    }


def new_nonce(next_path: str) -> str:
    n = secrets.token_urlsafe(18)
    cutoff = int(time.time()) - 900
    with db.conn() as c:
        c.execute("delete from login_nonce where created_at<?", (cutoff,))
        c.execute("insert into login_nonce(nonce,next,created_at) values(?,?,?)", (n, next_path, int(time.time())))
    return n


def take_nonce(n: str | None) -> str | None:
    """一次性：拿到就删。半小时内有效。返回登录前要回去的地方"""
    if not n:
        return None
    with db.conn() as c:
        r = c.execute("select next, created_at from login_nonce where nonce=?", (n,)).fetchone()
        c.execute("delete from login_nonce where nonce=?", (n,))
    if not r or r["created_at"] < time.time() - NONCE_TTL:
        return None
    return r["next"]


def authorize_url(redirect_uri: str, nonce: str) -> str:
    if mock():
        return "/api/auth/zhihu/mock-authorize?" + urlencode({"redirect_uri": redirect_uri})
    # 知乎实测回调不带 state（oauth.md），所以真正的关联校验靠 HttpOnly 的 nonce Cookie；state 还是带上，回来了就核对
    return AUTHORIZE_URL + "?" + urlencode({
        "redirect_uri": redirect_uri, "app_id": settings.zhihu_oauth_app_id, "response_type": "code", "state": nonce,
    })


class LoginError(RuntimeError):
    pass


async def exchange(code: str, redirect_uri: str) -> tuple[str, int]:
    """授权码 → (access_token, 过期时间戳)"""
    if mock():
        if not code.startswith("mock-"):
            raise LoginError("bad mock code")
        return "mock-token-" + code[5:], int(time.time()) + 3600
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(TOKEN_URL, data={
            "app_id": settings.zhihu_oauth_app_id, "app_key": settings.zhihu_oauth_app_key,
            "grant_type": "authorization_code", "redirect_uri": redirect_uri, "code": code,
        })
    try:
        d = r.json()
    except ValueError:
        raise LoginError(f"token 接口返回的不是 JSON（HTTP {r.status_code}）") from None
    tok = d.get("access_token") or (d.get("data") or {}).get("access_token") if isinstance(d, dict) else None
    if not tok:
        raise LoginError(f"没换到 token（HTTP {r.status_code}，code={d.get('code') if isinstance(d, dict) else '?'}）")
    exp = d.get("expires_in") or (d.get("data") or {}).get("expires_in") or 3600
    return str(tok), int(time.time()) + int(exp)


MOCK_USER = {
    "uid": 969570047710216200, "hash_id": "mock0e4f7a", "fullname": "雪地里的测试员", "gender": "unknown",
    "headline": "喜欢天文和做饭", "description": "", "avatar_path": "", "url": "",
}


async def fetch_user(token: str) -> dict:
    if mock():
        import os
        return dict(MOCK_USER, fullname=os.getenv("ZHIHU_OAUTH_MOCK_NAME") or MOCK_USER["fullname"])
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(USER_URL, headers={"Authorization": f"Bearer {token}"})
    try:
        d = r.json()
    except ValueError:
        raise LoginError(f"用户信息返回的不是 JSON（HTTP {r.status_code}）") from None
    if isinstance(d, dict) and "uid" not in d and isinstance(d.get("data"), dict):
        d = d["data"]
    if not isinstance(d, dict) or not d.get("uid"):
        raise LoginError(f"没拿到用户信息（HTTP {r.status_code}）")
    return d


def bind(current: Session | None, user: dict, token: str, expires: int) -> Session:
    """知乎账号 ↔ 看山。返回新会话（换一个会话号，防会话固定）"""
    uid = str(user["uid"])  # Python 的 int 不丢精度，存成字符串
    name = (user.get("fullname") or "").strip()[:12] or DEFAULT_NAME
    fields = (user.get("hash_id"), name, user.get("avatar_path") or "", (user.get("headline") or "")[:80],
              (user.get("description") or "")[:300], token, expires, db.now())
    with db.conn() as c:
        r = c.execute("select user_id from zhihu_accounts where uid=?", (uid,)).fetchone()
        if r:
            user_id = r[0]
            c.execute("update zhihu_accounts set hash_id=?, name=?, avatar=?, headline=?, description=?, token=?,"
                      " token_expires=?, login_at=? where user_id=?", (*fields, user_id))
        else:
            user_id = None
            # 这个浏览器里正在养的那只还没挂在别的账号下：带上它
            if current and current.kid != DEMO_KID:
                taken = c.execute("select 1 from zhihu_accounts where user_id=?", (current.user_id,)).fetchone()
                if not taken:
                    user_id = current.user_id
                    c.execute("update users set name=? where id=? and name=?", (name, user_id, DEFAULT_NAME))
    if user_id is None:
        user_id, _ = new_kanshan(name)
    if not r:
        with db.conn() as c:
            c.execute("insert into zhihu_accounts(user_id,uid,hash_id,name,avatar,headline,description,token,token_expires,"
                      "login_at,created_at) values(?,?,?,?,?,?,?,?,?,?,?)", (user_id, uid, *fields, db.now()))
    kid = kanshan_of(user_id)
    if kid is None:
        kid = new_kanshan(name)[1]
        with db.conn() as c:
            c.execute("update kanshan set user_id=? where id=?", (user_id, kid))
    return _issue(user_id, kid)


def logins() -> int:
    with db.conn() as c:
        return c.execute("select count(*) from zhihu_accounts").fetchone()[0]


# ---------------------------------------------------------------- 快照（同步下来的知乎数据）

_SNAP_KEYS = ("contents", "collections", "followees", "recs", "favlists")


def snapshot(user_id: int) -> dict:
    with db.conn() as c:
        r = c.execute("select * from zhihu_snapshot where user_id=?", (user_id,)).fetchone()
    if not r:
        return {}
    out = {"at": r["at"]}
    for k in _SNAP_KEYS:
        try:
            out[k] = json.loads(r[k]) if r[k] else []
        except ValueError:
            out[k] = []
    return out


def save_snapshot(user_id: int, **parts: list) -> None:
    old = snapshot(user_id)
    merged = {k: parts.get(k, old.get(k) or []) for k in _SNAP_KEYS}
    with db.conn() as c:
        c.execute(f"insert or replace into zhihu_snapshot(user_id,{','.join(_SNAP_KEYS)},at) values(?,{','.join('?' * len(_SNAP_KEYS))},?)",
                  (user_id, *(json.dumps(merged[k], ensure_ascii=False) for k in _SNAP_KEYS), db.now()))
        c.execute("update zhihu_accounts set synced_at=? where user_id=?", (db.now(), user_id))


def user_of_kid(kid: int) -> int | None:
    with db.conn() as c:
        r = c.execute("select user_id from kanshan where id=?", (kid,)).fetchone()
    return r[0] if r else None
