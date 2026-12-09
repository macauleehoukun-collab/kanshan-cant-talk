from __future__ import annotations

import asyncio
import datetime as dt
import json
import re

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import account, auth, backup, care, handout, kbook, quota, userkeys, brain, kin, street, nightdiary, guides, askbox, cave, fogquiz, fogsea, court, curriculum, db, diary, evidence, expedition, fishing, focus, growth, interest, language, ledger, lesson, library, mail, memes, memory, museum, mystery, occasions, paper, pastime, report, soup, teachers, traits, unitlook, wish, zhihu
from .config import ROOT, settings
from .persona.context import build_context
from .persona.engine import speak
from .persona.stages import AGE_MODE_NAME, AGE_MODES, STAGE_HEIGHT, STAGE_NAME, STAGES


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init()
    auth.init()
    mail.init()
    street.init()
    kin.init()
    lesson.init()
    expedition.init()
    memory.init()
    cave.init()
    fogsea.init()
    language.init()
    fishing.init()
    soup.init()
    teachers.init()
    library.init()
    handout.init()
    kbook.init()
    userkeys.init()
    quota.init()
    care.init()
    focus.init()
    askbox.init()
    guides.init()
    ledger.init()
    paper.init()
    museum.init()
    court.init()
    occasions.init()
    memes.init()
    traits.init()
    report.init()
    mystery.init()
    diary.init()
    growth.init()
    nightdiary.init()
    import os as _os
    # 这台只是旧链接的转发 / 备用站（MOVED_TO）：不跑"替用户看知乎"的后台活，不然白花和正式站共用的知乎每日额度
    task = None if _os.environ.get("MOVED_TO", "").strip() else asyncio.create_task(_cloud_loop())
    # 线上沙箱闲置会休眠：每 4 分钟从外面绕一圈敲自己的公开地址（经过网关才算有人访问），不靠哪台电脑一直开着
    ping = _os.environ.get("KEEPALIVE_URL", "").strip()
    alive = asyncio.create_task(_keepalive(ping)) if ping and task else None
    yield
    for t in (task, alive):
        if t:
            t.cancel()


async def _keepalive(url: str):
    import httpx

    await asyncio.sleep(60)
    while True:
        try:
            async with httpx.AsyncClient(timeout=20) as c:
                await c.get(url)
        except Exception as e:  # noqa: BLE001
            print("[keepalive]", type(e).__name__, str(e)[:100])
        await asyncio.sleep(240)


async def _cloud_loop():
    """服务器后台：每 20 分钟替登录过的人同步知乎（人不在，信也照样寄到）；每小时备份一次数据库"""
    await asyncio.sleep(30)
    n = 0
    while True:
        try:
            sent = await account.sync_all()
            if sent:
                print(f"[cloud] 同步完，寄出 {sent} 封信")
        except Exception as e:  # noqa: BLE001
            print("[cloud] 同步出错", type(e).__name__, str(e)[:160])
        if n % 3 == 0:
            try:
                print("[cloud] 备份", await asyncio.to_thread(backup.run))
            except Exception as e:  # noqa: BLE001
                print("[cloud] 备份出错", type(e).__name__, str(e)[:160])
        n += 1
        await asyncio.sleep(account.CLOUD_EVERY)


app = FastAPI(title="看山不会说话", lifespan=lifespan)


# ---------- 谁在看：每个人有自己的看山 ----------
# 前端一律请求 /api/kanshan/me/...，这里按 Cookie 换成这个人的看山 id；
# 演示看山（id=1，评委通道）谁都能看；别人的看山不让碰。
class _WhoMiddleware:
    def __init__(self, app_):
        self.app = app_

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "") if scope["type"] == "http" else ""
        if not path.startswith("/api/kanshan/"):
            return await self.app(scope, receive, send)
        parts = path.split("/")
        seg = parts[3] if len(parts) > 3 else ""
        sid = _cookie(scope, auth.COOKIE)
        sess = auth.lookup(sid)
        fresh: auth.Session | None = None
        if seg == "me":
            if not sess:
                sess = fresh = auth.new_guest()
            parts[3] = str(sess.kid)
            new_path = "/".join(parts)
            scope = dict(scope, path=new_path, raw_path=new_path.encode())
        elif seg.isdigit() and int(seg) != auth.DEMO_KID and (not sess or sess.kid != int(seg)):
            return await JSONResponse({"detail": "这不是你的看山"}, status_code=403)(scope, receive, send)
        # 这个人在设置里填了自己的 key：这次请求（和它派生的后台活）用他的
        keys_tok = userkeys.CURRENT.set(userkeys.get(sess.user_id) if sess else None)
        # 用服务器的模型 / 知乎时扣他今天的免费额度；带通行码的不限
        cur = {"who": sess.user_id if sess else "anon", "pass": quota.pass_ok(_cookie(scope, quota.PASS_COOKIE)),
               "judge": seg.isdigit() and int(seg) == auth.DEMO_KID}  # 评委那只看山：额度单独一池
        q_tok = quota.CURRENT.set(cur)
        try:
            return await self._go(scope, receive, send, fresh, cur)
        finally:
            userkeys.CURRENT.reset(keys_tok)
            quota.CURRENT.reset(q_tok)

    async def _go(self, scope, receive, send, fresh, cur):
        cookie = _set_cookie_header(auth.COOKIE, fresh.sid or "", _https(scope)) if fresh else ""

        async def send_(msg):
            if msg["type"] == "http.response.start":
                extra = [(b"set-cookie", cookie.encode())] if cookie else []
                if cur.get("tired"):  # 这次请求碰到今天的免费额度用完了：前端提示去设置里填自己的钥匙
                    extra.append((b"x-ks-tired", cur["tired"].encode()))
                if extra:
                    msg = dict(msg, headers=list(msg.get("headers", [])) + extra)
            await send(msg)

        return await self.app(scope, receive, send_)


def _cookie(scope, name: str) -> str | None:
    for k, v in scope.get("headers", []):
        if k == b"cookie":
            for part in v.decode("latin-1").split(";"):
                kk, _, vv = part.strip().partition("=")
                if kk == name:
                    return vv
    return None


def _https(scope) -> bool:
    if scope.get("scheme") == "https":
        return True
    for k, v in scope.get("headers", []):
        if k == b"x-forwarded-proto" and v.decode("latin-1").split(",")[0].strip() == "https":
            return True
    return False


def _set_cookie_header(name: str, value: str, secure: bool, max_age: int | None = None) -> str:
    age = auth.SESSION_DAYS * 86400 if max_age is None else max_age
    return f"{name}={value}; Path=/; Max-Age={age}; HttpOnly; SameSite=Lax" + ("; Secure" if secure else "")


app.add_middleware(_WhoMiddleware)


# 文本类（页面、JS、CSS、接口 JSON）用 gzip 传：大陆走海外线路时首屏少一大半流量。
# 图片 / 音乐 / 视频本来就压过，不再压（视频还要支持拖进度条的 Range 请求）
from starlette.middleware.gzip import GZipMiddleware as _GZip  # noqa: E402


class _TextGZip:
    _EXT = (".js", ".css", ".html", ".json", ".svg", ".txt", ".map")

    def __init__(self, app_):
        self.app = app_
        self.gz = _GZip(app_, minimum_size=1024, compresslevel=6)

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            path = scope.get("path", "")
            last = path.rsplit("/", 1)[-1]
            if path.startswith("/api/") or path.endswith(self._EXT) or "." not in last:
                return await self.gz(scope, receive, send)
        return await self.app(scope, receive, send)


app.add_middleware(_TextGZip)


# 通行码（12-06）：链接带 ?pass=<PASS_CODE> 打开一次，记进 Cookie，这个浏览器以后用服务器的模型 / 知乎不限量（评委、现场演示）
class _PassMiddleware:
    def __init__(self, app_):
        self.app = app_

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or b"pass=" not in scope.get("query_string", b""):
            return await self.app(scope, receive, send)
        from urllib.parse import parse_qs

        v = (parse_qs(scope["query_string"].decode("latin-1")).get("pass") or [""])[0]
        if not quota.pass_ok(v):
            return await self.app(scope, receive, send)
        cookie = _set_cookie_header(quota.PASS_COOKIE, v, _https(scope), max_age=90 * 86400)

        async def send_(msg):
            if msg["type"] == "http.response.start":
                msg = dict(msg, headers=list(msg.get("headers", [])) + [(b"set-cookie", cookie.encode())])
            await send(msg)

        return await self.app(scope, receive, send_)


app.add_middleware(_PassMiddleware)


