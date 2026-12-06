"""产品说明计划书.md → 贴进知乎提交页正文框（Draft.js）用的 HTML 片段（不带图片）。

用法：python -I docs/submit/make_paste.py [输出路径]   默认写到 docs/submit/paste.html
贴法见 docs/LEARNINGS.md：页面里合成 paste 事件塞 text/html，再用真按键改一下、等几秒再保存，保存后用接口核对 project_detail。
"""
import html
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
lines = (HERE / "产品说明计划书.md").read_text(encoding="utf-8").splitlines()


def inl(t: str) -> str:
    t = html.escape(t, quote=False)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"`(.+?)`", r"<code>\1</code>", t)
    t = re.sub(r"(https?://[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+)", r'<a href="\1">\1</a>', t)
    return t


out: list[str] = []
i = 0
while i < len(lines):
    ln = lines[i]
    if not ln.strip() or ln.startswith("---") or ln.startswith("!["):
        i += 1
        continue
    if ln.startswith("```"):
        j = i + 1
        while not lines[j].startswith("```"):
            j += 1
        out.append("<pre><code>" + html.escape("\n".join(lines[i + 1 : j])) + "</code></pre>")
        i = j + 1
        continue
    if ln.startswith("# "):
        out.append(f"<h2>{inl(ln[2:])}</h2>"); i += 1; continue
    if ln.startswith("## "):
        out.append(f"<h2>{inl(ln[3:])}</h2>"); i += 1; continue
    if ln.startswith("### "):
        out.append(f"<h3>{inl(ln[4:])}</h3>"); i += 1; continue
    if ln.startswith("|"):
        rows = []
        while i < len(lines) and lines[i].startswith("|"):
            rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")]); i += 1
        t = "<table><tbody><tr>" + "".join(f"<th>{inl(c)}</th>" for c in rows[0]) + "</tr>"
        t += "".join("<tr>" + "".join(f"<td>{inl(c)}</td>" for c in r) + "</tr>" for r in rows[2:])
        out.append(t + "</tbody></table>")
        continue
    if ln.startswith(">"):
        q = []
        while i < len(lines) and lines[i].startswith(">"):
            q.append(inl(lines[i][1:].strip())); i += 1
        out.append("<blockquote>" + "<br>".join(x for x in q if x) + "</blockquote>")
        continue
    if re.match(r"^\s*[-*] ", ln):
        it = []
        while i < len(lines) and re.match(r"^\s*[-*] ", lines[i]):
            it.append(inl(re.sub(r"^\s*[-*] ", "", lines[i]))); i += 1
        out.append("<ul>" + "".join(f"<li>{x}</li>" for x in it) + "</ul>")
        continue
    if re.match(r"^\d+\. ", ln):
        it = []
        while i < len(lines) and re.match(r"^\d+\. ", lines[i]):
            it.append(inl(re.sub(r"^\d+\. ", "", lines[i]))); i += 1
        out.append("<ol>" + "".join(f"<li>{x}</li>" for x in it) + "</ol>")
        continue
    para = [ln]
    i += 1
    while i < len(lines) and lines[i].strip() and not re.match(r"^(#|\||>|```|---|!\[|\s*[-*] |\d+\. )", lines[i]):
        para.append(lines[i]); i += 1
    out.append("<p>" + inl(" ".join(p.strip() for p in para)) + "</p>")

frag = "".join(out)
dst = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "paste.html"
dst.write_text(frag, encoding="utf-8")
print(len(frag), "字", frag.count("<table"), "张表 →", dst)
