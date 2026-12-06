import {
  animate,
  AnimatePresence,
  motion,
  useAnimate,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react";
import { ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Act, Phase } from "./Kanshan";
import { ease, spring } from "./motion";
import { ARCTIC, type Weather } from "./weather";
import { preloadLater, preloadNow } from "./preload";

/**
 * 冰屋墙面：AI 生成的软 3D 黏土图，窗洞抠成透明（server/tools/cut_window.py）。
 * 天空画在整面墙后面，从窗洞里透出来——窗框和墙是同一张图，所以不会有"P 上去"的感觉。
 * hole：窗洞在原图里的像素位置；floor：墙和地面交界线在原图高度里的比例。
 */
type Art = { src: string; w: number; h: number; hole: { cx: number; cy: number; r: number } | null; floor: number };
/**
 * 每个地方一套（宽屏 / 竖屏）。冰屋有窗洞（天空在墙后面）；户外的关卡场景是一整张图，没有窗洞。
 * floor：看山脚下那条线（冰屋是墙根，户外是岸边）在原图高度里的比例。
 */
export type Place = "igloo" | "lake" | "snowfield" | "coast" | "iceberg" | "aurora" | "undersea" | "tundra";
const PLACES: Record<Place, { wide: Art; tall: Art }> = {
  igloo: {
    wide: { src: "/scene/igloo-wide.webp", w: 1449, h: 1085, hole: { cx: 1157, cy: 286, r: 128.8 }, floor: 0.65 },
    tall: { src: "/scene/igloo-tall.webp", w: 1024, h: 1536, hole: { cx: 710, cy: 375, r: 156.2 }, floor: 0.66 },
  },
  lake: {
    wide: { src: "/expedition/lake_wide.webp", w: 1449, h: 1086, hole: null, floor: 0.66 },
    tall: { src: "/expedition/lake_tall.webp", w: 1024, h: 1536, hole: null, floor: 0.56 },
  },
  coast: {
    wide: { src: "/expedition/coast_wide.webp", w: 1536, h: 1024, hole: null, floor: 0.74 },
    tall: { src: "/expedition/coast_tall.webp", w: 1024, h: 1536, hole: null, floor: 0.64 },
  },
  snowfield: {
    wide: { src: "/expedition/snowfield_wide.webp", w: 1449, h: 1086, hole: null, floor: 0.66 },
    tall: { src: "/expedition/snowfield_tall.webp", w: 1024, h: 1536, hole: null, floor: 0.58 },
  },
  iceberg: {
    wide: { src: "/expedition/iceberg_wide.webp", w: 1536, h: 1024, hole: null, floor: 0.74 },
    tall: { src: "/expedition/iceberg_tall.webp", w: 1024, h: 1536, hole: null, floor: 0.62 },
  },
  aurora: {
    wide: { src: "/expedition/aurora_wide.webp", w: 1536, h: 1024, hole: null, floor: 0.75 },
    tall: { src: "/expedition/aurora_tall.webp", w: 1024, h: 1536, hole: null, floor: 0.66 },
  },
  undersea: {
    wide: { src: "/expedition/undersea_wide.webp", w: 1536, h: 1024, hole: null, floor: 0.72 },
    tall: { src: "/expedition/undersea_tall.webp", w: 1024, h: 1536, hole: null, floor: 0.64 },
  },
  tundra: {
    wide: { src: "/expedition/tundra_wide.webp", w: 1536, h: 1024, hole: null, floor: 0.72 },
    tall: { src: "/expedition/tundra_tall.webp", w: 1024, h: 1536, hole: null, floor: 0.64 },
  },
};
// 冰屋马上要用；关卡场景等空闲时再拉（手机首屏别抢带宽）
preloadNow([PLACES.igloo.wide.src, PLACES.igloo.tall.src]);
preloadLater(Object.values(PLACES).flatMap((p) => [p.wide.src, p.tall.src]), 4000);

const BLEED = 0.03; // 墙面比画面四周各大 3%，留给视差

/** cx / cy / r：圆窗（窗洞）在画面里的位置，户外场景 r = 0 */
export type Geo = { ksBase: number; stageBottom: number; w: number; h: number; cx: number; cy: number; r: number };

/** 窗外的太阳 / 月亮转盘角度：0° 正午太阳在头顶，±180° 午夜月亮在头顶。和你的本地时间同步。 */
function clockAngle(): number {
  const d = new Date();
  return ((d.getHours() + d.getMinutes() / 60 - 12) / 24) * 360;
}

const clamp = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));