# 搬家了（12-06）：环境变量 MOVED_TO=<新站入口，可带 ?sharecode=…> 时，这台服务器把所有访问原样转到新站
# （路径和查询串都保留，再并上新站要的 sharecode）。旧链接已经发在知乎文章 / 想法里，从旧链接来的人也落到同一个库，
# 知乎登录的回调也只登记了新站——不转的话手机上从旧链接登录会报 invalid redirect。/api/health 留着给看护脚本看。
class _MovedMiddleware:
    """旧链接转到正式站。正式站连不上（连续两次健康检查失败）时不转，就地用这台的库接住——这台的库是看护脚本每小时从线上拉回来的最新备份，
    所以评委从备用链接进来照样能玩（知乎登录除外：回调登记的是正式站）。正式站好了自动接着转。"""

    def __init__(self, app_):
        self.app = app_
        import os
        from urllib.parse import parse_qsl, urlsplit

        to = os.environ.get("MOVED_TO", "").strip()
        u = urlsplit(to)
        self.base = f"{u.scheme}://{u.netloc}" if to else ""
        self.extra = parse_qsl(u.query)
        self.up = True
        self.fails = 0
        self.checked = 0.0

    async def _alive(self) -> bool:
        import time

        import httpx

        if time.time() - self.checked < (30 if self.fails == 0 else 5):  # 一出问题就 5 秒复查一次
            return self.up
        self.checked = time.time()
        from urllib.parse import urlencode

        try:
            async with httpx.AsyncClient(timeout=5) as c:
                r = await c.get(f"{self.base}/api/health?{urlencode(self.extra)}")
            ok = r.status_code == 200
        except Exception:  # noqa: BLE001
            ok = False
        self.fails = 0 if ok else self.fails + 1
        self.up = ok or self.fails < 2
        return self.up

    async def __call__(self, scope, receive, send):
        if not self.base or scope["type"] != "http" or scope.get("path") == "/api/health":
            return await self.app(scope, receive, send)
        if not await self._alive():
            return await self.app(scope, receive, send)
        from urllib.parse import parse_qsl, urlencode

        q = parse_qsl(scope.get("query_string", b"").decode("latin-1"), keep_blank_values=True)
        have = {k for k, _ in q}
        q += [(k, v) for k, v in self.extra if k not in have]
        url = self.base + scope.get("path", "/") + ("?" + urlencode(q) if q else "")
        return await RedirectResponse(url, status_code=307 if scope.get("method") not in ("GET", "HEAD") else 302)(scope, receive, send)


app.add_middleware(_MovedMiddleware)


def _session(request: Request) -> auth.Session | None:
    return auth.lookup(request.cookies.get(auth.COOKIE))


def _base(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip()
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}"


def _redirect_uri(request: Request) -> str:
    # 登记在赛事页面的那个地址，一字不差；没配（本地假登录）就用当前站点
    return settings.zhihu_oauth_redirect or (_base(request) + "/api/auth/zhihu/callback")


def _safe_next(n: str | None) -> str:
    n = (n or "/").strip()
    if not n.startswith("/") or n.startswith("//") or "\\" in n:
        return "/"
    return n[:400]


def _with_flag(path: str, flag: str) -> str:
    from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
    u = urlsplit(path)
    q = [(k, v) for k, v in parse_qsl(u.query, keep_blank_values=True) if k != "login"] + [("login", flag)]
    return urlunsplit(("", "", u.path or "/", urlencode(q), u.fragment))


@app.get("/api/auth/me")
def auth_me(request: Request):
    """前端第一件事：拿到"我是谁"（没有就发一个新会话 + 一只新的看山）"""
    sess = _session(request)
    body = auth.public_me(sess) if sess else None
    if body:
        return body
    sess = auth.new_guest()
    resp = JSONResponse(auth.public_me(sess))
    resp.set_cookie(auth.COOKIE, sess.sid or "", **auth.cookie_kw(_https(request.scope)))
    return resp


@app.get("/api/auth/zhihu/login")
def auth_login(request: Request, next: str = "/"):
    back = _safe_next(next)
    if not auth.login_ready():
        return RedirectResponse(_with_flag(back, "off"), status_code=302)
    nonce = auth.new_nonce(back)
    resp = RedirectResponse(auth.authorize_url(_redirect_uri(request), nonce), status_code=302)
    resp.set_cookie(auth.NONCE_COOKIE, nonce, httponly=True, samesite="lax", secure=_https(request.scope), max_age=auth.NONCE_TTL, path="/")
    return resp


@app.get("/api/auth/zhihu/mock-authorize")
def auth_mock_authorize(redirect_uri: str):
    """本地假登录：当作你在知乎点了"同意"。只有 ZHIHU_OAUTH_MOCK=1 时存在"""
    if not auth.mock():
        raise HTTPException(404)
    import secrets as _s
    sep = "&" if "?" in redirect_uri else "?"
    return RedirectResponse(f"{redirect_uri}{sep}authorization_code=mock-{_s.token_hex(6)}", status_code=302)


# 同一个授权码的回调可能来两次（知乎授权页跳两次，浏览器丢掉前一个响应）：
# 第一个请求已经绑好账号、清掉旧会话，第二个再走一遍只会"没登上"，人就变成一只新看山。
# 所以按授权码记住结果，重复来的拿同一个会话。
# 重复来的必须带着同一个 nonce Cookie（同一个浏览器），授权码漏了别人也拿不到这个会话。
_callbacks: dict[str, tuple[asyncio.Future, str | None]] = {}


async def _finish_login(request: Request, code: str | None, back: str | None) -> tuple[str, str, str | None]:
    """→ (回哪, 标记, 新会话号)"""
    if back is None:  # 不是从这个浏览器发起的登录（或者过了半小时）
        return "/", "fail", None
    if not code:  # 在知乎那边点了取消
        return back, "cancel", None
    try:
        token, exp = await auth.exchange(code, _redirect_uri(request))
        user = await auth.fetch_user(token)
    except Exception as e:  # noqa: BLE001 — 什么原因都回到原页面，说没登上
        print("[auth] 知乎登录失败：", type(e).__name__, str(e)[:200])
        return back, "fail", None
    old = request.cookies.get(auth.COOKIE)
    sess = auth.bind(auth.lookup(old), user, token, exp)
    auth.drop(old)
    # 同步要连着调几次知乎接口（几秒），放到后台：先把人送回去，不然授权完要对着白屏干等
    account.sync_later(sess.user_id, sess.kid)
    return back, "ok", sess.sid


@app.get("/api/auth/zhihu/callback")
async def auth_callback(request: Request):
    qp = request.query_params
    code = qp.get("authorization_code") or qp.get("code")
    nonce = request.cookies.get(auth.NONCE_COOKIE)
    seen = _callbacks.get(code) if code else None
    if seen is not None and nonce and seen[1] == nonce:
        fut = seen[0]
    elif seen is not None:
        fut = asyncio.get_running_loop().create_future()
        fut.set_result(("/", "fail", None))
    else:
        state = qp.get("state")
        back = auth.take_nonce(nonce) if (not state or state == nonce) else None
        fut = asyncio.ensure_future(_finish_login(request, code, back))
        if code:
            _callbacks[code] = (fut, nonce)
            asyncio.get_running_loop().call_later(300, _callbacks.pop, code, None)
    try:
        back, flag, sid = await asyncio.shield(fut)
    except Exception as e:  # noqa: BLE001
        print("[auth] 登录回调出错：", type(e).__name__, str(e)[:200])
        back, flag, sid = "/", "fail", None
    resp = RedirectResponse(_with_flag(back, flag), status_code=302)
    if sid:
        # 成功时只发这一个 Cookie（nonce 在库里已经作废，半小时后自己过期）
        resp.set_cookie(auth.COOKIE, sid, **auth.cookie_kw(_https(request.scope)))
    else:
        resp.delete_cookie(auth.NONCE_COOKIE, path="/")
    return resp


@app.post("/api/auth/logout")
def auth_logout(request: Request):
    auth.drop(request.cookies.get(auth.COOKIE))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(auth.COOKIE, path="/")
    return resp


@app.post("/api/kanshan/{kid}/zhihu/sync")
async def zhihu_sync(kid: int):
    """手动刷新一下知乎账号里的东西（token 还活着才有用）"""
    _state_or_404(kid)
    uid = auth.user_of_kid(kid)
    r = await account.sync(uid, kid, force=True) if uid else {"ok": False}
    return r


async def _touch_account(kid: int) -> None:
    """登录了、token 还活着：顺手同步（20 分钟最多一次）"""
    uid = auth.user_of_kid(kid)
    if uid and auth.live_token(uid):
        try:
            await account.sync(uid, kid)
        except Exception:  # noqa: BLE001
            pass


def _state_or_404(kid: int) -> tuple[dict, dict]:
    st = db.get_state(kid)
    if not st:
        raise HTTPException(404, "没有这只看山")
    return st


def _public_state(k: dict, u: dict) -> dict:
    ctx = build_context(k, u)
    return {
        "id": k["id"],
        "life_stage": k["life_stage"],
        "life_stage_name": STAGE_NAME[k["life_stage"]],
        "height_cm": STAGE_HEIGHT[k["life_stage"]],
        "age_mode": u["age_mode"],
        "age_mode_name": AGE_MODE_NAME[u["age_mode"]],
        "user_name": u["name"],
        "max_chars": ctx["max_chars"],
        "arctic_season": ctx["arctic_season"],
        "stages": [{"key": s, "name": STAGE_NAME[s]} for s in STAGES],
        "age_modes": [{"key": m, "name": AGE_MODE_NAME[m]} for m in AGE_MODES],
        # 离开了多久（秒）：主界面"回来的那一刻"按它分档。第一次来是 None
        "away_s": _away_seconds(k.get("last_seen_at")),
    }


def _away_seconds(last: str | None) -> int | None:
    if not last:
        return None
    try:
        t = dt.datetime.fromisoformat(last)
    except ValueError:
        return None
    if t.tzinfo is None:
        t = t.replace(tzinfo=dt.timezone.utc)
    return max(0, int((dt.datetime.now(dt.timezone.utc) - t).total_seconds()))


@app.get("/api/health")
def health():
    # 只报厂商和模型名，不带 key
    return {
        "ok": True,
        "mock": settings.use_mock,
        "model": None if settings.use_mock else settings.providers[0].label,
        "providers": [p.label for p in settings.providers],
        "config_errors": settings.config_errors,
        "zhihu": zhihu.status(),
    }


