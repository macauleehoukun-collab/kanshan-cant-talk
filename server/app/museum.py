"""误会博物馆（计划书 8.2）：看山以前的误会，被纠正以后陈列起来。

展品三个来源，都是真的发生过的：
- 预置 5 件：朋友们（Kon / Archie / 北极熊 / 燕鸥小姐）纠正过他的跨语言、跨学科误会——计划书"首发 5 件预置展品"；
- 课上：学会的每一课，他原来的想法（lesson.belief）+ 讲课时他差点信了、被你排除掉的说法（dodged）；
- 报纸：他读歪、被你纠正的那条（知乎热榜的署名答主照样署名）；
- 学科 × 语言（计划书 6.5）：你教会了某一课、他又见过 Archie / Kon 以后，同一个道理在英语 / 日语里的讲法让他想岔过一次。
看山当讲解员，第一人称、有点不好意思（"当时误会的人是我"）。
"""
import json

from . import db
from .lesson import LESSONS

SCHEMA = """
create table if not exists museum_seen(
  kanshan_id integer not null, exhibit text not null, at text not null,
  primary key(kanshan_id, exhibit));
"""

PRESET = [
    {"id": "p_benkyo", "kind": "跨语言", "tag": "日语", "img": "/museum/benkyo.webp", "donor": "Kon",
     "word": "勉強（べんきょう）",
     "wrong": "日本人说「勉強」，就是在硬撑、不情愿。",
     "truth": "日语的「勉強」是学习的意思，「勉強する」就是去学习。中文的「勉强」，日语更像「無理する」。",
     "ks": "Kon 说她每天都在勉強，我还劝她别太勉强自己……"},
    {"id": "p_tegami", "kind": "跨语言", "tag": "日语", "img": "/museum/tegami.webp", "donor": "Kon",
     "word": "手紙（てがみ）",
     "wrong": "「手紙」是擦手用的纸。",
     "truth": "日语的「手紙」是信。中文说的手纸，日语叫「トイレットペーパー」或「ちり紙」。",
     "ks": "Kon 说要给我寄手紙。我高高兴兴地在门口等……一卷纸。"},
    {"id": "p_involution", "kind": "跨语言", "tag": "英语", "img": "/museum/shell.webp", "donor": "Archie",
     "word": "involution",
     "wrong": "英语的 involution，就是网上说的「内卷」。",
     "truth": "involution 本来是「向内卷曲」，多用在数学和生物里。说「内卷」那种比来比去，英文常讲 rat race，也有人直接写 neijuan。",
     "ks": "我跟 Archie 说「冰原最近好 involution」，他以为我在说海螺。"},
    {"id": "p_bear", "kind": "跨学科", "tag": "生物 · 物理", "img": "/museum/bearhair.webp", "donor": "北极熊",
     "word": "北极熊是白的",
     "wrong": "北极熊当然是白的，毛是白颜色的。",
     "truth": "北极熊的毛是透明的、中间是空的，光在毛里来回散开，看起来才是白的；毛底下的皮肤是黑的。",
     "ks": "北极熊亲自来纠正我。他拔了一根毛放进瓶子里，说「你自己看」。"},
    {"id": "p_season", "kind": "跨学科", "tag": "地理", "img": "/museum/globe.webp", "donor": "燕鸥小姐",
     "word": "冬天冷，是因为离太阳远",
     "wrong": "冬天冷，是因为地球跑得离太阳远了。",
     "truth": "北半球过冬天的时候，地球离太阳反而近一点。冷是因为地轴是斜的：冬天太阳斜着照、白天短。那时候南半球正是夏天。",
     "ks": "燕鸥小姐在北边过完夏天，再飞去南边过夏天。她说「我一年过两个夏天」，我才发现不对。"},
]


# 学科 × 语言：同一个道理三种语言怎么叫（都是真的词源 / 用法）。lessons：学会其中任意一课；fox：见过这位
CLIL = [
    {"id": "c_iceberg", "fox": "archie", "lessons": ["iceberg_tip", "iceberg_fresh", "iceberg_blue"], "tag": "英语 · 地理", "donor": "Archie",
     "word": "iceberg",
     "wrong": "iceberg 是冰做的汉堡（ice + burger）。",
     "truth": "berg 来自荷兰语和德语，意思是「山」。iceberg 就是「冰山」，和中文一个意思；日语也叫「氷山（ひょうざん）」。",
     "ks": "我跟 Archie 说想尝一口 iceberg。他笑得从浮冰上滑下去了。"},
    {"id": "c_aurora", "fox": "archie", "lessons": ["aurora_light"], "tag": "英语 · 地理", "donor": "Archie",
     "word": "Northern Lights",
     "wrong": "Northern Lights 是北边有人点的灯。",
     "truth": "英语叫它 Northern Lights（北方的光），正式名字是 aurora borealis：Aurora 是古罗马神话里的黎明女神，borealis 是「北方的」。中文「极光」说的是极地的光；日语直接用外来词「オーロラ」。",
     "ks": "我问 Archie 那是谁家的灯，要不要去帮忙关一下。"},
    {"id": "c_seal", "fox": "archie", "lessons": ["seal_breath"], "tag": "英语 · 生物", "donor": "Archie",
     "word": "海豹 / seal",
     "wrong": "海豹就是海里的豹子。",
     "truth": "海豹不是豹，是用肺呼吸的哺乳动物。英语叫 seal，日语叫「アザラシ」，都和豹没关系。英语里倒真有一种 leopard seal（豹形海豹），因为身上有斑点。",
     "ks": "我一直不敢靠近冰上的呼吸孔，怕被豹子咬。Archie 说 seal 只会冲我眨眼睛。"},
    {"id": "c_sanso", "fox": "kon", "lessons": ["lamp_fire", "rust_nail"], "tag": "日语 · 化学", "donor": "Kon",
     "word": "酸素（さんそ）",
     "wrong": "日语把氧气叫「酸素」，所以氧气是酸的。",
     "truth": "氧气不酸。两百多年前拉瓦锡以为所有的酸里都有它，用希腊语给它起名 oxygen（「生出酸的东西」），日语照着译成「酸素」。后来发现酸不一定有氧，名字却留下来了。中文另造了一个「氧」字。",
     "ks": "我伸出舌头舔了一下空气。Kon 说不是这么验证的。"},
    {"id": "c_sabi", "fox": "kon", "lessons": ["rust_nail"], "tag": "日语 · 化学", "donor": "Kon",
     "word": "さび",
     "wrong": "日本人喜欢「さび」，所以他们喜欢生锈的东西。",
     "truth": "「錆（さび）」是铁锈；「侘び寂び」里的「寂（さび）」是东西旧了、静下来以后的那种味道。读音一样，字不一样。",
     "ks": "我把冰架上那颗钉子泡进盐水里，想送 Kon 一份「さび」。"},
    {"id": "c_kujira", "fox": "kon", "lessons": ["seal_breath", "cod_antifreeze"], "tag": "日语 · 生物", "donor": "Kon",
     "word": "鯨（くじら）",
     "wrong": "鲸鱼是鱼。你看，日语的「鯨」也是鱼字旁。",
     "truth": "鲸用肺呼吸、给小鲸喂奶，是哺乳动物，不是鱼。中文「鲸鱼」和日语「鯨」的鱼字旁，都是古人照着样子归的类；英语 whale 里就没有 fish。",
     "ks": "海豹在旁边听了半天，问我它也用肺，那它算不算鱼。"},
]


