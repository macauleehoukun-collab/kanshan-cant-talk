"""打一份干净的源码包（传仓库 / 交给评委用）：只要源码和文档，不要密钥、数据库、虚拟环境、录片素材。
用法：python server/tools/pack_src.py [输出路径]
默认输出到桌面 看山_提交/6_源码（干净版，可直接传仓库）.zip，包里顶层目录叫 kanshan/
"""
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "看山_提交" / "6_源码（干净版，可直接传仓库）.zip"

KEEP = [
    ".gitignore", ".env.example", "README.md", "CLAUDE.md", "deploy.ps1", "丝滑转场教程.md",
    "docs",
    "server/app", "server/requirements.txt", "server/tests", "server/tools",
    "web/index.html", "web/package.json", "web/package-lock.json", "web/public", "web/src",
    "web/tsconfig.json", "web/vite.config.ts",
]
# 根目录下的计划书原文（文件名会变，按前缀找）
KEEP += [p.name for p in ROOT.glob("看山-*.md")]

SKIP_PARTS = {"__pycache__", ".venv", "node_modules", "dist", "data", ".pytest_cache"}
SKIP_NAMES = {".env", "runtime.env", ".DS_Store"}
SKIP_SUFFIX = {".pyc", ".db", ".db-journal", ".log"}


def files():
    for k in KEEP:
        p = ROOT / k
        if p.is_file():
            yield p
        elif p.is_dir():
            for f in sorted(p.rglob("*")):
                if f.is_file():
                    yield f


n = 0
OUT.parent.mkdir(parents=True, exist_ok=True)
tmp = OUT.with_suffix(".tmp")
with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for f in files():
        rel = f.relative_to(ROOT)
        if SKIP_PARTS & set(rel.parts) or f.name in SKIP_NAMES or f.suffix in SKIP_SUFFIX or f.name.endswith(".env"):
            continue
        text = f.suffix in {".py", ".ts", ".tsx", ".md", ".json", ".css", ".html", ".yaml", ".ps1", ".txt"}
        if text:
            body = f.read_text(encoding="utf-8", errors="ignore")
            # 密钥只放在 .env / runtime.env；这里再兜一道，源码里出现像 key 的东西就停下
            if "sk-" in body and any(len(w) > 30 and w.startswith("sk-") for w in body.replace('"', " ").replace("'", " ").split()):
                raise SystemExit(f"{rel} 里像有密钥，先清掉再打包")
        z.write(f, f"kanshan/{rel.as_posix()}")
        n += 1
tmp.replace(OUT)
print(f"{n} 个文件 → {OUT}（{OUT.stat().st_size / 1e6:.1f} MB）")