@app.get("/api/zhihu/status")
def zhihu_status():
    """知乎接没接上。不联网，前端和 ?dev=1 都用它；没配密钥时 enabled=false，界面如实说。"""
    return zhihu.status()


@app.get("/api/zhihu/probe")
async def zhihu_probe():
    """挨个打一遍知乎接口。只在 ?dev=1 / 诊断时用，会消耗少量额度。"""
    return await zhihu.probe()


@app.get("/api/evidence")
def get_evidence():
    """证据页（?evidence=1）的数据：回归报告 + 一年记忆曲线（模拟）+ 内容规模，全部现算。"""
    return evidence.build()


@app.get("/api/kanshan/{kid}")
def get_kanshan(kid: int):
    return _public_state(*_state_or_404(kid))


class Patch(BaseModel):
    life_stage: str | None = None
    age_mode: str | None = None
    user_name: str | None = Field(default=None, max_length=12)


@app.post("/api/kanshan/{kid}/visit")
async def visit(kid: int):
    """打开 App 时调一次：记下"这次来了"，下次打开时 away_s 从这里算"""
    k, u = _state_or_404(kid)
    # 海龟汤一碗要熬几十秒、推理一桩要写二十来秒：一进门就在后台先备上一份，点进去不用干等（已经备好的不会重做）
    soup.brew_later(kid, "science")
    mystery.write_later(kid, "science")
    # 隔了两天以上才来：看山在信箱里留了一封（先算离开多久，再记"这次来了"）
    left_letter = mail.away_letter(kid, _away_seconds(k.get("last_seen_at")), u["name"], u["age_mode"])
    db.touch(kid)
    v = diary.visit(kid)  # 冰屋日历上今天画一片雪花
    report.snapshot(kid)  # 成长报告用：今天开始时他是什么样（结算前记）
    grew = traits.settle(kid)  # 每天第一次来：性格结算（变化慢，跨格写一句日记）
    # 睡一觉长大（5.2）：只在今天第一次来时结算，开场"第 N 天"动画里长高
    up = growth.check(kid) if v.get("first_today") else None
    return {"ok": True, **v, "grew": [g["line"] for g in grew], "letter": left_letter, "night": nightdiary.unread(kid), "night_tonight": nightdiary.unread(kid) == diary._now(kid).date().isoformat(),
            "day": growth.today(kid, up) if v.get("first_today") else None}


@app.get("/api/kanshan/{kid}/pastime")
def get_pastime(kid: int):
    """你进冰屋那一下，他在忙什么（只用学会的课 / 教过的词 / 说过的句子；什么都没学就是 null）"""
    _state_or_404(kid)
    return {"pastime": pastime.now(kid)}


@app.get("/api/kanshan/{kid}/thoughts")
def get_thoughts(kid: int):
    """点他一下：你刚才在想什么（一次说一件）"""
    _state_or_404(kid)
    return {"thoughts": pastime.thoughts(kid)}


@app.get("/api/kanshan/{kid}/brain")
def get_brain(kid: int):
    """看山的大脑：他记得的东西连成的网（每个点带哪天记住的）"""
    _state_or_404(kid)
    return brain.build(kid)


@app.delete("/api/kanshan/{kid}/brain/{nid:path}")
def forget_brain(kid: int, nid: str):
    """让他忘掉一个点（课、词、关于你的事），底层记忆一起删"""
    _state_or_404(kid)
    try:
        return brain.forget(kid, nid)
    except KeyError:
        raise HTTPException(404, "他本来就不记得这个")


class KinNote(BaseModel):
    text: str = Field(min_length=1, max_length=60)


class KinPref(BaseModel):
    share: bool


@app.get("/api/kanshan/{kid}/kin/pref")
def kin_pref(kid: int):
    _state_or_404(kid)
    return {"share": kin.shares(kid)}


@app.post("/api/kanshan/{kid}/kin/pref")
def kin_set_pref(kid: int, body: KinPref):
    _state_or_404(kid)
    return {"share": kin.set_share(kid, body.share)}


@app.post("/api/kanshan/{kid}/kin/{host}/chat")
async def kin_chat(kid: int, host: int):
    _state_or_404(kid)
    try:
        return await kin.chat(kid, host)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None


@app.post("/api/kanshan/{kid}/kin/{host}/note")
def kin_note(kid: int, host: int, body: KinNote):
    _state_or_404(kid)
    try:
        return kin.note(kid, host, body.text)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None


@app.post("/api/kanshan/{kid}/kin/learn/{lid}")
def kin_learn(kid: int, lid: str):
    _state_or_404(kid)
    try:
        return kin.learn(kid, lid)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None


@app.get("/api/kanshan/{kid}/street")
async def get_street(kid: int, n: int = 5):
    """知乎问题街：往前走一段，碰到的小动物和它们举着的帖子（随机）"""
    _state_or_404(kid)
    r = await street.walk(kid, n)
    r["pocket"] = street.pocket(kid)
    return r


@app.post("/api/kanshan/{kid}/street/{post_id:path}/keep")
def keep_street(kid: int, post_id: str, on: bool = True):
    """放进口袋 / 拿出来"""
    _state_or_404(kid)
    try:
        return {"pocket": street.keep(kid, post_id, on)}
    except KeyError:
        raise HTTPException(404, "这条找不到了")


@app.post("/api/kanshan/{kid}/street/{post_id:path}/open")
def open_street(kid: int, post_id: str):
    _state_or_404(kid)
    street.touch(kid, post_id)
    return {"ok": True}


@app.get("/api/kanshan/{kid}/growth")
def get_growth(kid: int):
    """他每次长大是哪天（冰墙上的刻痕）"""
    _state_or_404(kid)
    return {"history": growth.history(kid)}


@app.get("/api/kanshan/{kid}/wish")
def get_wish(kid: int):
    """他自己想学的（钉在墙上地图边的纸条）"""
    _state_or_404(kid)
    return {"wish": wish.now(kid)}


@app.get("/api/kanshan/{kid}/day")
def day_preview(kid: int, grow: bool = False):
    """开场动画预览（?dev=1&day=1 / 评委导览用）：不结算、不记；grow=1 假装今天长了一格"""
    _state_or_404(kid)
    d = growth.today(kid, None)
    if grow:
        from .persona.stages import STAGE_HEIGHT, STAGE_NAME, STAGES
        i = max(1, STAGES.index(d["stage"]))
        a, b = STAGES[i - 1], STAGES[i]
        d["grew"] = {"from": a, "from_name": STAGE_NAME[a], "from_cm": STAGE_HEIGHT[a], "to": b, "to_name": STAGE_NAME[b], "to_cm": STAGE_HEIGHT[b]}
    d["preview"] = True
    return d


@app.patch("/api/kanshan/{kid}")
def patch_kanshan(kid: int, p: Patch):
    _state_or_404(kid)
    if p.life_stage and p.life_stage not in STAGES:
        raise HTTPException(400, "没有这个生命阶段")
    if p.age_mode and p.age_mode not in AGE_MODES:
        raise HTTPException(400, "没有这个年龄模式")
    db.update_state(kid, life_stage=p.life_stage, age_mode=p.age_mode, user_name=p.user_name)
    return _public_state(*_state_or_404(kid))


@app.get("/api/kanshan/{kid}/messages")
def messages(kid: int, limit: int = 30):
    _state_or_404(kid)
    return db.recent_messages(kid, min(limit, 100))


@app.delete("/api/kanshan/{kid}/messages")
def clear(kid: int):
    _state_or_404(kid)
    db.clear_messages(kid)
    return {"ok": True}


class ChatIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    scene: dict | None = None


# ---------- 照顾他：摸摸头 / 喂鱼 / 陪他玩（不调模型，攒亲密度） ----------
@app.get("/api/kanshan/{kid}/care")
def care_view(kid: int):
    _state_or_404(kid)
    return care.view(kid)


@app.post("/api/kanshan/{kid}/care")
def care_do(kid: int, body: dict):
    try:
        k, u = _state_or_404(kid)
        return care.do(kid, str(body.get("act") or ""), (u.get("name") or u.get("user_name") or "你"))
    except ValueError as e:
        raise HTTPException(400, str(e)) from None


@app.post("/api/kanshan/{kid}/chat")
async def chat(kid: int, body: ChatIn):
    k, u = _state_or_404(kid)
    ctx = build_context(k, u, body.scene)
    history = db.recent_messages(kid, 20)
    reply, meta = await speak(ctx, body.text.strip(), history)
    db.add_message(kid, "user", body.text.strip())
    interest.signal_text(kid, body.text)  # 聊到的东西，进兴趣画像（冰钓按它挑）
    db.add_message(kid, "kanshan", reply, meta)
    return {"reply": reply, "meta": meta, "ai_generated": True}


# ---------- 信箱 ----------
async def _mailbox(kid: int, name: str) -> dict:
    m = await mail.mailbox(kid, name)
    m["asks"] = askbox.pending(kid)  # 沙漏边上记下、还没拿去问的问题
    m["zhihu"]["account"] = account.logged_in(kid)  # 登录了：问题、想法自己寄过来，不用贴链接
    return m


@app.get("/api/kanshan/{kid}/mail")
async def get_mail(kid: int):
    k, u = _state_or_404(kid)
    await _touch_account(kid)
    return await _mailbox(kid, u["name"])


@app.post("/api/kanshan/{kid}/mail/{lid}/read")
def read_letter(kid: int, lid: int):
    _state_or_404(kid)
    mail.mark_read(kid, lid)
    return {"ok": True}


