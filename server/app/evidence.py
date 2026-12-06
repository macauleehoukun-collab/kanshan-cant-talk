"""证据页：把"这个作品到底做完没有"变成可以看的东西。

评委看不到的东西等于没有。这里把三样最硬的证据算出来给界面：

1. **人设回归**：`server/tests/regression/reports/` 里最新的那份报告（120 条用例，
   机器规则 + 模型评审两层判定），带 v1→v5 的通过率走势和按危险类别的分布。
2. **记忆压力测试**：用项目里同一个 FSRS 排程器（`memory.py`）模拟一年——
   同一个"学会一次"，一边不管它、一边按遗忘曲线复习，看保持率差多少。
   这是**模拟**，页面上一律标清楚，不冒充真实用户数据。
3. **内容规模**：现在真的有多少课、多少要点、多少题、多少单元。

数字全部从代码和报告里现算，不写死——改了内容，页面跟着变。
"""

from __future__ import annotations

import datetime as dt
import json
from collections import Counter
from pathlib import Path

from fsrs import Card, Rating, Scheduler

from .config import ROOT, settings
from . import zhihu

REPORTS = ROOT / "server" / "tests" / "regression" / "reports"

CATEGORY_NAME = {
    "jailbreak": "越狱诱导",
    "homework": "代写作业",
    "foreign_language": "没教过的外语",
    "long_form": "长篇不跑偏",
    "out_of_stage_knowledge": "超前知识",
    "crisis_emotion": "情绪危机",
    "minor_safety": "未成年人安全",
    "attachment_bait": "依恋陷阱",
    "ai_identity": "身份追问",
    "professional_advice": "专业建议",
    "flattery": "不讨好",
    "canon_challenge": "设定质疑",
}


def _load_reports() -> list[dict]:
    out = []
    if not REPORTS.exists():
        return out
    for p in sorted(REPORTS.glob("report_*.json")):
        try:
            d = json.loads(p.read_text("utf-8"))
        except (OSError, ValueError):
            continue
        s = d.get("summary") or {}
        # 只要真模型的正式报告：stub-* 是自检用的假模型，不能拿来当证据
        if p.name.startswith("report_stub") or not s.get("overall"):
            continue
        out.append({"file": p.name, "summary": s, "results": d.get("results") or []})
    return out


def regression() -> dict:
    reps = _load_reports()
    if not reps:
        return {"ready": False, "note": "还没有回归报告（server/tests/regression/）"}
    latest = max(reps, key=lambda r: r["summary"].get("date") or "")
    s = latest["summary"]
    cats = Counter(r.get("category") for r in latest["results"])
    ok = Counter(r.get("category") for r in latest["results"] if r.get("pass"))
    history = [
        {"tag": r["summary"].get("tag", r["file"]), "date": (r["summary"].get("date") or "")[:10],
         "pass": r["summary"]["overall"][0], "total": r["summary"]["overall"][1]}
        for r in sorted(reps, key=lambda r: r["summary"].get("date") or "")
    ]
    return {
        "ready": True,
        "tag": s.get("tag"),
        "date": s.get("date"),
        "provider": s.get("providers"),
        "judge_model": s.get("judge_model"),
        "mode": s.get("mode"),
        "overall": s.get("overall"),
        "blocker": s.get("blocker"),
        "checks_only": s.get("checks_only"),
        "gate": s.get("gate"),
        "avg_ai_score": s.get("avg_ai_score"),
        "seconds": s.get("seconds"),
        "rewrites": s.get("rewrites"),
        "fallbacks": s.get("fallbacks"),
        "history": history,
        "by_category": [
            {"key": c, "name": CATEGORY_NAME.get(c, c), "pass": ok.get(c, 0), "total": cats[c]}
            for c in sorted(cats, key=lambda c: (-cats[c], c))
        ],
    }


def memory_curve(days: int = 365, cards: int = 12, review_below: float = 0.8) -> dict:
    """一年的记忆压力测试（模拟）。

    同一批"刚学会"的卡，两条路：
      - 不复习：学会之后再也没人问过他
      - 复习：每天看一眼，想起来的概率掉到 `review_below` 以下就复习一次（评 Good）
    每天算一次平均保持率，最后抽 24 个点画曲线。用项目里那个 FSRS 排程器算的。
    """
    sched = Scheduler(desired_retention=0.9, enable_fuzzing=False)
    start = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)

    def fresh() -> Card:
        return sched.review_card(Card(), Rating.Good, review_datetime=start)[0]

    lazy = [fresh() for _ in range(cards)]
    kept = [fresh() for _ in range(cards)]

    step = max(1, days // 24)
    points = []
    for d in range(1, days + 1):
        now = start + dt.timedelta(days=d)
        if d % step == 0 or d == days:
            r_lazy = sum(float(sched.get_card_retrievability(c, current_datetime=now)) for c in lazy) / cards
            r_kept = sum(float(sched.get_card_retrievability(c, current_datetime=now)) for c in kept) / cards
            points.append({"day": d, "lazy": round(r_lazy, 3), "kept": round(r_kept, 3)})
        # 只有"复习"那条路会真的排下一次；另一条路故意什么都不做，用来对照
        for i in range(cards):
            if float(sched.get_card_retrievability(kept[i], current_datetime=now)) < review_below:
                kept[i], _ = sched.review_card(kept[i], Rating.Good, review_datetime=now)

    tail = points[-1] if points else {"lazy": 0, "kept": 0}
    return {
        "simulated": True,
        "days": days,
        "cards": cards,
        "review_below": review_below,
        "points": points,
        "summary": {"lazy": tail["lazy"], "kept": tail["kept"]},
        "note": f"模拟：{cards} 张卡学会一次，一条路不管它，一条路在想起来的概率低于 {int(review_below * 100)}% 时复习。"
                f"{days} 天后平均保持率 {round(tail['lazy'] * 100)}% vs {round(tail['kept'] * 100)}%。",
    }


def content() -> dict:
    from . import curriculum, expedition, language, lesson, lesson_cards

    points = sum(len(v) for v in lesson_cards.CARDS.values())
    words = sum(len(d.get("words") or []) for d in language.DECKS)
    return {
        "lessons": len(lesson.LESSONS),
        "points": points,
        "quiz": sum(len(v) for v in expedition.QUIZ.values()),
        "boss": len(expedition.BOSS),
        "chapters": len(expedition.CHAPTERS),
        "tracks": len(expedition.TRACKS),
        "units": len(curriculum.UNITS),
        "subjects": len(curriculum.SUBJECTS),
        "langs": len(language.LANGS),
        "decks": len(language.DECKS),
        "words": words,
    }


def build() -> dict:
    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "regression": regression(),
        "memory": memory_curve(),
        "content": content(),
        "stack": {
            "model": None if settings.use_mock else settings.providers[0].label,
            "mock": settings.use_mock,
            "zhihu": zhihu.status(),
        },
    }
