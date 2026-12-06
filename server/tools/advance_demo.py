"""把演示看山（id 1）某一条线（phy / chem / bio / geo）的关全部过掉（含北极熊大考），用于在浏览器里验证后面的东西。

用法：server/.venv/Scripts/python.exe server/tools/advance_demo.py phy [到这一关为止（不含）]
会改真的存档 server/data/kanshan.db：先自己备份一份，验证完拷回去。
课用关键词兜底判定（不调模型），北极熊的题全按标准答案判。
"""
import asyncio, os, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
for k in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"):
    os.environ[k] = ""
from app import db, lesson, expedition
db.init()
track = sys.argv[1]
stop = sys.argv[2] if len(sys.argv) > 2 else None
async def main():
    t = expedition.TRACK[track]
    for lid in list(t["levels"]) + [f"boss_{track}"]:
        if lid == stop:
            break
        if True:
            r = expedition._result(1, lid)
            if r and r.get("passed"):
                continue
            if lid in lesson.LESSONS and not any(e["id"] == lid for e in lesson.notebook(1)):
                L = lesson.LESSONS[lid]
                lesson.start(1, lid)
                res = await lesson.explain(1, lid, "，".join(p["keywords"][0] for p in L["points"]))
                assert res["step"] == "confirm", (lid, res)
                await lesson.confirm(1, lid, True)
            qs = expedition._questions(lid)
            expedition.quiz_start(1, lid)
            for i, q in enumerate(qs):
                expedition.quiz_answer(1, lid, i, q["truth"])
            f = expedition.finish(1, lid)
            print(lid, f["passed"], f.get("unlocked"))
    print("current:", expedition.map_view(1, track)["current"])
asyncio.run(main())