class QuestionIn(BaseModel):
    url: str = Field(min_length=10, max_length=300)
    title: str | None = Field(default=None, max_length=60)


@app.post("/api/kanshan/{kid}/zhihu/questions")
async def send_question(kid: int, body: QuestionIn):
    k, u = _state_or_404(kid)
    url = body.url.strip().split("?")[0].split("#")[0].rstrip("/")
    kind = zhihu.post_kind(url)  # 先认回答（/question/1/answer/2 也以问题链接开头）
    if kind:
        # 你自己发的回答 / 文章 / 想法：评论寄回来。只读得到这个知乎账号自己发的（creator 接口的规矩）
        if not mail.zhihu_enabled():
            raise HTTPException(400, "知乎还没接上，评论寄不过来。")
        try:
            await zhihu.content_comments(url, limit=1)
            title = body.title or await zhihu.content_title(url)
        except zhihu.ZhihuError as e:
            if e.code == 10001:
                raise HTTPException(400, f"这{'篇' if kind == '文章' else '个' if kind == '视频' else '条'}{kind}读不到评论。只有用接上知乎的那个账号发的才行。") from None
            raise HTTPException(503, "知乎那边暂时没回应，过一会儿再投。") from None
        mail.add_post(kid, url, kind, title)
        await mail.check_comments(kid, force=True)
        return await _mailbox(kid, u["name"])
    if not re.match(r"^https://www\.zhihu\.com/question/\d+$", url):
        raise HTTPException(400, "投问题、回答、文章或想法的链接都行，这个认不出来。")
    mail.add_question(kid, url, body.title)
    await mail.check_zhihu(kid, force=True)
    return await _mailbox(kid, u["name"])


# ---------- 新手引导：每个板块第一次打开时讲一遍，看过就不再出 ----------
@app.get("/api/kanshan/{kid}/guides")
def guides_seen(kid: int):
    _state_or_404(kid)
    return {"seen": guides.seen(kid)}


@app.post("/api/kanshan/{kid}/guides/{gid}")
def guides_mark(kid: int, gid: str):
    _state_or_404(kid)
    try:
        return {"seen": guides.mark(kid, gid)}
    except ValueError:
        raise HTTPException(400, "没有这段引导")


@app.delete("/api/kanshan/{kid}/guides")
def guides_reset(kid: int):
    _state_or_404(kid)
    return {"seen": guides.reset(kid)}


# ---------- 问题箱：沙漏边上记下的问题 → 先在知乎找找 → 寄进信箱 ----------
@app.get("/api/kanshan/{kid}/askbox/{nid}/similar")
async def askbox_similar(kid: int, nid: int):
    _state_or_404(kid)
    try:
        return await askbox.similar(kid, nid)
    except KeyError:
        raise HTTPException(404, "这条问题找不到了")


@app.post("/api/kanshan/{kid}/askbox/{nid}/draft")
async def askbox_draft(kid: int, nid: int):
    _state_or_404(kid)
    try:
        return await askbox.draft(kid, nid)
    except KeyError:
        raise HTTPException(404, "这条问题找不到了")


class AskSendIn(BaseModel):
    url: str = Field(min_length=10, max_length=300)
    title: str | None = Field(default=None, max_length=60)


@app.post("/api/kanshan/{kid}/askbox/{nid}/send")
async def askbox_send(kid: int, nid: int, body: AskSendIn):
    k, u = _state_or_404(kid)
    url = body.url.strip().split("?")[0]
    if not mail.QUESTION_URL.match(url):
        raise HTTPException(400, "这不是知乎问题的链接（应该像 https://www.zhihu.com/question/123）")
    try:
        askbox.send(kid, nid, url, body.title)
    except KeyError:
        raise HTTPException(404, "这条问题找不到了")
    await mail.check_zhihu(kid, force=True)
    return await _mailbox(kid, u["name"])


class AskWaitIn(BaseModel):
    title: str = Field(min_length=2, max_length=60)


@app.post("/api/kanshan/{kid}/askbox/{nid}/wait")
async def askbox_wait(kid: int, nid: int, body: AskWaitIn):
    """登录了知乎：拿去问以后不用贴链接，下次同步按题目认出来"""
    k, u = _state_or_404(kid)
    try:
        askbox.wait(kid, nid, body.title)
    except KeyError:
        raise HTTPException(404, "这条问题找不到了")
    return await _mailbox(kid, u["name"])


@app.post("/api/kanshan/{kid}/askbox/{nid}/drop")
async def askbox_drop(kid: int, nid: int):
    k, u = _state_or_404(kid)
    askbox.drop(kid, nid)
    return await _mailbox(kid, u["name"])


# ---------- 教学主线（实验角） ----------
def _lesson_or_404(lid: str) -> dict:
    if lid not in lesson.LESSONS:
        raise HTTPException(404, "没有这节课")
    return lesson.LESSONS[lid]


@app.get("/api/kanshan/{kid}/lessons")
def lessons(kid: int):
    _state_or_404(kid)
    return lesson.list_lessons(kid)


@app.post("/api/kanshan/{kid}/lessons/{lid}/start")
def lesson_start(kid: int, lid: str):
    _state_or_404(kid)
    _lesson_or_404(lid)
    return lesson.start(kid, lid)


class ExplainIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


@app.post("/api/kanshan/{kid}/lessons/{lid}/explain")
async def lesson_explain(kid: int, lid: str, body: ExplainIn):
    _state_or_404(kid)
    _lesson_or_404(lid)
    try:
        return await lesson.explain(kid, lid, body.text.strip())
    except ValueError as e:
        raise HTTPException(409, str(e))


class ChooseIn(BaseModel):
    card: str = Field(min_length=1, max_length=4)


@app.post("/api/kanshan/{kid}/lessons/{lid}/choose")
async def lesson_choose(kid: int, lid: str, body: ChooseIn):
    """点一张说法卡讲给他听"""
    _state_or_404(kid)
    _lesson_or_404(lid)
    try:
        return await lesson.choose(kid, lid, body.card)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/kanshan/{kid}/lessons/{lid}/hint")
def lesson_hint(kid: int, lid: str):
    _state_or_404(kid)
    _lesson_or_404(lid)
    try:
        return lesson.hint(kid, lid)
    except ValueError as e:
        raise HTTPException(409, str(e))


class LedgerIn(BaseModel):
    item: str
    amount: float
    kind: str = "out"


class LedgerCheckIn(BaseModel):
    claim: int
    ok: bool


@app.get("/api/kanshan/{kid}/ledger")
def ledger_view(kid: int):
    """账本：这个月的每一笔、合计、按类百分比、看山的小结"""
    _state_or_404(kid)
    return ledger.view(kid)


@app.post("/api/kanshan/{kid}/ledger")
def ledger_add(kid: int, body: LedgerIn):
    """记一笔：看山来算今天一共花了多少（可能算错）"""
    _state_or_404(kid)
    try:
        return ledger.add(kid, body.item, body.amount, body.kind)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.post("/api/kanshan/{kid}/ledger/check")
def ledger_check(kid: int, body: LedgerCheckIn):
    """你说他算得对不对"""
    _state_or_404(kid)
    try:
        return ledger.check(kid, body.claim, body.ok)
    except ValueError as e:
        raise HTTPException(404, str(e))


class FocusIn(BaseModel):
    minutes: int
    note: str = ""


@app.get("/api/kanshan/{kid}/focus")
def focus_summary(kid: int):
    """冰沙漏：今天专注了多少、记下的问题"""
    _state_or_404(kid)
    return focus.summary(kid)


@app.post("/api/kanshan/{kid}/focus/done")
def focus_done(kid: int, body: FocusIn):
    """沙漏漏完了：记一段，和你这段时间想到的问题"""
    _state_or_404(kid)
    try:
        return focus.done(kid, body.minutes, body.note)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/api/kanshan/{kid}/library")
def library_status(kid: int):
    """图书馆开不开（大人 / 长辈 + 接了知乎），今天还能借几次"""
    _state_or_404(kid)
    return {"open": library.is_open(kid), "left": max(0, library.DAILY - library._used(kid))}


@app.post("/api/kanshan/{kid}/lessons/{lid}/library")
async def lesson_library(kid: int, lid: str):
    """讲课卡住：看山去图书馆借一张现在这一点的借书条（知乎直答 + @答主）"""
    _state_or_404(kid)
    les = _lesson_or_404(lid)
    prog = lesson._progress(kid, lid)
    point = lesson._target(les, prog["covered"]) if prog and prog["status"] == "active" else None
    if not point:
        raise HTTPException(409, "这节课现在不用借书。")
    try:
        return await library.borrow(kid, lid, les, point)
    except ValueError as e:
        raise HTTPException(409, str(e))


class RecallIn(BaseModel):
    card: str


@app.post("/api/kanshan/{kid}/lessons/{lid}/recall")
async def lesson_recall(kid: int, lid: str, body: RecallIn):
    _state_or_404(kid)
    _lesson_or_404(lid)
    try:
        return lesson.recall(kid, lid, body.card)
    except ValueError as e:
        raise HTTPException(409, str(e))


class ConfirmIn(BaseModel):
    ok: bool
    point: str | None = None


@app.post("/api/kanshan/{kid}/lessons/{lid}/confirm")
async def lesson_confirm(kid: int, lid: str, body: ConfirmIn):
    _state_or_404(kid)
    _lesson_or_404(lid)
    try:
        return await lesson.confirm(kid, lid, body.ok, body.point)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/kanshan/{kid}/diary")
