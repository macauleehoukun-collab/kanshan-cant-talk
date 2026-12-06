import { curveCatmullRom, line } from "d3-shape";
import { Guide } from "./Guide";
import { animate, AnimatePresence, motion, useMotionValue, usePresence, useTransform } from "motion/react";
import Loader from "./Loader";
import { ChoiceStage, StageCards } from "./Stage";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, type Expedition as Xp, type LevelStatus, type PlacementQ, type PlacementResult, type Visitor, type XpChapter } from "./api";
import { ease, spring } from "./motion";
import "./expedition.css";
import { play } from "./sfx";
import { ITEMS } from "./Notebook";

/**
 * 远征地图：主玩法。冰屋 → 冰湖 → 雪原 → 海边 → 冰山 → 极光。
 * 底图是一张生成的黏土全景（/expedition/expedition_map.webp，1806×871），
 * 节点钉在图里那条亮色小路上（坐标按原图像素量的，见 docs/LEARNINGS.md）。
 * 手机竖屏放不下整张：地图按屏幕高度铺满，左右拖着看，打开时自动滚到"现在在哪"。
 */
const MAP = { src: "/expedition/expedition_map.webp", w: 1806, h: 871 };
new Image().src = MAP.src;

/**
 * 整条路的路点（原图像素坐标）：有名字的是节点，没名字的是路上的拐点。
 * 看山走路时用 d3-shape 的 Catmull-Rom 曲线把路点连成平滑曲线（开源库，ISC），贴着图里那条亮色的路走。
 * 量法：PIL 在原图上画出曲线和点，看一眼对不对（docs/LEARNINGS.md）。
 */
const ROUTE: [string | null, number, number][] = [
  ["home", 236, 398], [null, 262, 438], [null, 288, 500], [null, 322, 540],
  ["n1", 390, 560], [null, 470, 578], ["n2", 560, 575], [null, 640, 552],
  ["n3", 700, 520], [null, 745, 500], ["n4", 790, 490], [null, 860, 500],
  ["n5", 930, 510], [null, 1000, 520], ["n6", 1060, 520], [null, 1120, 512],
  ["n7", 1180, 505], [null, 1225, 500], ["n8", 1270, 492], [null, 1310, 486],
  ["n9", 1350, 478], [null, 1390, 470], ["n10", 1430, 460],
  [null, 1480, 445], ["n11", 1540, 431], [null, 1590, 415], ["n12", 1690, 380],
];
/** 按科目分线（用户 2026-11-26）：同一条路，选中哪一科，那一科的关就按课标顺序一站一站摆上去（n1、n2……）。
 *  路边的来客营地（不在路上，挡不住主线）：冰湖边的雪地、雪原坡上、海边的浮冰 */
const CAMPS: Record<string, [number, number]> = { camp_lake: [575, 672], camp_snowfield: [1050, 462], camp_coast: [1390, 566] };
const SPOTS: Record<string, [number, number]> = {
  ...Object.fromEntries(ROUTE.filter((r) => r[0]).map(([id, x, y]) => [id as string, [x, y] as [number, number]])),
  ...CAMPS,
};
/** 看山的脚离节点中心有多高（他站在节点上面一点） */
const FEET = 24;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REDUCED = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** 冰块碎开的冰屑：方向、距离、大小是固定的（每次一样，看起来是设计过的） */
const SHARDS = Array.from({ length: 10 }, (_, i) => {
  const a = (i / 10) * Math.PI * 2 + (i % 2 ? 0.25 : -0.1);
  const d = 34 + (i % 3) * 12;
  return { x: Math.cos(a) * d, y: Math.sin(a) * d - 8, r: (i * 47) % 180, s: 5 + (i % 3) * 2 };
});

type Phase = "idle" | "walk" | "shake" | "pop" | "done";

export type Pick = {
  id: string;
  chapter: XpChapter;
  kind: "level" | "boss" | "camp";
  status: LevelStatus;
  title: string;
  /** 营地的主人 */
  camp?: Visitor & { spot: string };
  stage_name?: string;
};

const CH_NO = ["一", "二", "三", "四", "五", "六"];
const SCENE_NAME: Record<string, string> = { lake: "在冰湖", snowfield: "在雪原", coast: "在海边", iceberg: "在冰山脚下", aurora: "在极光坡", undersea: "在冰下的海", tundra: "在冻土苔原" };

export function Crystal({ on, size = 16, delay = 0 }: { on: boolean; size?: number; delay?: number }) {
  return (
    <motion.svg
      className={`crystal${on ? " on" : ""}`}
      viewBox="0 0 20 22"
      width={size}
      height={size * 1.1}
      initial={on ? { scale: 0, rotate: -40 } : false}
      animate={{ scale: 1, rotate: 0 }}
      transition={{ ...spring.pop, delay }}
      aria-hidden
    >
      <path d="M10 1 18 6v10l-8 5-8-5V6z" />
      <path className="facet" d="M10 1v20M2 6l16 10M18 6 2 16" />
    </motion.svg>
  );
}

function Lock() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden className="xp-lock">
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
      <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

