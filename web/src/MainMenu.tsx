import "@fontsource/anton/400.css";
import { Guide } from "./Guide";
import { preloadLater, preloadNow } from "./preload";
import { interpolate } from "flubber";
import { AnimatePresence, animate, motion, useMotionValue, useSpring, useTransform } from "motion/react";
import type { MotionValue } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { Expedition, KanshanState } from "./api";
import "./mainmenu.css";
import { ease, spring } from "./motion";
import { play } from "./sfx";
import SeaShader from "./SeaShader";
import TypeLine from "./TypeLine";
import type { Welcome } from "./welcome";
import { login, useMe } from "./account";

/**
 * 主界面：打开就是它（docs/PLAN.md 2026-11-25）。冰屋、远征、冰窟……都只是这里的一个板块。
 *
 * 美术跟 P3R 走（用户 2026-11-25："是 P3R 的，其他的只是给布局排版动画效果参考"、"平面设计，不要 3D"）：
 *   - 冰层下的北冰洋：整张用代码画（SeaShader，WebGL2），平涂色阶的水、冰面下的碎光、斜光；静态生图只兜底
 *   - 看山浮在水里：官方动图烤成色阶（tone/*.webp），压成白 / 浅青 / 蓝 / 深蓝几个平面色阶，
 *     再错开一层青色"重影"——P3R 人物那种平面剪影的感觉。看山本人没有任何生图。
 *   - 冰洞几何形（深色 + 白描边）托着看山，选不同板块它变成不同的形（flubber 形变，MIT）：
 *       冰屋 = 圆、远征 = 三角（山）、冰窟 = 六边形（冰晶）、设置 = 方块
 *   - 菜单：斜排、大小不一的中文大字（英文只做注脚，Anton，OFL），选中项垫一片冰晶切面（不规则六边形）
 *   - 左边竖排的中文巨字，跟着选项换
 * 参考永远只是参考：中文为主、冰晶、冰洞、知乎橙，是看山自己的东西。
 *   - 鼠标划过去像在水面滑步：一步一圈涟漪，真的把水面推开（SeaShader）
 */
export type Mode = "home" | "expedition" | "rogue" | "fogsea" | "street" | "settings";

type Item = { id: Mode; zh: string; en: string; sub: string; /** 幼幼 / 童趣模式的那句（小朋友模式不接知乎） */ subKid?: string; subEn: string; pose: string; soon?: boolean };
const ITEMS: Item[] = [
  { id: "home", zh: "冰屋", en: "HOME", sub: "看山的家。陪他一天天长大", subEn: "Home", pose: "greet" },
  { id: "expedition", zh: "远征", en: "EXPEDITION", sub: "一关一关往北走。教会他，才能过关", subEn: "Expedition", pose: "sway" },
  { id: "rogue", zh: "冰窟", en: "ICE CAVE", sub: "回声都是你教过他的东西。每次进去，路都不一样", subEn: "Ice cave", pose: "dribble" },
  { id: "fogsea", zh: "雾海", en: "FOG SEA", sub: "和 Archie 漂去他家。用英语单词打雾", subEn: "Fog sea", pose: "sway" },
  { id: "street", zh: "问题街", en: "ZHIHU STREET", sub: "出门走走。路上的小动物举着知乎上的帖子", subKid: "出门走走，跟路上的小动物打招呼", subEn: "Zhihu street", pose: "greet" },
  { id: "settings", zh: "设置", en: "CONFIG", sub: "谁在玩、声音", subEn: "Config", pose: "computer" },
];
preloadNow([`/kanshan/tone/${ITEMS[0].pose}.webp`]);
preloadLater(ITEMS.map((it) => `/kanshan/tone/${it.pose}.webp`), 800);