/**
 * 镜头跟着动作走（"动作带动镜头"）：
 * 他跳起来，镜头跟着往上抬，所以整个世界往下沉一点；他拽你袖子，镜头推近。
 */
const CAMERA: Record<string, { kf: Record<string, (number | null)[]>; duration: number }> = {
  jump: { kf: { y: [null, -3, 12, -2, 0] }, duration: 1.0 },
  tug: { kf: { scale: [null, 1.05, 1.05, 1], y: [null, -6, -6, 0] }, duration: 1.5 },
  point: { kf: { x: [null, -10, -10, 0] }, duration: 1.4 },
  turn_away: { kf: { x: [null, 12, 12, 0], rotate: [null, 0.6, 0.6, 0] }, duration: 1.6 },
  sit_window: { kf: { x: [null, -18, -18, 0], scale: [null, 1.04, 1.04, 1] }, duration: 1.7 },
  ears_down: { kf: { scale: [null, 1.025, 1.025, 1] }, duration: 1.5 },
  shake: { kf: { x: [null, -2, 2, -1, 0] }, duration: 0.95 },
};

type Props = {
  /** 每次 +1 播一次时间加速（长大时） */
  timelapse: number;
  /** 危机流程：看山放下角色，舞台灯暗下来 */
  dim: boolean;
  phase: Phase;
  act: Act;
  /** 开场：冰屋的门从看山站的地方圆形打开 */
  opened: boolean;
  fastOpen: boolean;
  /** 从主界面的冰洞进来：冰屋本来就开着，不放圆形打开 */
  openInstant?: boolean;
  onOpened: () => void;
  /** 底部对话区的高度：看山要站在它上面 */
  bottomInset: number;
  /** 镜头推进到某个点（打开信箱这类"放大局部进入新场景"），屏幕坐标 */
  focus: { x: number; y: number } | null;
  /** 主界面停着的时候把冰屋透明地画一遍：GPU 第一次画这些效果要现编着色器（实测 1 秒卡顿），先编好 */
  warm?: boolean;
  /** 在哪：冰屋，或者远征路上某一章的场景 */
  place?: Place;
  /** 冰屋里的道具（信箱……），和看山在同一个世界、同一个镜头里 */
  props?: (g: Geo) => ReactNode;
  /** 窗外的天（weather.ts）：默认北极小雪；设置里可以换成你那里的天 */
  weather?: Weather;
  /** 点窗户：看山说说外面的天 */
  onWindow?: (r: DOMRect) => void;
  children: (g: Geo) => ReactNode;
};

