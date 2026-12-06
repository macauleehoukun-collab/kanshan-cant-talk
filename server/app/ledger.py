"""账本 = 算术课（IDEAS 第五节"账本"）。

冰屋墙角一本小账本。你记一笔（买了什么、多少钱、花的还是进的），**看山来算**今天一共花了多少。
他有时候会算错——是小孩真会犯的错：忘了进位、小数点挪错一位、漏加了刚才那一笔。
你点"算错了"，他重算、说清楚错在哪；你没发现、点了"对"，他自己会回过头来改（不留错账）。
**账上存的永远是真数**；看山说的数只是他"算出来的"。
月底（或者随时）他用学会的百分比做个小结："这个月吃的花了 42%"。

金额一律存"分"（整数），不让浮点数把账算歪。
"""

from __future__ import annotations

import datetime as dt
import random

from . import db, diary

SCHEMA = """
create table if not exists ledger (
  id integer primary key autoincrement,
  kanshan_id integer not null,
  day text not null,
  item text not null,
  cents integer not null,
  kind text not null default 'out',
  at text not null
);
create table if not exists ledger_claim (
  id integer primary key autoincrement,
  kanshan_id integer not null,
  day text not null,
  claimed integer not null,
  truth integer not null,
  slip text not null default '',
  status text not null default 'open'
);
"""

# 他学算术的进度：前几笔多半算对，偶尔错；不会每次都错（那就不好玩了）
SLIP_RATE = 0.3

CATS = [
    ("吃的", ["饭", "餐", "面", "奶茶", "咖啡", "外卖", "零食", "菜", "水果", "面包", "早饭", "午饭", "晚饭", "饮料", "鱼", "肉", "蛋糕", "米", "粉", "包子", "饺子", "火锅", "烧烤", "牛奶", "茶"]),
    ("路上", ["地铁", "公交", "打车", "车", "油", "高铁", "火车", "机票", "停车", "单车"]),
    ("学习", ["书", "课", "本子", "笔", "文具", "资料", "会员", "打印"]),
    ("家里", ["房租", "水电", "电费", "水费", "燃气", "话费", "网费", "物业", "日用", "纸巾", "洗"]),
    ("玩", ["电影", "游戏", "门票", "唱歌", "旅游", "玩具", "演出"]),
]


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _today(kid: int) -> str:
    return diary._day(diary._now(kid))


def yuan(cents: int) -> str:
    """看山读数：整数不带小数点，有零头最多两位"""
    s = f"{abs(cents) / 100:.2f}".rstrip("0").rstrip(".")
    return ("-" if cents < 0 else "") + s


def cat_of(item: str) -> str:
    for name, kws in CATS:
        if any(k in item for k in kws):
            return name
    return "别的"


def _entries(kid: int, prefix: str) -> list[dict]:
    with db.conn() as c:
        rows = c.execute("select id, day, item, cents, kind, at from ledger where kanshan_id=? and day like ? order by id desc",
                         (kid, prefix + "%")).fetchall()
    return [{"id": r[0], "day": r[1], "item": r[2], "cents": r[3], "kind": r[4], "at": r[5]} for r in rows]