// ---------- 白色几何形：都采成同样多的点，flubber 在它们之间变形 ----------
type Pt = [number, number];
const N = 72;
function polygon(n: number, r: number, rot: number, cx = 100, cy = 100): Pt[] {
  const corners: Pt[] = Array.from({ length: n }, (_, k) => {
    const a = ((rot + (k * 360) / n) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  const out: Pt[] = [];
  for (let k = 0; k < N; k++) {
    const t = (k / N) * n;
    const e = Math.floor(t);
    const f = t - e;
    const a = corners[e % n], b = corners[(e + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}
const SHAPE: Record<Mode, Pt[]> = {
  home: polygon(N, 88, -90),
  expedition: polygon(3, 108, -90, 100, 118),
  rogue: polygon(6, 94, 0),
  fogsea: polygon(5, 100, -90, 100, 106),
  street: polygon(7, 96, -90),
  settings: polygon(4, 98, -30),
};
const toPath = (ring: Pt[]) => "M" + ring.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L") + "Z";

/** 每一项：看山和白形的位置、白形的转角——换选项时人和布局一起挪（"人物换个位置"） */
const POSE_AT = [
  { x: "0vw", y: "0vh", r: -8, shape: -6 },
  { x: "2.5vw", y: "-2.5vh", r: -3, shape: 4 },
  { x: "-1.5vw", y: "2vh", r: -12, shape: 18 },
  { x: "1.5vw", y: "1vh", r: -6, shape: -12 },
  { x: "2vw", y: "1.5vh", r: -9, shape: -20 },
  { x: "-2vw", y: "-1vh", r: -4, shape: 10 },
];

/** 大小不一：P3R 那种一摞斜字，越往下越小，选中的那个最大 */
const SIZE = [1, 0.88, 0.8, 0.74, 0.68, 0.6];

// 色阶（白 / 浅青 / 蓝 / 深蓝几个平面色阶 + 青色错位影）是离线烤进图里的：server/tools/bake_tone.py → /kanshan/tone/*.webp

function Parallax({ mx, my, z, className, style, children }: { mx: MotionValue<number>; my: MotionValue<number>; z: number; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const x = useTransform(mx, (v) => v * z);
  const y = useTransform(my, (v) => v * z);
  return (
    <motion.div className={className} style={{ ...style, x, y }}>
      {children}
    </motion.div>
  );
}

export default function MainMenu({
  state,
  unread,
  xp,
  fading = 0,
  onEnter,
  arrive = false,
  start = "home",
  welcome = null,
  onName,
  onGone,
  onSettled,
  quiet = false,
}: {
  /** 上面压着一整屏（"第 N 天"）：引导先别出来 */
  quiet?: boolean;
  state: KanshanState | null;
  unread: number;
  xp: Expedition | null;
  /** 冰窟：有几课他开始忘了（FSRS） */
  fading?: number;
  /** ks：看山在主界面上的画框位置（转场时他从这里飞出去）。调用时下一个画面就该在底下摆好了 */
  onEnter: (m: Mode, ks: DOMRect | null, pose: string) => void;
  /** 从某个板块回来：冰洞从满屏缩回去合上 */
  arrive?: boolean;
  /** 回来时选中刚才那个板块 */
  start?: Mode;
  /** 回来的那一刻：他这时候的样子 + 一句话（打开 App 时才有） */
  welcome?: Welcome | null;
  /** 第一次打开：他问"叫你什么"，你在气泡里回答 */
  onName?: (name: string) => void;
  /** 冰洞已经盖满屏幕，主界面可以拿掉了 */
  onGone?: () => void;
  /** 回来的冰洞合上了，底下那个板块可以收起来了 */
  onSettled?: () => void;
}) {
  const ksRef = useRef<HTMLDivElement>(null);
  const shapeRef = useRef<SVGSVGElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const holeRef = useRef<SVGPathElement>(null);
  const rimRef = useRef<SVGPathElement>(null);
  const [portal, setPortal] = useState(arrive);
  const [sel, setSel] = useState(() => Math.max(0, ITEMS.findIndex((it) => it.id === start)));
  const [leaving, setLeaving] = useState<number | null>(null);
  const [nope, setNope] = useState(0);
  const item = ITEMS[sel];
  // 回来的那一刻：一开始是他"在过自己的日子"的样子，说完一句话（睡着的那档会醒过来）；你一动菜单，气泡就收起来
  const [greetGone, setGreetGone] = useState(false);
  const [onboard, setOnboard] = useState<"hello" | "ask" | "named" | null>(null);
  const [nameIn, setNameIn] = useState("");
  const me = useMe();
  const demoKs = /[?&](judge|demo)=/.test(location.search); // 演示看山不挂账号
  const [askLine, setAskLine] = useState<string | null>(null);
  // 开场自我介绍逐字出：MotionValue 只让台词那一行重画；说完才改一次状态
  const said = useMotionValue(0);
  const [saidAll, setSaidAll] = useState(false);
  const [woke, setWoke] = useState(false);
  const greetBase = !greetGone && !arrive && !quiet ? welcome : null;
  // 引导时气泡里的话会换：先自我介绍 → 问名字 → 记住了
  const greet = greetBase && askLine ? { ...greetBase, line: askLine } : greetBase;
  const chars = greet ? Array.from(greet.line).length : 0;
  useEffect(() => {
    if (welcome?.tier === "first" && !arrive) setOnboard("hello");
  }, [welcome?.tier]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!greet) return;
    said.set(0);
    setSaidAll(false);
    setWoke(false);
    let n = 0;
    const start = setTimeout(() => {
      play("tap", { rate: 1.2 });
      const t = setInterval(() => {
        n += 1;
        said.set(n);
        if (n >= chars) {
          setSaidAll(true);
          clearInterval(t);
          setTimeout(() => setWoke(true), 1400);
          // 引导：自我介绍说完，停一下，问你叫什么
          if (onboardRef.current === "hello") setTimeout(() => {
            setOnboard("ask");
            setAskLine("……叫你什么？");
          }, 1100);
        }
      }, 70);
      cleanup = () => clearInterval(t);
    }, 900);
    let cleanup = () => {};
    return () => {
      clearTimeout(start);
      cleanup();
    };
  }, [greet?.line]); // eslint-disable-line react-hooks/exhaustive-deps
  const onboardRef = useRef(onboard);
  onboardRef.current = onboard;
  const pose = greet && !woke ? greet.pose : item.pose;
  function submitName(e: React.FormEvent) {
    e.preventDefault();
    const v = nameIn.trim().slice(0, 12);
    if (!v) return;
    onName?.(v);
    play("chime");
    setOnboard("named");
    setAskLine(`${v}。……记住了。`);
  }

  // 鼠标位置（-1..1）给视差用；弹簧跟随
  const rawX = useMotionValue(0), rawY = useMotionValue(0);
  const mx = useSpring(rawX, { stiffness: 50, damping: 16 });
  const my = useSpring(rawY, { stiffness: 50, damping: 16 });
  useEffect(() => {
    const on = (e: PointerEvent) => {
      rawX.set((e.clientX / window.innerWidth) * 2 - 1);
      rawY.set((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", on, { passive: true });
    return () => window.removeEventListener("pointermove", on);
  }, [rawX, rawY]);

  // 白形变形：从"现在画着的形"变到这一项的形（中途换也接得上）
  const pathRef = useRef<SVGPathElement>(null);
  const ghostRef = useRef<SVGPathElement>(null);
  const ringNow = useRef<Pt[]>(SHAPE[start]);
  useEffect(() => {
    const f = interpolate(ringNow.current, SHAPE[item.id], { string: false, maxSegmentLength: 6 }) as unknown as (t: number) => Pt[];
    const c = animate(0, 1, {
      duration: 0.6,
      ease: ease.lerp,
      onUpdate: (t) => {
        const ring = f(t);
        ringNow.current = ring;
        const d = toPath(ring);
        pathRef.current?.setAttribute("d", d);
        ghostRef.current?.setAttribute("d", d);
      },
    });
    return () => c.stop();
  }, [item.id]);

  // ---------- 冰洞转场：白色几何形变成一扇"窗"，下一个画面从里面长出来 ----------
  // 主界面整层用 clip-path 挖一个洞（evenodd：整屏矩形 + 洞的形），洞从形的中心长到盖满屏幕；
  // 同时主界面往镜头前推（放大），洞边一圈白描边跟着长。两个画面一直同时在场，没有黑屏、没有淡入淡出。
  function geom() {
    const svg = shapeRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const s = (svg.clientWidth || r.width) / 320;
    const a = (POSE_AT[sel].shape * Math.PI) / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    const pts = ringNow.current.map(([x, y]) => {
      const dx = (x - 100) * s, dy = (y - 100) * s;
      return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos] as Pt;
    });
    const rIn = Math.max(8, Math.min(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy))));
    const W = window.innerWidth, H = window.innerHeight;
    const far = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
    return { cx, cy, pts, W, H, kEnd: (far / rIn) * 1.12 };
  }
  type G = NonNullable<ReturnType<typeof geom>>;
  function setHole(g: G, k: number) {
    const ring = "M" + g.pts.map(([x, y]) => `${(g.cx + (x - g.cx) * k).toFixed(1)},${(g.cy + (y - g.cy) * k).toFixed(1)}`).join("L") + "Z";
    holeRef.current?.setAttribute("d", `M0,0H${g.W}V${g.H}H0Z${ring}`);
    rimRef.current?.setAttribute("d", ring);
  }
  const PORTAL_EASE = [0.62, 0, 0.3, 1] as const;
  function portalOut(done: () => void) {
    const g = geom();
    if (!g) return done();
    setHole(g, 0);
    setPortal(true);
    if (innerRef.current) innerRef.current.style.transformOrigin = `${g.cx}px ${g.cy}px`;
    // 先轻轻吸一下（洞开个小口），再一口气张开
    animate(0, 1, {
      duration: 1.1,
      ease: PORTAL_EASE,
      onUpdate: (t) => setHole(g, t < 0.12 ? (t / 0.12) * 0.18 : 0.18 + ((t - 0.12) / 0.88) * (g.kEnd - 0.18)),
      onComplete: done,
    });
    if (innerRef.current) animate(innerRef.current, { scale: [1, 1.32] }, { duration: 1.1, ease: PORTAL_EASE });
  }
  useEffect(() => {
    if (!arrive) return;
    // 回来：洞从满屏缩回冰洞的中心合上，主界面从镜头前退回来
    let stop = () => {};
    const id = requestAnimationFrame(() => {
      const g = geom();
      if (!g) {
        setPortal(false);
        onSettled?.();
        return;
      }
      setHole(g, g.kEnd);
      if (innerRef.current) {
        innerRef.current.style.transformOrigin = `${g.cx}px ${g.cy}px`;
        animate(innerRef.current, { scale: [1.32, 1] }, { duration: 0.9, ease: PORTAL_EASE });
      }
      const c = animate(g.kEnd, 0, {
        duration: 0.9,
        ease: PORTAL_EASE,
        onUpdate: (k) => setHole(g, k),
        onComplete: () => {
          setPortal(false);
          onSettled?.();
        },
      });
      stop = () => c.stop();
    });
    return () => {
      cancelAnimationFrame(id);
      stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 远征进度：现在在第几章、这一章过了几关
  const chapter = xp?.chapters.find((c) => c.levels.some((l) => l.id === xp.current) || c.boss.id === xp.current);
  const done = chapter ? chapter.levels.filter((l) => l.status === "cleared").length : 0;
  const badge: Partial<Record<Mode, string>> = {
    home: unread ? `${unread} 封新信` : undefined,
    expedition: chapter ? `${chapter.title} ${done}/${chapter.levels.length}` : undefined,
    rogue: fading ? `${fading} 课快忘了` : undefined,
  };

  function choose(i: number) {
    if (leaving !== null) return;
    if (i !== sel) {
      setSel(i);
      if (onboard !== "ask") setGreetGone(true);
      play("select", { rate: 1 + i * 0.06 });
    }
  }
  function enter(i: number) {
    if (leaving !== null) return;
    const it = ITEMS[i];
    setSel(i);
    if (it.soon) {
      // 还没做好：不假装能进，晃一下告诉你
      setNope((n) => n + 1);
      play("wrong");
      return;
    }
    if (it.id === "settings") {
      play("open");
      onEnter(it.id, null, it.pose);
      return;
    }
    // 冰洞张开：下一个画面先在底下摆好，从洞里长出来；菜单往右退；看山飞过去
    setLeaving(i);
    play("open");
    const r = ksRef.current?.getBoundingClientRect() ?? null;
    onEnter(it.id, r, it.pose);
    portalOut(() => onGone?.());
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 在气泡里打名字的时候，键盘是打字用的
      if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;
      if (e.key === "ArrowDown" || e.key === "s") choose((sel + 1) % ITEMS.length);
      else if (e.key === "ArrowUp" || e.key === "w") choose((sel + ITEMS.length - 1) % ITEMS.length);
      else if (e.key === "Enter" || e.key === " ") enter(sel);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // 每次渲染都拿最新的 sel

  const out = leaving !== null;
  const at = POSE_AT[sel];

  return (
    <>
      <Guide id="menu" when={!quiet && (!greet || woke) && onboard !== "hello" && onboard !== "ask"} delay={1400} />
    <motion.div
      className={`mm${portal ? " portal" : ""}`}
      style={{ clipPath: portal ? "url(#mm-portal)" : undefined }}
      // 第一次打开：淡进来；从板块回来：靠冰洞合上，不淡
      initial={{ opacity: arrive ? 1 : 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0 } }}
      transition={{ duration: 0.3 }}
    >
      {/* 冰洞的裁切形（只定义，不显示） */}
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
        <clipPath id="mm-portal" clipPathUnits="userSpaceOnUse">
          <path ref={holeRef} clipRule="evenodd" d="M0,0H9999V9999H0Z" />
        </clipPath>
      </svg>
      {/* 冰洞的边：一圈白描边 + 错开的青色，跟着洞长 */}
      <svg className="mm-rim" aria-hidden style={{ display: portal ? "block" : "none" }}>
        <path ref={rimRef} />
      </svg>

      <div className="mm-inner" ref={innerRef}>

      {/* 冰层下的水：背景图慢慢漂，跟鼠标反着走一点 */}
      <Parallax mx={mx} my={my} z={-14} className="mm-sea">
        <i />
      </Parallax>
      {/* 代码画的海：光斑、斜光一直在动；鼠标划过去像在水面滑步，一步一圈涟漪，点一下溅一大圈 */}
      <SeaShader onSplash={() => play("drop", { rate: 1.1 + Math.random() * 0.3 })} />
      {/* 往上冒的泡泡（平面的圈） */}
      <span className="mm-bubbles" aria-hidden>
        {Array.from({ length: 14 }, (_, k) => (
          <b key={k} style={{ left: `${(k * 37 + 11) % 100}%`, animationDelay: `${-(k * 1.7) % 11}s`, animationDuration: `${9 + (k % 5) * 1.6}s`, width: 6 + (k % 4) * 5, height: 6 + (k % 4) * 5 }} />
        ))}
      </span>

      {/* 左边竖着的超大英文词：跟着选项换 */}
      <div className="mm-giant" aria-hidden>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.b
            key={item.zh}
            initial={{ y: "40%", opacity: 0 }}
            animate={out ? { y: "-60%", opacity: 0 } : { y: 0, opacity: 1 }}
            exit={{ y: "-40%", opacity: 0, transition: { duration: 0.22, ease: ease.in } }}
            transition={{ ...spring.swing, delay: 0.05 }}
          >
            {item.zh}
          </motion.b>
        </AnimatePresence>
      </div>

      {/* 白色几何形 + 看山：一起随选项挪位置 */}
      <Parallax mx={mx} my={my} z={10} className="mm-stage-wrap">
        <motion.div className="mm-stage" animate={{ x: at.x, y: at.y }} transition={{ type: "spring", stiffness: 110, damping: 15 }}>
          <motion.svg
            ref={shapeRef}
            className="mm-shape"
            viewBox="-60 -60 320 320"
            initial={{ scale: 0, rotate: -80 }}
            animate={{ scale: 1, rotate: at.shape }}
            transition={{ ...spring.swing, delay: 0.08 }}
            aria-hidden
          >
            <g className="mm-orbit">
              <circle cx="100" cy="100" r="140" fill="none" stroke="#b8f3ff" strokeWidth="3" strokeDasharray="1 14" strokeLinecap="round" />
              <circle cx="100" cy="100" r="124" fill="none" stroke="rgba(184,243,255,.5)" strokeWidth="1.5" />
              <circle cx="100" cy="-24" r="7" fill="#fff" />
              <rect x="218" y="94" width="12" height="12" fill="#3fd8ff" transform="rotate(45 224 100)" />
            </g>
            {/* 冰洞是暗的：深海色填充 + 白描边，后面错开一层青色——白色的看山站在前面才跳得出来 */}
            <path ref={ghostRef} d={toPath(SHAPE[start])} fill="#3fd8ff" transform="translate(-14 10)" />
            <path ref={pathRef} d={toPath(SHAPE[start])} fill="#0b1254" stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
          </motion.svg>

          <motion.div
            ref={ksRef}
            className={`mm-ks${out ? " gone" : ""}`}
            initial={{ y: 80, opacity: 0, rotate: -20 }}
            animate={{ y: 0, opacity: 1, rotate: at.r }}
            transition={{ ...spring.swing, delay: 0.16 }}
            aria-hidden
          >
            <div className="mm-ks-bob">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.img
                  key={pose}
                  src={`/kanshan/tone/${pose}.webp`}
                  alt=""
                  initial={{ x: 70, opacity: 0, rotate: 10, scale: 0.92 }}
                  animate={{ x: 0, opacity: 1, rotate: 0, scale: 1 }}
                  exit={{ x: -70, opacity: 0, rotate: -10, transition: { duration: 0.18, ease: ease.in } }}
                  transition={spring.swing}
                  draggable={false}
                />
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      </Parallax>

      {/* 回来的那一刻：一片冰晶形的气泡，字一个个打出来 */}
      <AnimatePresence>
        {greet && !out && (
          <motion.div
            key="greet"
            className={`mm-greet${onboard === "ask" ? " asking" : ""}`}
            initial={{ scale: 0, rotate: -12, opacity: 0 }}
            animate={{ scale: 1, rotate: -3, opacity: 1 }}
            exit={{ scale: 0.6, rotate: 6, opacity: 0, transition: { duration: 0.2, ease: ease.in } }}
            transition={{ ...spring.pop, delay: 0.75 }}
            aria-live="polite"
          >
            <TypeLine text={greet.line} revealed={said} />
            <AnimatePresence>
              {onboard === "ask" && saidAll && (
                <motion.form
                  key="ask"
                  className="mm-name"
                  onSubmit={submitName}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={spring.soft}
                >
                  <input
                    autoFocus
                    value={nameIn}
                    maxLength={12}
                    onChange={(e) => setNameIn(e.target.value)}
                    placeholder="你的名字"
                    aria-label="告诉看山你叫什么"
                  />
                  <button type="submit" disabled={!nameIn.trim()} aria-label="告诉他">
                    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                      <path d="M4 1.5 8.5 6 4 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </motion.form>
              )}
              {onboard === "ask" && saidAll && me?.login_ready && !me.account && !demoKs && (
                <motion.button
                  key="zh"
                  type="button"
                  className="mm-name-zh"
                  onClick={login}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ ...spring.soft, delay: 0.25 }}
                >
                  <ZhiMark />
                  用知乎账号告诉他
                </motion.button>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 左上：看山多高（P3R 左上那个小信息框的位置） */}
      <motion.div className="mm-plate" initial={{ x: -60, opacity: 0 }} animate={out ? { x: -80, opacity: 0 } : { x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.3 }}>
        <b>
          {state?.height_cm ?? "--"}
          <small>cm</small>
        </b>
        <span>{state ? `看山 · ${state.life_stage_name}` : "看山"}</span>
      </motion.div>

      {/* 右上：你是谁。没登录 = 一块知乎蓝的登录牌；登录了 = 头像 + 名字，点了进设置 */}
      {me && !demoKs && (me.account || me.login_ready) && (
        <motion.button
          type="button"
          className={`mm-id${me.account ? " in" : ""}`}
          initial={{ x: 60, opacity: 0, rotate: 6 }}
          animate={out ? { x: 80, opacity: 0 } : { x: 0, opacity: 1, rotate: 3 }}
          transition={{ ...spring.swing, delay: 0.38 }}
          whileHover={{ rotate: 0, y: -2 }}
          whileTap={{ scale: 0.95 }}
          onClick={() => (me.account ? enter(ITEMS.findIndex((it) => it.id === "settings")) : login())}
          aria-label={me.account ? `${me.account.name}，知乎账号` : "用知乎登录"}
        >
          {me.account ? (
            <>
              <span className="mm-id-face">
                {me.account.avatar ? <img src={me.account.avatar} alt="" referrerPolicy="no-referrer" draggable={false} /> : <b>{Array.from(me.account.name)[0]}</b>}
              </span>
              <span className="mm-id-txt">
                <b>{me.account.name}</b>
                <small>
                  <ZhiMark /> ZHIHU
                </small>
              </span>
            </>
          ) : (
            <>
              <ZhiMark big />
              <span className="mm-id-txt">
                <b>知乎登录</b>
                <small>LOG IN</small>
              </span>
            </>
          )}
        </motion.button>
      )}

      {/* 菜单：一摞斜着的大字 */}
      <nav className="mm-list" aria-label="主界面">
        {ITEMS.map((it, i) => {
          const on = i === sel;
          const gone = out && leaving !== i;
          const fly = leaving === i;
          return (
            <motion.button
              key={it.id}
              type="button"
              className={`mm-item${on ? " on" : ""}${it.soon ? " soon" : ""}`}
              style={{ ["--size" as string]: SIZE[i], ["--step" as string]: i }}
              initial={{ x: 200, opacity: 0, skewX: -28 }}
              animate={
                fly
                  ? { x: -80, scale: 1.5, opacity: 0, skewX: 0, transition: { duration: 0.42, ease: ease.in } }
                  : gone
                    ? { x: 300, opacity: 0, transition: { duration: 0.26, ease: ease.in, delay: i * 0.03 } }
                    : { x: on ? -18 : 0, opacity: 1, skewX: 0, scale: on ? 1.08 : 1 }
              }
              transition={{ ...spring.swing, delay: leaving === null ? 0.22 + i * 0.07 : 0 }}
              onPointerEnter={() => choose(i)}
              onFocus={() => choose(i)}
              onClick={() => enter(i)}
              aria-current={on}
            >
              {on && <motion.span layoutId="mm-hl" className="mm-hl" transition={spring.morph} />}
              <motion.span
                className="mm-word"
                key={on && it.soon ? `n${nope}` : "w"}
                animate={on && it.soon && nope ? { x: [0, -8, 8, -5, 5, 0] } : undefined}
                transition={{ duration: 0.4 }}
              >
                <b>{it.zh}</b>
                <i>{it.en}</i>
              </motion.span>
              {onboard === "named" && it.id === "home" && saidAll ? (
                <motion.span
                  className="mm-badge guide"
                  initial={{ scale: 0, rotate: -20 }}
                  animate={{ scale: [1, 1.12, 1], rotate: 8 }}
                  transition={{ scale: { repeat: Infinity, duration: 1.4 }, rotate: spring.pop }}
                >
                  先回家看看
                </motion.span>
              ) : (
                badge[it.id] && <span className={`mm-badge${it.soon ? " soon" : ""}`}>{badge[it.id]}</span>
              )}
            </motion.button>
          );
        })}
      </nav>

      {/* 右下：选中项的说明（P3R 右下"Command"那一行） */}
      <div className="mm-sub" aria-live="polite">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={`${sel}-${nope}`}
            initial={{ x: 40, opacity: 0 }}
            animate={out ? { x: 80, opacity: 0 } : { x: 0, opacity: 1 }}
            exit={{ x: -24, opacity: 0, transition: { duration: 0.14 } }}
            transition={spring.swing}
          >
            <p>{item.soon && nope ? "冰窟还在挖，快好了。" : (item.subKid && /^(toddler|kid)$/.test(document.documentElement.dataset.mode ?? "") ? item.subKid : item.sub)}</p>
            <small>{item.subEn}</small>
          </motion.div>
        </AnimatePresence>
      </div>

      <p className="mm-keys" aria-hidden>
        <kbd>↑</kbd>
        <kbd>↓</kbd> 选择 <kbd>Enter</kbd> 进入
      </p>
      </div>
    </motion.div>
    </>
  );
}

/** 知乎的"知"：一枚斜放的方印（自己画的，不用官方 logo 图） */
function ZhiMark({ big = false }: { big?: boolean }) {
  return (
    <svg className={`zhi-mark${big ? " big" : ""}`} viewBox="-12 -12 24 24" aria-hidden>
      <rect x="-9" y="-9" width="18" height="18" rx="2.5" transform="rotate(-8)" fill="#1772f6" />
      <text y="4.6" textAnchor="middle" fontSize="12.5" fontWeight="900" fill="#fff" transform="rotate(-8)">
        知
      </text>
    </svg>
  );
}
