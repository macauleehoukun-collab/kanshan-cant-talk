import { AnimatePresence, motion } from "motion/react";
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type BrainData, type BrainNode } from "./api";
import { Guide } from "./Guide";
import { ITEMS } from "./Notebook";
import { spring } from "./motion";
import { play } from "./sfx";
import { useLandscape } from "./Stage";
import "./brain.css";

/**
 * 看山的大脑（计划书第四部分 C）：点他头顶的心里话泡泡，泡泡本身长成整屏，里面是他记得的东西连成的网。
 * 节点：学会的课（冰晶切面，颜色 = 记得多牢）、外语词（贴纸）、认识的人和狐狸（头像圈）、关于你的事（琥珀色签）、最早的记忆。
 * 底下一条斜着的时间轴：打开时从第 1 天自动长到今天；拖一下回到那一天的样子。
 * 布局用 d3-force（ISC）一次算好、不再动，回放时点只是出现 / 消失，位置稳定，手机也轻。
 */

type Rect = { x: number; y: number; w: number; h: number };
type P = SimulationNodeDatum & { id: string; kind: BrainNode["kind"]; ax: number; ay: number; rad: number };

/** 排版用的节点大小（nominal 单位）；画出来时整体乘上缩放 */
const NOM = 48;
const wordW = (n: BrainNode, s: number) => Math.max(s * 1.5, n.label.length * s * 0.32 + s * 0.6);
const youW = (n: BrainNode, s: number) => Math.max(s * 1.8, n.label.length * s * 0.3 + s * 0.7);
function radius(n: BrainNode) {
  switch (n.kind) {
    case "self":
      return NOM * 1.35;
    case "lesson":
      return NOM * 1.25;
    case "person":
      return NOM * (n.you ? 1.0 : 0.95);
    case "word":
      return Math.max(wordW(n, NOM) * 0.42, NOM * 0.6);
    case "you":
      return youW(n, NOM) * 0.45;
    case "memory":
      return NOM * 1.45;
  }
}

const CN = "〇一二三四五六七八九";
function cnNum(n: number) {
  if (n <= 10) return n === 10 ? "十" : CN[n];
  if (n < 20) return "十" + CN[n % 10];
  return CN[Math.floor(n / 10)] + "十" + (n % 10 ? CN[n % 10] : "");
}
const dayN = (first: string, day: string) => Math.round((Date.parse(day) - Date.parse(first)) / 86400000) + 1;

/** 每类东西在脑子里的哪一块（单位：nominal 1000×700 的画布，中心是他自己） */
function anchor(n: BrainNode): [number, number] {
  switch (n.kind) {
    case "self":
      return [0, 0];
    case "memory":
      return [-40, -120];
    case "lesson": {
      const g: Record<string, [number, number]> = { physics: [260, -150], chemistry: [330, 40], biology: [180, 190], earth: [80, -250] };
      return g[n.group ?? "physics"] ?? [260, -100];
    }
    case "word":
      return n.lang === "ja" ? [-330, 170] : [-280, 30];
    case "person":
      return n.you ? [120, 230] : [-220, -190];
    case "you":
      return [230, 300];
  }
}

function layout(nodes: BrainNode[], edges: BrainData["edges"]) {
  const ps: P[] = nodes.map((n, i) => {
    const [ax0, ay0] = anchor(n);
    const ax = ax0 * 0.7, ay = ay0 * 0.7;
    // 从锚点附近一个确定的位置出发（同一份数据每次排出来一样）
    const a = (i * 2.399963) % (Math.PI * 2);
    return { id: n.id, kind: n.kind, ax, ay, rad: radius(n), x: ax + Math.cos(a) * 30, y: ay + Math.sin(a) * 30, ...(n.kind === "self" ? { fx: 0, fy: 0 } : {}) };
  });
  const byId = new Map(ps.map((p) => [p.id, p]));
  const links = edges.filter((e) => byId.has(e.a) && byId.has(e.b)).map((e) => ({ source: e.a, target: e.b, kind: e.kind }));
  const sim = forceSimulation(ps)
    .force("link", forceLink<P, (typeof links)[number]>(links).id((d) => d.id).distance((l) => (l.kind === "prereq" || l.kind === "thread" ? 120 : l.kind === "know" ? 210 : 150)).strength(0.12))
    .force("charge", forceManyBody<P>().strength(-180))
    .force("x", forceX<P>((d) => d.ax).strength(0.16))
    .force("y", forceY<P>((d) => d.ay).strength(0.16))
    .force("collide", forceCollide<P>((d) => d.rad + 4).strength(0.9).iterations(4))
    .stop();
  for (let i = 0; i < 420; i++) sim.tick();
  return new Map(ps.map((p) => [p.id, { x: p.x ?? 0, y: p.y ?? 0 }]));
}

