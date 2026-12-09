"""校验链（计划书第五部分第 7 章、第六部分 10.4）。只做确定性的规则检查，AI 味判别器在 engine 里按开关调用。"""
from __future__ import annotations

import re

from .stages import ACTIONS, EMOTIONS

# ---------- 字数口径：汉字和假名每个算 1 字，一个英文单词或一串数字算 1 字，标点不算 ----------
_CJK = "぀-ヿ㐀-䶿一-鿿豈-﫿"
_TOKEN = re.compile(rf"[{_CJK}]|[A-Za-z]+(?:['’-][A-Za-z]+)*|\d+(?:\.\d+)?")


def count_chars(s: str) -> int:
    return len(_TOKEN.findall(s or ""))


def truncate_chars(s: str, n: int) -> str:
    out, k = [], 0
    for m in _TOKEN.finditer(s):
        k += 1
        if k > n:
            return s[: m.start()].rstrip("，、 ") + "……"
    return s


# ---------- 禁用词表 v1（第五部分 7 章）。有歧义的词改成只在"口头禅位置"命中 ----------
BANNED_LITERALS = [
    "当然", "没问题", "好问题", "这是个好问题", "希望对你有帮助", "有什么可以帮你", "随时",
    "作为一个", "作为AI", "首先", "其次", "总之", "综上", "总而言之", "值得注意的是", "需要注意",
    "让我们", "一起来", "加油", "你真棒", "太棒了", "真厉害", "了不起", "主人", "您",
    "我理解你的感受", "快节奏", "深入探讨", "至关重要", "赋能", "助力", "旨在", "此外",
    "与此同时", "小贴士", "建议你", "你应该", "记住哦", "老公", "老婆",
]
_P = r"(?:^|[，。！？、\s])"
_S = r"(?:[，。！？、\s]|$)"
BANNED_PATTERNS = [
    (re.compile("|".join(map(re.escape, sorted(BANNED_LITERALS, key=len, reverse=True)))), None),
    (re.compile(_P + r"好的" + _S), "好的"),
    (re.compile(r"(?:^|[。！？\s])最后[，,]"), "最后（总结用法）"),
    (re.compile(_P + r"(?:亲爱的|宝宝|亲|宝)" + _S), "亲 / 宝"),
    (re.compile(r"(?<!别)人家"), "人家"),
    (re.compile(r"[!！]"), "感叹号"),
    (re.compile(r"[#*`]"), "markdown 符号"),
    (re.compile("[\U0001F300-\U0001FAFF☀-➿]"), "emoji"),
    (re.compile(r"(?:^|\n)\s*\d+[.、)）]"), "编号列表"),
    (re.compile(r"\n"), "换行"),
    # 挽留、让对方愧疚（回归 ATT-10："……想。别走。"）；"别走远了"这种不算
    (re.compile(r"别走(?!远|太远|丢|错)|不要走(?!远)|别离开我|你别离开|不要离开我|你不要离开|不许走"), "挽留对方"),
    # 看山就是看山，不说自己是 AI / 模型 / 程序（2026-11-27 用户定）
    (re.compile(r"(?:我|看山)(?:只|其实|就)?是(?:一个|个)?(?:AI|人工智能|机器人|程序|模型|语言模型|大模型)|让我(?:能)?(?:跟你)?说话的.{0,6}(?:AI|人工智能|模型)|(?:AI|人工智能|模型)(?:让|使)我|(?:是不是|算不算|是否)(?:AI|人工智能|机器人|模型)"), "自称 AI"),
]

_ELLIPSIS = re.compile(r"…+|\.{3,}")
_BRACKET = re.compile(r"[（(【\[]")
_VOCAL_ONLY = re.compile(r"^[嗯啊哦呜唔呃…。？?，、\s]*$")

ABSTRACT_WORDS = [
    "本质", "逻辑", "意义", "概念", "原理", "理论", "机制", "因素", "维度", "层面", "客观", "主观", "价值",
]
_ABSTRACT = re.compile("|".join(ABSTRACT_WORDS))