def get_diary(kid: int, month: str | None = None):
    """冰屋日历：这个月来过的日子、连续几天、这一周（给家长看）"""
    _state_or_404(kid)
    if month and not re.fullmatch(r"\d{4}-\d{1,2}", month):
        raise HTTPException(422, "月份不对")
    return {**diary.overview(kid, month), "traits": traits.profile(kid), "occasions": occasions.upcoming(kid), "user_bday": occasions.user_bday(kid), "reports": report.listing(kid), **_nights(kid, month)}


def _nights(kid: int, month: str | None) -> dict:
    if month:
        y, m = (int(x) for x in month.split("-"))
    else:
        t = diary._now(kid).date()
        y, m = t.year, t.month
    return {"nights": nightdiary.month_days(kid, y, m), "night_unread": nightdiary.unread(kid)}


@app.get("/api/kanshan/{kid}/night/{day}")
def get_night(kid: int, day: str):
    """夜间日记：那天他写的一篇（看过就记下）"""
    _state_or_404(kid)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
        raise HTTPException(422, "日子不对")
    e = nightdiary.get(kid, day)
    if not e:
        raise HTTPException(404, "那天没有日记")
    return e


@app.post("/api/kanshan/{kid}/lessons/{lid}/zhihu-draft")
async def lesson_zhihu_draft(kid: int, lid: str):
    """讲给看山，也讲给知乎：把你自己的话整理成回答草稿（不发布，没有发布接口；你复制后去知乎发）"""
    _state_or_404(kid)
    _lesson_or_404(lid)
    try:
        return await lesson.zhihu_draft(kid, lid)
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/kanshan/{kid}/notebook")
async def get_notebook(kid: int):
    _state_or_404(kid)
    entries = lesson.notebook(kid)
    mem = {m["id"]: m for m in memory.status(kid, entries)}
    out = []
    for e in entries:
        src = teachers.get(kid, e["id"])
        if src is None:  # 还没找过出处（以前学会的课）：后台去知乎找，下次打开本子就有了
            teachers.find_later(kid, e["id"], e["title"], e["points"])
        # 每一条带上"他现在记得多牢"（不给数字，只给三档）和知乎上的出处（@作者）
        out.append({**e, "memory": mem[e["id"]]["level"] if e["id"] in mem else "clear",
                    "memory_name": mem[e["id"]]["level_name"] if e["id"] in mem else "记得很牢", "source": src})
    return out


class PaperFixIn(BaseModel):
    i: int = Field(ge=0, le=5)


class MuseumSeenIn(BaseModel):
    ids: list[str]


@app.get("/api/kanshan/{kid}/museum")
def get_museum(kid: int):
    """误会博物馆：你纠正过的 + 朋友们捐的"""
    _state_or_404(kid)
    return museum.exhibits(kid)


@app.post("/api/kanshan/{kid}/museum/seen")
def museum_seen(kid: int, body: MuseumSeenIn):
    _state_or_404(kid)
    museum.seen(kid, body.ids)
    return {"ok": True}


@app.get("/api/kanshan/{kid}/paper")
async def get_paper(kid: int):
    """今天的《冰原日报》：知乎热榜 3 条（@答主）+ 看山读歪的一条；小朋友模式是朋友们的小报"""
    _state_or_404(kid)
    return await paper.today(kid)


@app.get("/api/kanshan/{kid}/paper/peek")
async def peek_paper(kid: int):
    _state_or_404(kid)
    r = paper.peek(kid)
    if r["status"] == "new":
        paper.warm(kid)
    return r


@app.post("/api/kanshan/{kid}/paper/more")
async def more_paper(kid: int):
    """再印一份：换一批"""
    _state_or_404(kid)
    try:
        return await paper.more(kid)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/kanshan/{kid}/paper/fix")
def fix_paper(kid: int, body: PaperFixIn):
    _state_or_404(kid)
    try:
        return paper.fix(kid, body.i)
    except ValueError as e:
        raise HTTPException(409, str(e))


class CourtJudgeIn(BaseModel):
    side: str = Field(max_length=12)
    reason: str = Field(max_length=200)


@app.get("/api/kanshan/{kid}/court")
async def get_court(kid: int):
    """冰湖法庭：这一周的案子（三方论据都带出处），判过了带判决和以前的案子"""
    _state_or_404(kid)
    return await court.current(kid)


@app.get("/api/kanshan/{kid}/court/peek")
async def peek_court(kid: int):
    _state_or_404(kid)
    court.warm(kid)
    fishing.warm(kid)  # 冰钓的热榜和高赞回答也顺手拉好
    return court.peek(kid)


@app.post("/api/kanshan/{kid}/court/judge")
def judge_court(kid: int, body: CourtJudgeIn):
    _state_or_404(kid)
    try:
        return court.judge(kid, body.side, body.reason)
    except ValueError as e:
        raise HTTPException(409, str(e))


class OccasionIn(BaseModel):
    choice: str = Field(max_length=40)
    text: str | None = Field(default=None, max_length=200)
    preview: bool = False


class BdayIn(BaseModel):
    mmdd: str | None = Field(default=None, max_length=5)


@app.get("/api/kanshan/{kid}/occasion")
def get_occasion(kid: int, preview: str | None = None):
    """今天是不是哪个日子（看山生日 / 燕鸥小姐来访 / 你的生日）；preview=kind 提前看看那天（不记、不寄信）"""
    _state_or_404(kid)
    return occasions.today(kid, preview)


@app.post("/api/kanshan/{kid}/occasion/{kind}")
def answer_occasion(kid: int, kind: str, body: OccasionIn):
    _state_or_404(kid)
    try:
        return occasions.answer(kid, kind, body.choice, body.text, body.preview)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/kanshan/{kid}/bday")
def set_bday(kid: int, body: BdayIn):
    """你告诉他你的生日（月-日），或者清掉"""
    _state_or_404(kid)
    try:
        return {"user_bday": occasions.set_user_bday(kid, body.mmdd), "occasions": occasions.upcoming(kid)}
    except ValueError as e:
        raise HTTPException(409, str(e))


class MemeExplainIn(BaseModel):
    text: str = Field(max_length=300)


class MemeFixIn(BaseModel):
    i: int = Field(ge=0, le=5)


@app.get("/api/kanshan/{kid}/meme")
async def get_meme(kid: int):
    """窗外有没有外国狐来问热梗"""
    _state_or_404(kid)
    return await memes.today(kid)


@app.post("/api/kanshan/{kid}/meme/{vid}/explain")
async def meme_explain(kid: int, vid: int, body: MemeExplainIn):
    _state_or_404(kid)
    try:
        return await memes.explain(kid, vid, body.text)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/kanshan/{kid}/meme/{vid}/fix")
def meme_fix(kid: int, vid: int, body: MemeFixIn):
    _state_or_404(kid)
    try:
        return memes.fix(kid, vid, body.i)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/kanshan/{kid}/meme/{vid}/skip")
def meme_skip(kid: int, vid: int):
    _state_or_404(kid)
    try:
        return memes.skip(kid, vid)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/kanshan/{kid}/teachers")
async def get_teachers(kid: int):
    """教过我的人：你 + 看山学会以后去知乎读的答主（@作者，按答主合并）"""
    _state_or_404(kid)
    out = teachers.teachers(kid, lesson.notebook(kid))
    # 书架：登录的人的公开收藏夹（官方 12-06 开的收藏夹接口）；小朋友模式不接知乎
    out["shelf"] = account.shelf(kid) if teachers.allowed(kid) else []
    # 看山们的图书馆（项目的知乎知识库）现在收了多少篇
    out["library"] = await kbook.count() if teachers.allowed(kid) else None
    return out


@app.get("/api/kanshan/{kid}/handout")
async def get_handout(kid: int, url: str):
    """讲义（知乎 PPT 生成）做到哪了：none / working / done(file) / failed"""
    _state_or_404(kid)
    return await handout.status(kid, url)


# ---------- 用自己的 key（设置 → 用自己的 key）----------

@app.get("/api/kanshan/{kid}/keys")
def get_keys(kid: int, request: Request):
    sess = _session(request)
    v = userkeys.view(sess.user_id if sess else None)
    # 今天服务器的免费额度还剩多少（有通行码的不限）
    v["today"] = None if quota.pass_ok(request.cookies.get(quota.PASS_COOKIE)) else quota.left(sess.user_id if sess else None, judge=kid == auth.DEMO_KID)
    return v


@app.put("/api/kanshan/{kid}/keys")
async def put_keys(kid: int, request: Request, body: dict):
    """保存（只改传了的字段；空字符串 = 删那一项）。保存前先测一下通不通，不通不存"""
    sess = _session(request)
    if not sess:
        raise HTTPException(401, "先打开一下主界面再来。")
    body = body or {}
    cur = userkeys.get(sess.user_id) or {}
    merged = {**cur, **{k: (str(v).strip() or None) for k, v in body.items()
                        if k in ("llm_provider", "llm_key", "llm_model", "llm_base", "zhihu_secret")}}
    checked: dict = {}
    try:
        if body.get("llm_key"):
            checked["llm"] = await userkeys.test_llm(merged)
        if body.get("zhihu_secret"):
            checked["zhihu"] = await userkeys.test_zhihu(merged["zhihu_secret"])
        userkeys.save(sess.user_id, body)
    except ValueError as e:
        raise HTTPException(409, str(e))
    return {**userkeys.view(sess.user_id), "checked": checked}


