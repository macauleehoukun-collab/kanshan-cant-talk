import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type FishCatch, type FishOverview, type ZhihuAuthor } from "./api";
import { FindBox, hits, mark } from "./Find";
import { ease, spring, coverR, irisClose } from "./motion";
import { play } from "./sfx";
import { speak } from "./speak";
import "./fishing.css";
import { ChoiceStage } from "./Stage";

/**
 * 冰钓（用户 2026-11-26）：纯平面的 2D 横截面，像一张画——上面是天，中间一层冰，下面是水。
 * 全部用代码画（SVG 平面色块），看山用官方素材坐在冰洞边上。
 * 放线 → 等 → 鱼漂一沉（"！"）→ 赶紧收线 → 钓上来一样东西：按兴趣画像挑（server/app/interest.py）。
 * 知乎没连上时钓上来的是朋友们的漂流瓶（如实标出来），连上了就是知乎上的问题。
 */
type Phase = "idle" | "down" | "wait" | "bite" | "miss" | "up" | "caught";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** 看山的三个动作（用户 2026-11-26 点名：这里用生图做，以官方 idle.png 为参考保身份）。
 *  tip = 竿尖在图里的位置，foot = 坐着的地方在图里多低（都是 0–1，图是正方形） */
const POSES = {
  sit: { src: "/kanshan/fish/sit.webp", tip: [0.869, 0.389], foot: 0.86 },
  pull: { src: "/kanshan/fish/pull.webp", tip: [0.935, 0.095], foot: 0.89 },
  cheer: { src: "/kanshan/fish/cheer.webp", tip: [0.537, 0.024], foot: 0.95 },
} as const;
for (const p of Object.values(POSES)) new Image().src = p.src;
const FROM_SHORT: Record<string, string> = { 北极熊: "熊", 燕鸥小姐: "鸥", 海豹: "豹", 妈妈: "妈" };

