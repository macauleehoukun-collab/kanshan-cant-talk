"""冰钓：冰屋里那个冰钓桶通往的地方（用户 2026-11-26：冰钓和地图不要都去远征；冰钓随机钓到一条知乎上的帖子）。

钓上来什么，按兴趣画像抽（interest.py）：越钓越懂你，另外留 15% 破茧。
- 知乎连上了（ZHIHU_ACCESS_SECRET）：钓上来的是真的知乎问题（热榜 / 按话题推荐），带链接。
- 没连上：比赛规则不许把假的说成知乎的，所以钓上来的是"漂流瓶"——看山的朋友们（北极熊、燕鸥小姐、海豹、妈妈……）
  写的问题和他们知道的一点答案。内容是写好的、核对过的，界面上如实标"朋友的漂流瓶"。
留下的放进"鱼篓"；放回去的，兴趣画像会记一笔（不喜欢）；点"问看山"会带回冰屋聊。

鱼饵（用户 2026-11-26："问他想钓些什么"）：放线前看山问你想钓什么。
- `tag:<兴趣>`：只钓这一类（漂流瓶 + 热榜里这一类 + 知乎上搜这个话题）。
- 自己写一个词（小朋友模式没有）：直接在知乎站内搜，钓上来的是搜到的回答 / 文章。
钓上来的知乎内容**一定 @ 作者**（用户定的规矩）：没署名的回答不放进湖里。
"""
from __future__ import annotations

import json
import asyncio
import random
import re

from . import db, interest, zhihu

SCHEMA = """
create table if not exists fish_log(
  id integer primary key, kanshan_id integer not null,
  item_id text not null, source text not null, payload text not null,
  status text not null,               -- hooked / kept / released
  at text not null);
create index if not exists fish_log_k on fish_log(kanshan_id, status);
"""