def _clil_exhibits(kid: int) -> list[dict]:
    from . import memes
    met = set(memes._met(kid))
    if not met:
        return []
    with db.conn() as c:
        learned = {r[0]: (r[1] or "")[:10] for r in c.execute(
            "select lesson_id, learned_at from lesson_progress where kanshan_id=? and learned_at is not null", (kid,))}
    out = []
    for e in CLIL:
        got = [l for l in e["lessons"] if l in learned]
        if e["fox"] not in met or not got:
            continue
        out.append({"id": e["id"], "kind": "跨语言", "tag": e["tag"], "lesson": got[0], "donor": e["donor"],
                    "word": e["word"], "wrong": e["wrong"], "truth": e["truth"], "ks": e["ks"], "at": learned[got[0]]})
    return out


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _lesson_exhibits(kid: int) -> list[dict]:
    with db.conn() as c:
        rows = c.execute("select * from lesson_progress where kanshan_id=? and learned_at is not null order by learned_at desc",
                         (kid,)).fetchall()
    out = []
    for r in rows:
        l = LESSONS.get(r["lesson_id"])
        if not l or not l.get("belief"):
            continue
        core = next((p for p in l["points"] if p.get("core")), l["points"][0])
        out.append({
            "id": f"l_{l['id']}", "kind": "课上", "tag": l["subject"], "lesson": l["id"], "donor": "你",
            "word": l["title"],
            "wrong": l["belief"] + "。",
            "truth": core["text"] + "。",
            "ks": "是你一点一点讲给我听的。" + ((l.get("retell") or {}).get("short") or ""),
            "almost": json.loads(r["dodged"] or "[]") if "dodged" in r.keys() else [],
            "quote": r["quote"],
            "at": (r["learned_at"] or "")[:10],
        })
    return out


def _paper_exhibits(kid: int) -> list[dict]:
    with db.conn() as c:
        rows = c.execute("select day, data from paper where kanshan_id=? and status='fixed' order by day desc limit 30",
                         (kid,)).fetchall()
    out = []
    for r in rows:
        d = json.loads(r["data"])
        right = next((o["t"] for o in d.get("options", []) if o.get("ok")), None)
        top = (d.get("stories") or [{}])[0]
        if not right or not top.get("title"):
            continue
        a = top.get("author") or None
        out.append({
            "id": f"n_{r['day']}", "kind": "报纸", "tag": "冰原小报" if d.get("kind") == "friends" else "知乎热榜",
            "img": "/scene/items/paper.webp", "donor": "你",
            "word": top["title"],
            "wrong": d.get("misread") or "",
            "truth": right,
            "ks": d.get("fixed") or "",
            "by": f"@{a['name']}" if a and a.get("name") else (top.get("by") or None),
            "url": top.get("url"),
            "at": r["day"],
        })
    return out


def exhibits(kid: int) -> dict:
    with db.conn() as c:
        seen = {r[0] for r in c.execute("select exhibit from museum_seen where kanshan_id=?", (kid,))}
    from . import memes
    mine = _lesson_exhibits(kid) + _paper_exhibits(kid)
    items = mine + _clil_exhibits(kid) + memes.exhibits(kid) + [dict(p) for p in PRESET]  # 你纠正的 → 外国狐的热梗误会 → 预置  # 你纠正的排前面，朋友捐的在后面（拷一份，别改模块里的常量）
    for e in items:
        e["new"] = e["id"] not in seen
    return {"exhibits": items, "mine": len(mine), "new": sum(1 for e in items if e["new"])}


def seen(kid: int, ids: list[str]) -> None:
    with db.conn() as c:
        c.executemany("insert or ignore into museum_seen(kanshan_id, exhibit, at) values(?,?,?)",
                      [(kid, i, db.now()) for i in ids[:200]])
