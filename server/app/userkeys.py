"""用户自己的 key（12-06）：设置里可以填自己的大模型 key 和知乎开放平台 Access Secret。

- 只用于这个人自己的请求（中间件按 Cookie 认人，把他的 key 放进这次请求的上下文 CURRENT），
  后台任务（create_task）会继承上下文，所以他触发的后台活也用他的 key；别人照旧用服务器的。
- key 只存在服务器数据库里，接口只回末四位，不回原文；日志里也不打。
- 没填的那一项照旧用服务器配置（比如只填了知乎，模型还是用服务器的）。
"""
from __future__ import annotations

import contextvars
import datetime as dt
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


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def get(user_id: int | None) -> dict | None:
    if not user_id:
        return None
    with db.conn() as c:
        r = c.execute("select * from user_keys where user_id=?", (user_id,)).fetchone()
    if not r:
        return None
    d = dict(r)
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