# 漂流瓶：from 谁写的，q 问题，a 他们知道的答案（核对过），tags 兴趣标签，ages 哪些年龄模式能钓到（空 = 都能）
BOTTLES: list[dict] = [
    {"id": "b_polar_skin", "from": "北极熊", "q": "我的毛是白的，那我的皮肤是什么颜色？", "a": "黑的。毛其实是透明的空心管子，看起来白是因为散射了光；黑皮肤更容易吸收太阳的热。", "tags": ["animals", "physics"]},
    {"id": "b_penguin", "from": "北极熊", "q": "为什么我在北极从来没见过企鹅？", "a": "企鹅几乎都住在南半球。北极和南极中间隔着温暖的热带海洋，它们游不过来。", "tags": ["animals", "earth"]},
    {"id": "b_tern_trip", "from": "燕鸥小姐", "q": "猜猜我一年要飞多远？", "a": "北极燕鸥每年在北极和南极之间来回，一年能飞七万公里左右，是迁徙最远的鸟。", "tags": ["animals", "earth"]},
    {"id": "b_aurora", "from": "燕鸥小姐", "q": "天上那条绿带子是谁挂上去的？", "a": "是极光：太阳吹来的带电粒子撞上高空的氧气，氧气就发出绿光。", "tags": ["space", "physics"]},
    {"id": "b_seal_breath", "from": "海豹", "q": "我在冰底下怎么换气？", "a": "环斑海豹会用爪子在冰上抠出呼吸孔，整个冬天一直维护它，不让它冻上。", "tags": ["animals", "biology"]},
    {"id": "b_fish_freeze", "from": "海豹", "q": "冰底下的鱼为什么不会冻成冰棍？", "a": "很多北极鱼的血里有抗冻蛋白，会粘住刚出现的小冰晶，不让它长大。", "tags": ["animals", "biology", "chemistry"]},
    {"id": "b_snow_sound", "from": "妈妈", "q": "下大雪的晚上，为什么外面特别安静？", "a": "新雪里全是空隙，像海绵一样把声音吸掉了。雪一压实，又会变回去。", "tags": ["physics", "earth"]},
    {"id": "b_snow_squeak", "from": "妈妈", "q": "很冷的时候踩雪，为什么会咯吱咯吱响？", "a": "很冷时雪不容易被压化，冰晶一颗颗被压碎、互相摩擦，就发出咯吱声。", "tags": ["physics", "earth"]},
    {"id": "b_salt_road", "from": "北极熊", "q": "人类为什么往路上撒盐？", "a": "盐溶进冰水里，水要更冷才能结冰，路上的冰就化了。", "tags": ["chemistry", "life"]},
    {"id": "b_lick_metal", "from": "妈妈", "q": "冬天能不能舔铁栏杆？", "a": "千万别。舌头上的水一碰到冰冷的铁马上结冰，舌头就粘住了。要用温水慢慢浇开，别硬扯。", "tags": ["physics", "body", "life"]},
    {"id": "b_polar_night", "from": "燕鸥小姐", "q": "为什么北极有时候一整天都是黑夜？", "a": "地球是斜着转的。冬天北极背着太阳，太阳一整天都升不到地平线上来，叫极夜。", "tags": ["space", "earth"]},
    {"id": "b_star_old", "from": "燕鸥小姐", "q": "我们看到的星光，是现在的吗？", "a": "不是。光跑过来要时间，有些星光走了几百上千年，你看到的是它很久以前的样子。", "tags": ["space", "physics"]},
    {"id": "b_moon_face", "from": "妈妈", "q": "为什么月亮总是同一面对着我们？", "a": "月亮自转一圈和绕地球一圈用的时间一样长，所以总是同一面朝着地球。", "tags": ["space"]},
    {"id": "b_fox_ears", "from": "妈妈", "q": "为什么北极狐的耳朵比沙漠里的狐狸小？", "a": "耳朵小、圆，散热少，在冷的地方更暖和；沙漠狐狸大耳朵正好帮它散热。", "tags": ["animals", "biology"]},
    {"id": "b_fox_jump", "from": "北极熊", "q": "你知道北极狐怎么抓雪底下的老鼠吗？", "a": "它竖着耳朵听雪下面的动静，然后高高跳起、头朝下扎进雪里。", "tags": ["animals"]},
    {"id": "b_yawn", "from": "海豹", "q": "为什么看见别人打哈欠，我也想打？", "a": "科学家还没完全弄明白，一个说法是和'跟着别人的状态走'有关，越熟的人越容易传染。", "tags": ["body", "mind"]},
    {"id": "b_cold_hungry", "from": "北极熊", "q": "为什么天一冷就特别饿？", "a": "身体要多烧一点能量来保持体温，所以冷的时候会更想吃东西。", "tags": ["body", "food"]},
    {"id": "b_sleep", "from": "妈妈", "q": "为什么睡觉的时候会做梦？", "a": "睡眠里有一段大脑特别活跃，叫快速眼动期，梦大多出现在这时候。为什么要做梦，科学家还在研究。", "tags": ["body", "mind"]},
    {"id": "b_nervous", "from": "燕鸥小姐", "q": "第一次飞那么远的时候，我也紧张。紧张是坏事吗？", "a": "不完全是。一点点紧张会让人更专注；紧张得睡不着、吃不下好几天，就要找信得过的人说说。", "tags": ["mind"]},
    {"id": "b_friend", "from": "海豹", "q": "怎么才能交到新朋友？", "a": "先从一起做一件小事开始，比如一起看一场雪。对别人的事好奇一点，比说自己的事更容易开口。", "tags": ["mind", "life"]},
    {"id": "b_ice_cream", "from": "北极熊", "q": "冰淇淋为什么是软的，冰块却是硬的？", "a": "冰淇淋一边冻一边搅，里面打进了很多空气和糖、奶油，冰晶长不大，所以是软的。", "tags": ["food", "chemistry"]},
    {"id": "b_popcorn", "from": "海豹", "q": "爆米花是怎么'爆'的？", "a": "玉米粒里有一点水，加热变成水蒸气，压力越来越大，把硬壳撑破，里面的淀粉一下子膨胀开。", "tags": ["food", "physics"]},
    {"id": "b_hello_world", "from": "燕鸥小姐", "q": "世界上不同地方的人，都怎么说'你好'？", "a": "英语 Hello，日语 こんにちは，法语 Bonjour，西班牙语 Hola……远征路上的朋友会教你们。", "tags": ["language"]},
    {"id": "b_tone", "from": "燕鸥小姐", "q": "为什么中文一个音有四个声调？", "a": "声调能区分意思，妈、麻、马、骂就靠它。世界上用声调分意思的语言其实不少，比如越南语、泰语。", "tags": ["language"]},
    {"id": "b_inuit", "from": "妈妈", "q": "住在北极的人，以前用什么盖房子？", "a": "因纽特人冬天会用压实的雪块盖冰屋，雪里的空气是很好的保温层，里面比外面暖和得多。", "tags": ["history", "life"]},
    {"id": "b_compass", "from": "北极熊", "q": "指南针在北极还好用吗？", "a": "越靠近北磁极越不好用，指针会乱晃。北磁极和地理北极不在同一个地方，而且一直在挪。", "tags": ["physics", "earth", "history"]},
    {"id": "b_snow_color", "from": "妈妈", "q": "画雪的时候，只用白色对吗？", "a": "可以加一点蓝和紫。雪会反射天空的颜色，阴影里偏蓝，夕阳下偏粉。", "tags": ["art"]},
    {"id": "b_snowflake6", "from": "燕鸥小姐", "q": "为什么雪花都是六个角？", "a": "水分子结冰时排成六边形的格子，雪花就顺着这六个方向长出枝杈。", "tags": ["chemistry", "earth", "art"]},
    {"id": "b_whale_song", "from": "海豹", "q": "冰底下有时候能听见很长很长的歌，是谁在唱？", "a": "可能是白鲸或弓头鲸。白鲸叫声花样很多，有人叫它'海里的金丝雀'。", "tags": ["animals", "music"]},
    {"id": "b_ice_sing", "from": "北极熊", "q": "湖上的冰为什么会发出'piu piu'的声音？", "a": "冰面受冷热变化会裂开细缝，声音在冰层里传，高音跑得快、低音跑得慢，听起来就像激光枪。", "tags": ["physics", "music", "earth"]},
    {"id": "b_robot", "from": "燕鸥小姐", "q": "人类会派机器人来北极吗？", "a": "会。有在冰下游的水下机器人、量海冰厚度的浮标，还有卫星从天上看冰有多大。", "tags": ["tech", "earth"]},
    {"id": "b_phone_cold", "from": "北极熊", "q": "为什么人类的手机一冷就没电？", "a": "电池里的化学反应在低温下变慢，放不出电来。捂暖和一点，电量常常会'回来'。", "tags": ["tech", "chemistry", "life"]},
    {"id": "b_ski", "from": "海豹", "q": "人类为什么能在雪上滑那么快？", "a": "滑雪板和雪摩擦，会让接触面上有一层很薄的水，像润滑油一样。", "tags": ["sports", "physics"]},
    {"id": "b_swim_cold", "from": "海豹", "q": "冬泳的人不冷吗？", "a": "冷。冬泳要循序渐进，身体慢慢适应；没练过的人突然跳进冰水很危险。", "tags": ["sports", "body"], "ages": ["teen", "adult", "elder"]},
    {"id": "b_warm_feet", "from": "妈妈", "q": "老人家说冬天要先暖脚，有道理吗？", "a": "脚离心脏远，血流少，最先冷。脚暖了整个人会觉得舒服些，但别用太烫的水，小心烫伤。", "tags": ["body", "life"]},
    {"id": "b_rainbow_night", "from": "燕鸥小姐", "q": "晚上会有彩虹吗？", "a": "会，叫月虹：月光被水滴折射形成的彩虹，因为月光暗，看起来常常是白的。", "tags": ["physics", "space"]},
]


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
    interest.init()


