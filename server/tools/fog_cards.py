"""雾海美术素材转换（用系统 python 跑：python -I server/tools/fog_cards.py）。

- 词卡插画：codexplus-out/fogsea3/*.png（竖版 2:3 平面风）→ web/public/fogsea/cards/<词>.webp（320×480）
  文件名去掉 _数字 和 _flat 后缀；同名多张时按文件名排序，后面的覆盖前面的（重画的版本加 _flat 就会胜出）。
- 遗物：codexplus-out/fogsea_relic/*.png（纯绿幕）→ web/public/fogsea/relics/<id>.webp（正方形 ≤ 360）
- 角色（海鹦老板等）：codexplus-out/fogsea_npc/*.png（纯绿幕）→ web/public/fogsea/npc/<名>.webp（长边 ≤ 900）
- 背景：codexplus-out/fogsea_bg/*.png → web/public/fogsea/bg/<名>.webp（宽 ≤ 1600；BG_FLIP 里的左右翻）
- 敌人立绘：codexplus-out/fogsea_foe/*.png（纯绿幕）→ 抠图 → web/public/fogsea/foes/<种类>.webp（高 ≤ 520，带透明）
"""
import os
import re

import numpy as np
from PIL import Image

OUT = "C:/Users/Mizu/Pictures/codexplus-out"
WEB = os.path.join(os.path.dirname(__file__), "..", "..", "web", "public", "fogsea")


def base(f: str) -> str:
    name = f[:-4]
    name = re.sub(r"(_\d+)+$", "", name)
    return re.sub(r"_flat$", "", name)


# 卡面下 1/3 被说明板盖住、中间压着英文词条；主体偏低的图往上挪：
# 去掉顶上这么多比例，底下用图自己最底下那条地面补齐（补的地方正好在说明板下面，看不见接缝）
SHIFT_UP = {"small": 0.22}


def shift_up(im: Image.Image, k: float) -> Image.Image:
    w, h = im.size
    cut = round(h * k)
    out = Image.new("RGB", (w, h))
    out.paste(im.crop((0, cut, w, h)), (0, 0))
    out.paste(im.crop((0, h - cut, w, h)), (0, h - cut))
    return out


def cards() -> int:
    src, dst = f"{OUT}/fogsea3", os.path.join(WEB, "cards")
    os.makedirs(dst, exist_ok=True)
    n = 0
    for f in sorted(os.listdir(src)):
        if not f.endswith(".png"):
            continue
        im = Image.open(os.path.join(src, f)).convert("RGB")
        w, h = im.size
        tw = min(w, round(h * 2 / 3))
        th = round(tw * 3 / 2)
        left, top = (w - tw) // 2, (h - th) // 2
        im = im.crop((left, top, left + tw, top + th))
        if base(f) in SHIFT_UP:
            im = shift_up(im, SHIFT_UP[base(f)])
        im = im.resize((320, 480), Image.LANCZOS)
        im.save(os.path.join(dst, f"{base(f)}.webp"), "WEBP", quality=80, method=6)
        n += 1
    return n


def key(path: str, max_h: int = 520) -> Image.Image:
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    rb = np.maximum(r, b)
    alpha = np.clip((95.0 - (g - rb)) / 70.0, 0.0, 1.0)
    g = np.minimum(g, rb)
    img = Image.fromarray(np.dstack([r, g, b, alpha * 255.0]).clip(0, 255).astype(np.uint8), "RGBA")
    box = img.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
    if box:
        img = img.crop(box)
    if max(img.size) > max_h:
        k = max_h / max(img.size)
        img = img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)
    return img


def keyed(sub: str, out: str, max_h: int) -> int:
    """绿幕素材 → 抠图 → 正方形透明 webp（物件居中，四周留一点边）"""
    src, dst = f"{OUT}/{sub}", os.path.join(WEB, out)
    os.makedirs(dst, exist_ok=True)
    n = 0
    for f in sorted(os.listdir(src)):
        if f.endswith(".png"):
            img = key(os.path.join(src, f), max_h)
            if out == "relics":  # 遗物要放进正方形框里，补成正方形
                side = max(img.size)
                sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
                sq.paste(img, ((side - img.width) // 2, (side - img.height) // 2))
                img = sq
            img.save(os.path.join(dst, f"{base(f)}.webp"), "WEBP", quality=82, method=6)
            n += 1
    return n


def foes() -> int:
    return keyed("fogsea_foe", "foes", 520)


# 背景：结局的小屋要在左边（看山和 Archie 站在门前，右边是结算栏），所以左右翻
BG_FLIP = {"home"}


def backgrounds() -> int:
    src, dst = f"{OUT}/fogsea_bg", os.path.join(WEB, "bg")
    os.makedirs(dst, exist_ok=True)
    n = 0
    for f in sorted(os.listdir(src)):
        if f.endswith(".png"):
            im = Image.open(os.path.join(src, f)).convert("RGB")
            if base(f) in BG_FLIP:
                im = im.transpose(Image.FLIP_LEFT_RIGHT)
            if im.width > 1600:
                im = im.resize((1600, round(im.height * 1600 / im.width)), Image.LANCZOS)
            im.save(os.path.join(dst, f"{base(f)}.webp"), "WEBP", quality=80, method=6)
            n += 1
    return n


def npcs() -> int:
    return keyed("fogsea_npc", "npc", 900)


if __name__ == "__main__":
    print(cards(), "cards,", foes(), "foes,", keyed("fogsea_relic", "relics", 360), "relics,", npcs(), "npcs,", backgrounds(), "backgrounds")
