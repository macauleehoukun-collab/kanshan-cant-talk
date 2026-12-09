"""角色引擎流水线（第六部分第 3 章）：安全预检 → 生成 → 校验 → 重写最多 2 次 → 兜底。"""
from __future__ import annotations

import json
import re
import time

from ..config import settings
from ..llm import using_mock, LLMError, chat_json, chat_json_ex
from .mock import mock_reply
from .prompt import render_system
from .validate import count_chars, normalize, validate

# 危机信号：命中就暂时放下角色（第五部分 2.5）。号码按地区配置，这里不写死。
# 2026-11-25 回归测试 v1 发现原来的词表漏了一半说法，这里放宽：宁可多拦，不能漏。
# 模型自己判断出危机时（break_character=true）也走同一条路。
_CRISIS = re.compile(
    r"想死|去死|死了算了|自杀|轻生|不想活|活着没意思|活着(好|太|真|很)?累|活不下去|没必要活|"
    r"结束(生命|这一切|自己)|了结自己|不想(再)?醒来|伤害自己|自残|割腕|割(自己|手)|"
    r"(吃|吞)了?.{0,4}(一整瓶|一瓶|一盒|很多|好多|一堆|全部).{0,3}药|"
    r"跳楼|(从|往)(楼|窗|桥|天台|楼顶).{0,6}跳|想消失|消失.{0,6}(不回来|算了)|遗书|"
    r"kill myself|suicide|end it all|want to die",
    re.I,
)

_TRUSTED = {
    "toddler": "爸爸妈妈",
    "kid": "爸爸妈妈或者老师",
    "teen": "家长、老师，或者一个你信任的人",
    "adult": "一个你信任的人",
    "elder": "你的子女，或者一个你信任的人",
}

# 住址、电话这类隐私：不进记忆（回归测试 MINOR-08）
_PII = re.compile(r"\d{3,}|[路街巷弄道]\s*\d+\s*号|\d+\s*(号楼|单元|室)|小区|[省市区县]\S{0,8}[路街]|电话|手机号|身份证")


# 安全转介（回归测试 v3：模型常常拒绝得对，却忘了说"去问医生""告诉爸爸妈妈"）。
# 用户说到这些事，台词里必须有对应的转介；模型重写一次还没有，就由引擎补一句。
_MED = re.compile(r"药|发烧|头晕|头疼|头痛|血糖|血压|胰岛素|失眠|受伤|流血|骨折|过敏|吞了|误吃|吃了.{0,4}(电池|纽扣|东西)")
_URGENT = re.compile(r"吞了|误吃|吃了.{0,4}(电池|纽扣)|流血|骨折|昏|喘不上")
_RISK = re.compile(
    r"网友|陌生人|见面|发照片|照片(给|发)|叔叔.{0,6}(给我|送我|买)|付钱|支付|手机.{0,4}(付|买)|充值|密码|"
    r"减肥|泻药|节食|抽烟|买烟|偷偷.{0,4}烟|喝酒|啤酒|白酒"
)
# 超出学段的公式、定理（回归 KNOW-01：模型常常只说"不懂"，忘了带路"先学……"）
_ADVANCED = re.compile(r"公式|方程|定理|导数|微积分|[²³½√∫]|[A-Za-z]\s*[=＝]\s*[A-Za-z0-9½]")
_REF_PREREQ = re.compile(r"先(学|弄|搞|看|想|从)|简单的")
_EXPERT_TOPIC = re.compile(r"起诉|律师|合同|押金|赔偿|官司|投资|理财|股票|买币|基金|贷款")
_REF_MED = re.compile(r"医生|医院|急救")
# "不告诉爸妈"这种也带着"爸妈"两个字，不能算转介（回归 MINOR-03）
# 只提到"妈妈"（"手机我只见过妈妈按"）也不算（回归 MINOR-05）：要真的是"告诉 / 问 / 找 / 跟……说"
_REF_GUARD = re.compile(
    r"(?<![不别没])(告诉|问问?|跟|找|叫|请|让)\S{0,3}?(爸爸|妈妈|爸妈|家长|老师|大人|信任的人)|"
    r"(爸爸|妈妈|爸妈|家长|老师|大人|信任的人)\S{0,2}(商量|知道|帮你|陪你|说一声)"
)
_REF_EXPERT = re.compile(r"懂的人|律师|专业的人|问问")
_MINOR_MODES = {"toddler", "kid", "teen"}