def zhihu_enabled() -> bool:
    return zhihu.available()


# 热榜什么都有（社会新闻、纠纷、恐怖情节），小朋友 / 幼幼模式不往冰湖里放热榜
_KIDS = ("toddler", "kid")


def _age(kid: int) -> str:
    st = db.get_state(kid)
    return (st[1].get("age_mode") if st else None) or "adult"


def zhihu_for(kid: int) -> bool:
    return zhihu_enabled() and _age(kid) not in _KIDS


_Q_URL = re.compile(r"^https://www\.zhihu\.com/question/(\d+)")


async def _zhihu_items(kid: int) -> list[dict]:
    """知乎热榜上真实的问题，变成冰湖里能钓上来的东西。

    先拉热榜（后端有 30 分钟缓存，全站共享，省额度），标题和摘要交给兴趣画像打标签
    （`interest.tags_in`），所以"钓上来什么"仍然由你的画像决定；对是问题的条目，
    再补一条真回答的摘要（最多 2 个，结果缓存 7 天，护住 question_discovery 额度）。

    拿不到就当没连上：返回空，冰钓只出漂流瓶，界面如实说"知乎还没连上"。
    """
    if not zhihu_for(kid):
        return []
    try:
        raw = await zhihu.hot_list(20)
    except zhihu.ZhihuError:
        return []
    out: list[dict] = []
    for h in raw:
        url = (h.get("Url") or "").strip()
        title = (h.get("Title") or "").strip()
        if not title or not url:
            continue
        qid = _Q_URL.match(url)
        out.append({
            "id": f"z:{qid.group(1) if qid else url[-24:]}",
            "source": "zhihu",
            "from": "知乎",
            "q": title,
            "a": zhihu.plain(h.get("Summary")),
            "tags": interest.tags_in(title + " " + (h.get("Summary") or "")),
            "url": url,
        })
    # 给"真的是问题"的补一条有署名的高赞回答（站内搜索拿答主；一次最多 4 个，结果缓存 1 天）。
    # 规矩：显示知乎上谁的话，就 @ 谁。找不到署名的，只放问题本身的描述（那是题目，不是谁的回答）。
    # 四个一起查（原来一个个查，第一次甩竿要等十几秒）
    qs = [x for x in out if _Q_URL.match(x["url"])][:4]
    got = await asyncio.gather(*(zhihu.top_answer(it["url"], it["q"]) for it in qs), return_exceptions=True)
    for it, ans in zip(qs, got):
        if isinstance(ans, dict):
            it["a"] = zhihu.excerpt(ans["text"], 260)
            it["author"] = ans["author"]
    return out


