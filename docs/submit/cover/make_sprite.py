"""把看山的立绘做成主界面那种色阶 + 像素台阶的样子（封面 / 图标用）。"""
from pathlib import Path
from PIL import Image, ImageFilter
HERE = Path(__file__).parent
SRC = HERE.parents[2] / "web" / "public" / "kanshan"
PAL = [(0x0b, 0x12, 0x54), (0x14, 0x28, 0xc8), (0x17, 0x72, 0xf6), (0x3f, 0xd8, 0xff), (0xc8, 0xf4, 0xff), (0xff, 0xff, 0xff)]
CUT = [0.16, 0.30, 0.47, 0.66, 0.84]  # 亮度分段


def toon(name: str, out: str, px: int = 3) -> None:
    im = Image.open(SRC / name).convert("RGBA")
    w, h = im.size
    small = im.resize((w // px, h // px), Image.LANCZOS)
    pix = small.load()
    for y in range(small.height):
        for x in range(small.width):
            r, g, b, a = pix[x, y]
            if a < 110:
                pix[x, y] = (0, 0, 0, 0)
                continue
            l = (0.299 * r + 0.587 * g + 0.114 * b) / 255
            k = sum(l > c for c in CUT)
            pix[x, y] = (*PAL[k], 255)
    big = small.resize((small.width * px, small.height * px), Image.NEAREST)
    # 青色描边错位影子（主界面里看山身后那层）
    alpha = big.split()[3].filter(ImageFilter.MaxFilter(9))
    shadow = Image.new("RGBA", big.size, (0x3f, 0xd8, 0xff, 0))
    shadow.putalpha(alpha)
    canvas = Image.new("RGBA", (big.width + 40, big.height + 40), (0, 0, 0, 0))
    canvas.alpha_composite(shadow, (30, 26))
    canvas.alpha_composite(big, (10, 10))
    canvas.save(HERE / out)
    print(out, canvas.size)


toon("pose/book.webp", "ks_book.png")
toon("pose/aha.webp", "ks_aha.png")