export default function Scene({
  timelapse,
  dim,
  phase,
  act,
  opened,
  fastOpen,
  openInstant,
  onOpened,
  bottomInset,
  focus,
  warm,
  place = "igloo",
  props,
  weather = ARCTIC,
  onWindow,
  children,
}: Props) {
  // 推进的中心记住最后一次的位置：镜头退回 1 倍的过程中中心不能跳
  const [origin, setOrigin] = useState("50% 70%");
  // 性能（11-27，手机 / 平板卡）：整屏的 filter / clip-path 哪怕是"无效果"的值，浏览器也会每帧把整个场景走一遍。
  // 开场圆形转场走完就摘掉 clip-path；镜头不变暗不虚化时，过渡结束后摘掉 filter。
  const [irisDone, setIrisDone] = useState(false);
  const plainNow = !dim && !focus;
  const [plain, setPlain] = useState(plainNow);
  useEffect(() => {
    if (!plainNow) {
      setPlain(false);
      return;
    }
    const t = setTimeout(() => setPlain(true), 700);
    return () => clearTimeout(t);
  }, [plainNow]);
  useEffect(() => {
    if (focus) setOrigin(`${focus.x}px ${focus.y}px`);
  }, [focus]);
  // ---------- 画面尺寸 → 取景 ----------
  const ref = useRef<HTMLElement>(null);
  const [box, setBox] = useState({ w: window.innerWidth, h: window.innerHeight });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);

  const arts = PLACES[place];
  const art = box.w / Math.max(1, box.h) < 0.9 ? arts.tall : arts.wide;
  const hole = art.hole ?? { cx: art.w / 2, cy: art.h * 0.2, r: 0 };
  const geo = useMemo(() => {
    const { w, h } = box;
    const lw = w * (1 + 2 * BLEED);
    const lh = h * (1 + 2 * BLEED);
    const s = Math.max(lw / art.w, lh / art.h);
    const iw = art.w * s;
    const ih = art.h * s;
    const ox = -w * BLEED + (lw - iw) / 2;
    // 取景：让墙和地面的交界线落在对话区上方，看山正好站在地面上
    const want = h - bottomInset - Math.max(46, h * 0.07) - art.floor * ih;
    const oy = clamp(want, -h * BLEED + (lh - ih), -h * BLEED);
    // 竖着的平板：看山别超过屏宽的 6 成，不然两边地上放不下信箱和冰钓桶（手机照旧）
    const tallTablet = w >= 700 && h > w * 1.15;
    const ksBase = Math.round(Math.max(200, Math.min(h * 0.5, w * (tallTablet ? 0.6 : 0.86), 560)));
    return {
      s,
      iw,
      ih,
      bx: ox + w * BLEED, // 在墙面图层里的背景偏移
      by: oy + h * BLEED,
      cx: ox + hole.cx * s,
      cy: oy + hole.cy * s,
      r: hole.r * s,
      ksBase,
      stageBottom: Math.round(bottomInset - ksBase * 0.06),
      w,
      h,
    };
  }, [box, art, hole, bottomInset]);

  // ---------- 视差：鼠标 / 手机倾斜。天空在墙后面，挪得比墙多一点，看起来更远 ----------
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 50, damping: 16 });
  const sy = useSpring(py, { stiffness: 50, damping: 16 });
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      px.set((e.clientX / window.innerWidth) * 2 - 1);
      py.set((e.clientY / window.innerHeight) * 2 - 1);
    };
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      px.set(clamp(e.gamma / 25));
      py.set(clamp((e.beta - 45) / 25));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("deviceorientation", onTilt);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("deviceorientation", onTilt);
    };
  }, [px, py]);
  const wallX = useTransform(sx, (v) => v * -8);
  const wallY = useTransform(sy, (v) => v * -5);
  const skyX = useTransform(sx, (v) => v * -14);
  const skyY = useTransform(sy, (v) => v * -9);
  const stageX = useTransform(sx, (v) => v * 6);
  const stageY = useTransform(sy, (v) => v * 3);

  // ---------- 镜头 ----------
  const [cam, animateCam] = useAnimate<HTMLDivElement>();
  useEffect(() => {
    const c = act ? CAMERA[act.name] : undefined;
    if (!c || !cam.current) return;
    animateCam(cam.current, c.kf, { duration: c.duration, ease: "easeInOut" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act?.n]);

  // ---------- 一天的光：太阳月亮转盘决定天色、星星、极光，和从窗口漏进屋里的光 ----------
  const rot = useMotionValue(clockAngle());
  useEffect(() => {
    if (!timelapse) return;
    // 时间加速：转两整圈，窗外过两天两夜，屋里的光跟着明暗两次
    const c = animate(rot, rot.get() + 720, { duration: 3.2, ease: ease.inOut });
    return () => c.stop();
  }, [timelapse, rot]);
  useEffect(() => {
    const iv = setInterval(() => {
      if (rot.isAnimating()) return;
      const now = clockAngle();
      const target = now + 360 * Math.round((rot.get() - now) / 360);
      animate(rot, target, { duration: 4, ease: ease.inOut });
    }, 60_000);
    return () => clearInterval(iv);
  }, [rot]);
  const day = useTransform(rot, (r) => (1 + Math.cos((r * Math.PI) / 180)) / 2);
  const night = useTransform(day, (d) => 1 - d);
  const auroraOpacity = useTransform(day, (d) => 0.15 + 0.85 * (1 - d));
  const spillDay = useTransform(day, (d) => d * 0.75);
  const spillNight = useTransform(day, (d) => (1 - d) * 0.55);
  const roomWarm = useTransform(day, (d) => d * 0.35);
  const roomCool = useTransform(day, (d) => (1 - d) * 0.28);

  // 雨：细斜线，一共 40 根，位置 / 速度错开（雷雨更密更快）
  const drops = useMemo(
    () =>
      Array.from({ length: 40 }, (_, i) => ({
        x: `${(i * 41 + 7) % 104 - 2}%`,
        d: `${0.55 + ((i * 7) % 5) * 0.09}s`,
        delay: `${-((i * 0.37) % 1.2)}s`,
        h: `${14 + ((i * 5) % 4) * 4}px`,
      })),
    [],
  );
  const wx = weather.sky;
  // 雪停的时候先淡出，淡完整层 display:none（不然看不见的雪还在一直跑）
  const [snowFading, setSnowFading] = useState(false);
  const prevWx = useRef(wx);
  useEffect(() => {
    if (prevWx.current === "snow" && wx !== "snow") setSnowFading(true);
    prevWx.current = wx;
  }, [wx]);
  const wet = wx === "rain" || wx === "storm" || wx === "drizzle";
  const overcast = wx === "clear" ? 0 : wx === "fog" ? 0.55 : wx === "storm" ? 0.7 : wx === "rain" ? 0.5 : wx === "drizzle" ? 0.38 : wx === "cloudy" ? 0.12 + 0.3 * Math.min(1, weather.cloud / 100) : 0.15;
  const cloudy = wx !== "clear" && !weather.arctic;
  const flakes = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        x: `${(i * 37 + 11) % 100}%`,
        s: `${1.5 + ((i * 7) % 5) * 0.5}px`,
        d: `${6 + ((i * 13) % 7)}s`,
        delay: `${-((i * 1.7) % 9)}s`,
        drift: `${((i * 5) % 11) - 5}px`,
      })),
    [],
  );

  const skyR = geo.r * 1.45;
  const iris = "circle(0% at 50% 62%)";
  return (
    <motion.main
      ref={ref}
      className={`scene${dim ? " dim" : ""}${irisDone && opened ? " iris-done" : ""}${warm && !opened ? " warming" : ""}`}
      initial={{ clipPath: iris }}
      animate={{ clipPath: opened ? "circle(150% at 50% 62%)" : iris }}
      transition={{ duration: openInstant ? 0 : fastOpen ? 0.9 : 1.4, ease: ease.inOut }}
      onAnimationComplete={() => {
        if (!opened) return;
        setIrisDone(true);
        onOpened();
      }}
    >
      <motion.div
        className={`cam${plain ? " plain" : ""}`}
        style={{ transformOrigin: origin }}
        animate={{
          scale: focus ? 2.4 : phase === "thinking" ? 1.03 : 1,
          y: focus ? 0 : phase === "thinking" ? -6 : 0,
        }}
        // 性能（12-06 实测）：以前这里对整屏场景做 saturate / brightness / blur(3px)，开本子、信箱时 GPU 一帧要 60ms+。
        // 变暗交给上面那层 .dimmer（只动 opacity，最便宜），镜头只做位移和缩放。
        transition={focus ? { type: "spring", stiffness: 90, damping: 20 } : spring.camera}
      >
        <div ref={cam} className="cam-cue">
          {/* 天空：在墙后面，只从窗洞里看得到（户外场景是整张图，没有这一层） */}
          {art.hole && (
          <motion.div
            className="sky"
            style={{ left: geo.cx - skyR, top: geo.cy - skyR, width: skyR * 2, height: skyR * 2, x: skyX, y: skyY }}
            aria-hidden
          >
            <motion.div className="day-sky" style={{ opacity: day }} />
            <motion.div className="night-sky" style={{ opacity: night }}>
              <div className="stars s1" />
              <div className="stars s2" />
            </motion.div>
            <motion.div className="aurora-layer" style={{ opacity: auroraOpacity }}>
              <div className="aurora a1" />
              <div className="aurora a2" />
              <div className="aurora a3" />
            </motion.div>
            <motion.div className="wheel" style={{ rotate: rot }} animate={{ opacity: 1 - Math.min(0.92, overcast * 1.5) }} transition={{ duration: 2.4 }}>
              <span className="sun" />
              <span className="moon" />
            </motion.div>
            {/* 你那里的天（weather.ts）：先盖一层阴天的灰，再是云、雾、雨；雷雨多一道闪 */}
            <motion.div className="wx-overcast" animate={{ opacity: overcast }} transition={{ duration: 2.4 }} />
            <AnimatePresence>
              {cloudy && (
                <motion.div key="clouds" className={`wx-clouds${wx === "storm" ? " dark" : ""}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 2 }}>
                  <i className="c1" />
                  <i className="c2" />
                  <i className="c3" />
                </motion.div>
              )}
              {wx === "fog" && (
                <motion.div key="fog" className="wx-fog" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 2.4 }}>
                  <i />
                  <i />
                </motion.div>
              )}
              {wet && (
                <motion.div
                  key="rain"
                  className={`wx-rain${wx === "drizzle" ? " fine" : ""}${wx === "storm" ? " hard" : ""}`}
                  style={{ ["--fall" as string]: `${skyR * 2.3}px` }}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1.6 }}
                >
                  {drops.map((f, i) => (
                    <i key={i} style={{ "--x": f.x, "--d": f.d, "--delay": f.delay, "--h": f.h } as React.CSSProperties} />
                  ))}
                </motion.div>
              )}
              {wx === "storm" && <motion.div key="flash" className="wx-flash" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}
            </AnimatePresence>
            <motion.div
              className={`snow${wx === "snow" || snowFading ? "" : " off"}`}
              style={{ ["--fall" as string]: `${skyR * 2.2}px` }}
              animate={{ opacity: wx === "snow" ? 1 : 0 }}
              transition={{ duration: 1.8 }}
              onAnimationComplete={() => setSnowFading(false)}
            >
              {flakes.map((f, i) => (
                <i
                  key={i}
                  style={
                    { "--x": f.x, "--s": f.s, "--d": f.d, "--delay": f.delay, "--drift": f.drift } as React.CSSProperties
                  }
                />
              ))}
            </motion.div>
          </motion.div>
          )}

          {/* 墙：带窗框、窗洞透明 */}
          <motion.div
            className="wall"
            style={{
              backgroundImage: `url(${art.src})`,
              backgroundSize: `${geo.iw}px ${geo.ih}px`,
              backgroundPosition: `${geo.bx}px ${geo.by}px`,
              x: wallX,
              y: wallY,
            }}
            aria-hidden
          />

          {/* 窗口漏进来的光：白天暖、夜里是极光的青色；整间屋子也跟着有一点色温 */}
          {art.hole && (
            <div className="spill" style={{ left: geo.cx, top: geo.cy, width: geo.r * 8, height: geo.r * 8 }} aria-hidden>
              <motion.i className="spill-day" style={{ opacity: spillDay }} />
              <motion.i className="spill-night" style={{ opacity: spillNight }} />
            </div>
          )}
          <motion.div className="room-warm" style={{ opacity: roomWarm }} aria-hidden />
          <motion.div className="room-cool" style={{ opacity: roomCool }} aria-hidden />

          {/* 屋里的东西（信箱、冰钓桶、身高雪柱）是墙的一部分：跟墙一起动，不跟看山一起晃 */}
          <motion.div className="props" style={{ x: wallX, y: wallY }}>
            {/* 窗户本身也能点：看山说说外面的天（只在有窗洞的冰屋里） */}
            {art.hole && onWindow && (
              <button
                type="button"
                className="window-hit"
                style={{ left: geo.cx - geo.r, top: geo.cy - geo.r, width: geo.r * 2, height: geo.r * 2 }}
                onClick={(e) => onWindow(e.currentTarget.getBoundingClientRect())}
                aria-label={weather.arctic ? "窗外：北极在下雪" : `窗外：你那里 ${weather.temp} 度`}
              >
                <span className="bk-tag slant">{weather.arctic ? "窗外 · 北极" : `窗外 · ${weather.temp}°`}</span>
              </button>
            )}
            {props?.(geo)}
          </motion.div>
          <motion.div className="stage" style={{ bottom: geo.stageBottom, x: stageX, y: stageY }}>
            {children(geo)}
          </motion.div>
        </div>
      </motion.div>
      <motion.div
        className="dimmer"
        initial={false}
        animate={{ opacity: dim ? 1 : focus ? 0.55 : 0 }}
        transition={{ duration: focus && !dim ? 0.6 : 0.9, ease: ease.inOut }}
        aria-hidden
      />
    </motion.main>
  );
}

/**
 * 身高刻度：刻在看山身边的一根雪柱上，刻度和他真实画出来的身高对得上。
 * 长高时，刻痕往上爬，旧位置留一道慢慢淡掉的印子。
 */
export function GrowthRuler({
  heightCm,
  ksBase,
  left,
  floor,
  onlyOnGrow = false,
}: {
  heightCm: number;
  ksBase: number;
  /** 雪柱贴在屏幕左边，钉在墙上不动 */
  left: number;
  /** 看山站的地面（= stageBottom） */
  floor: number;
  /** 冰屋里平时不摆（名牌上已经有身高）；只在长高的那一刻立出来，刻痕爬上去，过几秒再收回（用户："场景太乱了"） */
  onlyOnGrow?: boolean;
}) {
  const perCm = (ksBase * 0.7) / 75; // 官方 GIF 里看山的身体大约占画面高度的 70%
  const marks = [30, 40, 52, 63, 72];
  const [ghost, setGhost] = useState<{ h: number; k: number } | null>(null);
  const prevH = useRef(heightCm);
  // 刚进来那一下是"读到了存档里的身高"，不是长高：不留印子、不立雪柱
  const born = useRef(Date.now());
  useEffect(() => {
    if (prevH.current === heightCm) return;
    const real = Date.now() - born.current > 2500;
    if (real) setGhost({ h: prevH.current, k: Date.now() });
    prevH.current = heightCm;
  }, [heightCm]);
  const [shown, setShown] = useState(!onlyOnGrow);
  useEffect(() => {
    if (!onlyOnGrow || !ghost) return;
    setShown(true);
    const t = setTimeout(() => setShown(false), 6500);
    return () => clearTimeout(t);
  }, [onlyOnGrow, ghost]);
  const feet = ksBase * Math.max(0.4, heightCm / 75) * 0.08;
  return (
    <motion.div
      className="ruler"
      style={{ height: 80 * perCm, bottom: floor + feet, left }}
      aria-label={`身高 ${heightCm} 厘米`}
      initial={false}
      animate={shown || !onlyOnGrow ? { opacity: 1, x: 0 } : { opacity: 0, x: -56 }}
      transition={spring.swing}
      aria-hidden={!shown && onlyOnGrow}
    >
      {marks.map((m) => (
        <i key={m} className="tick" style={{ bottom: m * perCm }}>
          <span>{m}</span>
        </i>
      ))}
      <AnimatePresence>
        {ghost && (
          <motion.b
            key={ghost.k}
            className="now ghost"
            style={{ bottom: ghost.h * perCm }}
            initial={{ opacity: 0.9 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 2.8, ease: "easeOut" }}
            onAnimationComplete={() => setGhost(null)}
          />
        )}
      </AnimatePresence>
      <motion.b
        className="now"
        initial={false}
        animate={{ bottom: heightCm * perCm }}
        transition={{ ...spring.grow, delay: 0.35 }}
      />
    </motion.div>
  );
}


/** 冰墙上的身高刻痕：他每长大一格，墙上就多一道（阶段名 + 那天的日子）。只刻真走到的阶段；刚来那一格是起点，不刻。
 *  刻在身高尺立起来的地方右边一点，平时就在（很淡，像用爪子划的），长高那一下身高尺立起来、和它对齐。 */
const STAGE_CM: Record<string, number> = { egg: 30, infant: 40, child: 52, teen: 63, youth: 72, adult: 75 };
export function GrowthNotches({
  stages,
  current,
  history,
  ksBase,
  left,
  floor,
  heightCm,
}: {
  stages: { key: string; name: string }[];
  current: string;
  history: { stage: string; day: string }[];
  ksBase: number;
  left: number;
  floor: number;
  heightCm: number;
}) {
  const perCm = (ksBase * 0.7) / 75;
  const feet = ksBase * Math.max(0.4, heightCm / 75) * 0.08;
  const upto = stages.findIndex((s) => s.key === current);
  const got = stages.slice(1, upto + 1).filter((s) => STAGE_CM[s.key]);
  if (!got.length) return null;
  const dayOf = (k: string) => {
    const d = history.find((h) => h.stage === k)?.day;
    if (!d) return "";
    const [, m, dd] = d.split("-");
    return `${+m}/${+dd}`;
  };
  return (
    <div className="notches" style={{ left, bottom: floor + feet, height: 80 * perCm }} aria-label={`冰墙上的刻痕：${got.map((s) => s.name).join("、")}`}>
      {got.map((s, i) => (
        <motion.i
          key={s.key}
          // 成年礼（75）和青年（72）只差 3 厘米：字往上抬一行，别叠在一起
          className={i > 0 && STAGE_CM[s.key] - STAGE_CM[got[i - 1].key] < 6 ? "close" : undefined}
          style={{ bottom: STAGE_CM[s.key] * perCm }}
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ delay: 0.8 + i * 0.12, duration: 0.4, ease: "easeOut" }}
        >
          <span>
            {s.name}
            {dayOf(s.key) && <small>{dayOf(s.key)}</small>}
          </span>
        </motion.i>
      ))}
    </div>
  );
}