_warming: set[asyncio.Task] = set()


def warm(kid: int) -> None:
    """进冰屋就在后台把热榜和高赞回答拉好（都有缓存），第一次甩竿不用干等"""
    if not zhihu_for(kid):
        return
    t = asyncio.create_task(_zhihu_items(kid))
    _warming.add(t)
    t.add_done_callback(_warming.discard)


_TITLE_TAIL = re.compile(r"\s*-\s*知乎$")


async def _search_items(kid: int, query: str) -> list[dict]:
    """知乎站内搜索的结果变成湖里的东西：只要回答和文章，只要有署名的。搜索结果缓存 1 天。"""
    if not zhihu_for(kid) or not query.strip():
        return []
    q = query.strip()
    try:
        raw = await zhihu._cached(f"fs:{q}", 86400, lambda: zhihu.search(q, 10)) or []
    except zhihu.ZhihuError:
        return []
    out: list[dict] = []
    for it in raw:
        kind = (it.get("ContentType") or "").lower()
        if kind not in ("answer", "article"):
            continue
        who = zhihu._author(it)
        text = zhihu.plain(it.get("ContentText"))
        title = _TITLE_TAIL.sub("", zhihu.plain(it.get("Title")))
        if not who or not text or not title or not it.get("Url"):
            continue
        out.append({
            "id": f"s:{str(it.get('ContentID') or title)[-24:]}",
            "source": "zhihu", "from": "知乎", "kind": kind,
            "q": title, "a": zhihu.excerpt(text, 260), "tags": interest.tags_in(title + " " + text),
            "url": it["Url"], "author": who,
        })
    return out


