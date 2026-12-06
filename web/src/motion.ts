import type { Transition } from "motion/react";

/**
 * 看山的动效语言（详见 docs/MOTION.md）
 *
 * 手感来自 UI 参考合集（sd/UI参考合集）：
 * - 起步快、越近越慢——就是参考视频里那"一行代码" a = lerp(a, b, t) 的指数逼近。
 *   这里用 ease.lerp（指数缓出）和高阻尼弹簧来做，效果一样，还能被打断。
 * - 快：界面元素 0.2–0.45 秒到位。只有"时间流逝"（长大、镜头）故意慢。
 * - 面板绕一个支点甩进来，选中项是一块斜的色块滑过去，大场面用圆环和斜色带擦过去。
 */
export const ease = {
  /** 指数缓出：lerp 逼近的观感 */
  lerp: [0.16, 1, 0.3, 1],
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
  in: [0.55, 0, 1, 0.45],
} as const;

export const spring = {
  /** 默认：快、不回弹，像 lerp 逼近 */
  soft: { type: "spring", stiffness: 420, damping: 42 },
  /** 按钮按压 */
  snappy: { type: "spring", stiffness: 640, damping: 36 },
  /** 共享元素飞行、选中色块滑动 */
  morph: { type: "spring", stiffness: 520, damping: 44 },
  /** 面板绕支点甩进来，到位时轻轻过冲一下 */
  swing: { type: "spring", stiffness: 380, damping: 24 },
  /** 弹出：泡泡、贴纸 */
  pop: { type: "spring", stiffness: 560, damping: 22 },
  /** 长大：慢，带一点回弹，像抽条（时间流逝，故意慢） */
  grow: { type: "spring", stiffness: 42, damping: 11, mass: 1.2 },
  /** 镜头：很慢、很稳 */
  camera: { type: "spring", stiffness: 48, damping: 16 },
} satisfies Record<string, Transition>;

/** 快速 lerp 补间 */
export const lerp = (duration = 0.35, delay = 0): Transition => ({ duration, delay, ease: ease.lerp });

/** 字的出现：从下面弹上来，带一点点模糊 */
export const popIn = {
  hidden: { opacity: 0, y: "0.45em", scale: 0.72, filter: "blur(3px)" },
  shown: { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" },
};

/** 圆形收起时的起始半径：刚好盖住整屏（以前从 150% / 3200px 开始收，前半段看不出在动，像关慢了） */
export function coverR(x: number, y: number) {
  const w = window.innerWidth, h = window.innerHeight;
  return Math.ceil(Math.hypot(Math.max(x, w - x), Math.max(y, h - y))) + 4;
}
/** 整屏页面圆形收起的统一节奏 */
export const irisClose = { duration: 0.36, ease: [0.45, 0, 0.7, 0.6] as const };
