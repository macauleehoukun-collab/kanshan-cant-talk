"""兴趣画像：这个人对什么感兴趣（通用模块，冰钓先用，信箱、冰窟、星图推荐、知乎问题街都能接）。

用户要的是"类似信息茧房"的东西：越钓越懂你。做法：
- 先验：年龄模式给一组起点（幼幼偏动物和吃的，长辈偏身体和历史……），只是起点，很快会被真实行为盖过去。
- 信号（都带时间，按半衰期 14 天衰减，所以兴趣会变）：
    学会的课（学科 → 标签，权重大）、学会的外语词组、和看山聊天里出现的词（关键词表，权重小）、
    冰钓：留下 +、放回去 −、点开看全文 +。
- 排序 rank()：主要按兴趣分抽（softmax，不是只给最高的），另外固定留 15% 给"破茧"——从你很少碰的标签里抽一条，
  而且同一个标签连续出现会降权。茧是你自己织的，但我们开着一扇窗：画像对用户完全透明（profile() 给前端画出来），可以一键清空。
- 时间用 memory.clock（和遗忘曲线同一个时钟，?demo=1 拨快时钟时兴趣也会跟着淡）。
"""
from __future__ import annotations

import datetime as dt
import math
import random

from . import db, memory

SCHEMA = """
create table if not exists interest_signal(
  id integer primary key, kanshan_id integer not null,
  tag text not null, w real not null, source text not null, at text not null);
create index if not exists interest_signal_k on interest_signal(kanshan_id, at);
"""

TAGS: dict[str, str] = {
    "animals": "动物", "physics": "物理", "chemistry": "化学", "biology": "生物", "earth": "天气与地球",
    "space": "星空", "body": "身体", "mind": "心理", "food": "吃的", "language": "语言",
    "history": "历史", "art": "画画与手工", "music": "音乐", "tech": "科技", "life": "生活", "sports": "运动",
}

# 年龄模式的起点（只是起点）
AGE_PRIOR: dict[str, dict[str, float]] = {
    "toddler": {"animals": 1.0, "food": 0.6, "music": 0.5, "body": 0.3, "art": 0.3},
    "kid": {"animals": 0.8, "space": 0.6, "physics": 0.4, "food": 0.4, "art": 0.3, "earth": 0.3},
    "teen": {"tech": 0.6, "space": 0.5, "mind": 0.4, "sports": 0.4, "music": 0.4, "physics": 0.3},
    "adult": {"tech": 0.4, "mind": 0.4, "life": 0.4, "history": 0.3, "food": 0.3, "earth": 0.2},
    "elder": {"body": 0.7, "history": 0.6, "life": 0.5, "food": 0.4, "earth": 0.3},
}
SUBJECT_TAG = {"物理": "physics", "化学": "chemistry", "生物": "biology", "地球科学": "earth", "地理": "earth"}

# 聊天里出现这些字，就算对这个标签有一点兴趣
KEYWORDS: dict[str, list[str]] = {
    "animals": ["狐狸", "熊", "猫", "狗", "鸟", "鱼", "企鹅", "海豹", "鲸", "动物", "兔"],
    "physics": ["受力", "速度", "重力", "温度", "光", "电", "磁", "声音", "物理"],
    "chemistry": ["盐", "化学", "溶解", "元素", "分子", "反应", "酸", "碱"],
    "biology": ["细胞", "植物", "生物", "进化", "基因", "花"],
    "earth": ["雪", "冰", "天气", "下雨", "风", "地震", "火山", "海", "冷", "热"],
    "space": ["星星", "月亮", "太阳", "宇宙", "极光", "行星", "火星", "银河"],
    "body": ["睡觉", "生病", "身体", "医生", "健康", "疼", "累", "运动后"],
    "mind": ["开心", "难过", "焦虑", "压力", "朋友", "孤独", "心情", "害怕"],
    "food": ["吃", "饭", "好吃", "做菜", "甜", "饿", "零食"],
    "language": ["英语", "日语", "单词", "外语", "怎么说"],
    "history": ["古代", "历史", "朝代", "以前的人", "皇帝"],
    "art": ["画", "颜色", "手工", "设计", "照片"],
    "music": ["歌", "音乐", "唱", "钢琴", "吉他"],
    "tech": ["电脑", "手机", "编程", "代码", "机器人", "AI", "游戏"],
    "life": ["上班", "上学", "考试", "搬家", "旅行", "钱", "做家务"],
    "sports": ["跑步", "足球", "篮球", "游泳", "滑雪", "比赛"],
}

HALF_LIFE_DAYS = 14.0
EXPLORE = 0.15


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _now(kid: int) -> dt.datetime:
    return memory.clock(kid)


def signal(kid: int, tags: list[str], w: float, source: str) -> None:
    tags = [t for t in tags if t in TAGS]
    if not tags:
        return
    at = _now(kid).isoformat(timespec="seconds")
    with db.conn() as c:
        c.executemany("insert into interest_signal(kanshan_id, tag, w, source, at) values(?,?,?,?,?)",
                      [(kid, t, w / len(tags) ** 0.5, source, at) for t in tags])