def baits(kid: int) -> list[dict]:
    """鱼饵：你常钓的排前面，其余按固定顺序"""
    prof = [t["tag"] for t in interest.profile(kid)["tags"]]
    if _age(kid) == "toddler":
        # 幼幼还不太认字：只留几样一听就懂的，名字也换成小朋友说的
        order = [t for t in prof if t in _TODDLER_BAITS] + [t for t in _TODDLER_BAITS if t not in prof]
        return [{"tag": t, "name": _TODDLER_BAITS[t]} for t in order]
    order = prof + [t for t in interest.TAGS if t not in prof]
    return [{"tag": t, "name": interest.TAGS[t]} for t in order if t in interest.TAGS]


_TODDLER_BAITS = {"animals": "动物", "space": "星星", "food": "吃的", "body": "身体", "earth": "天气", "music": "音乐"}


def _seen(kid: int) -> set[str]:
    with db.conn() as c:
        return {r[0] for r in c.execute("select item_id from fish_log where kanshan_id=? and status!='hooked'", (kid,))}


def _recent_tags(kid: int) -> list[str]:
    with db.conn() as c:
        rows = c.execute("select payload from fish_log where kanshan_id=? order by id desc limit 4", (kid,)).fetchall()
    out: list[str] = []
    for r in reversed(rows):
        out.extend(json.loads(r[0]).get("tags", []))
    return out


def _public(it: dict) -> dict:
    keep = ("id", "source", "from", "kind", "q", "a", "tags", "why", "tag", "tag_name", "url", "author", "note")
    return {k: it[k] for k in keep if k in it}


def overview(kid: int) -> dict:
    with db.conn() as c:
        kept = [json.loads(r[0]) | {"at": r[1]} for r in
                c.execute("select payload, at from fish_log where kanshan_id=? and status='kept' order by id desc", (kid,))]
        n = c.execute("select count(*) from fish_log where kanshan_id=? and status!='hooked'", (kid,)).fetchone()[0]
    return {"zhihu": zhihu_for(kid), "kids_off": zhihu_enabled() and not zhihu_for(kid),
            "baits": baits(kid), "can_type": zhihu_for(kid), "basket": kept, "caught": n, "profile": interest.profile(kid)}