/** 冰晶切面：不规则六边形（每课一个确定的形状） */
function crystal(id: string, r: number) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2 + (((h >> (i * 3)) & 7) - 3.5) * 0.05;
    const rr = r * (0.84 + (((h >> (i * 2 + 5)) & 7) / 7) * 0.24);
    pts.push(`${(Math.cos(a) * rr).toFixed(1)},${(Math.sin(a) * rr).toFixed(1)}`);
  }
  return pts.join(" ");
}

const itemImg = (n: BrainNode) => {
  const it = ITEMS.find((i) => i.lesson === n.lesson);
  return it ? `/scene/items/${it.file}.webp` : null;
};

export default function Brain({ from, onClose }: { from: Rect; onClose: () => void }) {
  const wide = useLandscape();
  const [data, setData] = useState<BrainData | null>(null);
  const [err, setErr] = useState(false);
  const [t, setT] = useState(1); // 时间轴：看到第几天
  const [playing, setPlaying] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [said, setSaid] = useState(false);
  const [vw, setVw] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const raf = useRef(0);

  useEffect(() => {
    let live = true;
    api
      .brain()
      .then((d) => live && setData(d))
      .catch(() => live && setErr(true));
    const onR = () => setVw({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onR);
    return () => {
      live = false;
      window.removeEventListener("resize", onR);
      cancelAnimationFrame(raf.current);
    };
  }, []);

  // 打开时：从第一天长到今天（一次），长完新记住的亮一下，他说一句
  function replay(from1 = true) {
    if (!data) return;
    cancelAnimationFrame(raf.current);
    const total = data.days;
    const dur = Math.min(4200, 1400 + total * 260);
    const t0 = performance.now();
    setPlaying(true);
    setSaid(false);
    if (from1) setT(1);
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 2.2);
      setT(1 + e * (total - 1));
      if (p < 1) raf.current = requestAnimationFrame(step);
      else {
        setPlaying(false);
        setT(total);
        if (data.nodes.some((n) => n.fresh)) {
          play("chime");
          setSaid(true);
        }
      }
    };
    raf.current = requestAnimationFrame(step);
  }
  useEffect(() => {
    if (!data) return;
    const id = setTimeout(() => replay(), 650);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!data]);

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopImmediatePropagation();
        if (pick) setPick(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose, pick]);

  // 位置只在第一次拿到数据时排一次：之后删掉一个点，别的点不挪
  const [pos, setPos] = useState<Map<string, { x: number; y: number }> | null>(null);
  useEffect(() => {
    if (data && !pos) setPos(layout(data.nodes, data.edges));
  }, [data, pos]);
  const [leaving, setLeaving] = useState<string | null>(null);

  // 把整张网放进屏幕里：左边留给竖排巨字，底下留给时间轴
  const fit = useMemo(() => {
    if (!pos || !data) return null;
    const xs = [...pos.values()].map((p) => (wide ? p.x : p.y));
    const ys = [...pos.values()].map((p) => (wide ? p.y : p.x));
    const pad = 60;
    const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad;
    const left = wide ? Math.min(vw.w * 0.14, 190) : 12;
    const top = wide ? 76 : 128;
    const bottom = wide ? 118 : pick ? 250 : 140;
    const right = wide && pick ? Math.min(340, vw.w * 0.3) + 50 : 16;
    const aw = vw.w - left - right, ah = vw.h - top - bottom;
    const s = Math.min(aw / (maxX - minX), ah / (maxY - minY), 1.35);
    return { s, ox: left + (aw - (maxX - minX) * s) / 2 - minX * s, oy: top + (ah - (maxY - minY) * s) / 2 - minY * s };
  }, [pos, data, vw, wide, pick]);

  const at = (id: string) => {
    const p = pos?.get(id);
    if (!p || !fit) return { x: 0, y: 0 };
    // 竖屏把整张网转成竖的（横着摊开放进窄屏会很小）
    const [px, py] = wide ? [p.x, p.y] : [p.y, p.x];
    return { x: px * fit.s + fit.ox, y: py * fit.s + fit.oy };
  };
  // 节点和位置一起缩放（排版时按 NOM 算的间距，画出来才不会挤）；太小了用双指 / 滚轮放大
  const base = fit ? Math.max(20, Math.min(64, NOM * fit.s)) : NOM;

  const day = data ? Math.floor(t + 1e-6) : 1;
  const shown = (n: BrainNode) => !!data && n.id !== leaving && !!pos?.has(n.id) && dayN(data.first, n.day) <= day;
  const picked = data?.nodes.find((n) => n.id === pick) ?? null;
  const near = useMemo(() => {
    if (!pick || !data) return null;
    const s = new Set([pick]);
    for (const e of data.edges) {
      if (e.a === pick) s.add(e.b);
      if (e.b === pick) s.add(e.a);
    }
    return s;
  }, [pick, data]);

  async function forget(n: BrainNode) {
    play("freeze");
    try {
      const d = await api.brainForget(n.id);
      setPick(null);
      setAsk(false);
      setLeaving(n.id); // 先缩没，再从数据里拿掉
      setTimeout(() => {
        setData(d);
        setLeaving(null);
        setT(d.days);
      }, 420);
    } catch {
      setAsk(false);
    }
  }

  // ---- 拖动 / 双指缩放（只动外层 g 的 transform） ----
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  function onDown(e: React.PointerEvent) {
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = 0;
  }
  function onMove(e: React.PointerEvent) {
    const prev = ptrs.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    if (ptrs.current.size === 1) {
      moved.current += Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y);
      // 真拖起来了才捕获指针（一按下就捕获，点节点的 click 会落到 svg 上）
      if (moved.current > 6) (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      setView((v) => ({ ...v, x: v.x + cur.x - prev.x, y: v.y + cur.y - prev.y }));
    } else if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.entries()].map(([id, p]) => (id === e.pointerId ? cur : p));
      const [a0, b0] = [...ptrs.current.values()];
      const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y), d1 = Math.hypot(a.x - b.x, a.y - b.y);
      moved.current += 10;
      if (d0 > 0) setView((v) => ({ ...v, k: Math.max(0.6, Math.min(2.6, v.k * (d1 / d0))) }));
    }
    ptrs.current.set(e.pointerId, cur);
  }
  function onUp(e: React.PointerEvent) {
    ptrs.current.delete(e.pointerId);
  }
  function onWheel(e: React.WheelEvent) {
    const k = Math.max(0.6, Math.min(2.6, view.k * (e.deltaY > 0 ? 0.9 : 1.1)));
    // 以鼠标位置为中心缩放
    const cx = e.clientX, cy = e.clientY;
    setView((v) => ({ k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k }));
  }
  const panned = view.k !== 1 || view.x !== 0 || view.y !== 0;

  // 泡泡长成整屏：inset 圆角矩形从泡泡那一块撑开
  const ins = (r: Rect, rad: number) =>
    `inset(${r.y}px ${Math.max(0, vw.w - r.x - r.w)}px ${Math.max(0, vw.h - r.y - r.h)}px ${r.x}px round ${rad}px)`;
  const full = { x: 0, y: 0, w: vw.w, h: vw.h };

  const node = (
    <motion.div
      className={`br${wide ? "" : " narrow"}`}
      role="dialog"
      aria-label="看山的大脑"
      initial={{ clipPath: ins(from, 18) }}
      animate={{ clipPath: ins(full, 0), transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [ins(full, 0), ins(from, 18)], transition: { duration: 0.42, ease: [0.5, 0, 0.75, 0.4] } }}
      transition={{ duration: 0.72, ease: [0.6, 0, 0.25, 1] }}
    >
      <div className="br-bg" aria-hidden>
        <i className="br-grid" />
        <i className="br-glow" />
      </div>
      {/* 泡泡是白的：撑开的前半段还是那片白，慢慢沉成脑子里的深色（同一个东西变过去，不是换了一屏） */}
      <motion.i
        className="br-white"
        aria-hidden
        initial={{ opacity: 1 }}
        animate={{ opacity: 0 }}
        exit={{ opacity: 1, transition: { duration: 0.3, ease: "easeIn" } }}
        transition={{ duration: 0.55, delay: 0.22, ease: "easeOut" }}
      />
      {/* 泡泡的虚线边留在屏幕边上：你还在那个泡泡里 */}
      <motion.i className="br-rim" aria-hidden initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.5, duration: 0.6 }} />

      <motion.b className="br-giant" aria-hidden initial={{ x: -80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.35 }}>
        他记得的
      </motion.b>
      <motion.span className="br-foot" aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }}>
        INSIDE HIS HEAD
      </motion.span>

      <header className="br-top">
        <motion.button
          type="button"
          className="br-close slant"
          onClick={onClose}
          whileTap={{ scale: 0.92 }}
          initial={{ x: -30, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.3 }}
        >
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </motion.button>
        {data && (
          <div className="br-stats">
            {[
              ["课", data.nodes.filter((n) => n.kind === "lesson" && shown(n)).length],
              ["词", data.nodes.filter((n) => n.kind === "word" && shown(n)).length],
              ["认识", data.nodes.filter((n) => n.kind === "person" && !n.you && shown(n)).length],
            ].map(([k, v], i) => (
              <motion.span
                key={k}
                className="br-stat slant"
                initial={{ y: -30, opacity: 0, rotate: -6 }}
                animate={{ y: 0, opacity: 1, rotate: i % 2 ? 2 : -3 }}
                transition={{ ...spring.pop, delay: 0.45 + i * 0.07 }}
              >
                <b>{v}</b>
                {k}
              </motion.span>
            ))}
          </div>
        )}
      </header>

      {err && <p className="br-err">他脑子里有点乱，过一会儿再来看。</p>}

      {data && pos && fit && (
        <svg
          className={`br-net${pick ? " picking" : ""}`}
          width={vw.w}
          height={vw.h}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={onUp}
          onWheel={onWheel}
          onClick={(e) => {
            if (e.target === e.currentTarget && moved.current < 6) setPick(null);
          }}
        >
          <defs>
            <clipPath id="br-round">
              <circle r="1" />
            </clipPath>
            <linearGradient id="br-ice" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.55" stopColor="#d7ecff" />
              <stop offset="1" stopColor="#8cc4ff" />
            </linearGradient>
          </defs>
          <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            {/* 连线 */}
            <g className="br-edges">
              {data.edges.map((e) => {
                const na = data.nodes.find((n) => n.id === e.a), nb = data.nodes.find((n) => n.id === e.b);
                if (!na || !nb) return null;
                const on = shown(na) && shown(nb);
                const a = at(e.a), b = at(e.b);
                const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.12, my = (a.y + b.y) / 2 - (b.x - a.x) * 0.12;
                const dim = near && !(near.has(e.a) && near.has(e.b));
                return (
                  <motion.path
                    key={e.a + ">" + e.b}
                    className={`br-edge ${e.kind}${dim ? " dim" : ""}`}
                    d={`M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`}
                    initial={false}
                    animate={{ pathLength: on ? 1 : 0, opacity: on ? 1 : 0 }}
                    transition={{ duration: 0.6, ease: [0.3, 0, 0.2, 1] }}
                  />
                );
              })}
            </g>
            {/* 节点 */}
            {data.nodes.map((n) => {
              const p = at(n.id);
              const on = shown(n);
              const dim = near && !near.has(n.id);
              return (
                <motion.g
                  key={n.id}
                  className={`br-node ${n.kind}${n.level ? " " + n.level : ""}${n.fresh && !playing ? " fresh" : ""}${dim ? " dim" : ""}${pick === n.id ? " on" : ""}`}
                  style={{ x: p.x, y: p.y }}
                  initial={false}
                  animate={{ scale: on ? 1 : 0, opacity: on ? (dim ? 0.28 : 1) : 0 }}
                  transition={on ? spring.pop : { duration: 0.2 }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (moved.current > 6 || n.kind === "self") return;
                    play("select");
                    setAsk(false);
                    setPick(pick === n.id ? null : n.id);
                  }}
                >
                  <NodeArt n={n} s={base} />
                </motion.g>
              );
            })}
          </g>
        </svg>
      )}

      {/* 他自己（中间那颗）旁边冒一句：刚记住的 */}
      <AnimatePresence>
        {said && data && fit && !pick && (
          <motion.p
            className="br-say"
            style={{ left: Math.min(at("me").x * view.k + view.x + base * 1.1, vw.w - 150), top: at("me").y * view.k + view.y + base * 0.75 }}
            initial={{ opacity: 0, scale: 0.4, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={spring.pop}
          >
            ……我记住了。
          </motion.p>
        )}
      </AnimatePresence>

      {/* 时间轴：斜着的一条，拖动回到那一天 */}
      {data && (
        <motion.footer
          className="br-time"
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.5 }}
        >
          <button type="button" className="br-play slant" onClick={() => { play("tap"); replay(); }} aria-label="从第一天看">
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
              <path d="M3 1.8v8.4L10 6z" fill="currentColor" />
            </svg>
            从第一天
          </button>
          <div className="br-track">
            <input
              type="range"
              min={1}
              max={Math.max(1, data.days)}
              step={0.01}
              value={t}
              aria-label="第几天"
              onChange={(e) => {
                cancelAnimationFrame(raf.current);
                setPlaying(false);
                setT(+e.target.value);
              }}
              onPointerUp={() => setT(Math.round(t))}
            />
            <div className="br-ticks" aria-hidden>
              {Array.from({ length: data.days }, (_, i) => (
                <i key={i} className={i + 1 <= day ? "on" : ""} style={{ left: `${data.days > 1 ? (i / (data.days - 1)) * 100 : 50}%` }} />
              ))}
            </div>
          </div>
          <b className="br-day">
            第<span>{cnNum(day)}</span>天
          </b>
          {panned && (
            <button type="button" className="br-reset" onClick={() => setView({ x: 0, y: 0, k: 1 })}>
              摆回来
            </button>
          )}
        </motion.footer>
      )}

      <Guide id="brain" when={!!data && !playing && t > 1} />

      {/* 点开一个点 */}
      <AnimatePresence>
        {picked && data && (
          <motion.aside
            key={picked.id}
            className={`br-card ${picked.kind}`}
            initial={wide ? { x: 60, opacity: 0, rotate: 3 } : { y: 60, opacity: 0 }}
            animate={wide ? { x: 0, opacity: 1, rotate: -1.5 } : { y: 0, opacity: 1 }}
            exit={wide ? { x: 60, opacity: 0 } : { y: 60, opacity: 0, transition: { duration: 0.18 } }}
            transition={spring.swing}
          >
            <span className="br-kind slant">{KIND[picked.kind]}</span>
            <h3>{picked.label}</h3>
            {picked.sub && <p className="br-sub">{picked.sub}</p>}
            <p className="br-when">第 {dayN(data.first, picked.day)} 天记住的</p>
            {picked.kind === "lesson" && (
              <>
                <div className="br-r" aria-label={picked.level_name}>
                  <i style={{ width: `${Math.round((picked.r ?? 1) * 100)}%` }} />
                </div>
                <p className="br-lv">{picked.level_name}</p>
                {picked.quote && <blockquote>你当时说：{picked.quote}</blockquote>}
              </>
            )}
            {picked.kind === "word" && <p className="br-who">{whoTaught(data, picked.id)}</p>}
            {picked.url && (
              <a className="br-link" href={picked.url} target="_blank" rel="noreferrer">
                去知乎看他写的
              </a>
            )}
            {picked.deletable && !ask && (
              <button type="button" className="br-forget" onClick={() => setAsk(true)}>
                让他忘掉
              </button>
            )}
            {picked.deletable && ask && (
              <div className="br-ask">
                <span>{picked.kind === "lesson" ? "本子里那一页也会一起划掉。" : "他就不记得这个了。"}</span>
                <button type="button" className="br-yes" onClick={() => forget(picked)}>
                  忘掉
                </button>
                <button type="button" className="br-no" onClick={() => setAsk(false)}>
                  算了
                </button>
              </div>
            )}
          </motion.aside>
        )}
      </AnimatePresence>
    </motion.div>
  );
  return createPortal(node, document.body);
}

