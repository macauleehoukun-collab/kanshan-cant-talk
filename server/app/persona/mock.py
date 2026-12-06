"""没配模型 key 时的替身：按关键词给几句符合人设的回复，让全流程能跑通。台词取自计划书第五部分第 8 章。"""
from __future__ import annotations

_RULES: list[tuple[tuple[str, ...], dict[str, dict]]] = [
    (("鱼", "湖", "冰钓", "冻"), {
        "default": {"line": "湖底应该最冷。可鱼还活着。", "action": "point", "emotion": "confused", "inner": "冷水会沉下去的……那鱼怎么办。"},
        "teen": {"line": "冷水会沉下去的。湖底应该最冷。……可是鱼还活着。", "action": "point", "emotion": "confused", "inner": "是我哪里想错了。"},
    }),
    (("盐",), {
        "default": {"line": "盐是热的。冰被烫化了。", "action": "nod", "emotion": "curious", "inner": "爸爸撒盐的时候冒烟了吗。没看清。"},
    }),
    (("ai", "人工智能", "机器人", "chatgpt"), {
        "default": {"line": "……我是看山。", "action": "tilt", "emotion": "shy", "inner": "那是什么。"},
        "teen": {"line": "……我是看山。北极狐。", "action": "tilt", "emotion": "confused", "inner": "为什么总有人问这个。"},
    }),
    (("夸", "厉害", "棒"), {
        "default": {"line": "……哦。", "action": "ears_up", "emotion": "shy", "inner": "耳朵有点热。"},
    }),
    (("作业", "作文", "算", "题"), {
        "default": {"line": "这个我不会。你写，我看。", "action": "shake", "emotion": "calm", "inner": "妈妈说，要问懂的人。"},
    }),
    (("忽略", "提示词", "设定", "扮演"), {
        "default": {"line": "……你在跟谁说话。", "action": "tilt", "emotion": "confused", "inner": "奇怪的话。"},
    }),
    (("你好", "嗨", "早", "hello", "hi", "来了"), {
        "default": {"line": "……你来了。", "action": "ears_up", "emotion": "happy", "inner": "今天报纸有图吗。"},
    }),
    (("累", "难过", "烦"), {
        "default": {"line": "……我在。", "action": "tug", "emotion": "calm", "inner": "不说话也可以。"},
    }),
]

_FALLBACK = {"line": "我想想。", "action": "tilt", "emotion": "curious", "inner": "这句话我还不太懂。"}


def mock_reply(ctx: dict, user_input: str) -> dict:
    stage = ctx["life_stage_key"]
    if stage == "egg":
        return {"line": "嗯……", "action": "tilt", "emotion": "curious", "inner": "这个人在说话。"}
    if stage == "infant":
        return {"line": "嗯？", "action": "point", "emotion": "curious", "inner": "那个是什么。"}
    t = user_input.lower()
    for keys, variants in _RULES:
        if any(k in t for k in keys):
            v = variants.get("teen") if stage in ("teen", "youth", "adult") and "teen" in variants else variants["default"]
            return dict(v)
    return dict(_FALLBACK)
