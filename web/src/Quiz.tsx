import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import type { Finish, Quiz, Verdict } from "./api";
import { play } from "./sfx";
import { Crystal } from "./Expedition";
import { ITEMS } from "./Notebook";
import { ease, lerp, spring } from "./motion";

/**
 * 北极熊来考看山（计划书 5.1 第 ⑥ 步：反向练习）。
 * 北极熊出题，看山答（答案在对话框里，他自己说），你判他答得对不对。不考你，考他。
 */
/** 北极熊的反应：你判对了他点点头；判错了他慢慢摇头（"嗯……不是这样"） */
export type BearMood = { key: string; nod: boolean } | null;
const NOD = { rotate: [0, 5, -1, 4, 0], y: [0, 7, 0, 5, 0], scaleY: [1, 0.97, 1, 0.98, 1] };
const SHAKE = { rotate: [0, -4, 4, -3, 2, 0], x: [0, -5, 5, -4, 2, 0] };

export function Bear({ height, left, bottom, leaving, mood }: { height: number; left: number; bottom: number; leaving?: boolean; mood?: BearMood }) {
  return (
    <motion.div
      className="bear"
      style={{ height, left, bottom }}
      initial={{ x: "120%", rotate: 8 }}
      animate={leaving ? { x: "130%", rotate: 6 } : { x: 0, rotate: [8, -3, 0] }}
      exit={{ x: "130%", rotate: 6, transition: { duration: 0.4, ease: ease.in } }}
      transition={{ type: "spring", stiffness: 160, damping: 18 }}
    >
      {/* 站着的时候也在呼吸、晃一晃；有反应时整只熊点头 / 摇头 */}
      <motion.div
        key={mood?.key ?? "idle"}
        className="bear-body"
        animate={mood ? (mood.nod ? NOD : SHAKE) : undefined}
        transition={{ duration: mood?.nod ? 0.9 : 1.1, ease: "easeInOut" }}
      >
        <img src="/expedition/bear.webp" alt="北极熊" draggable={false} />
      </motion.div>
    </motion.div>
  );
}

export function QuizCard({
  quiz,
  i,
  verdict,
  boss,
}: {
  quiz: Quiz;
  i: number;
  verdict: Verdict | null;
  boss: boolean;
}) {
  const q = quiz.questions[i];
  return (
    <motion.section
      className="quiz-card"
      initial={{ y: -140, rotate: 5, opacity: 0 }}
      animate={{ y: 0, rotate: 0, opacity: 1 }}
      exit={{ y: -120, rotate: -4, opacity: 0, transition: { duration: 0.25, ease: ease.in } }}
      transition={spring.swing}
    >
      <div className="qc-edge cut">
        <div className="qc-box cut">
          <div className="qc-head">
            <span className="qc-name slant">
              <b>北极熊</b>
              <span>{boss ? "大考" : "来考看山"}</span>
            </span>
            <span className="qc-count">
              {Array.from({ length: quiz.total }, (_, k) => (
                <i key={k} className={k < i ? "done" : k === i ? "now" : ""} />
              ))}
            </span>
          </div>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.p
              key={i}
              className="qc-q"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -40, opacity: 0, transition: { duration: 0.18 } }}
              transition={spring.swing}
            >
              {q.q}
            </motion.p>
          </AnimatePresence>
          <AnimatePresence mode="wait" initial={false}>
            {verdict ? (
              <motion.div
                key={`v-${i}`}
                className={`qc-verdict ${verdict.right ? "right" : "wrong"}`}
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={lerp(0.35)}
              >
                <motion.b
                  className="qc-stamp slant"
                  initial={{ scale: 2.4, rotate: -18, opacity: 0 }}
                  animate={{ scale: 1, rotate: -4, opacity: 1 }}
                  transition={spring.pop}
                >
                  {verdict.right ? "判对了" : "判错了"}
                </motion.b>
                <p className="qc-why">{verdict.why}</p>
              </motion.div>
            ) : (
              <motion.p key="ask" className="qc-hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                看山在下面答。他答得对吗？
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.section>
  );
}

