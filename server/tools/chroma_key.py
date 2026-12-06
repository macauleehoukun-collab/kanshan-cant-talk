"""把官方绿幕素材抠成透明 PNG。不改动角色本身，只去掉绿色背景。

用法：python -I server/tools/chroma_key.py <输入.jpg> <输出.png> [最大高度]
"""
import sys

import numpy as np
from PIL import Image


def main(src: str, dst: str, max_h: int = 900) -> None:
    rgb = np.asarray(Image.open(src).convert("RGB")).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    rb_max = np.maximum(r, b)
    dominance = g - rb_max  # 绿色比红蓝高出多少

    # 绿得越明显越透明：<=25 完全保留，>=95 完全透明，中间线性过渡（边缘柔化）
    alpha = np.clip((95.0 - dominance) / 70.0, 0.0, 1.0)
    # 去绿边：把溢出的绿色压回红蓝的水平，白身体和黑四肢本来就 r≈g≈b，不受影响
    g = np.minimum(g, rb_max)

    out = np.dstack([r, g, b, alpha * 255.0]).clip(0, 255).astype(np.uint8)
    img = Image.fromarray(out, "RGBA")

    mask = img.getchannel("A").point(lambda v: 255 if v > 10 else 0)
    left, top, right, bottom = mask.getbbox()
    pad = 16
    img = img.crop((max(0, left - pad), max(0, top - pad),
                    min(img.width, right + pad), min(img.height, bottom + pad)))
    if img.height > max_h:
        img = img.resize((round(img.width * max_h / img.height), max_h), Image.LANCZOS)
    img.save(dst, optimize=True)
    print(f"{dst}: {img.width}x{img.height}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 900)
