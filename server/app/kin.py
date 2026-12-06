"""串门（计划书 11.1，用户 12-05："串门那些功能如果你有能力的话就去做"）：别人家的看山。

不做实时联机，异步的：你的看山在问题街上走，会碰到别的用户家的看山（每天最多一次）。
- 停下来聊一会儿：两只看山的一小段对话（模型写，带一次小分歧、结尾互送一样东西）。
- 对方学会了、你还没教过的一课，你家看山带回来，问你"……这个，你会吗。"——点一下就去远征地图上教他。
- 你可以托他带一句话；对方的看山回家给他主人写信（信箱里），话一起带到。

隐私（计划书 11.3）：只分享生命阶段、性格、学会的课名。你讲课的原话、聊天记录、名字、知乎昵称都不出门。
对方用"N 号冰屋的看山"称呼。设置里能关掉（关了就不出门，也不会被碰到）。
幼幼、小朋友、少年模式不和真人的看山串门（计划书：小朋友只和 NPC，少年默认只和好友——我们没有好友系统，先不开）。
"""
from __future__ import annotations

import json
import random
import re

from . import db, traits
from .config import settings
from .llm import LLMError, chat_json
from .persona.engine import _CRISIS, _PII
from .persona.stages import STAGE_HEIGHT, STAGE_NAME

SCHEMA = """
create table if not exists kin_pref(kanshan_id integer primary key, share integer not null default 1);
create table if not exists kin_meet(
  id integer primary key autoincrement, kanshan_id integer not null, host_kid integer not null, day text not null,
  data text, status text not null default 'met', note text, created_at text not null,
  unique(kanshan_id, day));
"""

OPEN_MODES = ("adult", "elder")
GIFTS = ["一颗冰晶", "一片雪鸮的羽毛", "一小块盐结晶", "一张北极的明信片", "一片鳕鱼鳞", "一枚冻住的小石子",
         "半块鱼干", "一根冰柱", "一片柳叶", "一团驯鹿毛", "一个空的海螺壳", "一颗圆圆的雪球"]
SPATS = ["下雪天出门要不要戴围巾", "极光是绿的好看还是紫的好看", "冰屋的窗户开大一点好还是小一点好", "鱼干要不要留到明天再吃",
         "走路的时候该看天还是看路", "雪是新下的软还是踩过的软"]
HI = ["……你好。", "嗯。你好。", "……你也出来走走？", "你好。"]
BANNED = re.compile(r"AI|人工智能|模型|ChatGPT|DeepSeek|机器人|用户|主人|知乎账号")


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def label(kid: int) -> str:
    return f"{kid} 号冰屋的看山"


def _today(kid: int) -> str:
    from . import diary
    return diary._now(kid).date().isoformat()


def shares(kid: int) -> bool:
    with db.conn() as c:
        r = c.execute("select share from kin_pref where kanshan_id=?", (kid,)).fetchone()
    return True if r is None else bool(r[0])


def set_share(kid: int, on: bool) -> bool:
    with db.conn() as c:
        c.execute("insert into kin_pref(kanshan_id, share) values(?,?) on conflict(kanshan_id) do update set share=excluded.share",
                  (kid, int(on)))
    return on


def _mode(kid: int) -> str:
    s = db.get_state(kid)
    return s[1].get("age_mode", "adult") if s else "adult"


def _learned(kid: int) -> list[str]:
    with db.conn() as c:
        return [r[0] for r in c.execute(
            "select lesson_id from lesson_progress where kanshan_id=? and learned_at is not null order by learned_at", (kid,))]


def _card(kid: int) -> dict:
    """出门带的名片：阶段、性格、学会的课名。不带原话、不带名字"""
    from .lesson import LESSONS
    s = db.get_state(kid)
    assert s
    k = s[0]
    p = traits.profile(kid)
    strong = [t["name"] for t in sorted(p["traits"], key=lambda t: -t["value"])[:2] if t["value"] >= 0.4]
    titles = [LESSONS[l]["title"] for l in _learned(kid) if l in LESSONS]
    return {"kid": kid, "label": label(kid), "stage": STAGE_NAME.get(k["life_stage"], "刚来"),
            "height": STAGE_HEIGHT.get(k["life_stage"], 30), "traits": strong, "learned": titles}


