"""闯关：北极远征（docs/PLAN.md 2026-11-25；2026-11-26 下午改成按科目分线）。

**按科目分线**（用户 2026-11-26）：物理 / 化学 / 生物 / 地理各走各的，进度互不绑定，自己选学哪一门。
起点按设置里的年龄模式（中国学制：小学科学 → 初中 → 高中），也可以每科做 6 道分级小测重新定。
学段在起点以下的关直接开着（随便挑），起点以上的要一关一关过。每条线最后是北极熊大考。
地图上还是同一条路、同样的地方（冰湖、雪原、海边……）：关卡发生在哪，就在哪个场景。

以下是原来的说明（章 = 地方，现在只用来给关卡配场景）：

冰湖 → 雪原 → 海边 → 冰山 → 极光。一个地方是一章，每章几关（= lesson.py 里的课）+ 章末北极熊大考。

一关：遇见 → 讲给他听（lesson.start / explain / confirm）→ 北极熊来考看山 → 结算冰晶。
北极熊考看山：北极熊出题，看山答（有时会把学到的东西用过头、答错），你判断他答得对不对。
冰晶（最多 3 颗）：学会 = 1；追问不超过 1 次 = +1；北极熊的题你全判对 = +1。
大考：北极熊连出 3 题，判对 2 题以上算过；冰晶 = 判对的题数。
"""
from __future__ import annotations

import json
import random

from . import db, language
from .lesson import LESSONS, _progress

SCHEMA = """
create table if not exists track_placement(
  kanshan_id integer not null, track text not null,
  stage text not null,                  -- S2 / S3 / S4 / S5
  how text not null,                    -- test（做了分级小测）
  right integer, at text not null,
  primary key(kanshan_id, track));
create table if not exists level_result(
  kanshan_id integer not null, level_id text not null,
  answers text not null default '{}',   -- 题号 -> 你判的对错（true/false）
  stars integer,                        -- 结算以后才有
  cleared_at text,
  primary key(kanshan_id, level_id));
"""