def _slip(truth: int, last: int, n_today: int, rng: random.Random) -> tuple[int, str]:
    """看山可能犯的错：返回 (他说的数, 错在哪)；没错就是 (truth, "")"""
    if rng.random() >= SLIP_RATE or truth <= 0:
        return truth, ""
    options = []
    prev = truth - last
    # 忘了进位：把两个数的个位（元）相加有进位时，少进一个 10
    if prev > 0 and (prev // 100) % 10 + (last // 100) % 10 >= 10:
        options.append((truth - 1000, "carry"))
    # 小数点挪错一位：有零头时，把零头当成元
    if truth % 100:
        options.append((truth - truth % 100 + (truth % 100) * 10, "decimal"))
    # 漏了刚才那一笔（今天不止一笔时）
    if n_today >= 2:
        options.append((prev, "forgot"))
    if not options:
        return truth, ""
    claimed, why = rng.choice(options)
    return (claimed, why) if claimed != truth and claimed >= 0 else (truth, "")


SLIP_SAY = {
    "carry": "啊……我忘了进位。个位加起来满十了，要往前进一。",
    "decimal": "小数点我挪错了一位。角和分，我看成元了。",
    "forgot": "我漏了刚才那一笔，只加了前面的。",
}


def add(kid: int, item: str, amount: float, kind: str = "out", rng: random.Random | None = None) -> dict:
    item = (item or "").strip()[:24]
    if not item:
        raise ValueError("写一下是什么吧。")
    if kind not in ("out", "in"):
        raise ValueError("是花出去的，还是进来的？")
    try:
        cents = round(float(amount) * 100)
    except (TypeError, ValueError):
        raise ValueError("钱数看不懂。写个数字就行，比如 12.5。") from None
    if cents <= 0 or cents > 10_000_000:
        raise ValueError("钱数不太对。写一个大于 0 的数。")
    rng = rng or random.Random()
    day = _today(kid)
    now = dt.datetime.now().isoformat(timespec="seconds")
    with db.conn() as c:
        c.execute("insert into ledger(kanshan_id, day, item, cents, kind, at) values(?,?,?,?,?,?)", (kid, day, item, cents, kind, now))
    diary.log(kid, "ledger", item)
    today = [e for e in _entries(kid, day) if e["kind"] == "out"]
    truth = sum(e["cents"] for e in today)
    if kind == "in":
        claim = None
        say = f"进账 {yuan(cents)} 元。我记在右边那一栏了。"
    else:
        claimed, why = _slip(truth, cents, len(today), rng)
        with db.conn() as c:
            cid = c.execute("insert into ledger_claim(kanshan_id, day, claimed, truth, slip) values(?,?,?,?,?)",
                            (kid, day, claimed, truth, why)).lastrowid
        claim = {"id": cid, "total": claimed, "text": yuan(claimed)}
        say = f"今天一共花了 {yuan(claimed)} 元。我算得对吗？" if len(today) > 1 else f"今天花了 {yuan(claimed)} 元。对吗？"
    return {"say": say, "claim": claim, **view(kid)}


def check(kid: int, claim_id: int, ok: bool) -> dict:
    """你说他算得对 / 不对。返回 {right（你说得对不对）, say}"""
    with db.conn() as c:
        r = c.execute("select claimed, truth, slip, status from ledger_claim where id=? and kanshan_id=?", (claim_id, kid)).fetchone()
    if not r:
        raise ValueError("这一笔找不到了。")
    claimed, truth, why, status = r
    wrong = claimed != truth
    if status != "open":
        return {"right": True, "say": "这一笔已经对过了。", **view(kid)}
    if not ok and wrong:
        say = f"{SLIP_SAY.get(why, '我重算了一遍。')}是 {yuan(truth)} 元。谢谢你。"
        st, right = "caught", True
    elif not ok and not wrong:
        say = f"我又一笔一笔加了一遍……还是 {yuan(truth)} 元呀。你再看看？"
        st, right = "fine", False
    elif ok and wrong:
        say = f"等等……{SLIP_SAY.get(why, '我好像算错了。')}应该是 {yuan(truth)} 元。差点就记错了。"
        st, right = "self", False
    else:
        say = "好。我记下了。"
        st, right = "fine", True
    with db.conn() as c:
        c.execute("update ledger_claim set status=? where id=?", (st, claim_id))
    return {"right": right, "say": say, **view(kid)}


def view(kid: int) -> dict:
    """这个月的账：每一笔、今天 / 这个月花了多少、按类分的百分比、看山的小结、他被你抓到算错几次"""
    day = _today(kid)
    month = day[:7]
    es = _entries(kid, month)
    out = [e for e in es if e["kind"] == "out"]
    month_out = sum(e["cents"] for e in out)
    month_in = sum(e["cents"] for e in es if e["kind"] == "in")
    today_out = sum(e["cents"] for e in out if e["day"] == day)
    by: dict[str, int] = {}
    for e in out:
        by[cat_of(e["item"])] = by.get(cat_of(e["item"]), 0) + e["cents"]
    cats = sorted(({"name": k, "cents": v, "pct": round(v * 100 / month_out) if month_out else 0} for k, v in by.items()),
                  key=lambda x: -x["cents"])
    with db.conn() as c:
        caught = c.execute("select count(*) from ledger_claim where kanshan_id=? and status='caught'", (kid,)).fetchone()[0]
    return {
        "month": month,
        "today": day,
        "entries": [{**e, "cat": cat_of(e["item"]), "text": yuan(e["cents"])} for e in es[:200]],
        "today_out": yuan(today_out),
        "month_out": yuan(month_out),
        "month_in": yuan(month_in),
        "cats": cats,
        "summary": _summary(cats, len(out)),
        "caught": caught,
    }


def _summary(cats: list[dict], n: int) -> str:
    """看山用百分比做的小结（人写的句式）"""
    if n < 3 or not cats:
        return "再记几笔，我就能算这个月的钱都花到哪儿去了。"
    top = cats[0]
    p = top["pct"]
    near = "一大半" if p >= 60 else "差不多一半" if p >= 45 else "三分之一多" if p >= 33 else "四分之一左右" if p >= 22 else "一小部分"
    return f"这个月{top['name']}花得最多，占 {p}%——{near}。"
