import { AnimatePresence, motion, useAnimate } from "motion/react";
import { preloadLater, preloadNow } from "./preload";
import { useEffect, useRef, useState } from "react";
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
  /** 照顾他（Care.tsx）：摸头 = 一只黏土手下来拍拍；喂鱼 = 一条鱼飞进嘴里；陪玩 = 换成踢球那段官方动作 */
  care?: { kind: CareFx; n: number } | null;
  /** 直接碰他（冰屋里）：戳鼻子打喷嚏、戳尾巴追尾巴、按住来回蹭 = 摸 */
  onPoke?: (part: "nose" | "tail") => void;
  onRub?: () => void;
};
export type CareFx = "pet" | "feed" | "play" | "sneeze" | "tail" | "rub";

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
  // 被摸头：跟着手拍的节奏往下缩三下，最后舒服地伸一下
  pet: { body: { scaleY: [null, 1, 0.94, 1, 0.94, 1, 0.94, 1.03, 1], y: [null, 0, 4, 0, 4, 0, 4, -2, 0], rotate: [null, 0, -2, 0, -2, 0, -2, 0, 0] }, duration: 2.3 },
  // 打喷嚏：先吸一口气往后仰，再猛地往前一点
  sneeze: { body: { rotate: [null, -5, -7, 8, 0], y: [null, -2, -4, 3, 0], scaleY: [null, 1.03, 1.05, 0.94, 1] }, duration: 0.9 },
  // 追尾巴：转过去、转回来、再转过去看一眼
  chase: { body: { scaleX: [null, -1, -1, 1, 1, -1, 1], x: [null, -6, -10, 0, 6, -4, 0], rotate: [null, -4, -6, 0, 3, -3, 0] }, duration: 1.8 },
  // 吃鱼：鱼进嘴那一下往前一探，嚼两口
  chomp: { body: { y: [null, 0, -6, 2, -2, 2, 0], rotate: [null, 0, 4, 0, 2, 0, 0], scaleY: [null, 1, 1.04, 0.96, 1.02, 0.97, 1] }, duration: 1.7 },
  tug: { body: { x: [null, -14, -4, -12, 0], rotate: [null, -4, 0, -3, 0] }, duration: 1.1 },
  turn_away: { body: { scaleX: [null, -1, -1, 1] }, duration: 1.5 },
  point: { body: { rotate: [null, 5, 5, 0], x: [null, 8, 8, 0] }, duration: 1.1 },
  tail_curl: { body: { rotate: [null, -3, -3, 0], scale: [null, 0.97, 0.97, 1] }, duration: 1.1 },
  sit_window: { body: { y: [null, 8, 8, 0], scaleY: [null, 0.94, 0.94, 1] }, duration: 1.4 },
};

/** 身上那块：点一下 = 打开照顾菜单；按住来回蹭三四下 = 摸他（不弹菜单） */
function Touch({ onTap, onRub }: { onTap: () => void; onRub?: () => void }) {
  const st = useRef<{ x: number; dir: number; turns: number; t0: number; rubbed: boolean } | null>(null);
  return (
    <button
      type="button"
      className="ks-hit"
      aria-label="照顾看山"
      onPointerDown={(e) => {
        st.current = { x: e.clientX, dir: 0, turns: 0, t0: performance.now(), rubbed: false };
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!s || !onRub || s.rubbed) return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) < 10) return;
        const d = Math.sign(dx);
        if (s.dir && d !== s.dir) s.turns++;
        s.dir = d;
        s.x = e.clientX;
        if (s.turns >= 3 && performance.now() - s.t0 < 2500) {
          s.rubbed = true;
          onRub();
        }
      }}
      onPointerUp={() => {
        const s = st.current;
        st.current = null;
        if (!s?.rubbed) onTap();
      }}
      onPointerCancel={() => (st.current = null)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onTap();
        }
      }}
    />
  );
}