# 看山的回答是写好的：有的对，有的是"把学到的东西用过头"的错。truth = 他答得对不对。
QUIZ: dict[str, list[dict]] = {
    "permafrost": [
        {"q": "在苔原上盖房子，为什么常常把房子架在柱子上、离地一截？", "a": "怕屋里的热把底下的冻土化了，房子会陷下去。", "truth": True,
         "why": "对。房子直接贴地，屋里的热会慢慢化开冻土，地变软，房子就歪了；架高让冷风从底下吹过，冻土一直冻着。"},
        {"q": "苔原上的水洼，是因为这里雨下得特别多？", "a": "对，雨多才有这么多水洼。", "truth": False,
         "why": "不对。苔原其实雨雪都不多，水洼多是因为底下的冻土挡住了，雪化的水渗不下去。"},
    ],
    "tundra_plants": [
        {"q": "高山上快到山顶的地方，树为什么也长得矮矮的、贴着地？", "a": "山顶又冷风又大，和苔原差不多。", "truth": True,
         "why": "对。高山上越往上越冷、风越大，生长的日子也短，植物和苔原上一样矮矮地贴着地长。"},
        {"q": "把苔原上的北极柳搬到暖和的地方，它就会马上长成大树？", "a": "会，它只是缺暖和。", "truth": False,
         "why": "不对。北极柳本来就是矮小的种类，一代代适应了苔原，搬走了也长不成高高的大柳树。"},
    ],
    "cod_antifreeze": [
        {"q": "金鱼缸里的金鱼，冬天放到零下的海水里，能像北极鳕鱼一样没事吗？", "a": "不能。金鱼血里没有那种防冻的东西。", "truth": True,
         "why": "对。防冻蛋白是北极、南极一些鱼慢慢演化出来的，别处的鱼没有，到零下的海水里会冻伤。"},
        {"q": "鱼不怕冷，是因为它们会自己发热、保持体温？", "a": "对，鱼和我们一样是热的。", "truth": False,
         "why": "不对。大多数鱼不会自己保持体温，水多冷它们就多冷；北极的鱼靠的是血里不结冰。"},
    ],
    "sea_salt": [
        {"q": "把一碗海水放在太阳底下晒干，碗底会剩下什么？", "a": "白白的一层盐。水晒走了，盐留下了。", "truth": True,
         "why": "对。晒盐就是这么来的：海水晒干，水跑了，盐留在盐田里。"},
        {"q": "海边下的雨，是咸的吗？", "a": "是咸的，水是从海里来的。", "truth": False,
         "why": "不对。海水变成水蒸气的时候盐留在海里，飞上天的只有水，所以雨和雪都是淡的。"},
    ],
    "rust_nail": [
        {"q": "一根铁钉泡在煮沸后晾凉、上面封了一层油的水里，会很快生锈吗？", "a": "不会。水里没什么氧气了，油又把空气挡住了。", "truth": True,
         "why": "对。煮沸赶走了水里的氧气，油封住水面，铁碰不到氧气，就很难生锈。"},
        {"q": "不锈钢的勺子，是因为表面刷了一层漆才不锈？", "a": "对，刷了漆。", "truth": False,
         "why": "不对。不锈钢是在铁里加了铬、镍这些金属，表面自己长出一层很薄很密的膜，挡住了氧气和水，不是刷漆。"},
    ],
    "seal_breath": [
        {"q": "鲸鱼也生活在海里，它用什么喘气？", "a": "也用肺。所以要浮上来喷气。", "truth": True,
         "why": "对。鲸鱼也是哺乳动物，头顶的喷气孔就是鼻孔，要浮到水面换气。"},
        {"q": "海豹潜水的时候，心跳会变快，好多送点氧气？", "a": "对，心跳越快越有力气。", "truth": False,
         "why": "不对。海豹潜下去心跳反而会变慢很多，把氧气留给最要紧的心和脑，这样才憋得久。"},
    ],
    "lamp_fire": [
        {"q": "拿一个杯子倒扣住燃着的蜡烛，蜡烛会怎样？", "a": "过一会儿就灭了。", "truth": True,
         "why": "对。杯子里的氧气被烧完，外面的空气进不来，火就灭了。"},
        {"q": "炒菜时锅里的油着火了，最好的办法是马上浇一盆水？", "a": "对，水能灭火。", "truth": False,
         "why": "不对。热油遇水会溅开，火反而更大。盖上锅盖隔绝空气才对。"},
    ],
    "bear_warm": [
        {"q": "北极熊的毛底下，皮肤是什么颜色？", "a": "黑色的。", "truth": True,
         "why": "对。毛看起来是白的，底下的皮肤是黑的，晒太阳更容易吸热。"},
        {"q": "北极熊暖和，主要是因为毛是白色的？", "a": "对，白色最保暖。", "truth": False,
         "why": "不对。保暖靠的是厚脂肪和毛缝里夹着的空气，跟颜色关系不大。"},
    ],
    "iceberg_tip": [
        {"q": "一块冰放进一杯淡水里，露出来的大概有多少？", "a": "一小半都不到，大约十分之一。", "truth": True,
         "why": "对。冰的重量大约是同样大小的水的九成，所以九成泡在水里，露出一成左右。"},
        {"q": "冰山露出来的部分越大，说明它底下越小？", "a": "对，上面大底下就小。", "truth": False,
         "why": "不对。露出来的越大，说明整座冰山越大，水下那截也跟着越大，总是九成左右在水下。"},
    ],
    "iceberg_fresh": [
        {"q": "冰山化了的水，咸不咸？", "a": "几乎是淡的。冰山是雪压成的。", "truth": True,
         "why": "对。冰山来自陆地上的冰川，冰川是一年年的雪压成的，所以是淡水冰。"},
        {"q": "冰山是海面冻厚了变成的？", "a": "是，冻得够久就成了冰山。", "truth": False,
         "why": "不对。海面冻成的是海冰，一般一两米厚；冰山是陆地冰川断下来掉进海里的。"},
    ],
    "iceberg_blue": [
        {"q": "很厚很实的冰，为什么看着发蓝？", "a": "红光黄光被冰吸收了，留下蓝光。", "truth": True,
         "why": "对。冰吸收红光比吸收蓝光多，光走得越深，剩下的越偏蓝。"},
        {"q": "冰箱里的冰块是白的，是因为它冻得不够冷？", "a": "对，冻得更冷就会变蓝。", "truth": False,
         "why": "不对。冰块白是因为里面气泡多、又薄，光进去就被弹回来；跟冷不冷没关系。"},
    ],
    "aurora_light": [
        {"q": "极光为什么多出现在南北两极附近？", "a": "地球磁场把太阳吹来的带电粒子引到了两极。", "truth": True,
         "why": "对。磁场在两极附近“开着口”，带电粒子顺着磁力线钻进来，撞上高空空气发光。"},
        {"q": "极光是地上冰雪反射到天上的光？", "a": "是，冰雪越多极光越亮。", "truth": False,
         "why": "不对。极光在一百多公里高的天上发光，是空气自己发的光，海上没冰的地方也看得到。"},
    ],
    "polar_night": [
        {"q": "北极冬天一直是黑夜，是因为太阳离地球远了？", "a": "是，冬天太阳最远。", "truth": False,
         "why": "不对。北半球冬天地球反而离太阳稍近。是地轴歪着，冬天北极背着太阳，转不到有光的一面。"},
        {"q": "北极过极夜的时候，南极是什么样？", "a": "南极一整天都是白天。", "truth": True,
         "why": "对。地轴歪着，北极背着太阳的时候，南极正朝着太阳，就是一整天不落的极昼。"},
    ],
    "lake_fish": [
        {"q": "冬天，湖底的水大概几度？", "a": "四度左右。最重的水沉在最下面。", "truth": True,
         "why": "对。4 度的水最重，沉在湖底，所以湖底一直是 4 度左右。"},
        {"q": "要是水越冷越重，湖会从哪儿开始冻？", "a": "那也是从上面开始冻。", "truth": False,
         "why": "不对。要是越冷越重，最冷的水会沉到底，湖就从底下冻起来，鱼就没地方待了。正因为 4 度最重，湖才从上往下冻。"},
    ],
    "salt_ice": [
        {"q": "撒了盐的冰，摸起来更热还是更冷？", "a": "更冷。冰化的时候要吸热。", "truth": True,
         "why": "对。冰化成水要吸热，盐冰混在一起能冷到零下十几度，以前人们就这样做冰淇淋。"},
        {"q": "海水为什么比湖水难结冰？", "a": "因为海水是热的。", "truth": False,
         "why": "不对。海水里溶着盐，要冷到零下 2 度左右才结冰，跟撒了盐的冰是一个道理，不是因为海水热。"},
    ],
    "white_breath": [
        {"q": "夏天哈气，为什么看不见白气？", "a": "因为夏天嘴里没有水蒸气。", "truth": False,
         "why": "不对。夏天呼出的气里一样有水蒸气，只是外面的空气暖，水蒸气不会变成小水滴，所以看不见。"},
        {"q": "烧开水时壶嘴冒的白气，是什么？", "a": "也是小水珠。水蒸气一出来就遇冷了。", "truth": True,
         "why": "对。壶嘴最近的地方其实是透明的水蒸气，离开一点遇冷才变成白白的小水珠。"},
    ],
    "fall_speed": [
        {"q": "一张纸，和一团揉紧的同样的纸，谁先落地？", "a": "一样重，所以一起落地。", "truth": False,
         "why": "不对。一样重，但揉成团以后空气挡得少，纸团先落地。快慢看空气挡多少，不看重量。"},
        {"q": "月亮上没有空气，锤子和羽毛一起放手呢？", "a": "一起落地。没有空气托着羽毛了。", "truth": True,
         "why": "对。1971 年宇航员真的在月球上做过：锤子和羽毛同时落地。"},
    ],
    "sea_ice": [
        {"q": "冬天，海为什么比湖难冻上？", "a": "海水里有盐，要更冷才冻得上。", "truth": True,
         "why": "对。海水大约要零下 1.8 度才开始结冰，比淡水的 0 度更冷，所以海比湖难冻。"},
        {"q": "刚冻上的新海冰，化了拿来喝行吗？", "a": "行。冰里面都没有盐了。", "truth": False,
         "why": "不对。新冰里还夹着没流走的卤水，有点咸。要放得够久、卤水流干净了，才几乎是淡的。"},
    ],
    "tern_feet": [
        {"q": "鸭子在结了冰的湖上站着，为什么不会粘在冰上？", "a": "它的脚只比冰暖一点点，冰化不了。", "truth": True,
         "why": "对。脚的温度接近冰面，不会把冰化成水再冻住，所以粘不上。"},
        {"q": "那人光着脚站在冰上，是不是也能一样？", "a": "能。人的血也是这么挨着流的。", "truth": False,
         "why": "不对。人的腿里没有这么紧密的\"热血冷血挨着走\"，脚会一直往冰里散热，很快就冻伤了。"},
    ],
    "snow_white": [
        {"q": "雪踩实变成冰，为什么就没那么白、有点透了？", "a": "空隙少了，光不怎么乱跑了。", "truth": True,
         "why": "对。压实以后冰晶之间的空隙少了，光能直直穿过去，就显得透明、发蓝。"},
        {"q": "把碎玻璃堆成一堆，看起来是什么颜色？", "a": "透明的。玻璃是透明的。", "truth": False,
         "why": "不对。一堆碎玻璃看起来是发白的，道理和雪一样：光在很多小碎块里来回反射、折射。"},
    ],
}