/** 帐篷：营地的标记 */
function Tent() {
  return (
    <svg viewBox="0 0 28 24" width="26" height="22" aria-hidden>
      <path d="M14 2 26 22H2z" fill="currentColor" />
      <path d="M14 9 19 22H9z" fill="#0b1254" opacity=".55" />
      <path d="M14 2v-1.5M14 .5l4 1.6-4 1.4" stroke="currentColor" strokeWidth="1.4" fill="none" />
    </svg>
  );
}

function Paw() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
      <ellipse cx="12" cy="15.5" rx="5.6" ry="4.6" fill="currentColor" />
      <circle cx="5.5" cy="10" r="2.2" fill="currentColor" />
      <circle cx="9.4" cy="6.6" r="2.3" fill="currentColor" />
      <circle cx="14.6" cy="6.6" r="2.3" fill="currentColor" />
      <circle cx="18.5" cy="10" r="2.2" fill="currentColor" />
    </svg>
  );
}

const STATUS_LINE: Record<LevelStatus, string> = {
  locked: "先过上一关，路才通。",
  open: "看山还没来过这里。",
  active: "上次讲到一半。",
  quiz: "他学会了。北极熊在等着考他。",
  cleared: "来过了。可以再玩一次，冰晶只会多不会少。",
  unbuilt: "这段路还在修。",
};
const GO_TEXT: Partial<Record<LevelStatus, string>> = {
  open: "出发",
  active: "接着讲",
  quiz: "让北极熊来",
  cleared: "再玩一次",
};

const CAMP_LINE: Partial<Record<LevelStatus, string>> = {
  locked: "远远能看见一顶帐篷。",
  open: "还没去打过招呼。",
  active: "上次学到一半。",
  cleared: "教的都学会了。可以去再练练。",
};
const CAMP_NEED: Record<string, number> = { lake: 1, snowfield: 2, coast: 3 };
const CAMP_GO: Partial<Record<LevelStatus, string>> = { open: "去打招呼", active: "接着学", cleared: "去营地" };

/** 地图从哪儿来、到哪儿去（一镜到底）：
 *  - openFrom "wall"：从冰屋墙上那张地图长出来，铺满屏幕
 *  - backFrom 关卡 id：从关卡回来，冰面上的洞在那一关的位置合上
 *  - exitTo.current "wall"：回冰屋时缩回墙上那张地图
 *  - 点一关进去：冰面在那一关的位置裂开一个洞，洞越开越大，底下就是那一关的场景 */
export type MapExit = { current: "wall" | null };

/** 看山在地图上站哪：有下一关就站下一关；路都走完了（后面的章还在修）就站在最后打通的大考上 */
function standAt(data: Xp): string | null {
  if (data.current) return data.current;
  const t = data.chapters[0];
  if (!t) return null;
  if (t.boss.status === "cleared") return t.boss.id;
  return t.levels[0]?.id ?? null;
}
const WALL = ".wallmap .wm-body";
const GATE_EASE = [0.62, 0, 0.3, 1] as const;