def _host(kid: int, rng: random.Random) -> int | None:
    """今天碰到谁：别的用户家、愿意串门、大人 / 长辈模式的看山；学过东西、而且学了你没学的优先"""
    me = db.get_state(kid)
    if not me:
        return None
    mine = set(_learned(kid))
    with db.conn() as c:
        rows = c.execute(
            "select k.id, k.user_id from kanshan k left join kin_pref p on p.kanshan_id=k.id"
            " where k.id<>? and k.user_id<>? and coalesce(p.share,1)=1", (kid, me[0]["user_id"])).fetchall()
        met = {r[0] for r in c.execute("select host_kid from kin_meet where kanshan_id=? order by id desc limit 5", (kid,))}
    scored = []
    for r in rows:
        hk = r[0]
        if _mode(hk) not in OPEN_MODES:
            continue
        theirs = set(_learned(hk))
        if not theirs:
            continue
        new = len(theirs - mine)
        scored.append((new > 0, hk not in met, hk != db.DEMO_KANSHAN_ID, rng.random(), hk))
    if not scored:
        return None
    scored.sort(reverse=True)
    return scored[0][-1]


def encounter(kid: int, rng: random.Random) -> dict | None:
    """问题街上要不要放一只别人家的看山：今天还没聊过、两边都愿意、模式允许"""
    if _mode(kid) not in OPEN_MODES or not shares(kid):
        return None
    day = _today(kid)
    with db.conn() as c:
        r = c.execute("select host_kid, status from kin_meet where kanshan_id=? and day=?", (kid, day)).fetchone()
    # 聊过了今天就不再碰见；评委通道那只看山是大家共用的，第一个评委聊完，后面的人照样碰得到（看到的是同一段）
    if r and r["status"] != "met" and kid != db.DEMO_KANSHAN_ID:
        return None
    host = r["host_kid"] if r else _host(kid, rng)
    if host is None:
        return None
    if not r:
        with db.conn() as c:
            c.execute("insert or ignore into kin_meet(kanshan_id, host_kid, day, created_at) values(?,?,?,?)", (kid, host, day, db.now()))
    card = _card(host)
    return {"animal": "kin", "name": card["label"], "hi": rng.choice(HI), "ks_hi": "……你好。",
            "kin": {"id": host, "label": card["label"], "stage": card["stage"], "height": card["height"],
                    "learned": len(card["learned"])}}


SYSTEM = """你在写一小段对话：两只小北极狐在雪路上碰到了。它们都是刘看山，性格底色一样——内向、诚实、想法多但很少说出口、温和、不讨好。
- 「me」：{me_stage}（{me_h} 厘米），学会过：{me_learned}；性格里比较明显的：{me_traits}
- 「host」：{host_stage}（{host_h} 厘米），学会过：{host_learned}；性格里比较明显的：{host_traits}
要求：
1. lines：6 到 8 句，me 和 host 轮流说（可以有一处同一个连说两句），每句不超过 26 个字。口语、短，像两个话少的小孩，可以有"……"。
2. 中间有一次小分歧：{spat}。不吵架，各说各的理由，最后不一定谁对。
{teach}3. 最后两句互送东西：先是 me 把「{gift_out}」给 host（这句里要写出「{gift_out}」），再是 host 回送「{gift_in}」（这句里要写出「{gift_in}」）。
4. ask：{ask_rule}。ask 不放进 lines 里，lines 里也不要出现"你会吗"。
不要提到 AI、模型、用户、主人、账号；不要出现任何人名；不要说教。只输出 JSON：
{{"lines":[{{"who":"host","t":""}},{{"who":"me","t":""}}],"ask":"","host_letter":"host 回家以后写给家里人的两三句话：今天在路上碰到了谁、聊了什么、收到了什么，不超过 70 字"}}"""


