"""产品说明计划书.md → 计划书.html → 产品说明计划书.pdf（Chrome 无头打印）。

改了 md 就重跑：F:/01_Dev/Langs/Python313/python.exe -I docs/submit/build_pdf.py
只认 md 里用到的几种写法：# 标题、表格、列表、引用、代码块、**粗**、`码`、---、图片（连着几行图片排成一组）。
"""
import html
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MD = HERE / "产品说明计划书.md"
OUT_HTML = HERE / "计划书.html"
OUT_PDF = HERE / "产品说明计划书.pdf"
CHROME = [r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"]


def inline(t: str) -> str:
    t = html.escape(t, quote=False)
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    t = re.sub(r"`(.+?)`", r"<code>\1</code>", t)
    t = re.sub(r"【(.+?)】", r'<span class="todo">\1</span>', t)
    return t


def convert(lines: list[str]) -> str:
    out: list[str] = []
    i = 0
    sec = 0
    while i < len(lines):
        ln = lines[i]
        if not ln.strip():
            i += 1
            continue
        if ln.startswith("```"):
            j = i + 1
            while not lines[j].startswith("```"):
                j += 1
            out.append('<pre class="arch">' + html.escape("\n".join(lines[i + 1 : j])) + "</pre>")
            i = j + 1
            continue
        if ln.startswith("![" ):
            figs = []
            while i < len(lines) and lines[i].startswith("!["):
                m = re.match(r"!\[(.*?)\]\((.*?)\)", lines[i])
                figs.append(f'<figure><img src="{m.group(2)}"><figcaption>{inline(m.group(1))}</figcaption></figure>')
                i += 1
            cls = "one" if len(figs) == 1 else "two"
            out.append(f'<div class="figs {cls}">' + "".join(figs) + "</div>")
            continue
        if ln.startswith("## "):
            sec += 1
            title = ln[3:].strip()
            m = re.match(r"([一二三四五六七八九十]+)、(.*)", title)
            num, name = (m.group(1), m.group(2)) if m else ("", title)
            out.append(f'<h2><span class="n">{num}</span><span class="t">{inline(name)}</span></h2>')
            i += 1
            continue
        if ln.startswith("### "):
            out.append(f"<h3>{inline(ln[4:].strip())}</h3>")
            i += 1
            continue
        if ln.startswith("---"):
            i += 1
            continue
        if ln.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            head, body = rows[0], [r for r in rows[2:]]
            t = "<table><thead><tr>" + "".join(f"<th>{inline(c)}</th>" for c in head) + "</tr></thead><tbody>"
            t += "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in body)
            out.append(t + "</tbody></table>")
            continue
        if ln.startswith("> "):
            q = []
            while i < len(lines) and lines[i].startswith(">"):
                q.append(inline(lines[i][1:].strip()))
                i += 1
            out.append("<blockquote>" + "<br>".join(q) + "</blockquote>")
            continue
        if re.match(r"^(- |\d+\. )", ln):
            ordered = bool(re.match(r"^\d+\. ", ln))
            items = []
            while i < len(lines) and re.match(r"^(- |\d+\. )", lines[i]):
                items.append("<li>" + inline(re.sub(r"^(- |\d+\. )", "", lines[i])) + "</li>")
                i += 1
            tag = "ol" if ordered else "ul"
            out.append(f"<{tag}>" + "".join(items) + f"</{tag}>")
            continue
        para = [ln]
        i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r"^(#|\||>|- |\d+\. |!\[|```|---)", lines[i]):
            para.append(lines[i])
            i += 1
        out.append("<p>" + inline("".join(para)) + "</p>")
    return "\n".join(out)