export default function ExpeditionMap({
  data,
  openFrom = null,
  backFrom = null,
  exitTo,
  unlock,
  onUnlockDone,
  onClose,
  onHome,
  onEnter,
  onTrack,
  wish = null,
  wishSay = null,
}: {
  /** 他自己说的那句（"弄懂了……，我又想到一个：……？"） */
  wishSay?: string | null;
  data: Xp | null;
  /** 看山自己想学的那一关（墙上纸条），挂一张小纸条 */
  wish?: string | null;
  /** 换一条科目线（或分级小测之后刷新） */
  onTrack?: (track: string) => void;
  /** 刚过了 from，解锁了 to：看山沿路走过去，to 那块冰解冻弹出来 */
  unlock?: { from: string; to: string } | null;
  onUnlockDone?: () => void;
  /** 右上角 / Esc：回主界面 */
  onClose: () => void;
  /** 地图上的冰屋：回冰屋 */
  onHome?: () => void;
  onEnter: (p: Pick, at: { x: number; y: number }) => void;
  openFrom?: "wall" | null;
  backFrom?: string | null;
  exitTo?: MapExit;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const camRef = useRef<HTMLDivElement>(null);
  const rimRef = useRef<HTMLDivElement>(null);
  const [isPresent, safeToRemove] = usePresence();
  const scroller = useRef<HTMLDivElement>(null);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [pick, setPick] = useState<Pick | null>(null);
  const [diving, setDiving] = useState<{ x: number; y: number } | null>(null);
  const [phase, setPhase] = useState<Phase>(unlock ? "idle" : "done");
  const [walkD, setWalkD] = useState<string | null>(null);
  const dist = useMotionValue(0);
  const distPct = useTransform(dist, (v) => `${v}%`);
  const meRef = useRef<HTMLDivElement>(null);
  const ran = useRef(false);

  useLayoutEffect(() => {
    const read = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);

  // 地图按高度铺满；屏幕特别宽时按宽度铺满、上下裁掉一点（节点都在中间那一条）
  const H = Math.max(vp.h, (vp.w * MAP.h) / MAP.w);
  const W = (H * MAP.w) / MAP.h;
  const top = (vp.h - H) / 2;
  // 节点列表：这条线的关（按课标顺序）→ 北极熊大考 → 后面还在修的单元；再加路边的营地
  const nodes = useMemo(() => {
    if (!data) return [];
    const ch = data.chapters[0];
    if (!ch) return [];
    type N = Pick & { n: number; stars: number; first: boolean; slot: string; flag?: string };
    const out: N[] = [];
    let k = 0;
    let lastStage = "";
    ch.levels.forEach((l, i) => {
      out.push({ id: l.id, chapter: ch, kind: "level", status: l.status, title: l.title, n: i + 1, stars: l.stars,
        first: l.stage_name !== lastStage, flag: l.stage_name !== lastStage ? l.stage_name : undefined, slot: `n${++k}`, stage_name: l.stage_name });
      lastStage = l.stage_name;
    });
    out.push({ id: ch.boss.id, chapter: ch, kind: "boss", status: ch.boss.status, title: ch.boss.title, n: 0, stars: ch.boss.stars, first: false, slot: `n${++k}` });
    ch.previews.forEach((p, i) => {
      if (k >= 12) return;
      out.push({ id: p.id, chapter: ch, kind: "level", status: "unbuilt", title: p.title, n: 0, stars: 0, first: i === 0,
        flag: i === 0 ? "还在修" : undefined, slot: `n${++k}`, stage_name: p.stage_name });
    });
    // 来客营地：画在路边
    for (const c of data.camps ?? []) {
      if (!SPOTS[c.spot]) continue;
      const st: LevelStatus = !c.open ? "locked" : c.done ? "cleared" : c.met ? "active" : "open";
      out.push({ id: c.spot, chapter: ch, kind: "camp", status: st, title: `${c.name}的营地`, n: 0, stars: 0, first: false, slot: c.spot, camp: c });
    }
    return out;
  }, [data]);
  const slotOf = useMemo(() => Object.fromEntries(nodes.map((n) => [n.id, n.slot])), [nodes]);
  const at = (id: string) => {
    const [x, y] = SPOTS[slotOf[id] ?? id] ?? SPOTS.home;
    return { left: (x / MAP.w) * W, top: (y / MAP.h) * H };
  };
  const track = data?.chapters[0] ?? null;
  const tinfo = data?.tracks.find((t) => t.id === data.track) ?? null;
  const [placing, setPlacing] = useState(false);

  // 打开时滚到"现在在哪"（刚解锁的话，先滚到刚过的那一关，看他走过去；从关卡回来就滚到那一关）
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !data) return;
    // 从墙上那张钉着纸条的地图进来：先看到他想学的那一关
    const wished = !unlock && !backFrom && wish && data.chapters[0]?.levels.some((l) => l.id === wish && l.status === "open") ? wish : null;
    const id = (unlock && phase === "idle" ? unlock.from : backFrom ?? wished ?? standAt(data)) ?? "home";
    const x = at(id).left;
    el.scrollTo({ left: Math.max(0, x - vp.w * 0.42), behavior: "instant" as ScrollBehavior });
  }, [data, W]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 解锁：看山沿路走过去 → 那块冰抖一抖 → 冰屑炸开、弹出来 → 自动弹出新关卡片 ----------
  // 闭包里要用最新的节点表（地图数据会在动画途中刷新一次）
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const hasData = !!data;
  useEffect(() => {
    if (!unlock || !data || ran.current) return;
    const el = scroller.current;
    const iFrom = ROUTE.findIndex((r) => r[0] === (slotOf[unlock.from] ?? unlock.from));
    const iTo = ROUTE.findIndex((r) => r[0] === (slotOf[unlock.to] ?? unlock.to));
    if (!el || iFrom < 0 || iTo <= iFrom) {
      setPhase("done");
      onUnlockDone?.();
      return;
    }
    ran.current = true;
    const pts = ROUTE.slice(iFrom, iTo + 1).map(([, x, y]) => [(x / MAP.w) * W, (y / MAP.h) * H - FEET] as [number, number]);
    const d = line().curve(curveCatmullRom.alpha(0.5))(pts) ?? "";
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const dur = REDUCED ? 0.01 : Math.min(2.8, Math.max(1.1, len / 150));
    let alive = true;
    (async () => {
      await sleep(REDUCED ? 100 : 850); // 地图先铺开
      if (!alive) return;
      setWalkD(d);
      setPhase("walk");
      play("tap");
      const unsub = dist.on("change", () => {
        // 地图跟着他滚：他始终在屏幕中间偏左
        const r = meRef.current?.getBoundingClientRect();
        if (r) el.scrollLeft = r.left + r.width / 2 + el.scrollLeft - vp.w * 0.45;
      });
      await animate(dist, 100, { duration: dur, ease: [0.45, 0, 0.35, 1] });
      unsub();
      if (!alive) return;
      setPhase("shake");
      play("freeze");
      await sleep(REDUCED ? 50 : 560);
      if (!alive) return;
      setPhase("pop");
      play("unlock");
      await sleep(REDUCED ? 200 : 1500);
      if (!alive) return;
      setPhase("done");
      onUnlockDone?.();
      const n = nodesRef.current.find((x) => x.id === unlock.to);
      if (n) {
        play("select");
        setPick(n);
      }
    })();
    return () => {
      alive = false;
      // React 开发模式会"挂→卸→再挂"：被清理掉的这一遍没跑完，要让下一遍能重新开始
      ran.current = false;
    };
    // 只看"有没有数据"：数据刷新（同一份进度换了个对象）不能把走到一半的动画打断
  }, [hasData, unlock]); // eslint-disable-line react-hooks/exhaustive-deps
  const animating = !!unlock && phase !== "done";
  /** 解锁动画放完之前，新的那一关还画成锁着的 */
  const shownStatus = (n: { id: string; status: LevelStatus }): LevelStatus =>
    animating && n.id === unlock!.to && (phase === "idle" || phase === "walk" || phase === "shake") ? "locked" : n.status;
  const toNode = unlock ? nodes.find((n) => n.id === unlock.to) : undefined;
  const fromNode = unlock ? nodes.find((n) => n.id === unlock.from) : undefined;
  const newChapter = false && !!fromNode; // 分线以后没有"新的一章"

  // 鼠标滚轮竖着滚 = 地图横着走；鼠标按住拖也能走
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const drag = useRef<{ x: number; sl: number; moved: boolean } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pick) setPick(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick, onClose]);

  function go(p: Pick) {
    const el = scroller.current;
    if (!el || diving) return;
    const pos = at(p.id);
    // 冰面在这一关的位置裂开一个洞（地图的退场动画），底下已经是那一关的场景
    const P = { x: pos.left - el.scrollLeft, y: pos.top + top };
    setDiving(P);
    divingRef.current = P;
    play("drop");
    setPick(null);
    onEnter(p, P);
  }

  // ---------- 进场 / 退场（一镜到底，不淡入淡出整屏） ----------
  const divingRef = useRef<{ x: number; y: number } | null>(null);
  /** 地图缩在一个矩形里（p=0）↔ 铺满（p=1）：裁切框和地图内容一起缩放，像那张纸被拿近了 */
  function paintRect(p: number, r: DOMRect | null) {
    const root = rootRef.current;
    const cam = camRef.current;
    if (!root || !cam) return;
    if (!r || p >= 1) {
      root.style.clipPath = "";
      root.style.opacity = "";
      cam.style.transform = "";
      return;
    }
    const W = window.innerWidth;
    const H = window.innerHeight;
    const q = 1 - p;
    root.style.clipPath = `inset(${r.top * q}px ${(W - r.right) * q}px ${(H - r.bottom) * q}px ${r.left * q}px round ${18 * q}px)`;
    // 前一小段：墙上那张画和真地图在同一个框里交叠（框外不动）
    root.style.opacity = String(Math.min(1, p / 0.28));
    const s0 = Math.max(r.width / W, r.height / H);
    const s = s0 + (1 - s0) * p;
    cam.style.transform = `translate(${(r.left + r.width / 2 - W / 2) * q}px, ${(r.top + r.height / 2 - H / 2) * q}px) scale(${s})`;
  }
  /** 冰面上的洞：半径 R，圆心 c；镜头同时朝 c 推近 k 倍 */
  function paintHole(c: { x: number; y: number }, R: number, k: number) {
    const root = rootRef.current;
    const cam = camRef.current;
    const rim = rimRef.current;
    if (!root || !cam || !rim) return;
    const m = R > 0.5 ? `radial-gradient(circle at ${c.x}px ${c.y}px, transparent ${R}px, #000 ${R + 1}px)` : "";
    root.style.maskImage = m;
    root.style.setProperty("-webkit-mask-image", m);
    const W = window.innerWidth;
    const H = window.innerHeight;
    cam.style.transform = k === 1 ? "" : `translate(${(c.x - W / 2) * (1 - k)}px, ${(c.y - H / 2) * (1 - k)}px) scale(${k})`;
    rim.style.display = R > 0.5 ? "block" : "none";
    rim.style.left = `${c.x}px`;
    rim.style.top = `${c.y}px`;
    rim.style.width = rim.style.height = `${2 * (R + 9)}px`;
  }
  const holeMax = () => Math.hypot(window.innerWidth, window.innerHeight) + 40;
  const wallRect = () => document.querySelector(WALL)?.getBoundingClientRect() ?? null;

  // 进场
  useLayoutEffect(() => {
    if (REDUCED) return;
    let stop = () => {};
    if (openFrom === "wall" && wallRect()) {
      paintRect(0, wallRect());
      // 墙上的地图这时候还在被镜头推近：每一帧重新量它的位置
      const a = animate(0, 1, { duration: 0.85, ease: GATE_EASE, onUpdate: (v) => paintRect(v, wallRect()) });
      stop = () => a.stop();
    } else if (backFrom) {
      const el = scroller.current;
      const pos = at(backFrom);
      const c = { x: pos.left - (el?.scrollLeft ?? 0), y: pos.top + top };
      const R0 = holeMax() + Math.hypot(c.x - window.innerWidth / 2, c.y - window.innerHeight / 2);
      paintHole(c, R0, 1.7);
      const a = animate(0, 1, {
        duration: 0.9,
        ease: GATE_EASE,
        onUpdate: (v) => paintHole(c, R0 * (1 - v), 1.7 - 0.7 * v),
        onComplete: () => paintHole(c, 0, 1),
      });
      stop = () => a.stop();
    } else {
      // 从主界面的冰洞穿过来：镜头轻轻落定
      const cam = camRef.current;
      if (cam) {
        const a = animate(cam, { scale: [1.08, 1] }, { type: "spring", stiffness: 90, damping: 20 });
        stop = () => a.stop();
      }
    }
    return () => stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 退场
  useEffect(() => {
    if (isPresent) return;
    if (REDUCED) {
      safeToRemove?.();
      return;
    }
    const P = divingRef.current;
    const to = exitTo?.current;
    let ctl: { stop: () => void } | null = null;
    if (P) {
      const R1 = holeMax() + Math.hypot(P.x - window.innerWidth / 2, P.y - window.innerHeight / 2);
      ctl = animate(0, 1, {
        duration: 0.95,
        ease: GATE_EASE,
        // 先"咔"地裂开一个小洞（前三分之一多冒出一点），再越开越大
        onUpdate: (v) => paintHole(P, R1 * v * v * (0.4 + 0.6 * v) + 26 * Math.sin(Math.PI * Math.min(1, v * 2.5)), 1 + 0.8 * v),
        onComplete: () => safeToRemove?.(),
      });
    } else if (to === "wall") {
      ctl = animate(1, 0, {
        duration: 0.8,
        ease: GATE_EASE,
        onUpdate: (v) => paintRect(v, wallRect()),
        onComplete: () => {
          if (exitTo) exitTo.current = null;
          safeToRemove?.();
        },
      });
    } else {
      // 回主界面：主界面的冰洞已经把这里盖住了，直接收
      safeToRemove?.();
    }
    return () => ctl?.stop();
  }, [isPresent]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = data?.current ?? null;
  // 打开地图就把他想学的那一站的牌子亮出来（12-06 用户反馈"闯关好像没什么东西"：以前要先点一下才看得到这站讲什么、出发按钮在哪）
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || !current || animating || phase !== "done" || pick) return;
    const t = setTimeout(() => {
      const n = nodesRef.current.find((x) => x.id === current);
      if (!n || autoPicked.current) return;
      autoPicked.current = true;
      setPick(n);
    }, 1100);
    return () => clearTimeout(t);
  }, [current, animating, phase, pick]);
  // 看山站在哪：下一关；修好的路都走完了，就站在最后打通的那个大考上（不回冰屋）
  const spot = data ? standAt(data) : null;
  void CH_NO;
  const home = at("home");
  const here = unlock && (phase === "idle" || phase === "walk") ? at(unlock.from) : spot ? at(spot) : home;

  return (
    <>
      <Guide id="expedition" />
    <div className={`xp${diving || !isPresent ? " leaving" : ""}`} ref={rootRef}>
      {/* 冰洞的边：一圈白冰 */}
      <div className="xp-rim" ref={rimRef} aria-hidden />
      <div className="xp-cam" ref={camRef}>
        <div
          ref={scroller}
          className={`xp-scroll${animating ? " busy" : ""}`}
          onPointerDown={(e) => {
            if (e.pointerType !== "mouse") return;
            drag.current = { x: e.clientX, sl: scroller.current!.scrollLeft, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const dx = e.clientX - d.x;
            if (Math.abs(dx) > 4) d.moved = true;
            scroller.current!.scrollLeft = d.sl - dx;
          }}
          onPointerUp={() => setTimeout(() => (drag.current = null), 0)}
          onPointerLeave={() => (drag.current = null)}
          onClickCapture={(e) => {
            if (drag.current?.moved) e.stopPropagation();
          }}
        >
          <div className="xp-world" style={{ width: W, height: H, marginTop: top, backgroundImage: `url(${MAP.src})` }}>
            {/* 冰屋：点它回家（地图里的东西，不是按钮栏） */}
            <button className="xp-home" style={{ left: home.left, top: home.top }} onClick={onHome ?? onClose} aria-label="回冰屋">
              <span className="xp-home-tag slant">回冰屋</span>
            </button>

            {/* 学段旗：中国学制（小学 / 初中 / 高中），插在这一段第一个点的上方；后面还在修的路也插一面 */}
            {nodes
              .filter((n) => n.flag)
              .map((n, idx) => {
                const p = at(n.id);
                return (
                  <motion.div
                    key={`flag-${data!.track}-${n.id}`}
                    className={`xp-flag slant ${n.status === "unbuilt" ? "unbuilt" : "open"}`}
                    style={{ left: p.left, top: p.top, ["--track" as string]: track?.color }}
                    initial={{ opacity: 0, x: -20, skewX: -14 }}
                    animate={{ opacity: 1, x: 0, skewX: 0 }}
                    transition={{ ...spring.swing, delay: 0.25 + idx * 0.07 }}
                  >
                    <small>{n.status === "unbuilt" ? "后面" : track?.title}</small>
                    <b>{n.flag}</b>
                  </motion.div>
                );
              })}

            {nodes.map((n, i) => {
              const p = at(n.id);
              const st = shownStatus(n);
              const isCur = n.id === current && !(animating && phase !== "pop");
              const thawing = animating && n.id === unlock!.to;
              const cls = `xp-node ${n.kind} ${st}${isCur ? " current" : ""}${n.id.startsWith("ch_") ? " chapter" : ""}`;
              return (
                <motion.button
                  key={`${data!.track}-${n.id}`}
                  className={cls}
                  style={{ left: p.left, top: p.top }}
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ ...spring.pop, delay: 0.3 + i * 0.04 }}
                  whileHover={{ scale: 1.12 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => {
                    play(n.status === "locked" || n.status === "unbuilt" ? "tap" : "select");
                    setPick(n);
                  }}
                  aria-label={`${n.chapter.title} · ${n.title}`}
                >
                  <motion.span
                    key={st === "locked" ? "lk" : "op"}
                    className="xp-gem"
                    initial={thawing && st !== "locked" ? { scale: 0.3, rotate: -40 } : false}
                    animate={
                      thawing && phase === "shake"
                        ? { x: [0, -4, 4, -3, 3, -1, 0], rotate: [-6, -12, 2, -10, 0, -6] }
                        : { scale: 1, rotate: n.kind === "boss" ? 0 : -6, x: 0 }
                    }
                    transition={thawing && phase === "shake" ? { duration: 0.5 } : { type: "spring", stiffness: 520, damping: 14 }}
                  >
                    {n.kind === "camp" ? <Tent /> : st === "locked" || st === "unbuilt" ? <Lock /> : n.kind === "boss" ? <Paw /> : <b>{n.n}</b>}
                  </motion.span>
                  {/* 冰屑：解冻那一下从节点炸开 */}
                  {thawing && phase === "pop" && (
                    <span className="xp-shards" aria-hidden>
                      {SHARDS.map((sh, k) => (
                        <motion.i
                          key={k}
                          style={{ width: sh.s, height: sh.s }}
                          initial={{ x: 0, y: 0, rotate: 0, opacity: 1, scale: 1 }}
                          animate={{ x: sh.x, y: [0, sh.y, sh.y + 26], rotate: sh.r, opacity: [1, 1, 0], scale: [1, 1, 0.6] }}
                          transition={{ duration: 0.9, ease: "easeOut" }}
                        />
                      ))}
                      <motion.b
                        className="xp-ring"
                        initial={{ scale: 0.4, opacity: 0.9 }}
                        animate={{ scale: 2.4, opacity: 0 }}
                        transition={{ duration: 0.7, ease: "easeOut" }}
                      />
                    </span>
                  )}
                  {n.stars > 0 && (
                    <span className="xp-stars">
                      {[0, 1, 2].map((k) => (
                        <Crystal key={k} on={k < n.stars} size={10} />
                      ))}
                    </span>
                  )}
                  {st === "quiz" && <span className="xp-badge slant">北极熊在等</span>}
                  {n.id === wish && st === "open" && <span className="xp-wish">他想学</span>}
                  {n.kind === "camp" && n.camp && st !== "locked" && <img className="xp-visitor" src={n.camp.img} alt="" />}
                  {n.kind === "camp" && st === "open" && <span className="xp-badge slant">有客人</span>}
                </motion.button>
              );
            })}

            {/* 看山在哪：官方看山站在当前这一关上 */}
            {data && phase === "walk" && walkD ? (
              <motion.div
                ref={meRef}
                key="walk"
                className="xp-me walking"
                style={{ offsetPath: `path("${walkD}")`, offsetDistance: distPct, offsetRotate: "0deg", offsetAnchor: "50% 100%" }}
                aria-hidden
              >
                {/* 一蹦一蹦地走 */}
                <motion.img
                  src="/kanshan/idle.png"
                  alt=""
                  animate={{ y: [0, -10, 0], rotate: [-5, 5, -5] }}
                  transition={{ duration: 0.34, repeat: Infinity, ease: "easeOut" }}
                />
              </motion.div>
            ) : data ? (
              <motion.div
                ref={meRef}
                key="stand"
                className="xp-me"
                initial={false}
                animate={{ left: here.left, top: here.top }}
                transition={spring.soft}
                aria-hidden
              >
                <motion.img
                  src="/kanshan/idle.png"
                  alt=""
                  animate={phase === "pop" ? { y: [0, -16, 0], rotate: 0 } : { y: [0, -5, 0] }}
                  transition={
                    phase === "pop"
                      ? { duration: 0.45, ease: "easeOut" }
                      : { duration: 1.6, repeat: Infinity, ease: "easeInOut" }
                  }
                />
              </motion.div>
            ) : null}
          </div>
        </div>
      </div>

      {/* 顶部：斜色带写"远征"，右边回家 */}
      <div className="xp-head">
        <motion.div
          className="xp-band slant"
          initial={{ x: "-110%" }}
          animate={{ x: 0 }}
          transition={{ ...spring.swing, delay: 0.1 }}
        >
          <b>远征</b>
          <span>{track ? `${track.title} · ${track.placement.stage_name}起步` : "从冰屋出发"}</span>
        </motion.div>
        <motion.button
          className="icon-btn xp-close"
          onClick={onClose}
          aria-label="回主界面"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ ...spring.pop, delay: 0.3 }}
          whileHover={{ rotate: 90 }}
          whileTap={{ scale: 0.88 }}
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
            <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        </motion.button>
      </div>
      {/* 四条科目线：各走各的，自己挑 */}
      {data && (
        <motion.nav
          className="xp-tracks"
          initial={{ x: -40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.2 }}
          aria-label="科目"
        >
          {data.tracks.map((t) => (
            <motion.button
              key={t.id}
              className={`xp-track slant${t.id === data.track ? " on" : ""}`}
              style={{ ["--track" as string]: t.color }}
              onClick={() => {
                if (t.id === data.track || animating) return;
                play("select");
                setPick(null);
                onTrack?.(t.id);
              }}
              whileTap={{ scale: 0.94 }}
              layout
            >
              <b>{t.title}</b>
              <small>
                {t.cleared}/{t.total}
              </small>
              {t.id === data.track && <motion.i className="xp-track-bar" layoutId="xp-track-bar" transition={spring.swing} />}
            </motion.button>
          ))}
          {tinfo && (
            <button className="xp-place" onClick={() => setPlacing(true)}>
              {tinfo.placement.how === "age" ? `按年龄从${tinfo.placement.stage_name}开始 · 测一测` : `从${tinfo.placement.stage_name}开始 · 再测一次`}
            </button>
          )}
        </motion.nav>
      )}
      <AnimatePresence>
        {placing && data && tinfo && (
          <PlacementCard
            key="placing"
            track={tinfo.id}
            title={tinfo.title}
            onClose={() => setPlacing(false)}
            onDone={() => {
              setPlacing(false);
              onTrack?.(tinfo.id);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {animating && phase === "pop" && toNode && (
          <motion.div
            key="toast"
            className="xp-toast"
            initial={{ x: "-110%", skewX: -16 }}
            animate={{ x: 0, skewX: 0 }}
            exit={{ x: "110%", opacity: 0, transition: { duration: 0.3, ease: ease.in } }}
            transition={spring.swing}
          >
            <small className="slant">{newChapter ? `新的一章 · 第${CH_NO[data!.chapters.indexOf(toNode.chapter)]}章` : "新的一关"}</small>
            <b className="slant">{newChapter ? toNode.chapter.title : toNode.title}</b>
          </motion.div>
        )}
      </AnimatePresence>
      <p className="xp-hint" aria-hidden>
        左右拖动看路线
      </p>

      {/* 选中一关：卡片从底下斜着甩上来 */}
      <AnimatePresence>
        {pick && (
          <motion.div
            key="scrim"
            className="xp-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPick(null)}
          />
        )}
        {pick && (
          <motion.section
            key={pick.id}
            className={`xp-card ${pick.kind}`}
            initial={{ y: 120, rotate: -4, opacity: 0 }}
            animate={{ y: 0, rotate: 0, opacity: 1 }}
            exit={{ y: 80, rotate: 3, opacity: 0, transition: { duration: 0.2, ease: ease.in } }}
            transition={spring.swing}
          >
            <div className="xc-edge cut">
              <div className="xc-box cut">
                <div className="xc-tags">
                  <span className="xc-ch slant">
                    {pick.kind === "camp" ? "路边" : `${pick.chapter.title}${pick.stage_name ? ` · ${pick.stage_name}` : ""}`}
                  </span>
                  {pick.kind === "camp" ? (
                    <span className="xc-sub">路边的营地</span>
                  ) : pick.kind === "boss" ? (
                    <span className="xc-sub">章末大考</span>
                  ) : (
                    pick.chapter.levels.find((l) => l.id === pick.id) && (
                      <span className="xc-sub">{SCENE_NAME[pick.chapter.levels.find((l) => l.id === pick.id)!.scene] ?? ""}</span>
                    )
                  )}
                </div>
                <h3 className="xc-title">{pick.title}</h3>
                {pick.id === wish && pick.status === "open" && wishSay && (
                  <p className="xc-wish">
                    <img src="/kanshan/pose/think.webp" alt="" />
                    <span>{wishSay}</span>
                  </p>
                )}
                {pick.status === "unbuilt" && <p className="xc-note">课标里的这一单元，看山的路还在修。修好了会如实亮起来。</p>}
                {/* 这一站教会了，冰架上会多一样东西（12-06：闯关要看得见奖励） */}
                {pick.kind === "level" &&
                  pick.status !== "unbuilt" &&
                  (() => {
                    const lv = pick.chapter.levels.find((l) => l.id === pick.id);
                    const it = ITEMS.find((i) => i.lesson === pick.id);
                    if (!lv?.item) return null;
                    return (
                      <p className="xc-reward">
                        {it && <img src={`/scene/items/${it.file}.webp`} alt="" />}
                        <span>{pick.status === "cleared" ? "冰架上已经有了：" : "教会了，冰架上多一样："}<b>{lv.item}</b></span>
                      </p>
                    );
                  })()}
                {pick.kind === "camp" && pick.camp && (
                  <div className="xc-camp">
                    <img src={pick.camp.img} alt="" />
                    <p>
                      <b>{pick.camp.name}</b>，{pick.camp.who}。
                      {pick.status === "locked"
                        ? `随便哪一科，过 ${CAMP_NEED[pick.camp.chapter] ?? 1} 关就能去拜访。`
                        : `会教看山${[...new Set(pick.camp.decks.map((d) => d.lang_name))].join("和")}：${pick.camp.decks.map((d) => d.title).join("、")}。`}
                    </p>
                  </div>
                )}
                {pick.kind === "boss" && pick.status !== "locked" && (
                  <p className="xc-note">北极熊连出三道题，看山来答，你来判他答得对不对。判对两道就能过。</p>
                )}
                <div className="xc-foot">
                  {pick.status !== "unbuilt" && pick.kind !== "camp" && (
                    <span className="xc-stars" aria-label={`冰晶 ${nodes.find((n) => n.id === pick.id)?.stars ?? 0} / 3`}>
                      {[0, 1, 2].map((k) => (
                        <Crystal key={k} on={k < (nodes.find((n) => n.id === pick.id)?.stars ?? 0)} size={18} delay={0.1 + k * 0.08} />
                      ))}
                    </span>
                  )}
                  <span className="xc-status">{pick.kind === "camp" ? CAMP_LINE[pick.status] : STATUS_LINE[pick.status]}</span>
                </div>
                {(pick.kind === "camp" ? CAMP_GO[pick.status] : GO_TEXT[pick.status]) && (
                  <motion.button
                    className="xc-go slant"
                    onClick={() => go(pick)}
                    initial={{ x: 30, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ ...spring.swing, delay: 0.12 }}
                    whileTap={{ scale: 0.94 }}
                  >
                    {pick.kind === "camp" ? CAMP_GO[pick.status] : pick.kind === "boss" && pick.status === "open" ? "开始大考" : GO_TEXT[pick.status]}
                  </motion.button>
                )}
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
    </>
  );
}


/** 分级小测（中国学制：小学 / 初中 / 高中各 2 道）：北极熊先摸摸底，决定这一科从哪开始 */
function PlacementCard({ track, title, onClose, onDone }: { track: string; title: string; onClose: () => void; onDone: () => void }) {
  const [qs, setQs] = useState<PlacementQ[] | null>(null);
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [res, setRes] = useState<PlacementResult | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    api.placement(track).then((r) => setQs(r.questions)).catch(() => setErr(true));
  }, [track]);
  async function choose(o: string) {
    if (!qs) return;
    play("tap");
    const a = [...answers, o];
    setAnswers(a);
    if (a.length < qs.length) {
      setI(i + 1);
      return;
    }
    try {
      setRes(await api.placementSubmit(track, a));
      play("chime");
    } catch {
      setErr(true);
    }
  }
  const q = qs?.[i];
  // 整屏构图（MOTION 十一）：北极熊半屏立绘 + 他问的那句做大气泡 + No·N 大卡
  return (
    <ChoiceStage
      look="ice"
      hero="/expedition/bear.webp"
      title="摸底"
      en="PLACEMENT"
      ghost="TEST"
      label={`${title}摸底小测`}
      count={
        qs && !res && !err ? (
          <>
            第 <b>{Math.min(i + 1, qs.length)}</b>
            <small>/{qs.length} 题</small>
          </>
        ) : undefined
      }
      sub={q && !res ? `${title} · ${q.band}` : title}
      onFold={onClose}
      foldLabel="先不测"
      bubble={
        err
          ? { who: "北极熊", text: "我没听清，等一下再来。" }
          : res
            ? { who: "北极熊翻了翻本子", text: `从${res.stage_name}开始吧。` }
            : q
              ? { who: `北极熊问 · ${q.band}`, text: q.q }
              : null
      }
      ask={q && !res && !err ? "挑一个 · 按 1–4 也行" : undefined}
    >
      {err ? (
        <button type="button" className="tcs-go slant" onClick={onClose}>
          回去
        </button>
      ) : res ? (
        <>
          {/* 结果：巨型斜排的"小学 / 初中 / 高中" + 一排对错格（存档短片 DATA 大字的手感） */}
          <motion.div className="tcs-result" initial={{ x: 120, opacity: 0, skewX: -14 }} animate={{ x: 0, opacity: 1, skewX: -8 }} transition={{ ...spring.pop, delay: 0.15 }}>
            <small>START HERE · 从这里起步</small>
            <b>{res.stage_name}</b>
            <span className="tcs-score">
              {Array.from({ length: res.total }, (_, k) => (
                <motion.i key={k} className={(res.results?.[k]?.ok ?? k < res.right) ? "on" : ""} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ ...spring.pop, delay: 0.4 + k * 0.07 }} />
              ))}
              <em>
                对了 <strong>{res.right}</strong>/{res.total}
              </em>
            </span>
          </motion.div>
          <p className="tcs-note">
            {res.stage_name}以下的关直接开着，挑哪一关都行；往上的一关一关来。以后随时能再测。
          </p>
          <motion.button type="button" className="tcs-go slant" onClick={onDone} whileTap={{ scale: 0.94 }} initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.pop}>
            就从这里走
          </motion.button>
        </>
      ) : q ? (
        <>
          <StageCards id={`pq:${i}`} items={q.options.map((o) => ({ key: o, text: o }))} onPick={choose} />
          <button type="button" className="tcs-go slant ghosty" onClick={() => choose("")}>
            不知道
          </button>
        </>
      ) : (
        <Loader size="md" say="北极熊在想题" />
      )}
    </ChoiceStage>
  );
}
