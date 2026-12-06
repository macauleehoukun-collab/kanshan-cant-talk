"""把开源词表整理成雾海用的词库：server/app/data/wordbank.json。

来源：KyleBing/english-vocabulary（BSD-3-Clause，https://github.com/KyleBing/english-vocabulary）
的 json/1-初中、2-高中、3-CET4、4-CET6 四个文件。先下到一个空目录，再：

    python -I server/tools/build_wordbank.py <下好的目录>

每个词记一行：[词, 中文(短), 词性, 学段, 词组列表]
学段：1 小学（下面手写的常用词）· 2 初中 · 3 高中 · 4 四级 · 5 六级；一个词出现在好几个表里，按最低的算。
词性只留 n / v / adj / adv / prep / pron / conj（其余的不出题）。动词里标了 vi 的记成 vi。
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

PRIMARY = """
a about after afternoon again all also always am an and angry animal answer apple april are arm art ask at aunt
autumn baby back bad bag ball banana basketball be beautiful because bed bedroom before behind best between big bike
bird birthday black blue boat body book bookstore box boy bread breakfast brother brown bus busy but buy by cake call
can candy cap car card careful cat chair cheap chicken child china chinese chocolate city class classroom clean clock
close clothes cloud cloudy coat cold color come computer cook cool cousin cow cry cup cut dad dance day dear desk did
dinner do doctor dog doll door down draw dream dress drink drive duck ear early earth easy eat egg eight elephant
email english evening every eye face family famous fan farm farmer fast father favorite feel fifteen find fine finger
first fish five floor flower fly food foot football for forest fork four fox friday friend friendly from fruit full
fun funny game garden get gift girl give glad glass go good goodbye grandfather grandmother grape grass great green
grow guess hair half hand happy hard hat have he head healthy hear heart heavy hello help her here hi high hill him
his hobby holiday home homework horse hospital hot hour house how hungry i ice idea in ink interesting it its jacket
jump juice just keep key kid kind king kitchen kite know lake lamp late learn left leg lesson let letter library
light like lion listen little live long look lot love low lunch make man many map march may me meat milk minute
monday money monkey month moon morning mother mouth much music my name near new next nice night nine no noodle
nose not now number nurse of off often old on one open or orange our out over panda paper parent park party pen
pencil people photo piano picture pig pink plane plant play please pocket police potato pretty pupil put quiet
rabbit rain rainy read red rice ride right river road robot room ruler run sad salad say school sea season see
seven she sheep ship shirt shoe shop short show sing sister sit six skirt sky sleep slow small snow so sock sofa
some song sorry soup speak spring star stop story street student study summer sun sunday sunny supermarket sweater
swim table tail take talk tall taxi tea teach teacher tell ten thank that the their them then there these they
thin thing think this three tiger time tired to today together tomato tomorrow too toy train tree tuesday two
umbrella uncle under up us use vegetable very visit wait walk wall want warm wash watch water we wear weather
wednesday week weekend welcome well what when where which white who whose why will window windy winter with woman
word work world write year yellow yes yesterday you young your zoo
"""

POS_MAP = {"n": "n", "v": "v", "vt": "v", "vi": "vi", "adj": "adj", "a": "adj", "adv": "adv", "ad": "adv",
           "prep": "prep", "pron": "pron", "conj": "conj"}
FILES = [(2, "1-初中-顺序.json"), (3, "2-高中-顺序.json"), (4, "3-CET4-顺序.json"), (5, "4-CET6-顺序.json")]


def clean_zh(s: str) -> str:
    s = re.sub(r"（[^）]*）|\([^)]*\)|\[[^\]]*\]|〈[^〉]*〉|<[^>]*>", "", s)
    s = re.sub(r"^\s*(n|v|vt|vi|adj|adv|prep)\.\s*", "", s)
    parts = [p.strip() for p in re.split(r"[；;]", s) if p.strip()]
    if not parts:
        return ""
    first = [p.strip() for p in re.split(r"[，,、]", parts[0]) if p.strip()]
    out = first[0] if first else parts[0]
    if len(first) > 1 and len(out) + len(first[1]) <= 7:
        out = f"{out}，{first[1]}"
    return out[:10]


def pos_of(t: str | None) -> str | None:
    if not t:
        return None
    t = t.strip().lower().replace(" ", "")
    for sep in ("&", "/"):
        if sep in t:
            t = t.split(sep)[0]
    return POS_MAP.get(t.rstrip("."))


def main(src: Path) -> None:
    bank: dict[str, dict] = {}
    for lv, name in FILES:
        for item in json.loads((src / name).read_text(encoding="utf-8")):
            w = str(item.get("word", "")).strip()
            if not re.fullmatch(r"[a-z]{2,16}", w):
                continue
            senses = []
            for t in item.get("translations") or []:
                p = pos_of(t.get("type"))
                zh = clean_zh(str(t.get("translation", "")))
                if p and zh and not re.search(r"[a-zA-Z]{3,}", zh):
                    senses.append((p, zh))
            if not senses:
                continue
            phrases = []
            for ph in item.get("phrases") or []:
                en = str(ph.get("phrase", "")).strip().lower()
                zh = clean_zh(re.sub(r"^[a-z]+\.\s*", "", str(ph.get("translation", ""))))
                toks = en.split()
                if 2 <= len(toks) <= 4 and w in toks and re.fullmatch(r"[a-z ]+", en) and zh and not re.search(r"[a-zA-Z]{3,}", zh):
                    phrases.append([en, zh])
            if w in bank:
                bank[w]["lv"] = min(bank[w]["lv"], lv)
                if not bank[w]["ph"] and phrases:
                    bank[w]["ph"] = phrases[:6]
                continue
            p, zh = senses[0]
            bank[w] = {"zh": zh, "pos": p, "lv": lv, "ph": phrases[:6]}
    prim = set(PRIMARY.split())
    for w in prim:
        if w in bank:
            bank[w]["lv"] = 1
    rows = [[w, d["zh"], d["pos"], d["lv"], d["ph"]] for w, d in sorted(bank.items())]
    out = Path(__file__).resolve().parents[1] / "app" / "data" / "wordbank.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"source": "KyleBing/english-vocabulary (BSD-3-Clause)", "rows": rows},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    from collections import Counter
    print(len(rows), "words", Counter(r[3] for r in rows), Counter(r[2] for r in rows), out.stat().st_size // 1024, "KB")
    missing = sorted(prim - set(bank))
    print("primary words missing:", missing)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