function useBox() {
  const [b, setB] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const r = () => setB({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, []);
  return b;
}

/** 远处的冰山、近处的雪丘：几个平面多边形 */
function Ridge({ w, y, h, seed, fill }: { w: number; y: number; h: number; seed: number; fill: string }) {
  const d = useMemo(() => {
    const pts: string[] = [`0,${y + h}`];
    let x = 0;
    let k = seed;
    while (x < w + 60) {
      k = (k * 9301 + 49297) % 233280;
      const peak = y + h * (0.15 + (k / 233280) * 0.6);
      pts.push(`${x},${y + h * 0.75}`, `${x + 40 + (k % 50)},${peak}`);
      x += 110 + (k % 90);
    }
    pts.push(`${w},${y + h}`);
    return pts.join(" ");
  }, [w, y, h, seed]);
  return <polygon points={d} fill={fill} />;
}

export default function Fishing({ onClose, origin, onAsk }: { onClose: () => void; origin: { x: number; y: number } | null; onAsk: (q: string) => void }) {
  const { w, h } = useBox();
  const phone = w < 700;
  const [ov, setOv] = useState<FishOverview | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [hooked, setHooked] = useState<FishCatch | null>(null);
  const [open, setOpen] = useState(false);
  // 幼幼模式：钓上来的问题、翻开的答案读出来
  useEffect(() => {
    if (document.documentElement.dataset.mode !== "toddler" || phase !== "caught" || !hooked) return;
    speak(open ? hooked.a : hooked.q, "zh-CN");
  }, [phase, hooked, open]);
  const [basket, setBasket] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rings, setRings] = useState<{ id: number; x: number; y: number }[]>([]);
  // 鱼饵（用户 2026-11-26："问他想钓些什么"）：一进来看山就问；key = "tag:xx" / 自己写的词 / null（随缘）
  const [bait, setBait] = useState<{ key: string | null; label: string }>({ key: null, label: "随缘" });
  const [asking, setAsking] = useState(true);
  const [typed, setTyped] = useState("");
  const [say, setSay] = useState<string | null>(null);
  const [usedBait, setUsedBait] = useState<string | null>(null);
  const [find, setFind] = useState("");
  // 盖在画面上的卡能收起成一条（用户："遮挡太严重了，可以收起展开"）
  const [fold, setFold] = useState(false);
  const alive = useRef(true);
  const biteAt = useRef(0);
  const ringId = useRef(0);
  const lastRing = useRef(0);

  useEffect(() => {
    alive.current = true; // 开发模式会"挂→卸→再挂"，要重新置回来
    api.fish().then(setOv).catch(() => {});
    return () => {
      alive.current = false;
    };
  }, []);

  // 画面：冰面在 46% 高处（手机 40%），冰洞在看山右边
  const iceY = Math.round(h * (phone ? 0.4 : 0.46));
  const iceT = Math.round(Math.max(26, h * 0.05));
  const holeX = Math.round(w * (phone ? 0.56 : 0.46));
  const holeW = Math.round(Math.max(64, w * 0.07));
  const ks = Math.round(Math.min(h * 0.34, phone ? w * 0.46 : 300));
  const depth = iceY + iceT + (h - iceY - iceT) * 0.55;
  const pose = phase === "caught" ? POSES.cheer : phase === "bite" || phase === "up" ? POSES.pull : POSES.sit;
  // 看山坐在冰洞左边：坐着时竿尖正好在洞口上方
  const meLeft = holeX - POSES.sit.tip[0] * ks;
  const meTop = iceY + 4 - pose.foot * ks;
  const rodTip = { x: meLeft + pose.tip[0] * ks, y: meTop + pose.tip[1] * ks };
  const hookY = phase === "idle" || phase === "miss" ? iceY - 10 : phase === "up" || phase === "caught" ? iceY - 30 : depth;

  async function cast() {
    if (phase !== "idle" && phase !== "miss") return;
    setErr(null);
    setOpen(false);
    play("splash");
    setPhase("down");
    setAsking(false);
    setSay(null);
    let c: FishCatch;
    try {
      const r = await api.fishCast(bait.key);
      if (r.care || !r.catch) {
        // 自己写的鱼饵里有让人担心的话：不钓了，看山先说话
        setSay(r.care ?? "线缠住了。再放一次？");
        setPhase("idle");
        return;
      }
      c = r.catch;
      setUsedBait(r.bait ?? null);
      if (r.missed) setSay(`没钓到「${bait.label}」，先钓上来一个别的。`);
    } catch {
      setErr("线缠住了。再放一次？");
      setPhase("idle");
      return;
    }
    setHooked(c);
    await sleep(900);
    if (!alive.current) return;
    setPhase("wait");
    await sleep(1400 + Math.random() * 2400);
    if (!alive.current) return;
    biteAt.current = Date.now();
    setPhase("bite");
    play("select", { rate: 1.3 });
    await sleep(1700);
    if (!alive.current) return;
    // 没赶上：跑了
    setPhase((p) => (p === "bite" ? "miss" : p));
  }
  async function reel() {
    if (phase !== "bite") return;
    setPhase("up");
    play("unlock");
    await sleep(950);
    if (!alive.current) return;
    setPhase("caught");
    play("chime");
  }
  async function decide(keep: boolean) {
    if (!hooked) return;
    try {
      const o = await api.fishDecide(hooked.id, keep);
      setOv(o);
      play(keep ? "right" : "close");
    } catch {
      /* 留在钩上也没关系 */
    }
    setHooked(null);
    setOpen(false);
    setFold(false);
    setPhase("idle");
  }
  function pick(key: string | null, label: string) {
    setBait({ key, label });
    setAsking(false);
    setSay(null);
    play("select");
  }
  function onAction() {
    if (asking && phase === "idle") {
      setAsking(false);
      return;
    }
    if (phase === "bite") reel();
    else if (phase === "idle" || phase === "miss") cast();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea");
      if (e.key === "Escape") {
        if (basket) setBasket(false);
        else if (asking) setAsking(false);
        else onClose();
      } else if (!typing && (e.key === " " || e.key === "Enter") && phase !== "caught" && !basket) {
        e.preventDefault();
        onAction();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // 鼠标划过水面：一圈一圈的波纹
  function ripple(e: React.PointerEvent) {
    if (e.clientY < iceY + iceT) return;
    const now = performance.now();
    if (now - lastRing.current < 110) return;
    lastRing.current = now;
    const id = ++ringId.current;
    setRings((r) => [...r.slice(-10), { id, x: e.clientX, y: e.clientY }]);
    setTimeout(() => setRings((r) => r.filter((x) => x.id !== id)), 1200);
  }

  const o = origin ?? { x: w * 0.2, y: h * 0.8 };
  const shown = useMemo(() => {
    if (!ov) return [];
    return ov.basket.filter((b) => hits(find, b.q, b.a, b.from, b.author?.name, b.tag_name));
  }, [ov, find]);
  const wh = h - iceY - iceT;
  const why = hooked?.note ? hooked.note : hooked?.why === "explore" ? "换换口味" : hooked?.tag_name ? `你好像喜欢${hooked.tag_name}` : null;

  return (
    <>
      <Guide id="fishing" />
    <motion.div
      className="fs"
      initial={{ clipPath: `circle(0% at ${(o.x / window.innerWidth) * 100}% ${(o.y / window.innerHeight) * 100}%)` }}
      animate={{ clipPath: `circle(150% at ${(o.x / window.innerWidth) * 100}% ${(o.y / window.innerHeight) * 100}%)`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${o.x}px ${o.y}px)`, `circle(0px at ${o.x}px ${o.y}px)`], transition: irisClose }}
      transition={{ duration: 0.75, ease: [0.6, 0, 0.3, 1] }}
      onPointerMove={ripple}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input, form, .fs-card, .fs-basket, .fs-bait, .tcs")) return;
        onAction();
      }}
    >
      <svg className="fs-art" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
        <defs>
          <linearGradient id="fs-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0b1254" />
            <stop offset="0.45" stopColor="#15288f" />
            <stop offset="0.8" stopColor="#1f56d0" />
            <stop offset="1" stopColor="#3d86f2" />
          </linearGradient>
          <linearGradient id="fs-water" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1763dc" />
            <stop offset="0.35" stopColor="#0f45b0" />
            <stop offset="0.75" stopColor="#09307e" />
            <stop offset="1" stopColor="#061c55" />
          </linearGradient>
          <radialGradient id="fs-glow" cx="0.5" cy="0" r="0.9">
            <stop offset="0" stopColor="#b8f3ff" stopOpacity="0.35" />
            <stop offset="1" stopColor="#b8f3ff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="fs-ridge-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#6d8fe0" />
            <stop offset="1" stopColor="#4a6cc8" />
          </linearGradient>
          <linearGradient id="fs-ridge-near" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#c4dcfb" />
            <stop offset="1" stopColor="#8fb2ee" />
          </linearGradient>
          <linearGradient id="fs-ice" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#d9f4ff" />
            <stop offset="1" stopColor="#8ccdf2" />
          </linearGradient>
        </defs>
        {/* 天：一整片渐变，不分段 */}
        <rect x={0} y={0} width={w} height={iceY + 2} fill="url(#fs-sky)" />
        {/* 星星 */}
        {Array.from({ length: 28 }, (_, k) => (
          <rect key={k} className="fs-star" style={{ animationDelay: `${(k * 0.37) % 3}s` }} x={(k * 137.5) % w} y={((k * 71) % (iceY * 0.5)) + 8} width={k % 4 ? 2 : 3} height={k % 4 ? 2 : 3} fill="#dff7ff" />
        ))}
        {/* 极光：一条平面的带子，慢慢摆 */}
        <g className="fs-aurora">
          <path d={`M${-w * 0.1},${iceY * 0.32} C${w * 0.2},${iceY * 0.12} ${w * 0.45},${iceY * 0.42} ${w * 0.7},${iceY * 0.2} S${w * 1.05},${iceY * 0.18} ${w * 1.1},${iceY * 0.1} L${w * 1.1},${iceY * 0.2} C${w * 0.9},${iceY * 0.3} ${w * 0.75},${iceY * 0.34} ${w * 0.6},${iceY * 0.36} S${w * 0.2},${iceY * 0.26} ${-w * 0.1},${iceY * 0.42}Z`} fill="#3fe0c5" opacity="0.32" />
        </g>
        {/* 月亮 */}
        <circle cx={w * 0.82} cy={iceY * 0.22} r={Math.max(18, h * 0.035)} fill="#fff6d8" />
        <circle cx={w * 0.82 + h * 0.014} cy={iceY * 0.22 - h * 0.006} r={Math.max(18, h * 0.035)} fill="#13208a" opacity="0.9" />
        {/* 远处的冰山、近处的雪丘 */}
        <Ridge w={w} y={iceY * 0.62} h={iceY * 0.38} seed={7} fill="url(#fs-ridge-far)" />
        <Ridge w={w} y={iceY * 0.78} h={iceY * 0.22} seed={31} fill="url(#fs-ridge-near)" />
        {/* 冰面：雪 + 冰层截面（中间挖一个洞） */}
        <rect x={0} y={iceY} width={holeX - holeW / 2} height={iceT} fill="url(#fs-ice)" />
        <rect x={holeX + holeW / 2} y={iceY} width={w - holeX - holeW / 2} height={iceT} fill="url(#fs-ice)" />
        {Array.from({ length: Math.ceil(w / 90) }, (_, k) => {
          const x = k * 90 + 20;
          if (Math.abs(x - holeX) < holeW) return null;
          return <path key={k} d={`M${x},${iceY + 4} l18,${iceT - 8}`} stroke="#fff" strokeWidth="3" opacity="0.7" />;
        })}
        <path d={`M0,${iceY + 2} ${Array.from({ length: 12 }, (_, k) => `Q${(w / 12) * (k + 0.5)},${iceY - 9 - (k % 3) * 3} ${(w / 12) * (k + 1)},${iceY + 2}`).join(" ")} V${iceY + 8} H0Z`} fill="#fff" />
        <rect x={holeX - holeW / 2} y={iceY - 6} width={holeW} height={iceT + 8} fill="#1763dc" />
        {/* 水：越深越暗，一整片渐变；冰下透一点光 */}
        <rect x={0} y={iceY + iceT - 1} width={w} height={wh + 2} fill="url(#fs-water)" />
        <rect x={0} y={iceY + iceT - 1} width={w} height={wh * 0.5} fill="url(#fs-glow)" />
        {/* 光柱：从冰洞照下去 */}
        <polygon points={`${holeX - holeW / 2},${iceY + iceT} ${holeX + holeW / 2},${iceY + iceT} ${holeX + holeW * 1.6},${h} ${holeX - holeW * 1.1},${h}`} fill="#b8f3ff" opacity="0.12" />
        {/* 水底的石头和水草 */}
        <Ridge w={w} y={h - wh * 0.16} h={wh * 0.16} seed={53} fill="#04123d" />
        {Array.from({ length: 7 }, (_, k) => (
          <path key={k} className="fs-weed" style={{ animationDelay: `${k * 0.4}s`, transformOrigin: `${(k * 0.15 + 0.05) * w}px ${h}px` }} d={`M${(k * 0.15 + 0.05) * w},${h} q${-12},${-wh * 0.12} 0,${-wh * 0.2} q10,${-wh * 0.06} 0,${-wh * 0.12}`} stroke="#0d6b6b" strokeWidth="7" fill="none" strokeLinecap="round" />
        ))}
        {/* 路过的鱼（平面剪影） */}
        {[0, 1, 2].map((k) => (
          <g key={k} className={`fs-fish f${k}`} style={{ ["--y" as string]: `${iceY + iceT + wh * (0.25 + k * 0.2)}px`, ["--w" as string]: `${w}px` }}>
            <path d="M0,0 c14,-12 38,-12 48,0 c-10,12 -34,12 -48,0z M46,0 l14,-10 v20z" fill="#0b3592" />
            <circle cx="10" cy="-2" r="2.4" fill="#b8f3ff" />
          </g>
        ))}
      </svg>

      {/* 水面波纹 */}
      {rings.map((r) => (
        <i key={r.id} className="fs-ring" style={{ left: r.x, top: r.y }} />
      ))}

      {/* 看山坐在冰洞左边，鱼竿伸到洞上面 */}
      <div className="fs-me" style={{ left: meLeft, top: meTop, width: ks, height: ks }}>
        <AnimatePresence initial={false}>
          <motion.img
            key={pose.src}
            src={pose.src}
            alt="看山"
            draggable={false}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={phase === "wait" ? { opacity: 1, scale: 1, y: [0, -3, 0] } : { opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={phase === "wait" ? { y: { duration: 1.8, repeat: Infinity, ease: "easeInOut" } } : spring.pop}
          />
        </AnimatePresence>
      </div>
      <svg className="fs-line" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
        <motion.line
          x1={rodTip.x}
          y1={rodTip.y}
          x2={holeX}
          initial={false}
          animate={{ y2: hookY + (phase === "bite" ? 22 : 0) }}
          transition={phase === "bite" ? { type: "spring", stiffness: 600, damping: 8 } : { duration: phase === "up" ? 0.9 : 0.85, ease: ease.inOut }}
          stroke="#fff"
          strokeWidth="2"
          opacity={phase === "caught" ? 0 : 0.9}
        />
        <motion.g initial={false} animate={{ y: hookY + (phase === "bite" ? 22 : 0) }} transition={phase === "bite" ? { type: "spring", stiffness: 600, damping: 8 } : { duration: phase === "up" ? 0.9 : 0.85, ease: ease.inOut }}>
          <path d={`M${holeX},0 v8 a6,6 0 1 1 -8,6`} stroke="#dff7ff" strokeWidth="2.4" fill="none" />
          {/* 钩上的东西：漂流瓶（平面） */}
          {(phase === "up" || phase === "bite" || phase === "wait") && hooked && (
            <motion.g initial={{ opacity: 0, x: 60 }} animate={{ opacity: phase === "wait" ? 0.55 : 1, x: phase === "wait" ? 30 : 0 }} transition={{ duration: 0.9 }}>
              <rect x={holeX - 9} y={16} width={18} height={30} rx={6} fill={hooked.source === "zhihu" ? "#1772f6" : "#b8f3ff"} />
              <rect x={holeX - 5} y={10} width={10} height={8} fill="#c98a4b" />
              <rect x={holeX - 5} y={24} width={10} height={12} fill="#fff" opacity="0.8" />
            </motion.g>
          )}
        </motion.g>
      </svg>
      {phase === "bite" && (
        <motion.b className="fs-bang" style={{ left: holeX + 16, top: depth - 70 }} initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: 8 }} transition={spring.pop}>
          ！
        </motion.b>
      )}

      {/* 顶上：回冰屋、名牌、鱼篓 */}
      <div className="fs-hud">
        <button className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </button>
        <div className="fs-plate">
          <b className="slant">冰钓</b>
          <span>{bait.key ? `钓「${bait.label}」` : !ov ? " " : ov.zhihu ? "钓知乎上的问题" : "钓朋友们的漂流瓶"}</span>
        </div>
        <button className="fs-basket-btn slant" onClick={() => setBasket(true)}>
          鱼篓 <b>{ov?.basket.length ?? 0}</b>
        </button>
      </div>

      {/* 鱼饵罐：放在冰洞右边的冰面上，点它重新选想钓什么 */}
      {ov && (
        <motion.button
          type="button"
          className={`fs-tin${asking ? " on" : ""}`}
          style={{ left: holeX + holeW / 2 + Math.max(14, w * 0.03), top: iceY - 50 }}
          onClick={() => {
            setAsking((a) => !a);
            play("open");
          }}
          whileHover={{ y: -4, rotate: -4 }}
          whileTap={{ scale: 0.92 }}
          aria-label={`鱼饵：${bait.label}，点一下换`}
        >
          <svg viewBox="0 0 48 50" width="48" height="50" aria-hidden>
            <rect x="5" y="14" width="38" height="32" fill="#ff8a3d" stroke="#0b1254" strokeWidth="3" />
            <rect x="5" y="14" width="38" height="8" fill="#0b1254" />
            <path d="M3 10h42v6H3z" fill="#fff" stroke="#0b1254" strokeWidth="3" />
            <path d="M14 30c5-6 15-6 20 0c-5 6-15 6-20 0zM34 30l5-4v8z" fill="#fff" />
          </svg>
          <span className="slant">{bait.label}</span>
        </motion.button>
      )}
      <AnimatePresence>
        {ov && asking && phase === "idle" && !hooked && (
          // 选鱼饵：整屏构图（MOTION 十一）——看山扛着竿、递出鱼饵罐；右边一面斜贴的大字块墙（主界面短片的贴纸字）
          <ChoiceStage
            key="bait"
            look="dusk"
            hero="/kanshan/pose/bait.webp"
            title="鱼饵"
            en="PICK YOUR BAIT"
            ghost="BAIT"
            label="今天想钓点什么"
            count={
              <>
                挂着 <b>{bait.label}</b>
              </>
            }
            sub={ov.zhihu ? "钓知乎上的问题和回答" : "钓朋友们的漂流瓶"}
            onFold={() => setAsking(false)}
            foldLabel="收起"
            bubble={{ who: "看山", text: "今天想钓点什么？" }}
          >
            <div className="tcs-tags">
              {[{ key: null as string | null, name: "随缘" }, ...ov.baits.map((b) => ({ key: `tag:${b.tag}`, name: b.name }))].map((b, k) => {
                const on = bait.key === b.key;
                return (
                  <motion.button
                    key={b.name}
                    type="button"
                    className={`tcs-tag slant${k === 0 ? " any" : ""}${on ? " on" : ""} s${k % 5}`}
                    onClick={() => pick(b.key, b.name)}
                    initial={{ x: 220, opacity: 0, rotate: 12 }}
                    animate={{ x: 0, opacity: 1, rotate: [-5, 2, -2.5, 4, -1][k % 5] }}
                    whileHover={{ scale: 1.1, rotate: 0, zIndex: 2 }}
                    whileTap={{ scale: 0.92 }}
                    transition={{ ...spring.pop, delay: 0.2 + k * 0.03 }}
                  >
                    {b.name}
                  </motion.button>
                );
              })}
            </div>
            {ov.can_type && (
              <form
                className="tcs-type"
                onSubmit={(e) => {
                  e.preventDefault();
                  const t = typed.trim();
                  if (t) pick(t, t);
                }}
              >
                <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={30} placeholder="或者自己写一个，比如：北极熊" aria-label="自己写想钓什么" />
                <button type="submit" className="slant" disabled={!typed.trim()}>
                  挂上
                </button>
              </form>
            )}
            <small className="tcs-note">{ov.can_type ? "自己写的词会去知乎上搜。钓上来的回答和文章，都写着是谁写的。" : "随缘的话，看山按你平时爱钓的挑。"}</small>
          </ChoiceStage>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {say && phase !== "caught" && (
          <motion.p key={say} className="fs-say" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} style={{ left: Math.max(16, meLeft + ks * 0.2), top: Math.max(70, meTop - 30) }}>
            {say}
          </motion.p>
        )}
      </AnimatePresence>

      {/* 底下：一个大按钮（也可以点画面任何地方 / 空格） */}
      <AnimatePresence mode="popLayout">
        {phase !== "caught" && !(asking && phase === "idle") && (
          <motion.button
            key={phase === "bite" ? "reel" : "cast"}
            className={`fs-act slant${phase === "bite" ? " bite" : ""}`}
            onClick={onAction}
            disabled={phase === "down" || phase === "wait" || phase === "up"}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1, scale: phase === "bite" ? [1, 1.08, 1] : 1 }}
            exit={{ y: 20, opacity: 0, transition: { duration: 0.12 } }}
            transition={phase === "bite" ? { scale: { duration: 0.35, repeat: Infinity } } : spring.swing}
          >
            {phase === "bite" ? "收线！" : phase === "miss" ? "跑了……再放一次" : phase === "idle" ? "放线" : phase === "up" ? "往上拉……" : "等一等……"}
          </motion.button>
        )}
      </AnimatePresence>
      {!ov?.zhihu && !ov?.kids_off && phase === "idle" && !hooked && !asking && (
        <p className="fs-note">知乎还没连上。现在钓上来的，是看山的朋友们写的漂流瓶。</p>
      )}

      {/* 钓上来了：一张斜切的卡 */}
      <AnimatePresence>
        {phase === "caught" && hooked && fold && (
          <motion.button
            key="fold"
            type="button"
            className="fs-fold slant"
            onClick={() => {
              setFold(false);
              play("open");
            }}
            initial={{ y: 60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0, transition: { duration: 0.12 } }}
            transition={spring.swing}
          >
            <span className={`fs-src slant ${hooked.source}`}>{hooked.source === "zhihu" ? "知乎" : "漂流瓶"}</span>
            <b>{hooked.q}</b>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
              <path d="M2 8l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.button>
        )}
        {phase === "caught" && hooked && !fold && (
          <motion.section
            key={hooked.id}
            className="fs-card"
            initial={{ y: -120, rotate: -8, opacity: 0, scale: 0.6 }}
            animate={{ y: 0, rotate: -1.5, opacity: 1, scale: 1 }}
            exit={{ y: 60, rotate: 4, opacity: 0, transition: { duration: 0.2, ease: ease.in } }}
            transition={spring.pop}
          >
            <button
              type="button"
              className="fs-min"
              onClick={() => {
                setFold(true);
                play("close");
              }}
              aria-label="收起，看看冰湖"
              title="收起"
            >
              <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              收起
            </button>
            <div className="fs-card-tags">
              <span className={`fs-src slant ${hooked.source}`}>{hooked.source === "zhihu" ? "知乎" : `${hooked.from}的漂流瓶`}</span>
              {usedBait ? <span className="fs-why">鱼饵：{usedBait}</span> : why && <span className={`fs-why${hooked.note ? " mine" : hooked.why === "explore" ? " explore" : ""}`}>{why}</span>}
            </div>
            <h3>{hooked.q}</h3>
            {hooked.author && <By a={hooked.author} kind={hooked.kind} />}
            <AnimatePresence initial={false}>
              {open ? (
                <motion.p key="a" className="fs-a" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} transition={spring.swing}>
                  {hooked.source === "zhihu" && !hooked.author && <small className="fs-qd">题目里写着</small>}
                  {hooked.a}
                  {hooked.url && (
                    <a href={hooked.url} target="_blank" rel="noreferrer">
                      {hooked.author ? `去知乎看 @${hooked.author.name} 的${hooked.kind === "article" ? "文章" : "回答"}` : "去知乎看全部回答"}
                    </a>
                  )}
                </motion.p>
              ) : (
                <motion.button
                  key="open"
                  className="fs-open"
                  onClick={() => {
                    setOpen(true);
                    play("open");
                    api.fishTouch(hooked.id).catch(() => {});
                  }}
                >
                  拔开瓶塞看看
                </motion.button>
              )}
            </AnimatePresence>
            <div className="fs-yn">
              <button className="no slant" onClick={() => decide(false)}>
                放回去
              </button>
              <button
                className="ask slant"
                onClick={() => {
                  api.fishTouch(hooked.id).catch(() => {});
                  decide(true);
                  onAsk(hooked.q);
                }}
              >
                带回去问看山
              </button>
              <button className="yes slant" onClick={() => decide(true)}>
                放进鱼篓
              </button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* 鱼篓 + 兴趣画像（透明：你能看见它为什么这么钓，也能一键拆掉） */}
      <AnimatePresence>
        {basket && ov && (
          <motion.aside
            key="basket"
            className="fs-basket"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%", transition: { duration: 0.25, ease: ease.in } }}
            transition={spring.swing}
          >
            <header>
              <b className="slant">鱼篓</b>
              <button className="fs-x" onClick={() => setBasket(false)} aria-label="收起">
                <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden>
                  <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                </svg>
              </button>
            </header>
            <section className="fs-taste">
              <p>
                冰洞记得你爱钓什么<small>（学过的课、聊过的事、留下和放回的都算；越久越淡）</small>
              </p>
              <div className="fs-bars">
                {ov.profile.tags.slice(0, 6).map((t) => (
                  <div key={t.tag} className="fs-bar">
                    <span>{t.name}</span>
                    <i style={{ width: `${Math.max(6, t.w * 100)}%` }} />
                  </div>
                ))}
              </div>
              <p className="fs-focus">
                前三样占了 {Math.round(ov.profile.focus * 100)}%。每 {Math.round(1 / ov.profile.explore)} 竿里大约有一竿，会故意钓点你平时不碰的。
              </p>
              <button
                className="fs-reset"
                onClick={async () => {
                  setOv(await api.interestReset());
                  play("close");
                }}
              >
                全部忘掉，从头钓
              </button>
            </section>
            {ov.basket.length > 3 && <FindBox value={find} onChange={setFind} placeholder={`在 ${ov.basket.length} 样里找`} label="在鱼篓里找" />}
            <ul className="fs-list">
              {shown.length ? (
                shown.map((b) => (
                  <li key={b.id}>
                    <span className={`fs-src slant ${b.source}`}>{b.source === "zhihu" ? "知乎" : FROM_SHORT[b.from ?? ""] ?? b.from}</span>
                    <div>
                      <b>{mark(b.q, find)}</b>
                      {b.author && <em className="fs-li-by">@{b.author.name}</em>}
                      <small>{mark(b.a, find)}</small>
                    </div>
                  </li>
                ))
              ) : (
                <li className="empty">{find.trim() ? `没找到"${find.trim()}"。` : "还空着。"}</li>
              )}
            </ul>
          </motion.aside>
        )}
      </AnimatePresence>
      {err && <p className="fs-err">{err}</p>}
    </motion.div>
    </>
  );
}

/** 知乎内容的署名：头像 + @名字 + 认证 + 赞同数（谁写的就 @ 谁） */
function By({ a, kind }: { a: ZhihuAuthor; kind?: string }) {
  const tag = a.badge || a.headline;
  return (
    <div className="fs-by">
      {a.avatar ? <img src={a.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <i />}
      <b>@{a.name}</b>
      {tag && <span>{tag}</span>}
      <em>
        {kind === "article" ? "文章" : "回答"}
        {typeof a.votes === "number" && ` · ${a.votes} 赞同`}
      </em>
    </div>
  );
}