BOSS: dict[str, list[dict]] = {
    "iceberg": [
        {"q": "船长说：冰山离得还远，露出来那点不大，开过去没事。", "a": "不行。水下那截大得多，还伸得很远。", "truth": True,
         "why": "对。冰山九成在水下，水下的部分往四周伸，船看着离得远也可能撞上。"},
        {"q": "冰山里的气泡，是很多年前的空气被雪压进去的？", "a": "是。有的冰里的气泡有几千年了。", "truth": True,
         "why": "对。雪压成冰时把空气封在里面，科学家靠这些气泡研究以前的空气。"},
        {"q": "冰山掉进海里以后，海面会马上升高好多？", "a": "会，整座山都进海里了。", "truth": False,
         "why": "不对。冰山在陆地上时没算进海水；掉进海里会让海面升一点点，但一座冰山对整个大海来说太小了，升得几乎看不出来。"},
    ],
    "aurora": [
        {"q": "白天也有极光吗？", "a": "有，只是太阳太亮看不见。", "truth": True,
         "why": "对。白天带电粒子照样撞空气，只是天太亮，淡淡的极光看不出来。"},
        {"q": "赤道附近一年到头白天和黑夜差不多一样长？", "a": "对，差不多各十二个小时。", "truth": True,
         "why": "对。赤道在地球中间，地轴歪不歪对它影响很小，白天黑夜一年都差不多长。"},
        {"q": "极光是很低很低、伸手快够到的光？", "a": "是，在头顶几百米。", "truth": False,
         "why": "不对。极光大多在一百公里以上的高空，比飞机飞得高多了。"},
    ],
    "lake": [
        {"q": "冰为什么浮在水上？", "a": "因为冰里面全是空气泡。", "truth": False,
         "why": "不对。水结成冰的时候分子排得更松，同样大小的冰比水轻，所以浮着。气泡不是主要原因。"},
        {"q": "零下 30 度的时候，往路上撒盐还管用吗？", "a": "不太管用了。太冷，盐水也会冻上。", "truth": True,
         "why": "对。盐水最低大约到零下 21 度还不冻，再冷就不管用了，北方很冷的地方会改撒沙子。"},
        {"q": "清早湖面上的雾，和我哈出来的白气，是一样的东西吗？", "a": "差不多。都是很小很小的小水珠。", "truth": True,
         "why": "对。雾、云、哈出来的白气，都是飘在空中的小水滴。"},
    ],
    "snowfield": [
        {"q": "降落伞为什么能让人慢慢落下来？", "a": "伞撑得很开，空气挡得多。", "truth": True,
         "why": "对。伞面越大，空气阻力越大，人就落得越慢。"},
        {"q": "夏天穿白衣服为什么凉快一点？", "a": "白色把各种颜色的光都送回去，吸得少。", "truth": True,
         "why": "对。白色把大部分光都反射回去，吸收的少，所以没那么热。"},
        {"q": "一样大的铁球和木球，从楼上一起扔下去呢？", "a": "铁球重好多，会快好多。", "truth": False,
         "why": "不对。它们几乎同时落地。一样大、空气挡的差不多，重量不决定快慢。"},
    ],
    "coast": [
        {"q": "海边的潮水，一天里一般涨几次？", "a": "两次。差不多半天一次。", "truth": True,
         "why": "对。大多数海边一天涨两次、退两次，主要是月亮的引力拉着海水。"},
        {"q": "浮在海上的冰全化了，海面会升高吗？", "a": "会。多出来好多水。", "truth": False,
         "why": "不对。浮着的冰本来就排开了和自己一样重的水，化了正好填回去，海面几乎不变。陆地上的冰川化了流进海里，海面才会升高。"},
        {"q": "北极的海水比零度还冷，鱼为什么没冻住？", "a": "海水零下一点还不冻；有的鱼血里还有防冻的东西。", "truth": True,
         "why": "对。海水要零下 1.8 度左右才结冰；北极的一些鱼血里有抗冻蛋白，在更冷的水里也不结冰。"},
    ],
}