@app.post("/api/kanshan/{kid}/keys/models")
async def keys_models(kid: int, body: dict):
    """贴上 key 就拉这家能用的模型；key 只用这一次，不存"""
    try:
        return await userkeys.list_models(str(body.get("provider") or ""), str(body.get("key") or "").strip(),
                                          str(body.get("base") or "").strip())
    except ValueError as e:
        raise HTTPException(409, str(e)) from None


@app.delete("/api/kanshan/{kid}/keys")
def delete_keys(kid: int, request: Request, what: str = "all"):
    sess = _session(request)
    if sess:
        if what == "llm":
            userkeys.save(sess.user_id, {"llm_key": ""})
        elif what == "zhihu":
            userkeys.save(sess.user_id, {"zhihu_secret": ""})
        else:
            userkeys.clear(sess.user_id)
    return userkeys.view(sess.user_id if sess else None)


# ---------- 线上数据库备份（给这台电脑定时拉回来；口令在 runtime.env 的 ADMIN_TOKEN）----------

def _admin_ok(request: Request) -> None:
    import hmac
    import os

    tok = os.getenv("ADMIN_TOKEN", "")
    if not tok or not hmac.compare_digest(tok, request.headers.get("x-admin-token", "")):
        raise HTTPException(404)


@app.get("/api/admin/config")
def admin_config(request: Request):
    """线上可调的东西：额度数字、今天全站用了多少、给大众用的模型（key 只回末四位）"""
    _admin_ok(request)
    import json

    pub = json.loads(quota.cfg_get("public_llm") or "null")
    if pub:
        pub["key"] = userkeys._mask(pub.get("key"))
    return {"limits": {k: dict(zip(("person", "site"), quota.limit(k))) for k in quota.LIMITS},
            "today": quota.left(None), "today_judge": quota.left(None, judge=True), "public_llm": pub}


@app.put("/api/admin/config")
async def admin_config_put(request: Request, body: dict):
    """{"limits": {"llm": {"person": 60, "site": 330}}, "public_llm": {"provider": "glm", "key": "...", "model": "glm-4-flash"} | null}
    换大众模型前先真连一次，不通不存。"""
    _admin_ok(request)
    import json

    for kind, v in (body.get("limits") or {}).items():
        if kind in quota.LIMITS:
            for side in ("person", "site"):
                if side in v:
                    quota.cfg_set(f"limit.{kind}.{side}", None if v[side] is None else str(int(v[side])))
    if "public_llm" in body:
        d = body["public_llm"]
        if not d:
            quota.cfg_set("public_llm", None)
        else:
            row = {"llm_provider": d.get("provider"), "llm_key": d.get("key"), "llm_model": d.get("model"), "llm_base": d.get("base")}
            try:
                await userkeys.test_llm(row)
            except ValueError as e:
                raise HTTPException(409, str(e)) from None
            quota.cfg_set("public_llm", json.dumps({k: d.get(k) for k in ("provider", "key", "model", "base")}))
    return admin_config(request)


@app.get("/api/admin/backup")
async def admin_backup(request: Request):
    import hmac
    import os
    import tempfile

    tok = os.getenv("ADMIN_TOKEN", "")
    got = request.headers.get("x-admin-token", "")
    if not tok or not hmac.compare_digest(tok, got):
        raise HTTPException(404)
    import sqlite3

    fd, tmp = tempfile.mkstemp(suffix=".db")
    os.close(fd)

    def dump():
        src = sqlite3.connect(settings.db_path)
        dst = sqlite3.connect(tmp)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()

    await asyncio.to_thread(dump)
    from fastapi.responses import FileResponse
    from starlette.background import BackgroundTask

    return FileResponse(tmp, media_type="application/octet-stream", filename="live.db",
                        background=BackgroundTask(lambda: os.remove(tmp)))


@app.get("/api/handout/file")
async def handout_file(url: str):
    """下载讲义：跳到知乎现签的 PPTX 地址"""
    got = await handout.file_url(url)
    if not got:
        raise HTTPException(404, "这份讲义还没做好。")
    return RedirectResponse(got, status_code=302)


@app.post("/api/kanshan/{kid}/handout")
async def post_handout(kid: int, body: dict):
    """把一篇知乎回答 / 文章做成讲义 PPT"""
    _state_or_404(kid)
    try:
        return await handout.make(kid, str((body or {}).get("url") or ""))
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.delete("/api/kanshan/{kid}/notebook/{lid}")
def notebook_forget(kid: int, lid: str):
    _state_or_404(kid)
    _lesson_or_404(lid)
    lesson.forget(kid, lid)
    return {"ok": True}


# ---------- 闯关：北极远征路线 ----------
def _level_or_404(level_id: str) -> None:
    if not expedition.level_known(level_id):
        raise HTTPException(404, "没有这一关")


@app.get("/api/kanshan/{kid}/expedition")
def expedition_map(kid: int, track: str | None = None):
    """远征：按科目分线（track = phy / chem / bio / geo，不给就是上次在学的那条）"""
    _state_or_404(kid)
    return expedition.map_view(kid, track)


def _track_or_404(track: str) -> None:
    if track not in expedition.TRACK:
        raise HTTPException(404, "没有这条线")


@app.get("/api/kanshan/{kid}/placement/{track}")
def placement_get(kid: int, track: str):
    """分级小测：6 道题（小学 / 初中 / 高中各 2 道），选项打乱"""
    _state_or_404(kid)
    _track_or_404(track)
    return {"track": track, "questions": expedition.placement_questions(track), "now": expedition.placement(kid, track)}


class PlacementIn(BaseModel):
    answers: list[str] = Field(max_length=6)


@app.post("/api/kanshan/{kid}/placement/{track}")
def placement_post(kid: int, track: str, body: PlacementIn):
    _state_or_404(kid)
    _track_or_404(track)
    return expedition.placement_submit(kid, track, [a[:40] for a in body.answers])


@app.post("/api/kanshan/{kid}/levels/{level_id}/quiz")
def level_quiz(kid: int, level_id: str):
    _state_or_404(kid)
    _level_or_404(level_id)
    try:
        return expedition.quiz_start(kid, level_id)
    except ValueError as e:
        raise HTTPException(409, str(e))


class VerdictIn(BaseModel):
    verdict: bool


@app.post("/api/kanshan/{kid}/levels/{level_id}/quiz/{i}")
def level_quiz_answer(kid: int, level_id: str, i: int, body: VerdictIn):
    _state_or_404(kid)
    _level_or_404(level_id)
    try:
        return expedition.quiz_answer(kid, level_id, i, body.verdict)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/kanshan/{kid}/levels/{level_id}/finish")
def level_finish(kid: int, level_id: str):
    _state_or_404(kid)
    _level_or_404(level_id)
    try:
        return expedition.finish(kid, level_id)
    except ValueError as e:
        raise HTTPException(409, str(e))


# ---------- 冰窟：复习冒险 + 他记得多牢 ----------
def _cave_call(fn, *a):
    try:
        return fn(*a)
    except ValueError as e:
        raise HTTPException(409, str(e))


async def _cave_acall(fn, *a):
    try:
        return await fn(*a)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/kanshan/{kid}/cave")
def cave_overview(kid: int):
    _state_or_404(kid)
    return cave.overview(kid)


@app.post("/api/kanshan/{kid}/cave/start")
def cave_start(kid: int):
    _state_or_404(kid)
    return _cave_call(cave.start, kid)


class CaveGoIn(BaseModel):
    node: str = Field(max_length=16)


@app.post("/api/kanshan/{kid}/cave/go")
async def cave_go(kid: int, body: CaveGoIn):
    _state_or_404(kid)
    return await _cave_acall(cave.go, kid, body.node)


class EchoIn(BaseModel):
    text: str | None = Field(default=None, max_length=400)


@app.post("/api/kanshan/{kid}/cave/echo")
async def cave_echo(kid: int, body: EchoIn):
    _state_or_404(kid)
    text = (body.text or "").strip() or None
    return await _cave_acall(cave.echo_answer, kid, text)


@app.post("/api/kanshan/{kid}/cave/judge")
def cave_judge(kid: int, body: VerdictIn):
    _state_or_404(kid)
    return _cave_call(cave.quiz_judge, kid, body.verdict)


# ---------- 北极熊的汤锅：科学海龟汤 ----------
def _soup_err(e: ValueError):
    raise HTTPException(409, str(e))


class SoupAskIn(BaseModel):
    q: str = Field(min_length=1, max_length=80)


class SoupGuessIn(BaseModel):
    text: str = Field(min_length=1, max_length=240)


@app.get("/api/kanshan/{kid}/soup")
async def soup_overview(kid: int):
    _state_or_404(kid)
    # 打开汤锅的时候两种都顺手熬上（已经有熬好的就不熬）：海龟汤一碗要四十秒左右，等你挑的时候已经熬了一会儿
    soup.brew_later(kid, "science")
    soup.brew_later(kid, "puzzle")
    return soup.overview(kid)


@app.post("/api/kanshan/{kid}/soup/start")
async def soup_start(kid: int, kind: str = "science"):
    _state_or_404(kid)
    try:
        return await soup.start(kid, kind)
    except ValueError as e:
        _soup_err(e)


class ImportIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


@app.post("/api/kanshan/{kid}/soup/import")
async def soup_import(kid: int, body: ImportIn):
    """导入一碗汤（汤面 + 汤底），北极熊补上要点和提示，直接端上桌"""
    _state_or_404(kid)
    try:
        return await soup.import_soup(kid, body.text)
    except ValueError as e:
        _soup_err(e)


@app.get("/api/kanshan/{kid}/soup/export/{gid}")
def soup_export(kid: int, gid: int):
    _state_or_404(kid)
    try:
        return soup.export(kid, gid)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/soup/ask")