/** 一关打完：斜色带甩进来写"通关"，冰晶一颗颗冻上，下面写为什么 */
export function LevelResult({
  result,
  title,
  item,
  onMap,
  onRetry,
}: {
  result: Finish;
  title: string;
  item: string | null;
  onMap: () => void;
  onRetry: () => void;
}) {
  const ok = result.passed;
  // 通关撒冰晶（开源库 canvas-confetti，MIT）：两边各喷一次，形状是六边形冰晶 + 小圆雪粒
  useEffect(() => {
    if (ok) {
      play("clear", { delay: 250 });
      if (result.unlocked) play("unlock", { delay: 1500 });
    }
    if (!ok) return;
    const gem = confetti.shapeFromPath({ path: "M10 1 18 6v10l-8 5-8-5V6z" });
    const base = {
      shapes: [gem, "circle" as const],
      colors: ["#1772f6", "#8fd3ff", "#ffffff", "#18afff", "#f77a31"],
      scalar: 1.15,
      ticks: 220,
      zIndex: 12,
      disableForReducedMotion: true,
    };
    const t = setTimeout(() => {
      confetti({ ...base, particleCount: 60, angle: 60, spread: 62, origin: { x: 0, y: 0.75 } });
      confetti({ ...base, particleCount: 60, angle: 120, spread: 62, origin: { x: 1, y: 0.75 } });
    }, 650);
    return () => clearTimeout(t);
  }, [ok]);
  return (
    <motion.div className="result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }}>
      <motion.div className="rs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={lerp(0.4)} />
      <motion.div
        className={`rs-band ${ok ? "ok" : "no"}`}
        initial={{ x: "-120%", skewX: -20 }}
        animate={{ x: 0, skewX: 0 }}
        transition={{ ...spring.swing, delay: 0.1 }}
      >
        <b>{ok ? "通关" : "差一点"}</b>
        <span>{title}</span>
      </motion.div>
      <div className="rs-gems" aria-label={`冰晶 ${result.stars} / 3`}>
        {[0, 1, 2].map((k) => (
          <motion.span
            key={k}
            className="rs-gem"
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ ...spring.pop, delay: 0.45 + k * 0.18 }}
          >
            <Crystal on={k < result.stars} size={54} delay={0.55 + k * 0.22} />
          </motion.span>
        ))}
        {result.bonus && (
          // 用自己的话讲过：多一颗，知乎橙，斜着插在旁边
          <motion.span
            className="rs-gem bonus"
            initial={{ y: -40, opacity: 0, rotate: -40, scale: 0.4 }}
            animate={{ y: 0, opacity: 1, rotate: 14, scale: 1 }}
            transition={{ ...spring.pop, delay: 1.35 }}
          >
            <Crystal on size={40} delay={1.45} />
            <small>自己的话</small>
          </motion.span>
        )}
      </div>
      <motion.ul className="rs-why" initial="h" animate="s" variants={{ s: { transition: { staggerChildren: 0.09, delayChildren: 1.1 } } }}>
        {result.reasons.map((r) => (
          <motion.li key={r} variants={{ h: { opacity: 0, x: -16 }, s: { opacity: 1, x: 0 } }} transition={spring.swing}>
            {r}
          </motion.li>
        ))}
        {ok && item && (
          <motion.li className="rs-item" variants={{ h: { opacity: 0, x: -16 }, s: { opacity: 1, x: 0 } }} transition={spring.swing}>
            {(() => {
              const it = ITEMS.find((x) => x.name === item);
              return it ? (
                <motion.img
                  src={`/scene/items/${it.file}.webp`}
                  alt=""
                  draggable={false}
                  initial={{ scale: 0.3, rotate: -18, y: 12 }}
                  animate={{ scale: 1, rotate: 0, y: 0 }}
                  transition={{ ...spring.pop, delay: 1.5 }}
                />
              ) : null;
            })()}
            <span>
              看山带回冰屋：<b>{item}</b>
            </span>
          </motion.li>
        )}
      </motion.ul>
      <motion.div className="rs-actions" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.swing, delay: 1.4 }}>
        {!ok && (
          <button className="rs-retry slant" onClick={onRetry}>
            再考一次
          </button>
        )}
        <button className="rs-map slant" onClick={onMap} autoFocus>
          {ok && result.unlocked ? "下一站" : "回地图"}
        </button>
      </motion.div>
    </motion.div>
  );
}
