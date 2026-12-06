"""看山自己想学的（养成：他不只是等你教，也会自己冒出问题）。

每天（看山的时钟）他从远征地图上**已经开放、还没开始**的关里挑一个"一直在想的"，写在纸条上钉到冰屋墙上的地图边。
点地图直接翻到那条线，那一关挂着"他想学"。开始讲了，纸条就收走（那一关不再是"开放"）。

挑哪一个，看真东西：
- 你刚教会他的课同一片地方的另一个问题（"弄懂了湖底的鱼，又想到……"）；
- 他去过雾海（看过海冰、冰山、极光）；
- 季节（看山时钟的月份：冬天雪和黑夜，夏天苔原化水）；
- 你的兴趣画像（interest.scores，按学科对上标签）。
同一天固定，刷新不换。没有开放的关就不写。不调模型。
"""

from __future__ import annotations

import random

from . import db, diary, expedition, interest
from .lesson import LESSONS

# 雾海上见过的东西会勾起的问题
SEA = {"aurora_light", "polar_night", "iceberg_tip", "iceberg_fresh", "iceberg_blue", "seal_breath", "sea_ice", "sea_salt"}
WINTER = {"snow_white", "white_breath", "polar_night", "lake_fish", "salt_ice"}
SUMMER = {"permafrost", "tundra_plants", "tern_feet"}


def _ask(title: str) -> str:
    t = title.rstrip("？?。 ")
    return t + "？"


def _seen_sea(kid: int) -> bool:
    with db.conn() as c:
        if not c.execute("select 1 from sqlite_master where type='table' and name='fogsea_history'").fetchone():
            return False
        return bool(c.execute("select 1 from fogsea_history where kanshan_id=? limit 1", (kid,)).fetchone())


def _learned(kid: int) -> list[str]:
    with db.conn() as c:
        if not c.execute("select 1 from sqlite_master where type='table' and name='lesson_progress'").fetchone():
            return []
        return [r[0] for r in c.execute(
            "select lesson_id from lesson_progress where kanshan_id=? and learned_at is not null order by learned_at desc", (kid,))]


def now(kid: int) -> dict | None:
    st = db.get_state(kid)
    if not st:
        return None
    t = diary._now(kid)
    rng = random.Random(f"wish:{kid}:{t.date().isoformat()}")
    opened: list[tuple[str, str]] = []  # (track, lesson)
    for tr in expedition.TRACKS:
        v = expedition.track_view(kid, tr["id"])
        opened += [(tr["id"], lv["id"]) for lv in v["levels"] if lv["status"] == "open" and lv["id"] in LESSONS]
    if not opened:
        return None

    learned = _learned(kid)
    last = LESSONS.get(learned[0]) if learned else None
    sea = _seen_sea(kid)
    month = t.month
    season = WINTER if month in (11, 12, 1, 2, 3) else SUMMER if month in (6, 7, 8) else set()
    sc = interest.scores(kid)

    best: list[tuple[float, str, str, str]] = []
    for track, lid in opened:
        L = LESSONS[lid]
        w = 1.0 + 2.0 * sc.get(interest.SUBJECT_TAG.get(L["subject"], ""), 0.0)
        cue = ""
        if last and L.get("chapter") == last.get("chapter"):
            w += 3
            cue = f"弄懂了{last['title'].rstrip('？?')}，我又想到一个："
        elif sea and lid in SEA:
            w += 2
            cue = "在雾海上漂的时候我就在想："
        elif lid in season:
            w += 1.5
            cue = "窗外下着雪，我一直在想：" if month in (11, 12, 1, 2, 3) else "外面的雪化了，我一直在想："
        best.append((w * (0.6 + rng.random()), track, lid, cue))
    best.sort(reverse=True)
    _, track, lid, cue = best[0]
    L = LESSONS[lid]
    q = _ask(L["title"])
    return {"lesson": lid, "track": track, "title": L["title"], "note": q, "say": (cue or "我一直在想：") + q}