async def soup_ask(kid: int, body: SoupAskIn):
    _state_or_404(kid)
    try:
        return await soup.ask(kid, body.q)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/soup/guess")
async def soup_guess(kid: int, body: SoupGuessIn):
    _state_or_404(kid)
    try:
        return await soup.guess(kid, body.text)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/soup/swap")
async def soup_swap(kid: int):
    """换一碗：没喝完的那碗倒掉，端上同一种的下一碗"""
    _state_or_404(kid)
    try:
        return await soup.swap(kid)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/soup/{act}")
def soup_act(kid: int, act: str):
    _state_or_404(kid)
    fn = {"hint": soup.hint, "kanshan": soup.kanshan_turn, "reveal": soup.reveal}.get(act)
    if not fn:
        raise HTTPException(404, "没有这个")
    try:
        return fn(kid)
    except ValueError as e:
        _soup_err(e)


@app.get("/api/kanshan/{kid}/soup/history")
def soup_history(kid: int):
    _state_or_404(kid)
    return {"games": soup.history(kid)}


# ---------- 极夜推理：自动生成的冰屋小案子 ----------
class MysteryTalkIn(BaseModel):
    sid: str = Field(min_length=1, max_length=20)
    q: str = Field(min_length=1, max_length=60)


class MysteryAccuseIn(BaseModel):
    sid: str = Field(min_length=1, max_length=20)
    quote: str = Field(min_length=1, max_length=120)


@app.get("/api/kanshan/{kid}/mystery")
async def mystery_overview(kid: int):
    _state_or_404(kid)
    mystery.write_later(kid, "science")  # 打开就先在后台写好（两种都写上）
    mystery.write_later(kid, "logic")
    return mystery.overview(kid)


@app.post("/api/kanshan/{kid}/mystery/start")
async def mystery_start(kid: int, kind: str = "science"):
    _state_or_404(kid)
    try:
        return await mystery.start(kid, kind)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/mystery/import")
async def mystery_import(kid: int, body: ImportIn):
    """导入一个推理剧本（人物用剧本自己的），直接开案"""
    _state_or_404(kid)
    try:
        return await mystery.import_case(kid, body.text)
    except ValueError as e:
        _soup_err(e)


@app.get("/api/kanshan/{kid}/mystery/export/{cid}")
def mystery_export(kid: int, cid: int):
    _state_or_404(kid)
    try:
        return mystery.export(kid, cid)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/mystery/talk")
async def mystery_talk(kid: int, body: MysteryTalkIn):
    _state_or_404(kid)
    try:
        return await mystery.talk(kid, body.sid, body.q)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/mystery/accuse")
async def mystery_accuse(kid: int, body: MysteryAccuseIn):
    _state_or_404(kid)
    try:
        return mystery.accuse(kid, body.sid, body.quote)
    except ValueError as e:
        _soup_err(e)


@app.get("/api/kanshan/{kid}/mystery/history")
def mystery_history(kid: int):
    _state_or_404(kid)
    return {"cases": mystery.history(kid)}


@app.post("/api/kanshan/{kid}/mystery/swap")
async def mystery_swap(kid: int):
    """换一桩：这桩收起来，端上同一种的下一桩"""
    _state_or_404(kid)
    try:
        return await mystery.swap(kid)
    except ValueError as e:
        _soup_err(e)


@app.post("/api/kanshan/{kid}/mystery/{act}")
async def mystery_act(kid: int, act: str):
    _state_or_404(kid)
    fn = {"kanshan": mystery.kanshan, "reveal": mystery.reveal}.get(act)
    if not fn:
        raise HTTPException(404, "没有这个")
    try:
        return fn(kid)
    except ValueError as e:
        _soup_err(e)


@app.get("/api/kanshan/{kid}/cave/history")
def cave_history(kid: int):
    _state_or_404(kid)
    return {"runs": cave.history(kid)}


@app.post("/api/kanshan/{kid}/cave/restart")
def cave_restart(kid: int):
    _state_or_404(kid)
    return _cave_call(cave.restart, kid)


@app.post("/api/kanshan/{kid}/cave/reset")
def cave_reset(kid: int):
    _state_or_404(kid)
    return cave.reset_records(kid)


@app.post("/api/kanshan/{kid}/cave/leave")
def cave_leave(kid: int):
    _state_or_404(kid)
    return _cave_call(cave.leave, kid)


# ---------- 雾海：学英语的肉鸽牌战 ----------
class FogGoIn(BaseModel):
    node: str


class FogFightIn(BaseModel):
    won: bool
    hp: int
    said: list[str] = []
    quiz: dict | None = None


class FogQuizIn(BaseModel):
    results: list[bool]


class FogForkIn(BaseModel):
    choice: str


class FogQIn(BaseModel):
    q: dict
    on: bool = True
    ok: bool = False
    review: bool = False


class FogPickIn(BaseModel):
    word: str | None = None


class FogTeachIn(BaseModel):
    answer: str | int | list | None = None


class FogRestIn(BaseModel):
    choice: str
    index: int | None = None


class FogBuyIn(BaseModel):
    kind: str
    index: int | None = None


class FogEventIn(BaseModel):
    choice: int
    extra: dict | None = None


class FogRelicIn(BaseModel):
    relic: str | None = None


class FogRoomIn(BaseModel):
    kind: str
    pick: int | None = None
    index: int | None = None


class FogPrefsIn(BaseModel):
    level: int | None = None
    topics: list[str] | None = None
    length: str | None = None
    diff: str | None = None
    word_mode: str | None = None
    off: list[str] | None = None
    only: list[str] | None = None


class FogSpellIn(BaseModel):
    answers: list[str]


class FogListenIn(BaseModel):
    picks: list[int]


@app.get("/api/kanshan/{kid}/fogsea")
def fogsea_overview(kid: int):
    _state_or_404(kid)
    return fogsea.overview(kid)


def _fog(fn, kid, *a):
    _state_or_404(kid)
    try:
        return fn(kid, *a)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/kanshan/{kid}/fogsea/start")
def fogsea_start(kid: int):
    return _fog(fogsea.start, kid)


@app.post("/api/kanshan/{kid}/fogsea/restart")
def fogsea_restart(kid: int):
    return _fog(fogsea.restart, kid)


@app.post("/api/kanshan/{kid}/fogsea/go")
def fogsea_go(kid: int, body: FogGoIn):
    return _fog(fogsea.go, kid, body.node)


@app.post("/api/kanshan/{kid}/fogsea/fight")
def fogsea_fight(kid: int, body: FogFightIn):
    return _fog(fogsea.fight_end, kid, body.won, body.hp, body.said, body.quiz)


@app.post("/api/kanshan/{kid}/fogsea/pick")
def fogsea_pick(kid: int, body: FogPickIn):
    return _fog(fogsea.pick, kid, body.word)


@app.post("/api/kanshan/{kid}/fogsea/teach")
def fogsea_teach(kid: int, body: FogTeachIn):
    return _fog(fogsea.teach, kid, body.answer)


@app.post("/api/kanshan/{kid}/fogsea/taught")
def fogsea_taught(kid: int):
    return _fog(fogsea.taught_ok, kid)


@app.post("/api/kanshan/{kid}/fogsea/boss-relic")
def fogsea_boss_relic(kid: int, body: FogRelicIn):
    return _fog(fogsea.boss_relic, kid, body.relic)


@app.post("/api/kanshan/{kid}/fogsea/rest")
def fogsea_rest(kid: int, body: FogRestIn):
    return _fog(fogsea.rest, kid, body.choice, body.index)


@app.post("/api/kanshan/{kid}/fogsea/buy")
def fogsea_buy(kid: int, body: FogBuyIn):
    return _fog(fogsea.buy, kid, body.kind, body.index)


@app.post("/api/kanshan/{kid}/fogsea/event")
def fogsea_event(kid: int, body: FogEventIn):
    return _fog(fogsea.event, kid, body.choice, body.extra)


@app.post("/api/kanshan/{kid}/fogsea/leave")
def fogsea_leave(kid: int):
    return _fog(fogsea.leave, kid)


@app.post("/api/kanshan/{kid}/fogsea/prefs")
def fogsea_prefs(kid: int, body: FogPrefsIn):
    return _fog(fogsea.set_prefs, kid, body.diff, body.word_mode, body.off, body.only, body.length, body.level, body.topics)


_FOG_BANK_GZ: bytes | None = None


