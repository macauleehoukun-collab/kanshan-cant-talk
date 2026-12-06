import { AnimatePresence, motion, useAnimate } from "motion/react";
import { useEffect, useState } from "react";
import type { Act } from "./Kanshan";
import { ease, spring } from "./motion";

/**
 * 装饰层：贴纸、动作爆线、身高条。
 * 主次规则：这些都是"次"——小、偏淡、放在边上，只在看山有动作时跟着动一下，不抢台词和看山。
 */

export type StickerKind = "q" | "snow" | "bang";

function StickerArt({ kind }: { kind: StickerKind }) {
  if (kind === "snow") {
    const arms = [0, 60, 120];
    return (
      <svg viewBox="-24 -24 48 48" width="44" height="44">
        {/* 先画所有白边，再画所有蓝线，交叉处才不会被白边盖住 */}
        {["st-edge", "st-snow"].map((cls) =>
          arms.map((a) => (
            <path key={cls + a} transform={`rotate(${a})`} d="M0-17V17M-5-12L0-7L5-12M-5 12L0 7L5 12" className={cls} />
          )),
        )}
      </svg>
    );
  }
  const glyph = kind === "q" ? "?" : "!";
  return (
    <svg viewBox="-24 -24 48 48" width="44" height="44">
      <circle r="18" className={kind === "q" ? "st-fill-a" : "st-fill-o"} />
      <text y="9" textAnchor="middle" className="st-glyph">
        {glyph}
      </text>
    </svg>
  );
}

/** 贴纸：开场时一个个弹出来，平时轻轻浮动，看山一有动作就跟着抖一下 */
export function Sticker({
  kind,
  className,
  delay,
  show,
  poke,
}: {
  kind: StickerKind;
  className: string;
  delay: number;
  show: boolean;
  poke?: number;
}) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  useEffect(() => {
    if (!poke || !scope.current) return;
    animate(scope.current, { rotate: [null, -16, 10, -4, 0], scale: [null, 1.2, 0.95, 1] }, { duration: 0.6, delay: delay * 0.3 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poke]);
  return (
    <motion.div
      className={`sticker ${className}`}
      initial={{ scale: 0, rotate: -40, opacity: 0 }}
      animate={show ? { scale: 1, rotate: 0, opacity: 1 } : { scale: 0, rotate: -40, opacity: 0 }}
      transition={{ ...spring.pop, delay: show ? delay : 0 }}
      aria-hidden
    >
      <motion.div
        animate={{ y: [0, -5, 0] }}
        transition={{ duration: 2.6 + delay * 3, repeat: Infinity, ease: "easeInOut" }}
      >
        <div ref={scope} className="sticker-art">
          <StickerArt kind={kind} />
        </div>
      </motion.div>
    </motion.div>
  );
}

const BIG_MOVES = new Set(["jump", "ears_up", "point", "tug"]);
const RAYS = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2;
  const r1 = 46;
  const r2 = i % 2 ? 84 : 100;
  const w = 0.07;
  const p = (r: number, d: number) => `${(Math.cos(a + d) * r).toFixed(1)},${(Math.sin(a + d) * r).toFixed(1)}`;
  return `M${p(r1, -w)}L${p(r2, 0)}L${p(r1, w)}Z`;
});

/** 动作爆线：看山跳、竖耳朵、指东西的时候，身后闪一圈漫画式的放射线 */
export function Burst({ act }: { act: Act }) {
  const [k, setK] = useState(0);
  useEffect(() => {
    if (act && BIG_MOVES.has(act.name)) setK(act.n);
  }, [act]);
  return (
    <AnimatePresence>
      {k > 0 && (
        <motion.svg
          key={k}
          className="burst"
          viewBox="-100 -100 200 200"
          initial={{ scale: 0.5, opacity: 0, rotate: 0 }}
          animate={{ scale: 1.25, opacity: [0, 0.95, 0], rotate: 14 }}
          transition={{ duration: 0.8, ease: ease.lerp, opacity: { duration: 0.8, times: [0, 0.25, 1] } }}
          onAnimationComplete={() => setK(0)}
          aria-hidden
        >
          {RAYS.map((d, i) => (
            <path key={i} d={d} className={i % 2 ? "ray-b" : "ray-a"} />
          ))}
        </motion.svg>
      )}
    </AnimatePresence>
  );
}

/** 身高条：30 cm（刚来）到 75 cm（成年礼），刻度是每个生命阶段 */
export function HeightBar({ cm }: { cm: number }) {
  const p = Math.max(0.02, Math.min(1, (cm - 30) / 45));
  return (
    <div className="hbar slant" aria-hidden>
      <motion.i initial={false} animate={{ scaleX: p }} transition={{ ...spring.grow, delay: 0.35 }} />
      {[40, 52, 63, 72].map((h) => (
        <b key={h} style={{ left: `${((h - 30) / 45) * 100}%` }} />
      ))}
    </div>
  );
}