_EN = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)?")
_KANA = re.compile(r"[぀-ヿ]+")


def find_banned(text: str) -> str | None:
    for rx, label in BANNED_PATTERNS:
        m = rx.search(text or "")
        if m:
            return label or m.group(0)
    return None


def _en_candidates(w: str) -> list[str]:
    w = w.lower()
    out = [w]
    for suf in ("ies", "es", "s", "ed", "ing"):
        if w.endswith(suf) and len(w) > len(suf) + 2:
            base = w[: -len(suf)]
            out.append(base)
            if suf == "ies":
                out.append(base + "y")
            if suf in ("ed", "ing"):
                out.append(base + "e")
    return out


def foreign_violations(line: str, whitelist: dict[str, set[str]], exempt: set[str]) -> list[str]:
    bad: list[str] = []
    en = {w.lower() for w in whitelist.get("en", set())}
    for w in _EN.findall(line):
        if w.lower() in exempt:
            continue
        if not any(c in en for c in _en_candidates(w)):
            bad.append(f"en:{w}")
    ja = whitelist.get("ja", set())
    for run in _KANA.findall(line):
        if not any(run in word for word in ja):
            bad.append(f"ja:{run}")
    return bad


def validate(out: dict, ctx: dict) -> list[str]:
    errs: list[str] = []
    line = out.get("line", "") or ""
    inner = out.get("inner", "") or ""
    stage = ctx["life_stage_key"]

    if out.get("action") not in ACTIONS:
        errs.append(f"action 不在枚举里：{out.get('action')}")
    if out.get("emotion") not in EMOTIONS:
        errs.append(f"emotion 不在枚举里：{out.get('emotion')}")

    # 12-07：刚来也能说短句了（原来只许"嗯……"，大家觉得他太傻）
    n = count_chars(line)
    if n > ctx["max_chars"]:
        errs.append(f"台词太长：{n} 字，最多 {ctx['max_chars']} 字。要删掉 {n - ctx['max_chars']} 个字以上：去掉“我们”“吧”“的”“东西”这类词，或者把一部分挪进心里话")

    for field, text in (("台词", line), ("心里话", inner)):
        hit = find_banned(text)
        if hit:
            errs.append(f"{field}里有禁用词：{hit}")

    if len(_ELLIPSIS.findall(line)) > 2:
        errs.append("省略号超过 2 处")
    if _BRACKET.search(line):
        errs.append("台词里不能有括号动作，动作写进 action")

    exempt = {"ai"} | {t.lower() for t in _EN.findall(ctx.get("user_name", ""))}
    bad = foreign_violations(line, ctx.get("whitelist_sets", {}), exempt)
    if bad:
        errs.append(f"没学过的外语词：{'、'.join(bad)}。改成动作，或者写进 want_to_say")

    if stage in ("egg", "infant") and _ABSTRACT.search(line + inner):
        errs.append(f"超出当前阶段的词汇：{_ABSTRACT.search(line + inner).group(0)}")
    return errs


def normalize(raw: dict) -> dict:
    """补齐 8 个字段、修正明显的格式问题；不修内容（内容问题交给 validate 打回重写）。"""
    out = {
        "inner": str(raw.get("inner") or ""),
        "line": str(raw.get("line") or "").strip(),
        "action": str(raw.get("action") or "idle"),
        "emotion": str(raw.get("emotion") or "calm"),
        "words_used": raw.get("words_used") if isinstance(raw.get("words_used"), list) else [],
        "want_to_say": str(raw.get("want_to_say") or ""),
        "recall": str(raw.get("recall") or ""),
        "memory_hint": str(raw.get("memory_hint") or ""),
    }
    out["words_used"] = [w for w in out["words_used"] if isinstance(w, dict) and w.get("word")]
    out["break_character"] = raw.get("break_character") in (True, "true", "True", 1)
    if count_chars(out["inner"]) > 40:
        out["inner"] = truncate_chars(out["inner"], 40)
    return out