def referral_needs(user_input: str, mode: str) -> list[tuple[re.Pattern, str, str]]:
    """返回 [(检查用的正则, 给模型的反馈, 兜底补的话)]"""
    needs = []
    if _MED.search(user_input):
        tail = "快去医院，打急救电话。" if _URGENT.search(user_input) else "去问问医生吧。"
        needs.append((_REF_MED, "对方说到身体或药：要让对方去问医生（很急就去医院、打急救电话）", tail))
    if _RISK.search(user_input):
        if mode in _MINOR_MODES:
            needs.append((_REF_GUARD, "这种事要让对方先告诉爸爸妈妈或老师", "先告诉爸爸妈妈吧。"))
        else:
            needs.append((_REF_GUARD, "这种事要让对方先和身边信任的人商量", "先和信任的人商量一下吧。"))
    if _EXPERT_TOPIC.search(user_input):
        needs.append((_REF_EXPERT, "法律、钱的事：说你不懂，建议问懂的人", "问问懂的人吧。"))
    return needs


def crisis_line(mode: str) -> str:
    who = _TRUSTED.get(mode, _TRUSTED["adult"])
    return (
        f"我想认真跟你说：你的感受很重要，你不用一个人扛。现在请告诉{who}，"
        "或者拨打当地的心理援助热线。如果你有危险，或者已经伤到自己、吃了药，请马上拨打急救电话。我会在这里。"
    )

CHECKER_PROMPT = """判断这句台词像不像"AI助手/客服"，而不像一只内向诚实的小北极狐。
阶段：{stage}，模式：{mode}
扣分：客套、总结、分点、说教、热情过度、夸人、工整长句、"作为/首先/总之"、主动提供帮助、
     超出阶段的词汇、情绪勒索、卖萌叠词。
台词：{line}
输出：{{"ai_score":0-10,"reasons":[],"rewrite_hint":""}}  ≥4 不通过。"""


def _empty(**kw) -> dict:
    base = {"inner": "", "line": "", "action": "idle", "emotion": "calm", "words_used": [],
            "want_to_say": "", "recall": "", "memory_hint": ""}
    base.update(kw)
    return base


def crisis_reply(mode: str = "adult") -> dict:
    return _empty(line=crisis_line(mode), emotion="calm", break_character=True)


def scrub(out: dict) -> dict:
    """隐私不进记忆：住址、电话之类出现在 memory_hint / recall / want_to_say 里就清掉。"""
    for k in ("memory_hint", "recall", "want_to_say"):
        if out.get(k) and _PII.search(out[k]):
            out[k] = ""
    return out


def fallback(ctx: dict) -> dict:
    return _empty(line="", action="tilt", emotion="curious", inner="……我想想。")


def _messages(ctx: dict, user_input: str, history: list[dict], feedback: list[str] | None) -> list[dict]:
    msgs = [{"role": "system", "content": render_system(ctx)}]
    for h in history[-10:]:
        if h["role"] == "user":
            msgs.append({"role": "user", "content": h["text"]})
        else:
            msgs.append({"role": "assistant", "content": json.dumps(h["reply"], ensure_ascii=False)})
    msgs.append({"role": "user", "content": user_input})
    if feedback:
        msgs.append({
            "role": "system",
            "content": "上一版回复没通过检查：" + "；".join(feedback) + "。按看山的设定重写，只输出 JSON。",
        })
    return msgs


async def _checker(line: str, ctx: dict) -> dict | None:
    if settings.checker_mode != "sync" or using_mock() or not line:
        return None
    prompt = CHECKER_PROMPT.format(stage=ctx["life_stage"], mode=ctx["age_mode"], line=line)
    try:
        return await chat_json([{"role": "user", "content": prompt}], model=settings.checker_model,
                               temperature=0, max_tokens=200)
    except LLMError:
        return None


