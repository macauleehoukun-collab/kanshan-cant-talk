"""生命阶段、年龄模式和说话长度。数字来自计划书第一部分 5.2、第五部分 1.4 和 2.1。"""
from __future__ import annotations

STAGES = ["egg", "infant", "child", "teen", "youth", "adult"]

STAGE_NAME = {
    "egg": "刚来",
    "infant": "幼年",
    "child": "童年",
    "teen": "少年",
    "youth": "青年",
    "adult": "成年礼",
}

STAGE_HEIGHT = {"egg": 30, "infant": 40, "child": 52, "teen": 63, "youth": 72, "adult": 75}

STAGE_DESC = {
    "egg": "刚来，话很少，说短句，常常先停一下再说",
    "infant": "幼年，会说短句，什么都想问",
    "child": "童年，能把话说完整，爱问为什么",
    "teen": "少年，能说完整句子，有主见",
    "youth": "青年，会反问、会逗人、能讲清一件事",
    "adult": "已经长大了",
}

COMMON_SENSE = {
    "egg": "北极的冰、雪、海、风、动物和天气；冰钓和做鱼；家里的事",
    "infant": "北极生活和大自然；冰屋里的东西；爸爸的发光盒子（电脑）",
    "child": "北极生活和大自然；手机、书、学校（听说过）；报纸上读到的事",
    "teen": "北极生活和大自然；城市、考试、网络、电脑（爸爸是程序员）；报纸上读到的事",
    "youth": "北极生活和人类世界的常识",
    "adult": "北极生活和人类世界的常识",
}

# 12-07 调大：原来刚来只会"嗯……"、幼年 4 个字，大家进来没法跟他说上话，显得太傻
STAGE_CAP = {"egg": 16, "infant": 22, "child": 32, "teen": 45, "youth": 60, "adult": 60}
MODE_CAP = {"toddler": 14, "kid": 24}

AGE_MODES = ["toddler", "kid", "teen", "adult", "elder"]
AGE_MODE_NAME = {"toddler": "幼幼", "kid": "童趣", "teen": "青少年", "adult": "标准", "elder": "长辈"}

ACTIONS = {
    "idle", "nod", "shake", "tilt", "point", "tug", "turn_away",
    "ears_down", "ears_up", "tail_curl", "jump", "sit_window",
}
EMOTIONS = {"calm", "curious", "confused", "shy", "happy", "stubborn", "sad", "sleepy"}


def talk_factor(traits: dict) -> float:
    """话量系数 0.8–1.3，talkativeness 存 0–0.5。"""
    t = float(traits.get("talkativeness", 0.2))
    return max(0.8, min(1.3, 0.8 + t))


def max_chars(life_stage: str, age_mode: str, traits: dict) -> int:
    stage = STAGE_CAP.get(life_stage, 30)
    mode = MODE_CAP.get(age_mode, 999)
    return int(min(stage, mode) * talk_factor(traits))
