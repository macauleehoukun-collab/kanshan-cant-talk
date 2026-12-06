import { motion } from "motion/react";
import { ease, lerp, popIn, spring } from "./motion";

/**
 * 圆环擦除：几圈知乎蓝 / 白 / 浅蓝的圆环从一个点扩散出去，扫过整个屏幕。
 * 参考合集里存档界面的"同心圆扩散"转场，换成知乎的颜色。
 */
export function Rings({ x, y, onDone }: { x: number; y: number; onDone?: () => void }) {
  const size = 2 * Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const rings = ["var(--accent)", "var(--surface)", "var(--accent-2)"];
  return (
    <div className="rings" style={{ left: x, top: y }} aria-hidden>
      {rings.map((c, i) => (
        <motion.i
          key={i}
          style={{
            width: size,
            height: size,
            marginLeft: -size / 2,
            marginTop: -size / 2,
            borderColor: c,
            borderWidth: size * (i === 1 ? 0.05 : 0.035),
          }}
          initial={{ scale: 0, opacity: 1 }}
          animate={{ scale: 1, opacity: [1, 1, 0] }}
          transition={{
            scale: { duration: 0.8, delay: i * 0.07, ease: ease.lerp },
            opacity: { duration: 0.8, delay: i * 0.07, times: [0, 0.6, 1] },
          }}
          onAnimationComplete={i === rings.length - 1 ? onDone : undefined}
        />
      ))}
    </div>
  );
}

/**
 * 斜色带横幅：一条知乎蓝的斜带从左边抽进来，大字一个个弹上去，停一下，再从右边抽走。
 * 用在"大场面"：开场、长大。两层带子速度不同，有纵深。
 */
export function Banner({ title, sub, className = "" }: { title: string; sub?: string; className?: string }) {
  return (
    <div className={`banner ${className}`} aria-live="polite">
      <div className="banner-tilt">
        <motion.div
          className="banner-stripe"
          initial={{ x: "-120%" }}
          animate={{ x: "0%" }}
          exit={{ x: "120%", transition: { duration: 0.42, ease: ease.in } }}
          transition={lerp(0.6)}
        />
        <motion.div
          className="banner-band"
          initial={{ x: "-110%" }}
          animate={{ x: "0%" }}
          exit={{ x: "110%", transition: { duration: 0.34, ease: ease.in, delay: 0.04 } }}
          transition={lerp(0.45, 0.05)}
        >
          <p className="banner-title" aria-label={title}>
            {Array.from(title).map((c, i) => (
              <motion.span
                key={i}
                aria-hidden
                initial={popIn.hidden}
                animate={popIn.shown}
                transition={{ ...spring.pop, delay: 0.25 + i * 0.06 }}
              >
                {c}
              </motion.span>
            ))}
          </p>
          {sub && (
            <motion.p
              className="banner-sub"
              initial={{ opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              transition={lerp(0.5, 0.35 + title.length * 0.06)}
            >
              {sub}
            </motion.p>
          )}
        </motion.div>
      </div>
    </div>
  );
}
