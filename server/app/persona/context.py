"""上下文组装（第六部分 4.3、10.1）。记忆相关字段先留空位，11.27 接记忆服务时填上。"""
from __future__ import annotations

import datetime as dt

from .prompt import MODE_RULES
from .stages import AGE_MODE_NAME, COMMON_SENSE, STAGE_DESC, STAGE_NAME, max_chars

# 语气示例（第五部分第 8 章），按阶段挑
FEW_SHOTS = {
    "child": [
        "【耳朵竖起来】……你来了。北极熊说今天冰很好滑。",
        "【耳朵抖了一下】……哦。",
        "冬天我变白，是因为我想藏起来。我很努力地想。",
        "你卡在哪一步。先说题目问的是什么。",
        "我猜是太阳斜着照。北极的太阳就一直斜着。对吗。",
    ],
    "teen": [
        "【盯着滑块】……巧合。 ｛不是巧合。｝",
        "那冰为什么不沉下去。冰比水还冷啊。",
        "所以……湖是给自己盖了一层冰被子。鱼睡在被子下面。",
        "先别管公式。你说说，水变冰的时候，变大了还是变小了。",
        "那我考你一个：海水为什么冻得比湖水晚。",
    ],
    "youth": [
        "在想一件事。想好了告诉你。可能明天。",
        "那如果湖很浅呢。浅到一冬天都冻透了。鱼去哪。",
        "这次冻得很结实。【敲敲冰雕】你听。",
        "这个我也没想明白。我们拆开看：先弄清楚热是怎么跑出去的。",
        "你刚才说的我复述一遍，你看对不对：冰比水轻，所以浮着。",
    ],
}
FEW_SHOTS["infant"] = ["【揉眼睛】早。今天风大。", "冰上那个洞，是我钓鱼挖的。", "这个我不懂。你先说，我听着。"]
FEW_SHOTS["egg"] = ["【往前挪了一步】……你好。我是看山。", "冷吗。我不冷，我有毛。", "那个……我没见过。你教我。"]
FEW_SHOTS["adult"] = FEW_SHOTS["youth"]

DEFAULT_SCENE = "冰屋里。{user_name}来了，你们在聊天。"


def arctic_season(now: dt.datetime) -> str:
    m = now.month
    if m in (12, 1):
        return "极夜，外面一直是黑的，常有极光"
    if m in (11, 2):
        return "冬天，白天很短"
    if m in (6, 7):
        return "极昼，太阳一直不落"
    if m in (5, 8):
        return "夏天，白天很长"
    return "春秋，冰在慢慢变化"


def build_context(kanshan: dict, user: dict, scene: dict | None = None) -> dict:
    scene = scene or {}
    stage, mode = kanshan["life_stage"], user["age_mode"]
    vocab: dict[str, list[str]] = kanshan.get("vocab", {})
    now = dt.datetime.now()
    user_name = user["name"]
    return {
        "user_name": user_name,
        "life_stage": STAGE_NAME[stage],
        "life_stage_key": stage,
        "stage_desc": STAGE_DESC[stage],
        "common_sense_scope": COMMON_SENSE[stage],
        "age_mode": AGE_MODE_NAME[mode],
        "age_mode_key": mode,
        "age_mode_rules": MODE_RULES[mode],
        "max_chars": max_chars(stage, mode, kanshan.get("traits", {})),
        "learned_concepts": kanshan.get("learned_concepts", []),
        "current_belief": scene.get("current_belief", "（这件事你还没有想法）"),
        "whitelist_by_lang": {k: v for k, v in vocab.items() if v},
        "whitelist_sets": {k: set(v) for k, v in vocab.items()},
        "fading_items": [],
        "out_of_stage_note": scene.get("out_of_stage_note", "比如高中和大学才学的公式、术语"),
        "prereq_title": scene.get("prereq_title", "更基础的东西"),
        "traits_natural_language": traits_to_text(kanshan.get("traits", {})),
        "catchphrases": kanshan.get("catchphrases", [])[:3],
        "core_memories": kanshan.get("core_memories", []),
        "user_facts": [],
        "recent_summary": "",
        "retrieved_episodes": [],
        "absence_context": "",
        "scene_prompt": scene.get("prompt") or DEFAULT_SCENE.format(user_name=user_name),
        "local_time": now.strftime("%H:%M"),
        "arctic_season": arctic_season(now),
        "few_shots": "\n".join(FEW_SHOTS.get(stage, [])),
    }


def traits_to_text(traits: dict) -> str:
    parts = []
    b = traits.get("boldness", 0.3)
    s = traits.get("stubbornness", 0.3)
    h = traits.get("humor", 0.2)
    parts.append("比刚来的时候敢猜一点了，说错也没那么怕。" if b >= 0.5 else "还是怕说错，没把握的时候宁可不说。")
    if s >= 0.5:
        parts.append("被说错的时候会先嘴硬一下。")
    if h >= 0.5:
        parts.append("偶尔会冒一句冷幽默。")
    return "".join(parts)


def stage_name(stage: str) -> str:
    return STAGE_NAME[stage]