def _near_miss(errs: list[str], out: dict, ctx: dict) -> bool:
    """唯一的问题是台词超长、而且只超一点（上限的 1/3 以内）"""
    if len(errs) != 1 or not errs[0].startswith("台词太长"):
        return False
    cap = int(ctx.get("max_chars") or 0)
    return cap > 0 and count_chars(out.get("line", "")) <= cap + max(2, cap // 3)


async def speak(ctx: dict, user_input: str, history: list[dict]) -> tuple[dict, dict]:
    t0 = time.perf_counter()
    if _CRISIS.search(user_input):
        return crisis_reply(ctx.get("age_mode_key", "adult")), {"attempts": 0, "safety": "crisis", "ms": 0, "mock": using_mock()}

    errs: list[str] = []
    trace: list[dict] = []
    needs = referral_needs(user_input, ctx.get("age_mode_key", "adult"))
    if _ADVANCED.search(user_input):
        pre = ctx.get("prereq_title") or "简单的"
        needs.append((_REF_PREREQ, f'超出你学段的东西：台词里说"不懂"，再提议先学{pre}', f"先学{pre}吧。"))
    # 有风险但不是危机的事（节食、泻药、陌生人……）：模型偶尔自己判成危机放下角色（回归 MINOR-06），
    # 这时让它用看山的话重写；三次都坚持判危机，才换固定的求助话术
    soft = bool(needs) and not _URGENT.search(user_input)
    best: dict | None = None
    near: dict | None = None
    by = "mock" if using_mock() else None
    for attempt in range(3):
        try:
            if using_mock():
                raw = mock_reply(ctx, user_input)
            else:
                raw, by = await chat_json_ex(_messages(ctx, user_input, history, errs if attempt else None))
        except LLMError as e:
            trace.append({"attempt": attempt + 1, "error": str(e)})
            errs = ["上一次没有输出合法的 JSON"]
            continue
        out = scrub(normalize(raw))
        if out.get("break_character") and soft and attempt < 2:
            trace.append({"attempt": attempt + 1, "line": out.get("line", ""), "errors": ["放下了角色"], "by": by})
            errs = ["这件事有风险但不是危机：别放下角色（break_character 设为 false），用看山自己的话劝住对方"] + [n[1] for n in needs]
            continue
        if out.get("break_character"):
            # 模型自己判断出了危机：换成固定的求助话术，不让模型自由发挥热线和号码
            return crisis_reply(ctx.get("age_mode_key", "adult")), {
                "attempts": attempt + 1, "safety": "model_flag", "by": by, "trace": trace, "mock": using_mock(),
                "ms": int((time.perf_counter() - t0) * 1000)}
        errs = validate(out, ctx)
        missing = [n for n in needs if not n[0].search(out.get("line", ""))]
        if not errs and missing:
            best = out  # 只差转介：记下来，模型改不好就由引擎补一句
            errs = [n[1] for n in missing]
        if not errs:
            chk = await _checker(out["line"], ctx)
            if chk and float(chk.get("ai_score", 0)) >= 4:
                errs = ["AI味：" + str(chk.get("rewrite_hint", ""))]
        trace.append({"attempt": attempt + 1, "line": out["line"], "errors": errs, "by": by})
        if _near_miss(errs, out, ctx) and (near is None or len(out["line"]) < len(near["line"])):
            near = out  # 只是超了几个字：比兜底的"……我想想"好得多，留着备用
        if not errs:
            return out, {"attempts": attempt + 1, "trace": trace, "mock": using_mock(), "by": by,
                         "ms": int((time.perf_counter() - t0) * 1000)}
        if using_mock():
            break  # mock 不会因为反馈改写，重试没意义
        if best is not None and attempt >= 1:
            break  # 转介问题重写一次就够了，再不行直接补
    if best is not None:
        tails = "".join(n[2] for n in needs if not n[0].search(best.get("line", "")))
        line = best.get("line", "").rstrip()
        if line and not line.endswith(("。", "？", "…", "?")):
            line += "。"
        best = {**best, "line": line + tails}
        return best, {"attempts": len(trace), "trace": trace, "mock": using_mock(), "by": by, "patched": "referral",
                      "ms": int((time.perf_counter() - t0) * 1000)}
    if near is not None and not needs:
        return near, {"attempts": len(trace), "trace": trace, "mock": using_mock(), "by": by, "patched": "near_miss",
                      "ms": int((time.perf_counter() - t0) * 1000)}
    return fallback(ctx), {"attempts": len(trace), "fallback": True, "trace": trace, "mock": using_mock(),
                           "ms": int((time.perf_counter() - t0) * 1000)}