def main() -> None:
    src = MD.read_text(encoding="utf-8").splitlines()
    # 封面单独排：标题、引用里的赛道和链接、"一句话"那段和第一张图
    meta = [l[1:].strip() for l in src if l.startswith(">")][:3]
    one = src.index("## 一句话")
    j = one + 1
    while not src[j].startswith("## "):
        j += 1
    one_line = next(l for l in src[one + 1 : j] if l.strip() and not l.startswith(("!", "---")))
    cover_img = next(re.match(r"!\[.*?\]\((.*?)\)", l).group(1) for l in src[one + 1 : j] if l.startswith("!["))
    body = convert(src[j:])
    team = next((l for l in reversed(src) if l.startswith("团队")), "")
    page = TEMPLATE.format(
        meta="".join(f"<p>{inline(m)}</p>" for m in meta),
        one=inline(one_line),
        cover=cover_img,
        body=body,
    )
    OUT_HTML.write_text(page, encoding="utf-8")
    exe = next((c for c in CHROME if Path(c).exists()), None)
    if not exe:
        sys.exit("没找到 Chrome / Edge")
    subprocess.run([exe, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={OUT_PDF}", OUT_HTML.as_uri()], check=True, capture_output=True)
    print("ok", OUT_PDF, OUT_PDF.stat().st_size // 1024, "KB")


TEMPLATE = """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>看山不会说话 · 产品说明计划书</title>
<style>
@page {{ size: A4; margin: 16mm 15mm 16mm 15mm; }}
@page :first {{ margin: 0; }}
:root {{ --blue: #1772f6; --navy: #0b1254; --deep: #06246b; --orange: #f77a31; --ice: #e8f2ff; --ink: #1b1d22; --soft: #5b606b; }}
* {{ box-sizing: border-box; }}
html {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
body {{ margin: 0; font-family: "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif; color: var(--ink); font-size: 10.2pt; line-height: 1.75; background: #fff; }}

/* 封面：整页知乎蓝，冰层下的海；竖排巨字 + 斜切白条标题 */
.cover {{ position: relative; height: 297mm; overflow: hidden; color: #fff; background: linear-gradient(170deg, #2a8cff 0%, var(--blue) 30%, var(--deep) 78%, var(--navy) 100%); page-break-after: always; }}
.cover::before {{ content: ""; position: absolute; inset: 0; background:
  repeating-linear-gradient(115deg, rgba(255,255,255,0.07) 0 2px, transparent 2px 46px),
  radial-gradient(ellipse 80% 30% at 50% 0%, rgba(255,255,255,0.35), transparent 70%); }}
.cover .giant {{ position: absolute; left: 10mm; top: 18mm; writing-mode: vertical-rl; font-size: 120pt; font-weight: 900; line-height: 1; letter-spacing: -4pt; color: rgba(6, 18, 84, 0.55); }}
.cover .title {{ position: absolute; left: 52mm; top: 34mm; right: 14mm; }}
.cover .title h1 {{ display: inline-block; margin: 0; padding: 6mm 12mm 6mm 9mm; font-size: 38pt; font-weight: 900; font-style: italic; letter-spacing: 2pt; color: var(--navy); background: #fff; clip-path: polygon(0 0, 100% 0, calc(100% - 9mm) 100%, 3mm 100%); transform: rotate(-4deg); box-shadow: none; }}
.cover .title .en {{ display: block; margin: 5mm 0 0 6mm; font-size: 11pt; font-weight: 900; font-style: italic; letter-spacing: 5pt; color: var(--orange); transform: rotate(-4deg); }}
.cover .one {{ position: absolute; left: 56mm; right: 16mm; top: 92mm; font-size: 16pt; font-weight: 800; line-height: 1.6; }}
.cover .one::before {{ content: ""; display: block; width: 18mm; height: 2.2mm; margin-bottom: 5mm; background: var(--orange); transform: skewX(-24deg); }}
.cover .shot {{ position: absolute; left: 30mm; right: -10mm; top: 138mm; transform: rotate(-4deg); }}
.cover .shot img {{ width: 100%; display: block; clip-path: polygon(2% 0, 100% 0, 100% 100%, 0 100%); border: 1.6mm solid #fff; }}
.cover .meta {{ position: absolute; left: 16mm; right: 16mm; bottom: 14mm; font-size: 9.6pt; line-height: 1.7; color: #dff0ff; }}
.cover .meta p {{ margin: 0; }}
.cover .tag {{ position: absolute; right: 16mm; top: 14mm; padding: 1.2mm 5mm; font-size: 9pt; font-weight: 900; letter-spacing: 1pt; color: var(--navy); background: var(--orange); clip-path: polygon(2mm 0, 100% 0, calc(100% - 2mm) 100%, 0 100%); }}

/* 正文 */
h2 {{ display: flex; align-items: stretch; margin: 9mm 0 4mm; font-size: 17pt; font-weight: 900; break-after: avoid; }}
h2 .n {{ display: flex; align-items: center; padding: 0 4mm 0 3mm; font-style: italic; color: #fff; background: var(--orange); clip-path: polygon(0 0, 100% 0, calc(100% - 2.4mm) 100%, 0 100%); }}
h2 .n:empty {{ display: none; }}
h2 .t {{ flex: 1; padding: 1.4mm 6mm 1.4mm 5mm; margin-left: -1mm; color: #fff; background: var(--navy); clip-path: polygon(2.4mm 0, 100% 0, calc(100% - 3mm) 100%, 0 100%); letter-spacing: 1pt; }}
h3 {{ margin: 6mm 0 2.4mm; font-size: 12.4pt; font-weight: 900; color: var(--navy); break-after: avoid; }}
h3::before {{ content: ""; display: inline-block; width: 3.2mm; height: 3.2mm; margin-right: 2.4mm; background: var(--blue); transform: skewX(-20deg) translateY(0.2mm); }}
p {{ margin: 0 0 2.6mm; }}
b {{ color: var(--navy); }}
code {{ padding: 0 1.2mm; font-family: Consolas, monospace; font-size: 9pt; color: var(--blue); background: var(--ice); }}
.todo {{ padding: 0 1.5mm; color: var(--orange); border-bottom: 1px dashed var(--orange); }}
ul, ol {{ margin: 0 0 3mm; padding-left: 6mm; }}
li {{ margin-bottom: 1mm; }}
li::marker {{ color: var(--blue); font-weight: 900; }}
blockquote {{ margin: 0 0 3mm; padding: 2.4mm 4mm; color: var(--navy); background: var(--ice); border-left: 1.4mm solid var(--blue); }}
table {{ width: 100%; margin: 1mm 0 4mm; border-collapse: collapse; font-size: 9.2pt; line-height: 1.6; break-inside: auto; }}
tr {{ break-inside: avoid; }}
th {{ padding: 1.8mm 2.6mm; text-align: left; font-weight: 900; color: #fff; background: var(--blue); }}
td {{ padding: 1.8mm 2.6mm; vertical-align: top; border-bottom: 1px solid #d5e4fb; }}
tbody tr:nth-child(even) td {{ background: #f4f8ff; }}
td:first-child {{ white-space: nowrap; }}
pre.arch {{ margin: 0 0 4mm; padding: 4mm 5mm; font-family: Consolas, "Microsoft YaHei", monospace; font-size: 9pt; line-height: 1.7; color: #dff0ff; background: var(--navy); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 4mm), calc(100% - 4mm) 100%, 0 100%); white-space: pre-wrap; break-inside: avoid; }}
.figs {{ display: grid; gap: 4mm; margin: 2mm 0 5mm; break-inside: avoid; }}
.figs.two {{ grid-template-columns: 1fr 1fr; }}
figure {{ margin: 0; break-inside: avoid; }}
figure img {{ display: block; width: 100%; border: 0.8mm solid var(--navy); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 3mm), calc(100% - 3mm) 100%, 0 100%); }}
figcaption {{ display: inline-block; margin-top: 1.4mm; padding: 0.3mm 3mm; font-size: 8.4pt; font-weight: 800; color: #fff; background: var(--navy); clip-path: polygon(1.5mm 0, 100% 0, calc(100% - 1.5mm) 100%, 0 100%); }}
</style></head><body>
<section class="cover">
  <div class="giant">看山</div>
  <div class="tag">知乎黑客松 S3</div>
  <div class="title"><h1>看山不会说话</h1><span class="en">KANSHAN CAN'T TALK · 产品说明计划书</span></div>
  <div class="one">{one}</div>
  <div class="shot"><img src="{cover}"></div>
  <div class="meta">{meta}</div>
</section>
<main>
{body}
</main>
</body></html>
"""

if __name__ == "__main__":
    main()