CHAPTERS: list[dict] = [
    {"id": "lake", "title": "冰湖", "scene": "lake", "blurb": "冰面底下，鱼还在游。",
     "levels": ["lake_fish", "salt_ice", "white_breath"]},
    {"id": "snowfield", "title": "雪原", "scene": "snowfield", "blurb": "一望无际的白，到底是什么颜色。",
     "levels": ["fall_speed", "snow_white", "lamp_fire"]},
    {"id": "coast", "title": "海边", "scene": "coast", "blurb": "海冰、潮水，还有不怕冷的鸟。",
     "levels": ["sea_ice", "tern_feet", "bear_warm", "rust_nail"]},
    {"id": "iceberg", "title": "冰山", "scene": "iceberg", "blurb": "露出来的只是一角。",
     "levels": ["iceberg_tip", "iceberg_fresh", "iceberg_blue", "seal_breath"]},
    {"id": "aurora", "title": "极光", "scene": "aurora", "blurb": "天上那条会动的绿带子。",
     "levels": ["aurora_light", "polar_night"]},
    {"id": "undersea", "title": "冰下的海", "scene": "undersea", "blurb": "冰底下的水，比零度还冷。",
     "levels": ["cod_antifreeze", "sea_salt"]},
    {"id": "tundra", "title": "冻土苔原", "scene": "tundra", "blurb": "脚底下软软的，再往下是冰。",
     "levels": ["permafrost", "tundra_plants"]},
]
CHAPTER_OF = {lid: ch["id"] for ch in CHAPTERS for lid in ch["levels"]}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
    language.init()  # 地图上画来客营地


def boss_id(cid: str) -> str:
    return f"boss_{cid}"


