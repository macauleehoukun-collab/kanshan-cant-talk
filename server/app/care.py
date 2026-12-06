"""照顾他（12-06，用户反馈"养成有点少、没什么互动"）：点看山 → 摸摸头 / 喂一条鱼 / 陪他玩。

- 不调模型（台词写好的，不花钱、秒回），每样每天有次数（喂饱了就不吃了），攒"亲密度"。
- 亲密度分四档：陌生 → 熟悉 → 亲近 → 形影不离；越亲台词越不一样。
- 他自己的动作（act）交给前端现有的动作表：ears_up / tail_curl / tilt / jump / point / tug。
"""
from __future__ import annotations

import datetime as dt
import random

from . import db

SCHEMA = """
create table if not exists care_day(kid integer not null, day text not null, act text not null, n integer not null default 0,
  primary key(kid, day, act));
create table if not exists care_bond(kid integer primary key, bond integer not null default 0, updated_at text);
"""

CAPS = {"pet": 6, "feed": 3, "play": 3}
GAIN = {"pet": 1, "feed": 2, "play": 2}
LEVELS = [(0, "陌生"), (8, "熟悉"), (25, "亲近"), (60, "形影不离")]

# 每样：[生分时说的, 熟了以后说的]；{name} 是你的名字
LINES = {
    "pet": [
        [("……耳朵别碰。好吧，就一下。", "ears_down"), ("你手有点凉。", "tilt"), ("我还在想事情呢。", "tilt")],
        [("再往左一点。对，就那儿。", "tail_curl"), ("{name}的手是暖的。", "ears_up"), ("我要是有尾巴毛炸开，那是舒服的意思。", "tail_curl"),
         ("我闭上眼睛了，你别走。", "tail_curl")],
    ],
    "feed": [
        [("是鱼。……我先闻一闻。", "tilt"), ("你从哪儿弄来的？冰钓桶那边？", "ears_up"), ("谢谢。我会慢慢吃。", "tail_curl")],
        [("鳕鱼！你记得我喜欢这个。", "jump"), ("我留一半给燕鸥小姐。……算了，她自己会抓。", "tail_curl"),
         ("吃饱了才有力气长个子。", "ears_up"), ("{name}，你也吃了吗？", "tilt")],
    ],
    "play": [
        [("玩什么？……踢冰块？我试试。", "tilt"), ("你先来，我看着学。", "ears_up"), ("我跑不快，但我不怕摔。", "jump")],
        [("这次换我当守门员！", "jump"), ("再来一局，我差一点就赢了。", "jump"), ("北极熊说我最近脚法有长进。", "tail_curl"),
         ("跟你玩比跟海豹玩有意思。别告诉海豹。", "ears_up")],
    ],
}
FULL = {
    "pet": [("今天摸够啦，毛都要摸平了。", "tail_curl"), ("我去整理一下毛，明天再来。", "tilt")],
    "feed": [("吃不下了……肚子圆了。明天再喂我吧。", "tail_curl"), ("再吃就游不动了。", "tilt")],
    "play": [("我玩累了，想趴一会儿。", "tail_curl"), ("今天先到这，明天你还来吗？", "tilt")],
}
LEVEL_UP = {
    "熟悉": "……我好像，记住你的样子了。",
    "亲近": "你来的时候，我老远就认出你的脚步声了。",
    "形影不离": "以后你去哪儿，我都想跟着。",
}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _level(bond: int) -> tuple[str, int | None]:
    name, nxt = LEVELS[0][1], None
    for i, (need, n) in enumerate(LEVELS):
        if bond >= need:
            name = n
            nxt = LEVELS[i + 1][0] if i + 1 < len(LEVELS) else None
    return name, nxt


def view(kid: int) -> dict:
    day = dt.date.today().isoformat()
    with db.conn() as c:
        r = c.execute("select bond from care_bond where kid=?", (kid,)).fetchone()
        used = dict(c.execute("select act, n from care_day where kid=? and day=?", (kid, day)).fetchall())
    bond = r[0] if r else 0
    level, nxt = _level(bond)
    return {"bond": bond, "level": level, "next": nxt, "levels": [n for _, n in LEVELS],
            "left": {a: max(0, cap - used.get(a, 0)) for a, cap in CAPS.items()}}


def do(kid: int, act: str, name: str = "你") -> dict:
    if act not in CAPS:
        raise ValueError("不认识这个动作。")
    day = dt.date.today().isoformat()
    before = view(kid)
    if before["left"][act] <= 0:
        line, action = random.choice(FULL[act])
        return {**before, "line": line, "action": action, "gain": 0, "up": None}
    with db.conn() as c:
        c.execute("insert into care_day(kid, day, act, n) values(?,?,?,1) on conflict(kid, day, act) do update set n=n+1", (kid, day, act))
        c.execute("insert into care_bond(kid, bond, updated_at) values(?,?,?) on conflict(kid) do update set bond=bond+excluded.bond, updated_at=excluded.updated_at",
                  (kid, GAIN[act], dt.datetime.now().isoformat(timespec="seconds")))
    after = view(kid)
    close = 1 if after["bond"] >= LEVELS[1][0] else 0
    line, action = random.choice(LINES[act][close])
    up = after["level"] if after["level"] != before["level"] else None
    if up:
        line, action = LEVEL_UP[up], "jump"
    return {**after, "line": line.replace("{name}", name or "你"), "action": action, "gain": GAIN[act], "up": up}
