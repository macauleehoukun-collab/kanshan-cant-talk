"""用户自己的 key（12-06）：设置里可以填自己的大模型 key 和知乎开放平台 Access Secret。

- 只用于这个人自己的请求（中间件按 Cookie 认人，把他的 key 放进这次请求的上下文 CURRENT），
  后台任务（create_task）会继承上下文，所以他触发的后台活也用他的 key；别人照旧用服务器的。
- key 只存在服务器数据库里，接口只回末四位，不回原文；日志里也不打。
- 库里不存明文（12-08，知乎评论里同为参赛者提的）：AES-GCM 加密，每个值一个随机 nonce，库里存 "v1:" + base64(nonce+密文)。
  主密钥只从环境变量 KEYS_SECRET 读（make_deploy 会生成并写进 runtime.env）；没配就在数据目录旁边生成一个
  keys.secret 文件。光拿到数据库文件解不开。主密钥换了 / 丢了 = 已存的 key 解不开，当作没填，让人重填。
- 没填的那一项照旧用服务器配置（比如只填了知乎，模型还是用服务器的）。
"""
from __future__ import annotations

import base64
import contextvars
import datetime as dt
import logging
import os
import secrets
import time

import httpx

from . import db
from .config import PRESETS, Provider, settings

SCHEMA = """
create table if not exists user_keys(
  user_id integer primary key,
  llm_provider text, llm_key text, llm_model text, llm_base text,
  zhihu_secret text,
  updated_at text not null);
"""

CURRENT: contextvars.ContextVar[dict | None] = contextvars.ContextVar("ks_user_keys", default=None)
_SECRET_COLS = ("llm_key", "zhihu_secret")
_log = logging.getLogger(__name__)


def _master() -> bytes:
    raw = os.getenv("KEYS_SECRET", "").strip()
    if not raw:
        f = settings.db_path.parent / "keys.secret"
        if not f.exists():
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(), encoding="utf-8")
        raw = f.read_text(encoding="utf-8").strip()
    k = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))
    if len(k) != 32:
        raise RuntimeError("KEYS_SECRET 要是 32 字节的 base64")
    return k


def _seal(v: str | None) -> str | None:
    if not v:
        return None
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    n = secrets.token_bytes(12)
    return "v1:" + base64.urlsafe_b64encode(n + AESGCM(_master()).encrypt(n, v.encode(), b"ks-userkey")).decode()


def _open(v: str | None) -> str | None:
    if not v:
        return None
    if not v.startswith("v1:"):
        return v  # 老数据（明文）：init 会顺手加密
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    b = base64.urlsafe_b64decode(v[3:])
    try:
        return AESGCM(_master()).decrypt(b[:12], b[12:], b"ks-userkey").decode()
    except InvalidTag:
        _log.warning("user key can't be decrypted (KEYS_SECRET changed?)")
        return None


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        # 以前存的明文：加密一遍
        rows = c.execute("select user_id, llm_key, zhihu_secret from user_keys").fetchall()
        for r in rows:
            fix = {k: _seal(r[k]) for k in _SECRET_COLS if r[k] and not r[k].startswith("v1:")}
            if fix:
                c.execute(f"update user_keys set {', '.join(f'{k}=?' for k in fix)} where user_id=?", (*fix.values(), r["user_id"]))


def get(user_id: int | None) -> dict | None:
    if not user_id:
        return None
    with db.conn() as c:
        r = c.execute("select * from user_keys where user_id=?", (user_id,)).fetchone()
    if not r:
        return None
    d = dict(r)
    for k in _SECRET_COLS:
        d[k] = _open(d.get(k))
    return d if (d.get("llm_key") or d.get("zhihu_secret")) else None


def save(user_id: int, data: dict) -> None:
    """data 里出现的字段才改；值为空字符串 = 删掉那一项"""
    old = get(user_id) or {}
    row = {k: old.get(k) for k in ("llm_provider", "llm_key", "llm_model", "llm_base", "zhihu_secret")}
    for k in row:
        if k in data:
            v = str(data[k] or "").strip()
            row[k] = v or None
    if row["llm_provider"] and row["llm_provider"] not in PRESETS:
        raise ValueError("不认识这家模型。")
    if not row["llm_key"]:  # 模型 key 删了，跟着的设置也清掉
        row.update(llm_provider=None, llm_model=None, llm_base=None)
    for k in _SECRET_COLS:
        row[k] = _seal(row[k])
    with db.conn() as c:
        c.execute("insert or replace into user_keys(user_id, llm_provider, llm_key, llm_model, llm_base, zhihu_secret, updated_at)"
                  " values(?,?,?,?,?,?,?)", (user_id, *row.values(), dt.datetime.now().isoformat(timespec="seconds")))


