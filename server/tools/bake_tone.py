"""把看山的动图离线"烤"成主界面那套色阶（原来是实时 SVG 滤镜 #mm-tone，手机上每帧都算，很卡）。

公式和 web/src/MainMenu.tsx 的 ToneDefs 一样：
  亮度 L = .299R + .587G + .114B → 64 格离散表 → 6 个平面色阶；透明度二值化（<0.5 透明）；
  再把剪影涂成 #3fd8ff，往左下错开一点垫在底下（错位影）。
用法：python -I server/tools/bake_tone.py  （读 web/public/kanshan/*.webp，写 web/public/kanshan/tone/*.webp）
"""
from pathlib import Path

from PIL import Image, ImageSequence

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "web" / "public" / "kanshan"
OUT = SRC / "tone"
TONES = [(0.22, (8, 16, 70)), (0.4, (20, 40, 200)), (0.56, (23, 114, 246)), (0.72, (63, 216, 255)), (0.86, (196, 246, 255)), (1.01, (255, 255, 255))]
GHOST = (63, 216, 255)
DX, DY = -9, 6  # 错位影：滤镜里是 -16px / +10px（按主界面大立绘约 1.8 倍放大折算到 320 的原图）

LUT = []
for k in range(64):
    l = (k + 0.5) / 64
    LUT.append(next(c for t, c in TONES if l < t))


def tone_frame(fr: Image.Image) -> Image.Image:
    fr = fr.convert("RGBA")
    w, h = fr.size
    px = fr.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    tone = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    tp = tone.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 128:
                continue
            L = (0.299 * r + 0.587 * g + 0.114 * b) / 255
            tp[x, y] = (*LUT[min(63, int(L * 64))], 255)
    alpha = tone.getchannel("A")
    ghost = Image.new("RGBA", (w, h), (*GHOST, 0))
    ghost.putalpha(alpha)
    out.alpha_composite(ghost, (DX, DY))
    out.alpha_composite(tone)
    return out


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for src in sorted(SRC.glob("*.webp")):
        im = Image.open(src)
        frames, durs = [], []
        for fr in ImageSequence.Iterator(im):
            frames.append(tone_frame(fr))
            durs.append(fr.info.get("duration", im.info.get("duration", 50)))
        dst = OUT / src.name
        frames[0].save(dst, save_all=True, append_images=frames[1:], duration=durs, loop=0, lossless=True, quality=100, method=6)
        print(src.name, len(frames), "frames ->", dst.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
