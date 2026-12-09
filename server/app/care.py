"""照顾他（12-06，用户反馈"养成有点少、没什么互动"）：点看山 → 摸摸头 / 喂一条鱼 / 陪他玩。

- 不调模型（台词写好的，不花钱、秒回），每样每天有次数（喂饱了就不吃了），攒"亲密度"。
- 亲密度分四档：陌生 → 熟悉 → 亲近 → 形影不离；越亲台词越不一样。
- 他自己的动作（act）交给前端现有的动作表：ears_up / tail_curl / tilt / jump / point / tug。

**口袋（12-07，用户："互动道具没法通过闯关获得，多搞点获取渠道"）**：
喂鱼、陪玩每天有几次"今天的份"；用完了，就从口袋里拿你在别处攒的鱼和玩具（不限次数）。
口袋里的东西从各个玩法来，每次都给、可以重复拿：闯关每过一关（冰晶几颗就几条鱼，3 颗或大考再给玩具）、
雾海和冰窟每走一趟、冰钓留下一条、教会一课、外语课、读报、复习、法庭、专注……（diary.LOOT）。
"""
from __future__ import annotations

import datetime as dt
import random

from . import db

SCHEMA = """
create table if not exists care_day(kid integer not null, day text not null, act text not null, n integer not null default 0,
  primary key(kid, day, act));
create table if not exists care_bond(kid integer primary key, bond integer not null default 0, updated_at text);
create table if not exists care_bag(kid integer primary key, fish integer not null default 0, toy integer not null default 0);
"""
BAG_OF = {"feed": "fish", "play": "toy"}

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
# 从口袋里拿出来的（你在别处攒的）
FROM_BAG = {
    "feed": [("这条是你闯关带回来的？闻着有冰湖的味道。", "ears_up"), ("口袋里还有鱼？你什么时候钓的。", "tilt"),
             ("这条好大。我分你一半。……你不吃鱼啊。", "tail_curl")],
    "play": [("这是北极熊那儿赢来的？我们玩。", "jump"), ("新玩具。我先研究一下怎么玩。", "tilt"), ("你扔，我接。", "jump")],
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


def bag(kid: int) -> dict:
    with db.conn() as c:
        r = c.execute("select fish, toy from care_bag where kid=?", (kid,)).fetchone()
    return {"fish": r[0], "toy": r[1]} if r else {"fish": 0, "toy": 0}


def give(kid: int, fish: int = 0, toy: int = 0) -> dict:
    """往口袋里放东西；返回实际放进去的"""
    fish, toy = max(0, int(fish)), max(0, int(toy))
    if fish or toy:
        with db.conn() as c:
            c.execute("insert into care_bag(kid, fish, toy) values(?,?,?) on conflict(kid) do update set fish=fish+excluded.fish, toy=toy+excluded.toy",
                      (kid, fish, toy))
    return {"fish": fish, "toy": toy}


def give_safe(kid: int, fish: int = 0, toy: int = 0) -> dict:
    """别的玩法结算时调：出了错也不能影响那边的结算"""
    try:
        return give(kid, fish, toy)
    except Exception:  # noqa: BLE001
        return {"fish": 0, "toy": 0}


def loot_text(g: dict) -> str | None:
    parts = [f"{g['fish']} 条鱼" if g.get("fish") else "", f"{g['toy']} 个玩具" if g.get("toy") else ""]
    parts = [p for p in parts if p]
    return f"口袋里多了{'、'.join(parts)}：回冰屋点看山，就能喂他、陪他玩" if parts else None


def view(kid: int) -> dict:
    day = dt.date.today().isoformat()
    with db.conn() as c:
        r = c.execute("select bond from care_bond where kid=?", (kid,)).fetchone()
        used = dict(c.execute("select act, n from care_day where kid=? and day=?", (kid, day)).fetchall())
    bond = r[0] if r else 0
    level, nxt = _level(bond)
    b = bag(kid)
    free = {a: max(0, cap - used.get(a, 0)) for a, cap in CAPS.items()}
    left = dict(free)
    for a, k in BAG_OF.items():
        left[a] = free[a] + b[k]  # 口袋里攒多少就能用多少（12-07 用户：不需要限制）
    return {"bond": bond, "level": level, "next": nxt, "levels": [n for _, n in LEVELS],
            "left": left, "free": free, "bag": b}


def do(kid: int, act: str, name: str = "你") -> dict:
    if act not in CAPS:
        raise ValueError("不认识这个动作。")
    day = dt.date.today().isoformat()
    before = view(kid)
    if before["left"][act] <= 0:
        line, action = random.choice(FULL[act])
        return {**before, "line": line, "action": action, "gain": 0, "up": None}
    from_bag = before["free"][act] <= 0
    with db.conn() as c:
        if from_bag:
            k = BAG_OF[act]
            c.execute(f"update care_bag set {k}={k}-1 where kid=? and {k}>0", (kid,))
        c.execute("insert into care_day(kid, day, act, n) values(?,?,?,1) on conflict(kid, day, act) do update set n=n+1", (kid, day, act))
        c.execute("insert into care_bond(kid, bond, updated_at) values(?,?,?) on conflict(kid) do update set bond=bond+excluded.bond, updated_at=excluded.updated_at",
                  (kid, GAIN[act], dt.datetime.now().isoformat(timespec="seconds")))
    after = view(kid)
    close = 1 if after["bond"] >= LEVELS[1][0] else 0
    line, action = random.choice(FROM_BAG[act] if from_bag else LINES[act][close])
    up = after["level"] if after["level"] != before["level"] else None
    if up:
        line, action = LEVEL_UP[up], "jump"
    return {**after, "line": line.replace("{name}", name or "你"), "action": action, "gain": GAIN[act], "up": up, "from_bag": from_bag}
