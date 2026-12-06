"""把带绿幕窗洞的冰屋墙面图抠成"墙 + 透明窗洞"，并记下窗洞的位置。

前端把天空画在整面墙后面，墙上的窗洞透出天空——窗框和墙是同一张图，所以不会有"P 上去"的割裂感。

用法：python -I server/tools/cut_window.py <输入.png> <输出.webp> [最大宽度]
输出：<输出.webp>（带透明通道）+ 同名 .json：{"w","h","hole":{"cx","cy","r"}}（都是像素，按输出尺寸）
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def main(src: str, dst: str, max_w: int = 1600) -> None:
    img = Image.open(src).convert("RGB")
    if img.width > max_w:
        img = img.resize((max_w, round(img.height * max_w / img.width)), Image.LANCZOS)
    rgb = np.asarray(img).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    rb_max = np.maximum(r, b)
    dominance = g - rb_max

    # 绿得越明显越透明：<=30 完全保留，>=90 完全透明，中间线性过渡（窗框边缘柔化）
    alpha = np.clip((90.0 - dominance) / 60.0, 0.0, 1.0)
    # 去绿边：溢出的绿色压回红蓝的水平（冰是蓝白色，不受影响）
    g2 = np.where(dominance > 0, rb_max, g)

    hole = alpha < 0.5
    ys, xs = np.nonzero(hole)
    if len(xs) == 0:
        raise SystemExit("没找到绿幕窗洞")
    # 只取最大的一块：按行列中位数附近的区域估计圆心和半径
    cx, cy = float(np.median(xs)), float(np.median(ys))
    area = float(hole.sum())
    radius = (area / np.pi) ** 0.5

    out = np.dstack([r, g2, b, alpha * 255.0]).clip(0, 255).astype(np.uint8)
    Image.fromarray(out, "RGBA").save(dst, "WEBP", quality=84, method=6)
    meta = {"w": img.width, "h": img.height, "hole": {"cx": round(cx, 1), "cy": round(cy, 1), "r": round(radius, 1)}}
    Path(dst).with_suffix(".json").write_text(json.dumps(meta), encoding="utf-8")
    print(json.dumps(meta), f"{Path(dst).stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1600)