def _valid(d: dict, need_ask: bool, gifts: tuple[str, str] | None = None) -> bool:
    try:
        lines = d["lines"]
        if not 5 <= len(lines) <= 9:
            return False
        whos = {x["who"] for x in lines}
        if whos != {"me", "host"}:
            return False
        for x in lines:
            t = str(x["t"]).strip()
            if not t or len(t) > 40 or BANNED.search(t):
                return False
        if need_ask and (not str(d.get("ask") or "").strip() or len(str(d["ask"])) > 40 or BANNED.search(str(d["ask"]))):
            return False
        if gifts:
            g_out, g_in = gifts
            if not any(x["who"] == "me" and g_out[-2:] in str(x["t"]) for x in lines[-3:]):
                return False
            if not any(x["who"] == "host" and g_in[-2:] in str(x["t"]) for x in lines[-3:]):
                return False
        if any("你会吗" in str(x["t"]) for x in lines):
            return False
        hl = str(d.get("host_letter") or "")
        return 6 <= len(hl) <= 120 and not BANNED.search(hl)
    except (KeyError, TypeError):
        return False


def _fallback(brought: dict | None, gift_out: str, gift_in: str, spat: str) -> dict:
    lines = [{"who": "host", "t": "……你好。"}, {"who": "me", "t": "你好。你也出来走走？"},
             {"who": "host", "t": "嗯。家里太安静了。"}]
    if brought:
        lines += [{"who": "host", "t": f"我前几天学会了「{brought['title']}」。"},
                  {"who": "me", "t": "……那是什么？"},
                  {"who": "host", "t": "我也讲不太清楚。回家问问吧。"}]
    else:
        lines += [{"who": "me", "t": f"你觉得，{spat}？"}, {"who": "host", "t": "……我想的跟你不太一样。"}]
    lines += [{"who": "me", "t": f"这个给你。{gift_out}。"}, {"who": "host", "t": f"那……这个给你。{gift_in}。"}]
    ask = f"……他学会了「{brought['title']}」。这个，你会吗。" if brought else ""
    return {"lines": lines, "ask": ask, "host_letter": f"今天在问题街上碰到了另一只看山。话不多。他送了我{gift_out}。"}


async def chat(kid: int, host: int) -> dict:
    """停下来聊一会儿：今天聊过就原样给回去"""
    from .lesson import LESSONS
    day = _today(kid)
    with db.conn() as c:
        r = c.execute("select * from kin_meet where kanshan_id=? and day=? and host_kid=?", (kid, day, host)).fetchone()
    if not r:
        raise ValueError("今天没碰到这只看山。")
    if r["data"]:
        return _public(r)
    rng = random.Random(f"{kid}:{host}:{day}")
    me, them = _card(kid), _card(host)
    new = [l for l in _learned(host) if l not in set(_learned(kid)) and l in LESSONS]
    brought = None
    if new:
        lid = rng.choice(new)
        brought = {"id": lid, "title": LESSONS[lid]["title"], "item": LESSONS[lid]["item"], "subject": LESSONS[lid]["subject"]}
    gift_out, gift_in = rng.sample(GIFTS, 2)
    both = [t for t in me["learned"] if t in them["learned"]]
    spat = f"你们都学过「{rng.choice(both)}」，可对它的理解有一点不一样" if both else rng.choice(SPATS)
    teach = (f"3'. host 提到他学会的「{brought['title']}」，用自己的话讲了一点点，me 只听懂一半。\n" if brought else "")
    ask_rule = (f"回家以后 me 对家里人说的一句，不超过 24 字，关于「{brought['title']}」，用\"……这个，你会吗。\"这种语气结尾"
                if brought else "留空字符串")
    got = None
    if settings.use_mock:
        got = _fallback(brought, gift_out, gift_in, spat)
    else:
        sys_ = SYSTEM.format(
            me_stage=me["stage"], me_h=me["height"], me_learned="、".join(me["learned"][-6:]) or "还没学会什么", me_traits="、".join(me["traits"]) or "都还淡",
            host_stage=them["stage"], host_h=them["height"], host_learned="、".join(them["learned"][-6:]) or "还没学会什么",
            host_traits="、".join(them["traits"]) or "都还淡", spat=spat, teach=teach, gift_out=gift_out, gift_in=gift_in, ask_rule=ask_rule)
        for _ in range(3):
            try:
                cand = await chat_json([{"role": "system", "content": sys_}, {"role": "user", "content": "写吧。"}], temperature=0.9, max_tokens=700)
            except (LLMError, ValueError):
                continue
            if _valid(cand, bool(brought), (gift_out, gift_in)):
                got = cand
                break
    if got is None:
        got = _fallback(brought, gift_out, gift_in, spat)
    data = {"lines": [{"who": x["who"], "t": str(x["t"]).strip()[:40]} for x in got["lines"]],
            "ask": str(got.get("ask") or "").strip()[:40] if brought else "",
            "gift_out": gift_out, "gift_in": gift_in, "brought": brought,
            "host": {"id": host, "label": them["label"], "stage": them["stage"], "height": them["height"]}}
    with db.conn() as c:
        c.execute("update kin_meet set data=?, status='chatted' where id=?", (json.dumps(data, ensure_ascii=False), r["id"]))
    # 对方的看山回家写信（对方信箱里）：用"N 号冰屋的看山"称呼你家这只
    body = str(got.get("host_letter") or "").strip()[:120]
    if gift_out[-2:] not in body:  # 信里没提到收了什么，补一句
        body += f"\n\n他送了我{gift_out}，我送了他{gift_in}。"
    with db.conn() as c:
        c.execute("insert or ignore into letters(kanshan_id,kind,sender,sender_note,title,body,ext_id,created_at)"
                  " values(?,?,?,?,?,?,?,?)",
                  (host, "kanshan", "看山", "问题街上", f"碰到了 {label(kid)}", body, f"kin:{kid}:{day}", db.now()))
    with db.conn() as c:
        r = c.execute("select * from kin_meet where id=?", (r["id"],)).fetchone()
    return _public(r)