export default function Kanshan(props: Props) {
  const { phase, act, heightCm, base } = props;
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const [gifOk, setGifOk] = useState(true);
  const [pngOk, setPngOk] = useState(true);
  // 陪他玩：换成踢球那段（官方 dribble），玩一会儿再换回来
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (props.care?.kind !== "play") return;
    setPlaying(true);
    const t = setTimeout(() => setPlaying(false), 4200);
    return () => clearTimeout(t);
  }, [props.care?.n, props.care?.kind]);

  useEffect(() => {
    const m = act ? MOVES[act.name] : undefined;
    if (!m || !scope.current) return;
    animate(".ks-act", m.body, { duration: m.duration, ease: "easeInOut" });
    if (m.shadow) animate(".ks-shadow", m.shadow, { duration: m.duration, ease: "easeInOut" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act?.n]);

  const clip = playing ? "dribble" : pickClip(props);
  const care = props.care;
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
              {props.onTap && <Touch onTap={props.onTap} onRub={props.onRub} />}
              {props.onPoke && (
                <>
                  <button type="button" className="ks-hit-nose" onClick={() => props.onPoke!("nose")} aria-label="戳一下看山的鼻子" />
                  <button type="button" className="ks-hit-tail" onClick={() => props.onPoke!("tail")} aria-label="碰一下看山的尾巴" />
                </>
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
              <AnimatePresence>
                {care?.kind === "pet" && (
                  <motion.img
                    key={`pet${care.n}`}
                    className="ks-care-hand"
                    src="/scene/care_hand.webp"
                    alt=""
                    draggable={false}
                    initial={{ opacity: 0, x: "38%", y: "-70%", rotate: 14 }}
                    animate={{
                      opacity: [0, 1, 1, 1, 1, 1, 1, 1, 0],
                      x: ["38%", "6%", "0%", "4%", "-2%", "4%", "-2%", "6%", "34%"],
                      y: ["-70%", "-14%", "0%", "-12%", "0%", "-12%", "0%", "-16%", "-64%"],
                      rotate: [14, 4, 0, 3, -1, 3, -1, 4, 12],
                    }}
                    transition={{ duration: 2.4, ease: "easeInOut", times: [0, 0.14, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 1] }}
                    exit={{ opacity: 0 }}
                  />
                )}
                {care?.kind === "sneeze" && (
                  <motion.span key={`sn${care.n}`} className="ks-sneeze" aria-hidden initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.4, delay: 0.9 }}>
                    {[0, 1, 2, 3, 4].map((k) => (
                      <motion.i
                        key={k}
                        initial={{ x: 0, y: 0, scale: 0.2, opacity: 0 }}
                        style={{ width: width * (0.16 - k * 0.018), height: width * (0.16 - k * 0.018) }}
                        animate={{ x: width * (0.12 + k * 0.1), y: width * (k - 2) * 0.05, scale: 1, opacity: [0, 1, 0] }}
                        transition={{ duration: 0.9, delay: 0.45 + k * 0.03, ease: "easeOut" }}
                      />
                    ))}
                  </motion.span>
                )}
                {care?.kind === "rub" && (
                  <motion.span key={`rb${care.n}`} className="ks-fluff" aria-hidden>
                    {[0, 1, 2, 3].map((k) => (
                      <motion.i
                        key={k}
                        initial={{ x: 0, y: 0, opacity: 0, rotate: 0 }}
                        style={{ width: width * 0.09, height: width * 0.055 }}
                        animate={{ x: width * (k - 1.5) * 0.14, y: -width * (0.25 + (k % 2) * 0.1), opacity: [0, 1, 0], rotate: (k - 1.5) * 50 }}
                        transition={{ duration: 1.3, delay: k * 0.08, ease: "easeOut" }}
                      />
                    ))}
                  </motion.span>
                )}
                {care?.kind === "feed" && (
                  <motion.img
                    key={`feed${care.n}`}
                    className="ks-care-fish"
                    src="/words/fish.webp"
                    alt=""
                    draggable={false}
                    initial={{ opacity: 0, left: "-34%", top: "-6%", rotate: -30, scale: 1 }}
                    animate={{
                      opacity: [0, 1, 1, 1, 0],
                      left: ["-34%", "8%", "40%", "52%", "54%"],
                      top: ["-6%", "-24%", "8%", "30%", "32%"],
                      rotate: [-30, -8, 28, 40, 40],
                      scale: [1, 1, 0.9, 0.5, 0],
                    }}
                    transition={{ duration: 1.15, ease: "easeInOut", times: [0, 0.35, 0.7, 0.92, 1] }}
                    exit={{ opacity: 0 }}
                  />
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </motion.div>
      <div className="ks-shadow" />
    </motion.div>
  );
}
