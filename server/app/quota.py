"""每天的免费额度（12-06）：用服务器的模型 / 知乎开放平台时，每个人每天有一份，全站每天有个总数。

- 谁在花：中间件按 Cookie 认人，把 {"who": 用户 id, "pass": 有没有通行码} 放进这次请求的上下文 CURRENT；
  后台任务（每 20 分钟替大家看知乎、备份）没有这个上下文，不限。
- 用自己 key 的人（设置 → 钥匙）不走这里：那一项花的是他自己的。
- 通行码：链接带 ?pass=<PASS_CODE> 打开一次，记进 Cookie，之后这个浏览器不限量（评委 / 现场演示用）。
- 用完了：模型那边抛 llm.QuotaOut（各处原有的"他想不出来"兜底接住），知乎那边抛 30001（各处原有的"今天没找到"接住）；
  这次请求标记 tired，响应头带 x-ks-tired，前端提示去设置里填自己的钥匙。
- 数字都能用环境变量改（DeepSeek 充了值就把 QUOTA_LLM_SITE 调大）。
"""
from __future__ import annotations

import contextvars
import datetime as dt
import hmac
import os

from . import config as _config, db  # noqa: F401 — 先读 .env / runtime.env，下面的额度数字才拿得到

SCHEMA = """
create table if not exists quota_use(
  day text not null, who text not null, kind text not null, n integer not null default 0,
  primary key(day, who, kind));
create table if not exists site_cfg(k text primary key, v text not null);
"""


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "") or default)
    except ValueError:
        return default


# 每人每天 / 全站每天。llm 按"调一次模型"算（说一句话通常 1–2 次）；zhihu 是搜索、热榜这些；zhida 是去图书馆问直答。
# 大众只给一点点，用完了引导去填自己的钥匙；评委（?judge=1 那只养大的看山）走单独的 j_ 一池，大众用光了评委照样能玩（12-06 用户）。
# 知乎直答官方每天总共 100 次：大众 40 + 评委 40，留 20 给后台。
LIMITS = {
    "llm": (_int("QUOTA_LLM_PERSON", 24), _int("QUOTA_LLM_SITE", 900)),
    "zhihu": (_int("QUOTA_ZHIHU_PERSON", 20), _int("QUOTA_ZHIHU_SITE", 2000)),
    "zhida": (_int("QUOTA_ZHIDA_PERSON", 2), _int("QUOTA_ZHIDA_SITE", 40)),
    "j_llm": (_int("QUOTA_J_LLM_PERSON", 200), _int("QUOTA_J_LLM_SITE", 800)),
    "j_zhihu": (_int("QUOTA_J_ZHIHU_PERSON", 150), _int("QUOTA_J_ZHIHU_SITE", 2000)),
    "j_zhida": (_int("QUOTA_J_ZHIDA_PERSON", 10), _int("QUOTA_J_ZHIDA_SITE", 40)),
}
PASS_COOKIE = "ks_pass"

CURRENT: contextvars.ContextVar[dict | None] = contextvars.ContextVar("ks_quota", default=None)


class Out(Exception):
    def __init__(self, kind: str) -> None:
        super().__init__(f"今天的{kind}额度用完了")
        self.kind = kind


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        c.execute("delete from quota_use where day < ?", ((dt.date.today() - dt.timedelta(days=7)).isoformat(),))


def pass_code() -> str:
    return os.environ.get("PASS_CODE", "").strip()


def pass_ok(v: str | None) -> bool:
    code = pass_code()
    return bool(code and v and hmac.compare_digest(v, code))


# ---------- 线上可调（/api/admin/config，不用重新部署）：额度数字、给大众用的免费模型 ----------

def cfg_get(k: str) -> str | None:
    with db.conn() as c:
        r = c.execute("select v from site_cfg where k=?", (k,)).fetchone()
    return r[0] if r else None


def cfg_set(k: str, v: str | None) -> None:
    with db.conn() as c:
        if v is None:
            c.execute("delete from site_cfg where k=?", (k,))
        else:
            c.execute("insert into site_cfg(k, v) values(?, ?) on conflict(k) do update set v=excluded.v", (k, v))


def limit(kind: str) -> tuple[int, int]:
    person, site = LIMITS[kind]
    p, s = cfg_get(f"limit.{kind}.person"), cfg_get(f"limit.{kind}.site")
    return (int(p) if p else person, int(s) if s else site)


def is_public() -> bool:
    """这次请求是大众（有上下文、没通行码）"""
    cur = CURRENT.get()
    return cur is not None and not cur.get("pass")


def public_provider():
    """给大众用的模型（比如免费的 GLM-4-Flash）；没配就 None，照旧用服务器的主力"""
    import json

    from . import userkeys

    raw = cfg_get("public_llm")
    if not raw:
        return None
    try:
        d = json.loads(raw)
    except ValueError:
        return None
    return userkeys._provider_of({"llm_provider": d.get("provider"), "llm_key": d.get("key"),
                                  "llm_model": d.get("model"), "llm_base": d.get("base")})


def take(kind: str) -> None:
    """要花一次服务器的额度：没上下文（后台）或有通行码就不限；超了抛 Out 并给这次请求打上 tired"""
    cur = CURRENT.get()
    if cur is None or cur.get("pass"):
        return
    if cur.get("judge"):  # 评委那只看山：单独一池
        kind = "j_" + kind
    person, site = limit(kind)
    day = dt.date.today().isoformat()
    who = str(cur.get("who") or "anon")
    with db.conn() as c:
        rows = dict(c.execute("select who, n from quota_use where day=? and kind=? and who in (?, '*')", (day, kind, who)).fetchall())
        if rows.get(who, 0) >= person or rows.get("*", 0) >= site:
            cur["tired"] = kind
            raise Out(kind)
        for w in (who, "*"):
            c.execute("insert into quota_use(day, who, kind, n) values(?,?,?,1) on conflict(day, who, kind) do update set n=n+1",
                      (day, w, kind))


def left(who: str | int | None, judge: bool = False) -> dict:
    """今天还剩多少（给前端 / 巡检看）。judge=True 看评委那一池；who=None 时 person 一栏看匿名"""
    day = dt.date.today().isoformat()
    out = {}
    with db.conn() as c:
        for name in ("llm", "zhihu", "zhida"):
            kind = ("j_" + name) if judge else name
            person, site = limit(kind)
            rows = dict(c.execute("select who, n from quota_use where day=? and kind=? and who in (?, '*')",
                                  (day, kind, str(who or "anon"))).fetchall())
            out[name] = {"person": max(0, person - rows.get(str(who or "anon"), 0)), "site": max(0, site - rows.get("*", 0))}
    return out