def _result(kid: int, level_id: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from level_result where kanshan_id=? and level_id=?", (kid, level_id)).fetchone()
    if not r:
        return None
    d = dict(r)
    d["answers"] = json.loads(d["answers"])
    return d


# 各科大考：从这条线的课里出（原来借章节大考的题，化学大考里只有一道化学）。物理线还用雪原那套
BOSS_TRACK: dict[str, list[dict]] = {
    "chem": [
        {"q": "拿杯子扣住燃着的蜡烛，蜡烛灭了，是因为杯子里太热？", "a": "是，被闷热了。", "truth": False,
         "why": "不对。是杯子里的氧气烧完了，外面的空气又进不来。"},
        {"q": "一枚铁钉泡在盐水里，比泡在白开水里锈得快？", "a": "对，快得多。", "truth": True,
         "why": "对。盐让铁和氧气、水的反应快很多，所以海边的铁锈得特别快。"},
        {"q": "海水是咸的，因为河水把陆地上的盐带进海里，水蒸发走了，盐留下来？", "a": "是的，越积越多。", "truth": True,
         "why": "对。河水带着溶解的盐流进海里，蒸发只带走水，盐留在海里。"},
    ],
    "bio": [
        {"q": "海豹潜到冰底下，是用鳃在水里呼吸的？", "a": "是，跟鱼一样。", "truth": False,
         "why": "不对。海豹用肺，得回冰洞口换气；潜水时靠血和肌肉里存的氧气，心跳也会变慢。"},
        {"q": "北极熊不怕冷，主要靠厚脂肪和毛缝里夹着的空气？", "a": "对。", "truth": True,
         "why": "对。脂肪像厚棉被，毛缝里不流动的空气把热锁在身上，跟毛是白的关系不大。"},
        {"q": "北极鳕鱼在零下的海水里不冻住，是因为血里有防冻的蛋白？", "a": "是的。", "truth": True,
         "why": "对。防冻蛋白粘在刚冒出来的小冰晶上，不让它长大。"},
    ],
    "geo": [
        {"q": "苔原夏天到处是水洼，是因为下面的冻土挡着，水渗不下去？", "a": "是。", "truth": True,
         "why": "对。上面一层化了，下面还冻得硬邦邦，水渗不下去就积在地面上。"},
        {"q": "北极冬天有极夜，是因为冬天地球离太阳最远？", "a": "对，太远了照不到。", "truth": False,
         "why": "不对。是地轴歪着，冬天北极整个背着太阳；北半球过冬时地球反而离太阳稍近。"},
        {"q": "极光是太阳吹来的带电粒子撞上高空的空气发出来的光？", "a": "是的。", "truth": True,
         "why": "对。地球磁场把粒子引到两极附近，撞上氧气、氮气就发光。"},
    ],
}


def _questions(level_id: str) -> list[dict]:
    if level_id.startswith("boss_"):
        k = level_id[5:]
        if k in BOSS_TRACK:
            return BOSS_TRACK[k]
        return BOSS[TRACK[k]["boss"]] if k in TRACK else BOSS[k]
    return QUIZ[level_id]


def level_known(level_id: str) -> bool:
    if level_id.startswith("boss_"):
        return level_id[5:] in TRACK
    return level_id in QUIZ and level_id in LESSONS


# ---------- 按科目分线 ----------
SCENE_OF = {lid: ch["scene"] for ch in CHAPTERS for lid in ch["levels"]}
TRACKS: list[dict] = [
    {"id": "phy", "title": "物理", "color": "#1772f6", "blurb": "冷和热、光和影、东西怎么落下来。",
     "levels": ["white_breath", "snow_white", "lake_fish", "iceberg_tip", "fall_speed", "iceberg_blue"], "boss": "snowfield"},
    {"id": "chem", "title": "化学", "color": "#ff8a3d", "blurb": "盐、火、铁锈：东西怎么变成别的东西。",
     "levels": ["salt_ice", "lamp_fire", "rust_nail", "sea_salt"], "boss": "lake"},
    {"id": "bio", "title": "生物", "color": "#3fd8a0", "blurb": "不怕冷的熊、会憋气的海豹。",
     "levels": ["tern_feet", "bear_warm", "seal_breath", "tundra_plants", "cod_antifreeze"], "boss": "coast"},
    {"id": "geo", "title": "地理", "color": "#c79bff", "blurb": "海冰、潮水、极夜和极光。",
     "levels": ["iceberg_fresh", "aurora_light", "polar_night", "sea_ice", "permafrost"], "boss": "aurora"},
]
TRACK = {t["id"]: t for t in TRACKS}
TRACK_OF = {lid: t["id"] for t in TRACKS for lid in t["levels"]} | {f"boss_{t['id']}": t["id"] for t in TRACKS}

# 学段（中国学制）。小学的"科学"不分科，分科从初中开始
BANDS = [("S2", "小学"), ("S3", "小学高年级"), ("S4", "初中"), ("S5", "高中"), ("S6", "高中")]
BAND_NAME = dict(BANDS)
STAGE_RANK = {"S0": 0, "S1": 1, "S2": 2, "S3": 3, "S4": 4, "S5": 5, "S6": 6, "S7": 7, "S8": 8}
# 年龄模式 → 默认起点（只是起点，做分级小测可以改）
AGE_STAGE = {"toddler": "S2", "kid": "S3", "teen": "S4", "adult": "S4", "elder": "S4"}

# 分级小测：每科 6 道，小学 / 初中 / 高中各 2 道；o[0] 是对的（发给前端时打乱）
PLACEMENT: dict[str, list[dict]] = {
    "phy": [
        {"band": "S3", "q": "一块木头和一块一样大的铁块放进水里，会怎样？", "o": ["木头浮，铁块沉", "都沉下去", "都浮起来"]},
        {"band": "S3", "q": "冬天摸铁栏杆比摸木头凉，是因为？", "o": ["铁传热快，把手上的热带走得快", "铁本身的温度更低", "木头会自己发热"]},
        {"band": "S4", "q": "一块冰化成水，质量会？", "o": ["不变", "变小", "变大"]},
        {"band": "S4", "q": "光从空气斜着射进水里，传播方向会？", "o": ["发生偏折", "完全不变", "原路返回"]},
        {"band": "S5", "q": "不计空气阻力，同一高度同时放下铁球和木球，谁先落地？", "o": ["同时落地", "铁球", "木球"]},
        {"band": "S5", "q": "自由落体的物体，速度每秒大约增加多少？", "o": ["约 9.8 m/s", "约 1 m/s", "速度不变"]},
    ],
    "chem": [
        {"band": "S3", "q": "一勺盐放进水里搅一搅，盐去哪了？", "o": ["溶解在水里了", "彻底消失了", "沉到底变成沙子"]},
        {"band": "S3", "q": "下面哪个变化产生了新的物质？", "o": ["木柴燃烧", "冰化成水", "纸撕成碎片"]},
        {"band": "S4", "q": "溶液一定是？", "o": ["均一、稳定的混合物", "无色透明的", "一种纯净物"]},
        {"band": "S4", "q": "往路面的冰上撒盐，冰会？", "o": ["更容易化", "更难化", "没有变化"]},
        {"band": "S5", "q": "1 mol 任何物质含有的粒子数约为？", "o": ["6.02×10²³ 个", "1000 个", "22.4 个"]},
        {"band": "S5", "q": "氧化还原反应的本质是？", "o": ["电子的转移", "有氧气参加", "颜色发生变化"]},
    ],
    "bio": [
        {"band": "S3", "q": "食物链「草 → 兔 → 狐」里，谁是生产者？", "o": ["草", "兔", "狐"]},
        {"band": "S3", "q": "鱼用什么呼吸？", "o": ["鳃", "肺", "皮肤"]},
        {"band": "S4", "q": "鸟类区别于其他动物最主要的特征是？", "o": ["体表有羽毛", "会飞", "卵生"]},
        {"band": "S4", "q": "植物进行光合作用的场所是？", "o": ["叶绿体", "线粒体", "细胞核"]},
        {"band": "S5", "q": "细胞里的遗传物质是？", "o": ["DNA", "蛋白质", "糖类"]},
        {"band": "S5", "q": "有氧呼吸的主要场所是？", "o": ["线粒体", "叶绿体", "核糖体"]},
    ],
    "geo": [
        {"band": "S3", "q": "晴天里，一天中什么时候影子最短？", "o": ["中午", "早上", "傍晚"]},
        {"band": "S3", "q": "地球自转一周大约是？", "o": ["一天", "一个月", "一年"]},
        {"band": "S4", "q": "北极地区的主体是？", "o": ["北冰洋", "南极洲", "亚欧大陆"]},
        {"band": "S4", "q": "一般的地图上，方向是？", "o": ["上北下南，左西右东", "上南下北，左东右西", "上北下南，左东右西"]},
        {"band": "S5", "q": "海水结冰的温度比淡水？", "o": ["更低", "更高", "一样"]},
        {"band": "S5", "q": "地球公转带来的现象是？", "o": ["四季变化", "昼夜交替", "太阳东升西落"]},
    ],
}


def _stage_of(lid: str) -> str:
    from .curriculum import LESSON_UNIT
    u = LESSON_UNIT.get(lid, "")
    return u.split(".")[1] if u.count(".") == 2 else "S4"


def placement(kid: int, track: str) -> dict:
    """这条线从哪个学段开始：做过小测按小测，没做过按年龄模式"""
    with db.conn() as c:
        r = c.execute("select * from track_placement where kanshan_id=? and track=?", (kid, track)).fetchone()
    if r:
        return {"stage": r["stage"], "stage_name": BAND_NAME.get(r["stage"], r["stage"]), "how": r["how"], "right": r["right"]}
    st = db.get_state(kid)
    age = (st[1].get("age_mode") if st else None) or "adult"
    s = AGE_STAGE.get(age, "S4")
    return {"stage": s, "stage_name": BAND_NAME[s], "how": "age", "right": None}


def placement_questions(track: str) -> list[dict]:
    rng = random.Random()
    out = []
    for i, q in enumerate(PLACEMENT[track]):
        opts = list(q["o"])
        rng.shuffle(opts)
        out.append({"i": i, "band": BAND_NAME[q["band"]], "q": q["q"], "options": opts})
    return out


def placement_submit(kid: int, track: str, answers: list[str]) -> dict:
    """按学段往上走：这一段 2 道都对才算过，过了接着看下一段"""
    qs = PLACEMENT[track]
    right = [i < len(answers) and answers[i] == q["o"][0] for i, q in enumerate(qs)]
    stage = "S2"
    for band in ("S3", "S4", "S5"):
        idx = [i for i, q in enumerate(qs) if q["band"] == band]
        if all(right[i] for i in idx):
            stage = band
        else:
            break
    with db.conn() as c:
        c.execute("insert into track_placement(kanshan_id, track, stage, how, right, at) values(?,?,?,?,?,?) "
                  "on conflict(kanshan_id, track) do update set stage=excluded.stage, how=excluded.how, right=excluded.right, at=excluded.at",
                  (kid, track, stage, "test", sum(right), db.now()))
    return {"stage": stage, "stage_name": BAND_NAME[stage], "right": sum(right), "total": len(qs),
            "results": [{"i": i, "ok": ok, "answer": qs[i]["o"][0]} for i, ok in enumerate(right)]}


def cleared_count(kid: int) -> int:
    with db.conn() as c:
        return c.execute("select count(*) from level_result where kanshan_id=? and stars>0 and level_id not like 'boss_%'",
                         (kid,)).fetchone()[0]


def opened_camps(kid: int) -> set[str]:
    """来客营地（不挡主线）：过了 1 关 Archie 的营地开，2 关 Kon，3 关燕鸥小姐"""
    n = cleared_count(kid)
    return {cid for cid, need in (("lake", 1), ("snowfield", 2), ("coast", 3)) if n >= need}


def _previews(track: str, built_units: set[str], from_stage: str, k: int = 2) -> list[dict]:
    """这条线后面还没做好的单元：如实画成"路还在修"，标题是课标里的单元名"""
    from .curriculum import UNITS
    out = []
    for u in UNITS:
        if u["subject"] != track or u["id"] in built_units:
            continue
        if STAGE_RANK[u["stage"]] < STAGE_RANK.get(from_stage, 4):
            continue
        out.append({"id": f"pv_{u['id']}", "title": u["title"], "stage_name": BAND_NAME.get(u["stage"], "高中")})
        if len(out) >= k:
            break
    return out


def track_view(kid: int, tid: str) -> dict:
    """一条线：关卡（按课标顺序）+ 北极熊大考 + 后面还在修的单元"""
    from .curriculum import LESSON_UNIT
    t = TRACK[tid]
    pl = placement(kid, tid)
    levels = []
    prev_done = True
    for k, lid in enumerate(t["levels"]):
        l = LESSONS[lid]
        prog = _progress(kid, lid)
        res = _result(kid, lid)
        stage = _stage_of(lid)
        if res and res.get("stars"):
            status = "cleared"
        elif prog and prog["status"] == "learned":
            status = "quiz"
        elif prog:
            status = "active"
        elif k == 0 or prev_done or STAGE_RANK[stage] <= STAGE_RANK[pl["stage"]]:
            status = "open"
        else:
            status = "locked"
        levels.append({"id": lid, "title": l["title"], "subject": l["subject"], "item": l["item"], "status": status,
                       "stars": (res or {}).get("stars") or 0, "scene": SCENE_OF.get(lid, "lake"),
                       "stage": stage, "stage_name": BAND_NAME.get(stage, "高中")})
        prev_done = status == "cleared"
    bid = f"boss_{tid}"
    bres = _result(kid, bid)
    if bres and bres.get("stars"):
        bstatus = "cleared"
    elif levels and all(l["status"] == "cleared" for l in levels):
        bstatus = "open"
    else:
        bstatus = "locked"
    current = next((l["id"] for l in levels if l["status"] in ("active", "quiz")), None) \
        or next((l["id"] for l in levels if l["status"] == "open"), None) or (bid if bstatus == "open" else None)
    built = {LESSON_UNIT[lid] for lid in t["levels"] if lid in LESSON_UNIT}
    scene = levels[-1]["scene"] if levels else "lake"
    return {
        "id": tid, "title": t["title"], "color": t["color"], "blurb": t["blurb"], "scene": scene,
        "status": "open", "levels": levels,
        "boss": {"id": bid, "status": bstatus, "stars": (bres or {}).get("stars") or 0, "title": f"北极熊大考 · {t['title']}"},
        "previews": _previews(tid, built, pl["stage"]),
        "placement": pl,
        "cleared": sum(l["status"] == "cleared" for l in levels), "total": len(levels),
        "current": current,
    }


def map_view(kid: int, track: str | None = None) -> dict:
    """远征地图：选中的那一条线 + 四条线的概况 + 路边的来客营地"""
    views = {t["id"]: track_view(kid, t["id"]) for t in TRACKS}
    if track not in views:
        # 没指定：上次在学的那条（有讲到一半 / 等北极熊的），不然物理
        track = next((tid for tid, v in views.items() if any(l["status"] in ("active", "quiz") for l in v["levels"])), "phy")
    v = views[track]
    opened = opened_camps(kid)
    return {
        "track": track,
        "tracks": [{"id": x["id"], "title": x["title"], "color": x["color"], "blurb": x["blurb"], "cleared": x["cleared"],
                    "total": x["total"], "placement": x["placement"], "current": x["current"]} for x in views.values()],
        "chapters": [v],
        "current": v["current"],
        "camps": [language.visitor_view(kid, vis, vis["chapter"] in opened) | {"spot": f"camp_{vis['chapter']}"}
                  for vis in language.VISITORS],
    }


def quiz_start(kid: int, level_id: str) -> dict:
    """北极熊来了。普通关要先学会；大考要本章的关都过了"""
    if not level_id.startswith("boss_"):
        prog = _progress(kid, level_id)
        if not prog or prog["status"] != "learned":
            raise ValueError("他还没学会这一关")
    with db.conn() as c:
        # 重玩已经过了的关：只清掉这次的判题，之前拿到的冰晶留着
        c.execute("insert or ignore into level_result(kanshan_id,level_id,answers) values(?,?,?)", (kid, level_id, "{}"))
        c.execute("update level_result set answers='{}' where kanshan_id=? and level_id=?", (kid, level_id))
    qs = _questions(level_id)
    return {"level": level_id, "total": len(qs),
            "questions": [{"q": q["q"], "a": q["a"]} for q in qs]}


def quiz_answer(kid: int, level_id: str, i: int, verdict: bool) -> dict:
    """你判看山第 i 题答得对不对"""
    qs = _questions(level_id)
    if not 0 <= i < len(qs):
        raise ValueError("没有这道题")
    res = _result(kid, level_id)
    if res is None:
        raise ValueError("北极熊还没来")
    answers = res["answers"]
    answers[str(i)] = verdict
    with db.conn() as c:
        c.execute("update level_result set answers=? where kanshan_id=? and level_id=?",
                  (json.dumps(answers), kid, level_id))
    q = qs[i]
    return {"i": i, "right": verdict == q["truth"], "truth": q["truth"], "why": q["why"]}


def finish(kid: int, level_id: str) -> dict:
    """结算冰晶，返回刚解锁的下一关"""
    qs = _questions(level_id)
    res = _result(kid, level_id)
    if res is None or len(res["answers"]) < len(qs):
        raise ValueError("题还没判完")
    right = sum(res["answers"].get(str(i)) == q["truth"] for i, q in enumerate(qs))
    track = TRACK_OF.get(level_id, "phy")

    def _st() -> dict[str, str]:
        v = track_view(kid, track)
        return {l["id"]: l["status"] for l in v["levels"]} | {v["boss"]["id"]: v["boss"]["status"]}
    before = _st()
    if level_id.startswith("boss_"):
        passed = right >= 2
        stars = right if passed else 0
        reasons = [f"判对 {right} / {len(qs)} 题"]
    else:
        prog = _progress(kid, level_id)
        assert prog
        # 卡住的次数：选错一张卡、要一次提示、用自己的话讲了一句却什么都没讲到，各算一次
        slips = prog.get("slips") or 0
        stars = 1 + (slips <= 1) + (right == len(qs))
        passed = True
        own = prog.get("own_words") or 0
        reasons = ["他学会了",
                   "讲得顺，几乎没卡住" if slips <= 1 else f"中间卡住了 {slips} 次",
                   "北极熊的题全判对" if right == len(qs) else f"北极熊的题判对 {right} / {len(qs)}"]
        if own:
            reasons.append(f"有 {own} 个地方是用自己的话讲的，多一颗冰晶")
    best = max(stars, res.get("stars") or 0)
    from . import care
    # 12-07 用户：每打一关都给，可以重复拿
    loot = care.give_safe(kid, fish=stars if passed else 1, toy=1 if passed and (level_id.startswith("boss_") or stars == 3) else 0)
    if care.loot_text(loot):
        reasons.append(care.loot_text(loot))
    if passed and not res.get("stars"):
        from . import diary
        diary.log(kid, "clear", level_id)
    with db.conn() as c:
        c.execute("update level_result set stars=?, cleared_at=coalesce(cleared_at, ?) where kanshan_id=? and level_id=?",
                  (best or None, db.now() if passed else None, kid, level_id))
    after = _st()
    # 刚解锁的：这次从锁着变成能进的那一关（同一条线里）
    unlocked = next((k for k, v in after.items() if before.get(k) == "locked" and v != "locked"), None)
    bonus = bool(not level_id.startswith("boss_") and (_progress(kid, level_id) or {}).get("own_words"))
    return {"level": level_id, "passed": passed, "stars": stars, "best": best, "right": right, "total": len(qs), "bonus": bonus,
            "reasons": reasons, "next": track_view(kid, track)["current"], "unlocked": unlocked, "track": track, "loot": loot}
