"""线上全功能巡检：用一个新访客把每个板块的接口真走一遍（真模型、真知乎），再把评委通道那只看山的各个板块读一遍。

用法：server/.venv/Scripts/python.exe server/tools/live_check.py [BASE]
      BASE 默认是线上地址。本地：http://127.0.0.1:8002
每一项打印 OK / 拦下（有原因，属于正常的门槛）/ FAIL，最后汇总。有 FAIL 退出码 1。
会在线上留下一只新的看山（巡检用的），评委那只只读、不改。
"""
from __future__ import annotations

import sys
import time

import httpx

ENTRY = sys.argv[1] if len(sys.argv) > 1 else "https://kanshan-igloo-67932.app.workbuddy.host/?sharecode=47GJFLRVSQ"
BASE = ENTRY.split("?")[0].rstrip("/")  # 带 ?sharecode= 的入口：先进一次拿放行 Cookie（WorkBuddy 没有它回 403）


def client(timeout: float, follow: bool = True) -> httpx.Client:
    c = httpx.Client(base_url=BASE, timeout=timeout, follow_redirects=follow)
    if "?" in ENTRY:
        c.get(ENTRY, follow_redirects=True)
    if PASS:  # 巡检不占大家的免费额度
        c.get("/?pass=" + PASS, follow_redirects=True)
    return c


def _pass() -> str:
    from pathlib import Path

    f = Path(__file__).resolve().parents[1] / "runtime.env"
    for line in (f.read_text(encoding="utf-8").splitlines() if f.exists() else []):
        if line.startswith("PASS_CODE="):
            return line.split("=", 1)[1].strip()
    return ""


PASS = _pass()
rows: list[tuple[str, str, float, str]] = []


def call(c: httpx.Client, method: str, path: str, body: dict | None = None, tries: int = 4) -> httpx.Response:
    for k in range(tries):
        try:
            r = c.request(method, "/api" + path, json=body)
        except httpx.HTTPError as e:
            if k == tries - 1:
                raise
            time.sleep(3)
            continue
        if r.status_code in (502, 503, 504) and k < tries - 1:  # 沙箱冷启动：网关先回 502
            time.sleep(4)
            continue
        return r
    return r


def check(name: str, c: httpx.Client, method: str, path: str, body: dict | None = None, want=None):
    t = time.time()
    try:
        r = call(c, method, path, body)
    except Exception as e:  # noqa: BLE001
        rows.append((name, "FAIL", time.time() - t, f"{type(e).__name__}: {e}"[:120]))
        return None
    dt = time.time() - t
    if r.status_code >= 500:
        rows.append((name, "FAIL", dt, f"{r.status_code} {r.text[:100]}"))
        return None
    try:
        j = r.json()
    except ValueError:
        rows.append((name, "FAIL", dt, f"{r.status_code} 不是 JSON"))
        return None
    if r.status_code >= 400:
        # 4xx 带中文原因 = 产品里的正常门槛（比如还没学过东西不能进冰窟），记下来
        d = j.get("detail") if isinstance(j, dict) else None
        rows.append((name, "拦下" if isinstance(d, str) and d else "FAIL", dt, f"{r.status_code} {d or r.text[:80]}"))
        return None
    note = ""
    if want:
        try:
            note = str(want(j))[:90]
            if not note:
                raise ValueError("空")
        except Exception as e:  # noqa: BLE001
            rows.append((name, "FAIL", dt, f"内容不对：{type(e).__name__} {e}"[:120]))
            return j
    rows.append((name, "OK", dt, note))
    return j