def tags_in(text: str) -> list[str]:
    return [t for t, kws in KEYWORDS.items() if any(k in text for k in kws)]


def signal_text(kid: int, text: str, source: str = "chat", w: float = 0.25) -> list[str]:
    tags = tags_in(text)
    signal(kid, tags, w, source)
    return tags


def _decay(at: str, now: dt.datetime) -> float:
    try:
        t = dt.datetime.fromisoformat(at)
        if t.tzinfo is None:
            t = t.replace(tzinfo=dt.timezone.utc)
        if now.tzinfo is None:
            now = now.replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return 1.0
    days = max(0.0, (now - t).total_seconds() / 86400)
    return 0.5 ** (days / HALF_LIFE_DAYS)


def scores(kid: int) -> dict[str, float]:
    """每个标签的兴趣分：起点 + 学会的课 + 外语 + 所有信号（都随时间淡）"""
    st = db.get_state(kid)
    age = (st[1].get("age_mode") if st else None) or "adult"
    out = {t: 0.0 for t in TAGS}
    for t, w in AGE_PRIOR.get(age, {}).items():
        out[t] += w
    now = _now(kid)
    with db.conn() as c:
        rows = c.execute("select tag, w, at from interest_signal where kanshan_id=?", (kid,)).fetchall()
        try:
            learned = c.execute("select lesson_id, learned_at from lesson_progress where kanshan_id=? and learned_at is not null",
                                (kid,)).fetchall()
        except Exception:
            learned = []
        try:
            decks = c.execute("select learned_at from lang_progress where kanshan_id=? and learned_at is not null", (kid,)).fetchall()
        except Exception:
            decks = []
    for r in rows:
        out[r["tag"]] = out.get(r["tag"], 0) + r["w"] * _decay(r["at"], now)
    from .lesson import LESSONS  # 避免循环引用
    for r in learned:
        L = LESSONS.get(r["lesson_id"])
        t = SUBJECT_TAG.get(L["subject"]) if L else None
        if t:
            out[t] += 0.6 * _decay(r["learned_at"], now)
    for r in decks:
        out["language"] += 0.5 * _decay(r["learned_at"], now)
    return {t: max(-1.0, v) for t, v in out.items()}


def profile(kid: int) -> dict:
    """给前端看的画像：前几名标签 + 茧有多厚（前三名占了多少）"""
    sc = scores(kid)
    pos = {t: v for t, v in sc.items() if v > 0.01}
    tot = sum(pos.values()) or 1.0
    top = sorted(pos.items(), key=lambda x: -x[1])
    share3 = sum(v for _, v in top[:3]) / tot
    return {"tags": [{"tag": t, "name": TAGS[t], "w": round(v / tot, 3)} for t, v in top[:8]],
            "focus": round(share3, 2), "explore": EXPLORE}


def reset(kid: int) -> None:
    with db.conn() as c:
        c.execute("delete from interest_signal where kanshan_id=?", (kid,))


def item_score(sc: dict[str, float], tags: list[str]) -> float:
    if not tags:
        return 0.0
    return sum(sc.get(t, 0.0) for t in tags) / len(tags) ** 0.5


def rank(kid: int, items: list[dict], k: int = 1, recent_tags: list[str] | None = None,
         rng: random.Random | None = None, explore: float = EXPLORE) -> list[dict]:
    """从 items（每个有 tags）里挑 k 个：大多按兴趣抽，少数"破茧"。返回的每项带 why（interest / explore）和 tag"""
    rng = rng or random.Random()
    sc = scores(kid)
    pool = list(items)
    out: list[dict] = []
    recent = list(recent_tags or [])
    while pool and len(out) < k:
        if rng.random() < explore:
            # 破茧：从分最低的那一半里随便拿一个
            pool.sort(key=lambda it: item_score(sc, it.get("tags", [])))
            pick = rng.choice(pool[: max(1, len(pool) // 2)])
            why = "explore"
        else:
            ws = []
            for it in pool:
                s = item_score(sc, it.get("tags", []))
                # 同一个标签连着出现，降一点（茧不要太厚）
                s -= 0.35 * sum(1 for t in it.get("tags", []) if t in recent[-3:])
                ws.append(math.exp(s / 0.35))
            tot = sum(ws)
            x = rng.random() * tot
            pick = pool[-1]
            for it, w in zip(pool, ws):
                x -= w
                if x <= 0:
                    pick = it
                    break
            why = "interest"
        pool.remove(pick)
        best = max(pick.get("tags", []) or [""], key=lambda t: sc.get(t, 0.0))
        out.append({**pick, "why": why, "tag": best, "tag_name": TAGS.get(best, "")})
        recent.extend(pick.get("tags", []))
    return out
