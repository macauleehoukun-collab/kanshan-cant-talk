import { motion } from "motion/react";
import "./loader.css";

/**
 * 等模型的时候放的加载动画（用户 2026-11-26："你加一个加载动画之类的呗"）。
 *
 * 手法来自 01_UI动效短片 · 存档短片 0:41–0:45 的过场（逐帧看过）：
 *   角色往镜头这边一冲 → 身后一圈圈同心环不停往外扩 → 好了以后同心环被压扁成一条横带抹掉；
 *   进场时大圆环从右边转进来。
 * 我们换成冰：深蓝底上知乎蓝 / 冰白 / 一圈知乎橙的环往外扩（像石子落进冰洞的水），
 * 中间是官方看山（不画假的），下面一句"在等什么"用拼贴字（主界面短片那种每字角度不同的贴纸字），
 * 再下面三根斜切小条一格一格亮（战斗短片底下那条行动条的手感）。
 *
 * 父组件用 <AnimatePresence> 包着它：加载好了被移除时，整块压扁成横带往旁边抹走（exit）。
 */
export default function Loader({
  say,
  sub,
  size = "md",
  tone = "dark",
  className = "",
}: {
  /** 一句话：在等什么（"北极熊在熬汤"） */
  say: string;
  /** 小字：大概要多久 / 为什么慢 */
  sub?: string;
  /** lg：占一整块面板；md：面板里一块；sm：一行字旁边的小环 */
  size?: "lg" | "md" | "sm";
  /** 放在深色还是浅色底上 */
  tone?: "dark" | "light";
  className?: string;
}) {
  if (size === "sm") {
    return (
      <motion.span
        className={`ldr-sm ldr-${tone} ${className}`}
        role="status"
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, scaleY: 0.1, transition: { duration: 0.18 } }}
      >
        <span className="ldr-rings sm" aria-hidden>
          {[0, 1, 2].map((i) => (
            <i key={i} style={{ animationDelay: `${-i * 0.55}s` }} />
          ))}
        </span>
        <span className="ldr-sm-t">{say}</span>
      </motion.span>
    );
  }
  const chars = Array.from(say);
  return (
    <motion.div
      className={`ldr ldr-${size} ldr-${tone} ${className}`}
      role="status"
      aria-live="polite"
      // 进场：从右边转进来（存档短片 0:44.4 大圆环转入）
      initial={{ opacity: 0, x: 80, rotate: 14, scale: 0.7 }}
      animate={{ opacity: 1, x: 0, rotate: 0, scale: 1, scaleY: 1 }}
      // 出场：压扁成一条横带，再往左抹掉（存档短片 0:42.1–0:42.3）
      exit={{
        scaleY: [1, 0.06, 0.06],
        scaleX: [1, 1.5, 1.5],
        x: [0, 0, -260],
        opacity: [1, 1, 0],
        transition: { duration: 0.42, times: [0, 0.55, 1], ease: "easeIn" },
      }}
      transition={{ type: "spring", stiffness: 260, damping: 22 }}
    >
      <div className="ldr-stage" aria-hidden>
        <span className="ldr-rings">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <i key={i} className={`r${i % 3}`} style={{ animationDelay: `${-i * 0.42}s` }} />
          ))}
        </span>
        <span className="ldr-disc" />
        {/* 官方看山：轻轻往镜头这边一冲、落回去，一直循环 */}
        <img className="ldr-ks" src="/kanshan/idle.webp" alt="" draggable={false} />
      </div>
      <p className="ldr-say" aria-label={say}>
        {chars.map((c, i) => (
          <span key={i} className={`k${i % 4}`} style={{ animationDelay: `${i * 0.07}s` }} aria-hidden>
            {c}
          </span>
        ))}
      </p>
      <span className="ldr-bars" aria-hidden>
        <b />
        <b />
        <b />
      </span>
      {sub && <small className="ldr-sub">{sub}</small>}
    </motion.div>
  );
}