def main() -> int:
    c = client(90)
    check("健康检查", c, "GET", "/health", want=lambda j: f"model={j.get('model')} mock={j.get('mock')} zhihu={j.get('zhihu', {}).get('enabled')}")
    me = check("新访客领一只看山", c, "GET", "/auth/me", want=lambda j: f"kid={j['kid']} login_ready={j['login_ready']}")
    if not me:
        return report()
    K = "/kanshan/me"
    check("看山状态", c, "GET", K, want=lambda j: j.get("life_stage") or j.get("kanshan", {}).get("life_stage") or "ok")
    check("今天来了（第 N 天）", c, "POST", K + "/visit", want=lambda j: f"first_today={j.get('first_today')}")
    check("和看山说话", c, "POST", K + "/chat", {"text": "你好呀"}, want=lambda j: j["reply"]["line"] or f"（{j['reply'].get('action')}，还是蛋，不说话）")
    check("对话历史", c, "GET", K + "/messages?limit=30", want=lambda j: f"{len(j)} 条")
    les = check("课程列表", c, "GET", K + "/lessons", want=lambda j: f"{len(j)} 节")
    if les:
        lid = les[0]["id"]
        check("开课（他先讲错）", c, "POST", f"{K}/lessons/{lid}/start", want=lambda j: str(j)[:60])
        check("你讲给他听", c, "POST", f"{K}/lessons/{lid}/explain", {"text": "冰比水轻，浮在上面像盖子，下面的水不会冻透，鱼就活下来了。"}, want=lambda j: str(j)[:60])
        check("求助图书馆", c, "GET", K + "/library", want=lambda j: f"open={j.get('open')} left={j.get('left')}")
    xp = check("远征地图", c, "GET", K + "/expedition", want=lambda j: f"track={j.get('track')}")
    check("远征定级题", c, "GET", f"{K}/placement/{(xp or {}).get('track', 'phy')}", want=lambda j: f"{len(j['questions'])} 题")
    check("冰窟", c, "GET", K + "/cave", want=lambda j: "ok")
    check("雾海总览", c, "GET", K + "/fogsea", want=lambda j: "ok")
    check("雾海开一局", c, "POST", K + "/fogsea/start", want=lambda j: "ok")
    check("雾海题库", c, "GET", K + "/fogsea/practice?n=4", want=lambda j: f"{len(j['qs'])} 题")
    check("雾海离开", c, "POST", K + "/fogsea/leave", want=lambda j: "ok")
    check("词卡盒", c, "GET", K + "/lang", want=lambda j: "ok")
    st = check("问题街走一段", c, "GET", K + "/street?n=5", want=lambda j: f"zhihu={j['zhihu']} 相遇 {len(j['encounters'])}，帖子 {sum(1 for e in j['encounters'] if e.get('post'))}")
    check("串门开关", c, "GET", K + "/kin/pref", want=lambda j: f"share={j['share']}")
    check("冰钓", c, "GET", K + "/fish", want=lambda j: "ok")
    check("冰钓甩一竿", c, "POST", K + "/fish/cast", {"bait": None}, want=lambda j: (j.get("catch") or {}).get("q") or j.get("care") or "空竿")
    check("海龟汤", c, "GET", K + "/soup", want=lambda j: f"ready={j.get('ready')}")
    s = check("海龟汤开一锅", c, "POST", K + "/soup/start?kind=science", want=lambda j: (j.get("surface") or j.get("title") or str(j))[:50])
    if s:
        check("海龟汤问一句", c, "POST", K + "/soup/ask", {"q": "和温度有关吗？"}, want=lambda j: j.get("a") or j.get("care") or "ok")
    check("极夜推理", c, "GET", K + "/mystery", want=lambda j: f"ready={j.get('ready')}")
    m = check("极夜推理开一案", c, "POST", K + "/mystery/start?kind=science", want=lambda j: (j.get("title") or str(j))[:50])
    if m and m.get("suspects"):
        sid = m["suspects"][0].get("id") or m["suspects"][0].get("sid")
        check("问嫌疑人一句", c, "POST", K + "/mystery/talk", {"sid": sid, "q": "那天晚上你在哪？"}, want=lambda j: j.get("line") or j.get("care") or "ok")
    check("冰原日报", c, "GET", K + "/paper", want=lambda j: (j.get("headline") or j.get("title") or str(j))[:50])
    check("冰湖法庭", c, "GET", K + "/court", want=lambda j: (j.get("title") or j.get("q") or str(j))[:50])
    check("误会博物馆", c, "GET", K + "/museum", want=lambda j: "ok")
    mm = check("热梗来客", c, "GET", K + "/meme", want=lambda j: "有来客" if j.get("visit") else "今天没来")
    check("账本", c, "GET", K + "/ledger", want=lambda j: "ok")
    check("记一笔", c, "POST", K + "/ledger", {"item": "奶茶", "amount": 18, "kind": "out"}, want=lambda j: j.get("say") or "ok")
    check("冰沙漏", c, "GET", K + "/focus", want=lambda j: "ok")
    check("日历", c, "GET", K + "/diary", want=lambda j: "ok")
    check("成长报告", c, "GET", K + "/report", want=lambda j: "ok")
    check("身高记录", c, "GET", K + "/growth", want=lambda j: f"{len(j['history'])} 条")
    check("星图", c, "GET", K + "/starmap", want=lambda j: "ok")
    check("星图·热榜挂到单元", c, "GET", K + "/starmap/hot", want=lambda j: f"off={j.get('off')} {len(j.get('units') or {})} 个单元")
    check("看山的本子", c, "GET", K + "/notebook", want=lambda j: f"{len(j)} 条")
    check("看山的大脑", c, "GET", K + "/brain", want=lambda j: "ok")
    check("他在想什么", c, "GET", K + "/thoughts", want=lambda j: f"{len(j['thoughts'])} 条")
    check("信箱", c, "GET", K + "/mail", want=lambda j: f"{len(j['letters'])} 封，知乎={j['zhihu']['enabled']}")
    check("节日 / 生日", c, "GET", K + "/occasion", want=lambda j: "ok")
    check("改成大人模式", c, "PATCH", K, {"age_mode": "adult"}, want=lambda j: "ok")
    r = call(client(30, False), "GET", "/auth/zhihu/login?next=/")
    rows.append(("知乎登录跳转", "OK" if r.status_code in (302, 307) and ("zhihu.com" in r.headers.get("location", "") or "mock-authorize" in r.headers.get("location", "")) else "FAIL", 0, r.headers.get("location", "")[:60]))

    # 评委通道（?judge=1）那只养好了的看山：只读
    J = "/kanshan/1"
    check("[评委] 状态", c, "GET", J, want=lambda j: "ok")
    check("[评委] 远征", c, "GET", J + "/expedition", want=lambda j: f"track={j.get('track')}")
    check("[评委] 冰窟", c, "GET", J + "/cave", want=lambda j: "ok")
    check("[评委] 信箱", c, "GET", J + "/mail", want=lambda j: f"{len(j['letters'])} 封")
    check("[评委] 本子", c, "GET", J + "/notebook", want=lambda j: f"{len(j)} 条")
    check("[评委] 星图", c, "GET", J + "/starmap", want=lambda j: "ok")
    check("[评委] 日历", c, "GET", J + "/diary", want=lambda j: "ok")
    check("[评委] 博物馆", c, "GET", J + "/museum", want=lambda j: "ok")
    check("[评委] 成长报告", c, "GET", J + "/report", want=lambda j: "ok")
    check("[评委] 海龟汤备好了", c, "GET", J + "/soup", want=lambda j: "备好了" if j.get("ready") or j.get("game") else (_ for _ in ()).throw(ValueError("没备好，点开要现编")))
    check("[评委] 推理备好了", c, "GET", J + "/mystery", want=lambda j: "备好了" if j.get("ready") or j.get("case") else (_ for _ in ()).throw(ValueError("没备好，点开要现编")))
    def _kin(j):
        k = [e for e in j["encounters"] if e.get("kin")]
        if not k:
            raise ValueError("问题街上没碰到别人家的看山")
        return f"碰到 {k[0]['kin']['label']}（学会 {k[0]['kin']['learned']} 课）"
    check("[评委] 问题街碰到串门的", c, "GET", J + "/street?n=5", want=_kin)
    check("[评委] 日报", c, "GET", J + "/paper/peek", want=lambda j: j.get("status"))
    check("[评委] 法庭", c, "GET", J + "/court/peek", want=lambda j: j.get("status"))
    return report()


def report() -> int:
    w = max(len(r[0]) for r in rows) + 2
    for name, st, dt, note in rows:
        print(f"{st:<3} {name:<{w}}{dt:5.1f}s  {note}")
    bad = [r for r in rows if r[1] == "FAIL"]
    slow = [r for r in rows if r[2] > 15]
    print(f"\n{len(rows)} 项：OK {sum(r[1] == 'OK' for r in rows)}，拦下 {sum(r[1] == '拦下' for r in rows)}，FAIL {len(bad)}；超过 15 秒的 {len(slow)} 项")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