def clear(user_id: int) -> None:
    with db.conn() as c:
        c.execute("delete from user_keys where user_id=?", (user_id,))


def _mask(v: str | None) -> str | None:
    if not v:
        return None
    return "••••" + v[-4:] if len(v) > 8 else "••••"


def view(user_id: int | None) -> dict:
    d = get(user_id) or {}
    return {
        "llm": {"provider": d.get("llm_provider"), "model": d.get("llm_model"), "base": d.get("llm_base"),
                "key": _mask(d.get("llm_key"))} if d.get("llm_key") else None,
        "zhihu": {"key": _mask(d.get("zhihu_secret"))} if d.get("zhihu_secret") else None,
        "presets": [{"name": k, "base": v[0], "model": v[1]} for k, v in PRESETS.items()],
    }


def _provider_of(d: dict) -> Provider | None:
    name = (d.get("llm_provider") or "custom").lower()
    if not d.get("llm_key") or name not in PRESETS:
        return None
    base, model = PRESETS[name]
    p = Provider(name, "anthropic" if name == "anthropic" else "openai",
                 (d.get("llm_base") or base or "").rstrip("/"), d["llm_key"], d.get("llm_model") or model)
    return p if p.ready else None


def providers() -> list[Provider] | None:
    """这次请求该用的模型：用户自己的（再拿服务器的当备用）；没填就是 None，用服务器的"""
    d = CURRENT.get()
    p = _provider_of(d) if d else None
    return [p, *settings.providers] if p else None


def zhihu_secret() -> str | None:
    d = CURRENT.get()
    return (d or {}).get("zhihu_secret") or None


async def test_llm(d: dict) -> str:
    """只用这个人填的 key 真发一句很短的话（不让服务器的备用顶上）；通了返回模型名，不通 raise ValueError（说人话）"""
    from .llm import LLMError, _call  # 避免循环引用

    p = _provider_of(d)
    if not p:
        raise ValueError("还缺东西：key、模型名，自定义的还要接口地址。")
    try:
        await _call(p, [{"role": "system", "content": "回一个字：好"}, {"role": "user", "content": "ping"}], p.model, 0, 20)
    except LLMError as e:
        msg = str(e)
        if any(x in msg for x in ("401", "403", "invalid", "Unauthorized", "auth")):
            raise ValueError("这家说 key 不对（或者没开通、没余额）。") from None
        if "404" in msg or "model" in msg.lower():
            raise ValueError("连上了，但模型名不对。看看这家文档里的模型名。") from None
        raise ValueError(f"没连上：{msg[:100]}") from None
    return f"{p.name}/{p.model}"


async def test_zhihu(secret: str) -> dict:
    """查一次额度（不扣次数）：通了返回几项额度"""
    from .zhihu import BASE

    try:
        async with httpx.AsyncClient(timeout=15) as cl:
            r = await cl.get(f"{BASE}/api/v1/quota", headers={"Authorization": f"Bearer {secret}",
                                                               "X-Request-Timestamp": str(int(time.time()))})
        d = r.json()
    except Exception:  # noqa: BLE001
        raise ValueError("连不上知乎开放平台，等一下再试。") from None
    if d.get("Code") != 0:
        raise ValueError("知乎说这个 Access Secret 不对（或者过期了）。")
    items = d.get("Data") or []
    return {"apis": len(items), "hot_left": next((x.get("RemainingQuota") for x in items if x.get("APIID") == "hot_list"), None)}