const KIND: Record<BrainNode["kind"], string> = {
  self: "他自己",
  memory: "最早的记忆",
  lesson: "你教会的",
  word: "会说的词",
  person: "认识的",
  you: "关于你",
};

function whoTaught(d: BrainData, id: string) {
  const e = d.edges.find((x) => x.b === id && x.kind === "taught");
  const by = e && d.nodes.find((n) => n.id === e.a);
  if (!by) return "";
  return by.you ? "你教的" : `${by.label} 教的`;
}

function NodeArt({ n, s }: { n: BrainNode; s: number }) {
  switch (n.kind) {
    case "self":
      return (
        <>
          <circle className="br-halo" r={s * 1.25} />
          <circle className="br-me-ring" r={s * 0.98} />
          <image href="/kanshan/idle.png" x={-s * 0.78} y={-s * 0.86} width={s * 1.56} height={s * 1.56} preserveAspectRatio="xMidYMid meet" />
        </>
      );
    case "lesson": {
      const img = itemImg(n);
      const r = s * 0.78;
      return (
        <>
          <polygon className="br-cry" points={crystal(n.id, r)} />
          <polygon className="br-cry-face" points={crystal(n.id + "f", r * 0.62)} />
          {img && <image href={img} x={-r * 0.7} y={-r * 0.76} width={r * 1.4} height={r * 1.4} preserveAspectRatio="xMidYMid meet" />}
          <foreignObject x={-s * 1.6} y={r * 0.92} width={s * 3.2} height={s * 1.2}>
            <p className="br-lab">{n.label}</p>
          </foreignObject>
        </>
      );
    }
    case "word": {
      const w = wordW(n, s);
      return (
        <g transform={`rotate(${(n.id.length % 7) - 3})`}>
          <rect className="br-word" x={-w / 2} y={-s * 0.42} width={w} height={s * 0.84} rx={s * 0.42} />
          <text className="br-wt" y={n.sub ? -s * 0.02 : s * 0.12} fontSize={s * 0.36}>
            {n.label}
          </text>
          {n.sub && (
            <text className="br-wz" y={s * 0.3} fontSize={s * 0.22}>
              {n.sub}
            </text>
          )}
        </g>
      );
    }
    case "person": {
      const r = n.you ? s * 0.66 : s * 0.6;
      return (
        <>
          <circle className={`br-pr${n.url ? " zh" : ""}${n.you ? " you" : ""}`} r={r} />
          {n.img ? (
            <g style={{ clipPath: `circle(${r - 3}px at 0 0)` }}>
              <image href={n.img} x={-r * 0.86} y={-r * 0.86} width={r * 1.72} height={r * 1.72} preserveAspectRatio="xMidYMid meet" />
            </g>
          ) : (
            <text className="br-pc" y={r * 0.36} fontSize={r * 1.0}>
              {n.you ? "你" : n.label.slice(0, 1)}
            </text>
          )}
          <text className="br-pn" y={r + s * 0.34} fontSize={s * 0.26}>
            {n.you ? n.label : n.label}
          </text>
        </>
      );
    }
    case "you": {
      const w = youW(n, s);
      return (
        <g transform="rotate(-4)">
          <path className="br-you" d={`M${-w / 2},${-s * 0.36} L${w / 2 - s * 0.2},${-s * 0.42} L${w / 2},${s * 0.36} L${-w / 2 + s * 0.16},${s * 0.42}Z`} />
          <text className="br-yt" y={s * 0.1} fontSize={s * 0.3}>
            {n.label}
          </text>
        </g>
      );
    }
    case "memory":
      return (
        <>
          <path className="br-flake" d={`M0,${-s * 0.32}V${s * 0.32}M${-s * 0.28},${-s * 0.16}L${s * 0.28},${s * 0.16}M${-s * 0.28},${s * 0.16}L${s * 0.28},${-s * 0.16}`} />
          <foreignObject x={-s * 1.9} y={s * 0.36} width={s * 3.8} height={s * 1.1}>
            <p className="br-mem">{n.label}</p>
          </foreignObject>
        </>
      );
  }
}