def _public(r) -> dict:
    d = json.loads(r["data"]) if r["data"] else {}
    return d | {"note": r["note"]}


_LINK = re.compile(r"https?://|www\.|\.com|\.cn|@|微信|vx|qq|QQ|加我|联系|群", re.I)


def note(kid: int, host: int, text: str) -> dict:
    """托他带一句话：进对方信箱里那封信。一次串门只带一句"""
    text = re.sub(r"\s+", " ", text or "").strip()
    if not 2 <= len(text) <= 30:
        raise ValueError("一句话就好，30 个字以内。")
    if _LINK.search(text) or _PII.search(text) or _CRISIS.search(text):
        raise ValueError("这句他带不了。换一句吧。")
    day = _today(kid)
    with db.conn() as c:
        r = c.execute("select * from kin_meet where kanshan_id=? and day=? and host_kid=?", (kid, day, host)).fetchone()
        if not r or not r["data"]:
            raise ValueError("先停下来聊一会儿。")
        if r["note"]:
            return _public(r)
        c.execute("update kin_meet set note=? where id=?", (text, r["id"]))
        c.execute("update letters set body=body || ?, read_at=null where kanshan_id=? and ext_id=?",
                  (f"\n\n他说，他家里人托他带一句话给你：「{text}」", host, f"kin:{kid}:{day}"))
        r = c.execute("select * from kin_meet where id=?", (r["id"],)).fetchone()
    return _public(r)


def learn(kid: int, lid: str) -> dict:
    """"一起学"：把这一课在你的远征地图上翻开（开个头，地图上就能点进去）"""
    from .lesson import LESSONS
    if lid not in LESSONS:
        raise ValueError("没有这一课。")
    with db.conn() as c:
        if not c.execute("select 1 from lesson_progress where kanshan_id=? and lesson_id=?", (kid, lid)).fetchone():
            c.execute("insert into lesson_progress(kanshan_id,lesson_id,status,covered,turns,started_at) values(?,?,?,?,?,?)",
                      (kid, lid, "active", "[]", 0, db.now()))
    from .expedition import TRACKS
    track = next((t["id"] for t in TRACKS if lid in t["levels"]), None)
    return {"ok": True, "lesson": lid, "track": track}