# ---------- 拉取这家能用的模型（12-06）：贴上 key 就自动拉，不用自己记模型名 ----------
# 拉不到（有的家没有 /models，或者 key 还没开通）就给一份常用的，标出免费的。key 只用这一次，不存。
COMMON: dict[str, list[tuple[str, str]]] = {
    "deepseek": [("deepseek-chat", "推荐"), ("deepseek-reasoner", "会先想再答，慢一些")],
    "glm": [("glm-4-flash", "免费"), ("glm-4-flash-250414", "免费"), ("glm-4-air", ""), ("glm-4-plus", "")],
    "qwen": [("qwen-plus", "推荐"), ("qwen-turbo", "便宜"), ("qwen-max", "")],
    "kimi": [("moonshot-v1-8k", "推荐"), ("moonshot-v1-32k", ""), ("kimi-latest", "")],
    "siliconflow": [("Qwen/Qwen2.5-7B-Instruct", "免费"), ("THUDM/glm-4-9b-chat", "免费"), ("deepseek-ai/DeepSeek-V3", "")],
    "openrouter": [("deepseek/deepseek-chat-v3-0324:free", "免费"), ("openai/gpt-4o-mini", ""), ("deepseek/deepseek-chat", "")],
    "anthropic": [("claude-sonnet-5-5", "推荐"), ("claude-haiku-5-5", "便宜"), ("claude-opus-5-5", "")],
    "custom": [],
}
_NOT_CHAT = ("embed", "rerank", "tts", "whisper", "audio", "image", "vision-only", "dall", "speech", "moderation",
             "transcri", "realtime", "-vl", "ocr", "cogview", "cogvideo", "kolors", "flux", "stable-diffusion", "bge-")


def _safe_base(base: str) -> str:
    """自定义接口地址：只许 https 公网地址（别让服务器替人去敲内网）"""
    import ipaddress
    import socket
    from urllib.parse import urlsplit

    u = urlsplit(base)
    if u.scheme != "https" or not u.hostname:
        raise ValueError("接口地址要 https:// 开头。")
    try:
        for info in socket.getaddrinfo(u.hostname, 443):
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise ValueError("这个接口地址不行。")
    except socket.gaierror:
        raise ValueError("找不到这个接口地址。") from None
    return base.rstrip("/")


async def list_models(provider: str, key: str, base: str = "") -> dict:
    provider = (provider or "custom").lower()
    if provider not in PRESETS:
        raise ValueError("不认识这家模型。")
    common = [{"id": m, "tag": t} for m, t in COMMON.get(provider, [])]
    tags = {m["id"]: m["tag"] for m in common}
    url_base = _safe_base(base) if provider == "custom" else PRESETS[provider][0]
    if not key or (provider != "anthropic" and not url_base):
        return {"models": common, "live": False}
    try:
        async with httpx.AsyncClient(timeout=15) as cl:
            if provider == "anthropic":
                r = await cl.get("https://api.anthropic.com/v1/models", params={"limit": 100},
                                 headers={"x-api-key": key, "anthropic-version": "2023-06-01"})
            else:
                params = {"type": "text", "sub_type": "chat"} if provider == "siliconflow" else None
                r = await cl.get(f"{url_base}/models", params=params, headers={"Authorization": f"Bearer {key}"})
    except Exception:  # noqa: BLE001
        return {"models": common, "live": False, "note": "没连上这家，先给你常用的。"}
    if r.status_code in (401, 403):
        raise ValueError("这家说 key 不对（或者没开通）。")
    try:
        data = r.json().get("data") or []
    except ValueError:
        data = []
    ids = [str(m.get("id")) for m in data if isinstance(m, dict) and m.get("id")]
    ids = [i for i in ids if not any(x in i.lower() for x in _NOT_CHAT)]
    if not ids:
        return {"models": common, "live": False, "note": "这家没给模型列表，先给你常用的。"}

    def tag(i: str) -> str:
        if i in tags:
            return tags[i]
        return "免费" if i.endswith(":free") else ""

    # 默认那个（文档里的老名字，列表里不一定有，但能用）放回来；常用的、免费的排前面，其余按名字
    dflt = PRESETS[provider][1]
    if dflt and dflt not in ids:
        ids.append(dflt)
    tags.setdefault(dflt, "推荐") if dflt else None
    ids = sorted(set(ids), key=lambda i: (i != dflt, i not in tags, tag(i) != "免费", i.lower()))
    return {"models": [{"id": i, "tag": tag(i)} for i in ids[:300]], "live": True}