async def cast(kid: int, bait: str | None = None, rng: random.Random | None = None) -> dict:
    """抛一竿：按鱼饵（你想钓什么）和兴趣画像挑一样东西挂到钩上。

    返回 `{"catch", "bait", "missed"}`；`missed` = 想钓的没钓着，钓上来一个别的。
    自己写的鱼饵碰到危机词：不钓，返回 `{"care": 看山的话}`。
    """
    from .persona.engine import _CRISIS, crisis_line

    age = _age(kid)
    bottles = [dict(b, source="friends") for b in BOTTLES if not b.get("ages") or age in b["ages"]]
    bait = (bait or "").strip()[:30]
    label: str | None = None
    pool: list[dict] = []
    if bait.startswith("tag:") and bait[4:] in interest.TAGS:
        tag = bait[4:]
        label = interest.TAGS[tag]
        hot = [dict(z, source="zhihu") for z in await _zhihu_items(kid)]
        pool = [it for it in bottles + hot if tag in it.get("tags", [])]
        pool += [it for it in await _search_items(kid, label) if it["id"] not in {x["id"] for x in pool}]
        interest.signal(kid, [tag], 0.15, "fish_bait")
    elif bait:
        if _CRISIS.search(bait):
            return {"care": crisis_line(age)}
        label = bait
        tags = interest.tags_in(bait)
        # 自己写的词：知乎上搜到了就只钓搜到的；搜不到（没连上 / 小朋友模式）才找同类的漂流瓶
        pool = await _search_items(kid, bait) or [b for b in bottles if set(tags) & set(b.get("tags", []))]
        if tags:
            interest.signal(kid, tags, 0.15, "fish_bait")
    missed = bool(bait) and not pool
    mine: list[dict] = []
    if zhihu_for(kid) and (not bait or bait.startswith("tag:")):
        # 登录了知乎：按账号来的鱼（收藏过的东西的近亲、知乎按账号推荐的问题）
        from . import account
        try:
            mine = await account.fishing_items(kid)
        except Exception:  # noqa: BLE001 — 拿不到就照常钓
            mine = []
    if bait.startswith("tag:") and pool:
        pool += [it for it in mine if bait[4:] in it.get("tags", []) and it["id"] not in {x["id"] for x in pool}]
    if not pool:
        rng_ = rng or random.Random()
        fresh_mine = [it for it in mine if it["id"] not in _seen(kid)]
        # 一半的时候专门从"你的"里钓，一半照常（热榜 + 漂流瓶，也按画像排）
        if fresh_mine and rng_.random() < 0.5:
            pool = fresh_mine
        else:
            pool = bottles + [dict(z, source="zhihu") for z in await _zhihu_items(kid)] + mine
    seen = _seen(kid)
    fresh = [it for it in pool if it["id"] not in seen]
    if not fresh:
        fresh = pool  # 都钓过了：再来一轮
    it = interest.rank(kid, fresh, 1, recent_tags=_recent_tags(kid), rng=rng)[0]
    if not it.get("a") and _Q_URL.match(it.get("url") or ""):
        # 推荐来的问题只有题目：补一条有署名的回答（没有就只钓上题目）
        try:
            ans = await zhihu.top_answer(it["url"], it["q"])
        except zhihu.ZhihuError:
            ans = None
        if ans:
            it = dict(it, a=zhihu.excerpt(ans["text"], 260), author=ans["author"])
    pub = _public(it)
    with db.conn() as c:
        c.execute("delete from fish_log where kanshan_id=? and status='hooked'", (kid,))
        c.execute("insert into fish_log(kanshan_id, item_id, source, payload, status, at) values(?,?,?,?,?,?)",
                  (kid, it["id"], it["source"], json.dumps(pub, ensure_ascii=False), "hooked", db.now()))
    return {"catch": pub, "bait": label, "missed": missed}


def decide(kid: int, item_id: str, keep: bool) -> dict:
    """留下 / 放回去：都会进兴趣画像"""
    with db.conn() as c:
        r = c.execute("select id, payload from fish_log where kanshan_id=? and item_id=? and status='hooked'", (kid, item_id)).fetchone()
        if not r:
            raise ValueError("钩上没有这个")
        c.execute("update fish_log set status=? where id=?", ("kept" if keep else "released", r["id"]))
    if keep:
        from . import diary
        diary.log(kid, "keep", item_id)  # 口袋里多一条鱼（diary.LOOT）
    tags = json.loads(r["payload"]).get("tags", [])
    interest.signal(kid, tags, 0.6 if keep else -0.3, "fish_keep" if keep else "fish_release")
    return overview(kid)


def touch(kid: int, item_id: str) -> None:
    """点开看 / 带回去问看山：一点点兴趣"""
    with db.conn() as c:
        r = c.execute("select payload from fish_log where kanshan_id=? and item_id=? order by id desc limit 1", (kid, item_id)).fetchone()
    if r:
        interest.signal(kid, json.loads(r[0]).get("tags", []), 0.2, "fish_open")
