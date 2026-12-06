"""学科星图：S0–S9 的单元骨架（计划书第二部分第 3、6、7 章）。

冰屋圆窗外的极夜星空：每个单元是一颗星，学段是一片星区（越往上越深，最上面靠近北极星），
同一学科里的前后单元用细线连起来；同一个概念在不同学段的几颗星用彩色的线串起来（螺旋上升）。

骨架按课标主题组织（2022 义务教育课标、2017/2020 普通高中课标、大学基础课），
单元名是主题名，不对应某一版教材的章节号。一共 144 个单元。

星星的状态：
- lit：你教会他了（对应的那一课学会了）；他快忘了的会闪
- ready：这一课已经做好了，在远征路上，还没教
- dark：内容还在路上（如实说，不假装能学）
"""
from __future__ import annotations

SUBJECTS = [
    {"id": "start", "name": "启蒙", "color": "#b8f3ff"},
    {"id": "sci", "name": "小学科学", "color": "#8fd3ff"},
    {"id": "phy", "name": "物理", "color": "#1772f6"},
    {"id": "chem", "name": "化学", "color": "#ff8a3d"},
    {"id": "bio", "name": "生物", "color": "#3fd8a0"},
    {"id": "geo", "name": "地理", "color": "#c79bff"},
    {"id": "uni", "name": "大学", "color": "#ffffff"},
]

STAGES = [
    {"id": "S0", "name": "学前"}, {"id": "S1", "name": "小学 1–2 年级"}, {"id": "S2", "name": "小学 3–4 年级"},
    {"id": "S3", "name": "小学 5–6 年级"}, {"id": "S4", "name": "初中"}, {"id": "S5", "name": "高中必修"},
    {"id": "S6", "name": "高中选择性必修"}, {"id": "S7", "name": "大学基础"}, {"id": "S8", "name": "大学进阶"},
]

# (学科, 学段, [单元名…])。同一学科同一学段内按学习顺序排
_RAW: list[tuple[str, str, list[str]]] = [
    ("start", "S0", ["冷和热", "冰和水", "光和影", "动物朋友", "天上的光", "白天和黑夜"]),
    ("sci", "S1", ["认识周围的物体", "水是什么样的", "空气在哪里", "植物长在哪里", "动物的身体", "天气日历", "太阳和影子", "磁铁"]),
    ("sci", "S2", ["水的三态", "冰融化了", "声音的产生", "光的传播", "温度与温度计", "动物的一生", "植物的生长", "土壤", "岩石和矿物", "地球与月球"]),
    ("sci", "S3", ["热的传递", "物体的沉浮", "简单电路", "力与运动", "溶解", "生物与环境", "食物链", "健康生活", "昼夜与四季", "太阳系"]),
    ("phy", "S4", ["机械运动", "声现象", "物态变化", "光现象", "透镜", "质量与密度", "力", "运动和力", "压强", "浮力", "功和机械能",
                   "简单机械", "内能", "内能的利用", "电流和电路", "电压和电阻", "欧姆定律", "电功率", "生活用电", "电与磁", "信息的传递",
                   "能源与可持续发展"]),
    ("chem", "S4", ["走进化学世界", "空气和氧气", "物质构成的奥秘", "自然界的水", "化学方程式", "碳和碳的氧化物", "燃料及其利用",
                    "金属和金属材料", "溶液", "酸和碱", "盐和化肥"]),
    ("bio", "S4", ["生物和生物圈", "细胞", "生物体的结构层次", "绿色植物", "光合作用与呼吸作用", "人体的营养", "人体的呼吸",
                   "人体内物质的运输", "动物的主要类群", "动物的运动和行为", "微生物", "生物的生殖和发育", "遗传与变异"]),
    ("geo", "S4", ["地球和地图", "陆地和海洋", "天气与气候", "居民与聚落", "极地地区", "中国的疆域", "中国的地形", "中国的气候",
                   "中国的河流", "自然资源", "区域地理", "地理与环境保护"]),
    ("phy", "S5", ["运动的描述", "匀变速直线运动", "自由落体", "相互作用", "牛顿运动定律", "曲线运动", "万有引力", "机械能守恒"]),
    ("phy", "S6", ["静电场", "电路", "磁场", "电磁感应", "热学", "光学", "原子与原子核", "波粒二象性"]),
    ("chem", "S5", ["物质的量", "离子反应", "氧化还原", "元素周期律", "化学键"]),
    ("chem", "S6", ["化学反应与能量", "反应速率与平衡", "水溶液中的离子平衡", "有机化合物", "物质结构与性质"]),
    ("bio", "S5", ["细胞的分子组成", "细胞的能量供应", "细胞的生命历程", "遗传的分子基础"]),
    ("bio", "S6", ["生物的进化", "稳态与调节", "生物与环境", "生物技术"]),
    ("geo", "S5", ["宇宙中的地球", "太阳对地球的影响", "地球的运动", "大气的运动", "水循环"]),
    ("geo", "S6", ["海水的性质与运动", "地貌", "自然环境的整体性", "人类与环境"]),
    ("uni", "S7", ["热力学", "电磁学", "稀溶液的依数性", "动物生理生态", "冰冻圈"]),
    ("uni", "S8", ["空间物理", "气候系统", "进化生物学", "极地科学前沿"]),
]

