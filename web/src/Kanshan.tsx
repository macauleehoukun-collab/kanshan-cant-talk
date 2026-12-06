import { AnimatePresence, motion, useAnimate } from "motion/react";
import { preloadLater, preloadNow } from "./preload";
import { useEffect, useState } from "react";
import { ease, spring } from "./motion";

export type Phase = "idle" | "listening" | "thinking" | "speaking" | "acting";

/** 一次动作：name 是动作名，n 每次 +1，用来重新触发同一个动作 */
export type Act = { name: string; n: number } | null;

/** 官方动态素材（刘看山 IP 素材包，320×320 透明 GIF），文件在 public/kanshan/ */
export type Clip = "idle" | "greet" | "sway" | "computer" | "sleepy" | "dribble";
const CLIPS: Clip[] = ["idle", "greet", "sway", "computer", "sleepy", "dribble"];

type Props = {
  phase: Phase;
  act: Act;
  emotion: string | null;
  heightCm: number;
  /** 75 cm（成年）时的画面宽度，像素；由冰屋按屏幕大小算出来 */
  base: number;
  greeting?: boolean; // 刚打开 / 重逢时挥手
  searching?: boolean; // 去"图书馆"（直答 / 知乎搜索）查资料时抱电脑
  /** 你刚进来时他在忙自己的事（pastime.py）：用这一段动作，直到他发现你 */
  busy?: Clip | null;
  /** 点他一下（只点身子那一块）：问他刚才在想什么 */
  onTap?: () => void;
};

/** 看山本人一律用官方素材（计划书第一部分 13.2）：GIF 负责动作本身，这里只叠加歪头、点头这类小幅度变换。 */
export function pickClip({ phase, emotion, act, greeting, searching, busy }: Omit<Props, "heightCm" | "base">): Clip {
  if (busy && phase === "idle") return busy;
  if (greeting) return "greet";
  if (searching) return "computer";
  if (emotion === "sleepy") return "sleepy";
  if (phase === "thinking") return "sway";
  if (phase !== "idle" && emotion === "happy" && (act?.name === "ears_up" || act?.name === "jump")) return "greet";
  return "idle";
}

// 预加载，切换动作时不闪
if (typeof window !== "undefined") {
  preloadNow(["/kanshan/idle.webp", "/kanshan/greet.webp"]);
  preloadLater(CLIPS.map((c) => `/kanshan/${c}.webp`), 2500);
}

type Keys = Record<string, (number | null)[]>;

/**
 * 动作关键帧。第一帧是 null = "从现在的位置开始"，
 * 所以一个动作做到一半被下一个动作打断，也是顺着接过去，不会弹回原位再开始。
 */
const MOVES: Record<string, { body: Keys; shadow?: Keys; duration: number }> = {
  tilt: { body: { rotate: [null, -9, -9, 0] }, duration: 1.2 },
  nod: { body: { y: [null, 5, 0, 5, 0], scaleY: [null, 0.97, 1, 0.97, 1] }, duration: 1.0 },
  shake: { body: { rotate: [null, -6, 6, -6, 6, 0] }, duration: 0.95 },
  jump: {
    body: { y: [null, 4, -30, 0, 0], scaleY: [null, 0.94, 1.05, 0.95, 1] },
    shadow: { scale: [null, 1.05, 0.6, 1.08, 1], opacity: [null, 1, 0.45, 1, 1] },
    duration: 0.95,
  },
  ears_down: { body: { scaleY: [null, 0.93, 0.93, 1], y: [null, 3, 3, 0] }, duration: 1.2 },
  ears_up: { body: { scaleY: [null, 1.05, 1.05, 1], y: [null, -4, -4, 0] }, duration: 1.0 },
  tug: { body: { x: [null, -14, -4, -12, 0], rotate: [null, -4, 0, -3, 0] }, duration: 1.1 },
  turn_away: { body: { scaleX: [null, -1, -1, 1] }, duration: 1.5 },
  point: { body: { rotate: [null, 5, 5, 0], x: [null, 8, 8, 0] }, duration: 1.1 },
  tail_curl: { body: { rotate: [null, -3, -3, 0], scale: [null, 0.97, 0.97, 1] }, duration: 1.1 },
  sit_window: { body: { y: [null, 8, 8, 0], scaleY: [null, 0.94, 0.94, 1] }, duration: 1.4 },
};

export default function Kanshan(props: Props) {
  const { phase, act, heightCm, base } = props;
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const [gifOk, setGifOk] = useState(true);
  const [pngOk, setPngOk] = useState(true);

  useEffect(() => {
    const m = act ? MOVES[act.name] : undefined;
    if (!m || !scope.current) return;
    animate(".ks-act", m.body, { duration: m.duration, ease: "easeInOut" });
    if (m.shadow) animate(".ks-shadow", m.shadow, { duration: m.duration, ease: "easeInOut" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act?.n]);

  const clip = pickClip(props);
  const width = Math.round(base * Math.max(0.4, heightCm / 75));
  const listening = phase === "listening";
  const speaking = phase === "speaking";

  return (
    <motion.div
      ref={scope}
      className="ks"
      initial={false}
      animate={{ width }}
      transition={{ width: { ...spring.grow, delay: 0.35 } }}
      aria-label={`刘看山，${phase === "thinking" ? "在想" : listening ? "在听你说" : "在看着你"}`}
    >
      {/* 倾听：你打字的时候，他往前凑一点 */}
      <motion.div
        className="ks-lean"
        animate={listening ? { rotate: -3, y: -3, scale: 1.015 } : { rotate: 0, y: 0, scale: 1 }}
        transition={spring.soft}
      >
        {/* 说话：轻轻上下起伏；停下时用弹簧落回原位，不是一下停住 */}
        <motion.div
          className="ks-body"
          animate={speaking ? { y: [0, -3, 0] } : { y: 0 }}
          transition={speaking ? { duration: 0.42, repeat: Infinity, ease: "easeInOut" } : spring.soft}
        >
          <div className="ks-act">
            <div className="ks-frame">
              {props.onTap && (
                <button type="button" className="ks-hit" onClick={props.onTap} aria-label="问看山刚才在想什么" />
              )}
              {gifOk ? (
                // 换动作片段时交叉淡化：两段 GIF 里看山站在同一个位置，淡化看起来就像他自己换了个姿势
                <AnimatePresence initial={false}>
                  <motion.img
                    key={clip}
                    className="ks-gif"
                    src={`/kanshan/${clip}.webp`}
                    alt="刘看山"
                    draggable={false}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.5, ease: ease.inOut }}
                    onError={() => setGifOk(false)}
                  />
                </AnimatePresence>
              ) : pngOk ? (
                <img className="ks-png" src="/kanshan/idle.png" alt="刘看山" draggable={false} onError={() => setPngOk(false)} />
              ) : (
                <div className="ks-placeholder">
                  <span>看山</span>
                  <small>官方素材放进 public/kanshan/</small>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </motion.div>
      <div className="ks-shadow" />
    </motion.div>
  );
}