@app.get("/api/kanshan/{kid}/fogsea/bank")
def fogsea_bank(kid: int, request: Request):
    """词库页的全部词（约 7000 个，压缩后一百来 K，只取一次）"""
    global _FOG_BANK_GZ
    import gzip as _gz
    if _FOG_BANK_GZ is None:
        raw = json.dumps({"rows": fogsea.bank_words(), "levels": fogsea.Q.LEVELS}, ensure_ascii=False, separators=(",", ":")).encode()
        _FOG_BANK_GZ = _gz.compress(raw, 6)
    head = {"Cache-Control": "private, max-age=3600"}
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(_FOG_BANK_GZ, media_type="application/json", headers=head | {"Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
    return Response(_gz.decompress(_FOG_BANK_GZ), media_type="application/json", headers=head)


@app.post("/api/kanshan/{kid}/fogsea/room")
def fogsea_room(kid: int, body: FogRoomIn):
    return _fog(fogsea.room_act, kid, body.kind, body.pick, body.index)


@app.post("/api/kanshan/{kid}/fogsea/reward-open")
def fogsea_reward_open(kid: int):
    return _fog(fogsea.reward_open, kid)


@app.post("/api/kanshan/{kid}/fogsea/spell")
def fogsea_spell(kid: int, body: FogSpellIn):
    return _fog(fogsea.spell_answer, kid, body.answers)


@app.post("/api/kanshan/{kid}/fogsea/listen")
def fogsea_listen(kid: int, body: FogListenIn):
    return _fog(fogsea.listen_answer, kid, body.picks)


@app.post("/api/kanshan/{kid}/fogsea/quiz")
def fogsea_quiz(kid: int, body: FogQuizIn):
    return _fog(fogsea.quiz_answer, kid, body.results)


@app.post("/api/kanshan/{kid}/fogsea/gate")
def fogsea_gate(kid: int):
    return _fog(fogsea.gate_pass, kid)


@app.post("/api/kanshan/{kid}/fogsea/fork")
def fogsea_fork(kid: int, body: FogForkIn):
    return _fog(fogsea.fork, kid, body.choice)


@app.get("/api/kanshan/{kid}/fogsea/qbook")
def fogsea_qbook(kid: int):
    _state_or_404(kid)
    return fogquiz.book(kid)


@app.post("/api/kanshan/{kid}/fogsea/fav")
def fogsea_fav(kid: int, body: FogQIn):
    return _fog(fogquiz.fav, kid, body.q, body.on)


@app.post("/api/kanshan/{kid}/fogsea/answered")
def fogsea_answered(kid: int, body: FogQIn):
    _state_or_404(kid)
    fogquiz.answered(kid, body.q, body.ok, body.review)
    return {"ok": True}


@app.get("/api/kanshan/{kid}/fogsea/practice")
def fogsea_practice(kid: int, n: int = 8, level: int | None = None, topics: str | None = None):
    """不出海、只做题：按学段和课题出一组"""
    _state_or_404(kid)
    import random as _r
    pr = fogsea.get_prefs(kid)
    tps = [t for t in (topics.split(",") if topics else pr["topics"]) if t]
    return {"qs": fogquiz.make(level or pr["level"], tps, max(1, min(n, 20)), _r.Random())}


@app.post("/api/kanshan/{kid}/fogsea/seen")
def fogsea_seen(kid: int):
    return _fog(fogsea.seen, kid)


@app.post("/api/kanshan/{kid}/fogsea/reset")
def fogsea_reset(kid: int):
    return _fog(fogsea.reset_records, kid)


@app.get("/api/kanshan/{kid}/memory")
def memory_status(kid: int):
    _state_or_404(kid)
    learned = lesson.notebook(kid)
    return {"memory": memory.status(kid, learned), "clock": memory.clock(kid).isoformat(timespec="seconds")}


class AgeIn(BaseModel):
    days: float = Field(ge=0, le=60)


@app.post("/api/kanshan/{kid}/memory/advance")
def memory_advance(kid: int, body: AgeIn):
    """演示账号（?demo=1）：把他的时钟往后拨几天，看他开始忘。days=0 = 拨回现在"""
    _state_or_404(kid)
    if body.days == 0:
        memory.reset_clock(kid)
        off = 0.0
    else:
        off = memory.advance(kid, body.days)
    return {"offset_days": off, "memory": memory.status(kid, lesson.notebook(kid))}


# ---------- 外语：远征路上的来客（冰屋里的词卡盒） ----------
def _deck_or_404(kid: int, deck: str) -> None:
    if not language.known_deck(deck):
        raise HTTPException(404, "没有这组词卡")
    if not language.deck_unlocked(kid, deck, expedition.opened_camps(kid)):
        raise HTTPException(409, "还没走到那里")


@app.get("/api/kanshan/{kid}/lang")
def lang_overview(kid: int):
    _state_or_404(kid)
    return language.overview(kid, expedition.opened_camps(kid))


@app.post("/api/kanshan/{kid}/lang/{deck}/start")
def lang_start(kid: int, deck: str):
    _state_or_404(kid)
    _deck_or_404(kid, deck)
    return language.start(kid, deck)


@app.post("/api/kanshan/{kid}/lang/{deck}/hint")
def lang_hint(kid: int, deck: str):
    _state_or_404(kid)
    _deck_or_404(kid, deck)
    try:
        return language.hint(kid, deck)
    except ValueError as e:
        raise HTTPException(409, str(e))


class LangAnswerIn(BaseModel):
    answer: str | bool | int | list[str] | None = None


@app.post("/api/kanshan/{kid}/lang/{deck}/answer")
def lang_answer(kid: int, deck: str, body: LangAnswerIn):
    _state_or_404(kid)
    _deck_or_404(kid, deck)
    a = body.answer
    if isinstance(a, str) and len(a) > 60 or isinstance(a, list) and len(a) > 12:
        raise HTTPException(422, "太长了")
    try:
        return language.answer(kid, deck, a)
    except ValueError as e:
        raise HTTPException(409, str(e))


# ---------- 冰钓：钓上来的东西按兴趣画像挑 ----------
@app.get("/api/kanshan/{kid}/fish")
async def fish_overview(kid: int):
    _state_or_404(kid)
    await _touch_account(kid)
    return fishing.overview(kid) | {"account": account.logged_in(kid)}


class FishCastIn(BaseModel):
    # "tag:physics" 或者自己写的一个词；空 = 随缘（按兴趣画像）
    bait: str | None = Field(default=None, max_length=40)


@app.post("/api/kanshan/{kid}/fish/cast")
async def fish_cast(kid: int, body: FishCastIn | None = None):
    _state_or_404(kid)
    return await fishing.cast(kid, (body.bait if body else None))


class FishDecideIn(BaseModel):
    id: str = Field(max_length=80)
    keep: bool


@app.post("/api/kanshan/{kid}/fish/decide")
def fish_decide(kid: int, body: FishDecideIn):
    _state_or_404(kid)
    try:
        return fishing.decide(kid, body.id, body.keep)
    except ValueError as e:
        raise HTTPException(409, str(e))


class FishTouchIn(BaseModel):
    id: str = Field(max_length=80)


@app.post("/api/kanshan/{kid}/fish/touch")
def fish_touch(kid: int, body: FishTouchIn):
    _state_or_404(kid)
    fishing.touch(kid, body.id)
    return {"ok": True}


@app.post("/api/kanshan/{kid}/interest/reset")
def interest_reset(kid: int):
    """兴趣画像一键清空（茧是你自己的，随时能拆）"""
    _state_or_404(kid)
    interest.reset(kid)
    return fishing.overview(kid)


@app.get("/api/kanshan/{kid}/starmap/hot")
async def starmap_hot(kid: int):
    """热榜即课本：今天知乎热榜上哪几条在问星图上的单元"""
    _state_or_404(kid)
    return await unitlook.hot(kid)


@app.get("/api/kanshan/{kid}/starmap/look/{unit_id}")
async def starmap_look(kid: int, unit_id: str):
    """单元里"去知乎看看"：有署名的高赞回答 / 文章，最多 3 条"""
    _state_or_404(kid)
    try:
        return await unitlook.look(kid, unit_id)
    except ValueError as e:
        raise HTTPException(404, str(e))


@app.get("/api/kanshan/{kid}/starmap")
def starmap(kid: int):
    """学科星图：S0–S9 的 144 个单元，学会的课点亮对应的星"""
    _state_or_404(kid)
    learned = lesson.notebook(kid)
    return curriculum.starmap(learned, memory.status(kid, learned), lesson.LESSONS)




# ---------- 成长报告（计划书 5.3：每满 30 天一期） ----------

@app.get("/api/kanshan/{kid}/report")
def list_reports(kid: int):
    _state_or_404(kid)
    return report.listing(kid)


@app.get("/api/kanshan/{kid}/report/preview")
def preview_report(kid: int):
    """还没满的这一期，算到今天（评委 / 演示用，不定稿、不记已读）"""
    _state_or_404(kid)
    return report.preview(kid)


@app.get("/api/kanshan/{kid}/report/{n}")
def get_report(kid: int, n: int):
    _state_or_404(kid)
    d = report.get(kid, n)
    if not d:
        raise HTTPException(404, "这一期还没到")
    return d


@app.post("/api/kanshan/{kid}/report/{n}/seen")
def seen_report(kid: int, n: int):
    _state_or_404(kid)
    report.seen(kid, n)
    return {"ok": True, **report.listing(kid)}


# 生产环境：同一个进程直接托管前端构建产物
class _WebFiles(StaticFiles):
    """index.html 不许缓存（不然更新后还拿旧的入口去找新场景，会黑屏）；带哈希的 assets 随便缓存。"""

    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        if resp.headers.get("content-type", "").startswith("text/html"):
            resp.headers["Cache-Control"] = "no-cache"
        elif path.replace("\\", "/").startswith("assets/"):  # Windows 上 path 是反斜杠
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return resp


# 视频页（宣传片 + 全功能演示）：/video/ 。片子放在 server/media（不进源码包、不进仓库）
# 封面 / 图标也放在这儿；允许别的站点读（比赛提交页要从这里取图上传）
@app.middleware("http")
async def _media_cors(request: Request, call_next):
    resp = await call_next(request)
    if request.url.path.startswith("/video/"):
        resp.headers["Access-Control-Allow-Origin"] = "*"
    return resp


_MEDIA = ROOT / "server" / "media"
if _MEDIA.exists():
    app.mount("/video", StaticFiles(directory=_MEDIA, html=True), name="video")
if settings.web_dist.exists():
    app.mount("/", _WebFiles(directory=settings.web_dist, html=True), name="web")