UNITS: list[dict] = []
for subj, stage, titles in _RAW:
    for i, t in enumerate(titles):
        UNITS.append({"id": f"{subj}.{stage}.{i}", "subject": subj, "stage": stage, "title": t})
assert len(UNITS) == 144, len(UNITS)
_BY_TITLE = {(u["subject"], u["title"]): u["id"] for u in UNITS}


def uid(subject: str, title: str) -> str:
    return _BY_TITLE[(subject, title)]


# 同一学科前后单元：同一学段内按顺序连；跨学段连到上一学段的最后一个
PREREQ: list[tuple[str, str]] = []
_last: dict[str, str] = {}
for u in UNITS:
    key = "sci" if u["subject"] in ("start", "sci") else u["subject"]
    if key in _last:
        PREREQ.append((_last[key], u["id"]))
    _last[key] = u["id"]

# 螺旋上升：同一个概念在不同学段的几颗星（计划书第二部分第 6 章的例子）
THREADS = [
    {"id": "ice", "name": "冰和水", "color": "#3fd8ff", "units": [
        uid("start", "冰和水"), uid("sci", "水的三态"), uid("phy", "物态变化"), uid("phy", "质量与密度"),
        uid("chem", "溶液"), uid("chem", "水溶液中的离子平衡"), uid("uni", "稀溶液的依数性")]},
    {"id": "aurora", "name": "极光", "color": "#3fd8a0", "units": [
        uid("start", "天上的光"), uid("geo", "极地地区"), uid("geo", "太阳对地球的影响"), uid("phy", "磁场"),
        uid("phy", "原子与原子核"), uid("uni", "空间物理")]},
    {"id": "light", "name": "光", "color": "#ffe27a", "units": [
        uid("start", "光和影"), uid("sci", "光的传播"), uid("phy", "光现象"), uid("phy", "光学"), uid("phy", "波粒二象性")]},
    {"id": "cold", "name": "怎么不怕冷", "color": "#ff8a3d", "units": [
        uid("start", "冷和热"), uid("sci", "热的传递"), uid("phy", "内能"), uid("bio", "动物的主要类群"), uid("uni", "动物生理生态")]},
]

# 已经做好的课 → 它点亮哪颗星
LESSON_UNIT = {
    "lake_fish": uid("phy", "质量与密度"),
    "salt_ice": uid("chem", "溶液"),
    "white_breath": uid("phy", "物态变化"),
    "fall_speed": uid("phy", "自由落体"),
    "snow_white": uid("phy", "光现象"),
    "sea_ice": uid("geo", "海水的性质与运动"),
    "tern_feet": uid("bio", "动物的主要类群"),
    # 11-27 冰山、极光两章
    "iceberg_tip": uid("phy", "浮力"),
    "iceberg_blue": uid("phy", "光学"),
    "iceberg_fresh": uid("geo", "极地地区"),
    "aurora_light": uid("geo", "太阳对地球的影响"),
    "polar_night": uid("geo", "地球的运动"),
    "lamp_fire": uid("chem", "燃料及其利用"),
    "bear_warm": uid("bio", "生物和生物圈"),
    "rust_nail": uid("chem", "金属和金属材料"),
    "seal_breath": uid("bio", "动物的运动和行为"),
    "cod_antifreeze": uid("bio", "生物与环境"),
    "sea_salt": uid("chem", "自然界的水"),
    "permafrost": uid("geo", "天气与气候"),
    "tundra_plants": uid("bio", "绿色植物"),
}


def starmap(learned: list[dict], memory: list[dict], lessons: dict[str, dict]) -> dict:
    """learned = lesson.notebook()；memory = memory.status()；lessons = lesson.LESSONS"""
    have = {e["id"]: e for e in learned}
    mem = {m["id"]: m for m in memory}
    unit_lesson = {u: l for l, u in LESSON_UNIT.items()}
    out = []
    for u in UNITS:
        lid = unit_lesson.get(u["id"])
        st = "dark"
        extra: dict = {}
        if lid and lid in have:
            st = "lit"
            extra = {"lesson": lid, "lesson_title": lessons[lid]["title"], "learned_at": have[lid]["learned_at"],
                     "quote": have[lid].get("quote"), "memory": mem.get(lid, {}).get("level", "clear")}
        elif lid:
            st = "ready"
            extra = {"lesson": lid, "lesson_title": lessons[lid]["title"]}
        out.append({**u, "status": st, **extra})
    lit = sum(u["status"] == "lit" for u in out)
    return {"subjects": SUBJECTS, "stages": STAGES, "units": out, "prereq": PREREQ, "threads": THREADS,
            "lit": lit, "ready": sum(u["status"] == "ready" for u in out), "total": len(out)}
