import { memo, useEffect, useMemo, useRef } from "react";

/**
 * 雾海海图的海面（2026-11-27 用户："背景也跟着一起动"、"画好一点，像真的那样，现在太简陋"）。
 * 从上往下看的一片海，跟海图一起滚：
 *   静止层（一张 SVG，只画一次）：深浅水域色块、洋流、浮冰 / 冰山（顶面 + 侧面 + 切面高光 + 水圈）、
 *     出发的冰架、航线特有的东西（窄水道两边冰崖、群岛、风暴带白浪、浓雾区的雾墙）、大家伙那片旋涡。
 *   动的层（各自一个合成层，只动 transform / opacity）：两层浪花错相位晃、月光反光闪、雾带横移、风暴的雨。
 *   视差层：大块云影，滚动时只走 0.35 倍，看着在更远的地方。
 *   前面的雾：还没漂到的层慢慢变浓（杀戮尖塔看不清前面的意思），漂过去就散。
 * 手机：不加 filter / blur，元素数按面积封顶。
 */

type Pt = { x: number; y: number };
const PAL = [
  // 浮冰海：知乎蓝 + 青
  { deep: "#0b1a6e", mid: "#1428c8", hi: "#1772f6", shine: "#3fd8ff", top: "#eef9ff", side: "#9fd6ff", shade: "#0a1254", rock: "#142060", cloud: "#050a2e", fog: "223,247,255" },
  // 北海：深蓝灰，冷
  { deep: "#0a1236", mid: "#1d3284", hi: "#2b4fb0", shine: "#8fb8ff", top: "#e2eaff", side: "#8ea4d8", shade: "#060c28", rock: "#1a2248", cloud: "#03061c", fog: "210,224,255" },
  // 雾湾：暮色紫 + 橙
  { deep: "#1d1240", mid: "#34338c", hi: "#4b4fb8", shine: "#ffb37a", top: "#ffeedd", side: "#d9a08c", shade: "#120a2a", rock: "#2a1c58", cloud: "#0c0620", fog: "255,228,214" },
  // 雾心（隐藏）：发白的雾、金色的光
  { deep: "#33386f", mid: "#5d66b8", hi: "#97a4f4", shine: "#ffe08a", top: "#ffffff", side: "#d7dcff", shade: "#1c2050", rock: "#2b2f6a", cloud: "#10132e", fog: "255,250,235" },
  // 雾的另一边（隐藏）：几乎是黑的海，冷灰的冰，一点红
  { deep: "#04060f", mid: "#0d1a2a", hi: "#16324a", shine: "#e4573d", top: "#c9d6e2", side: "#5d7184", shade: "#000000", rock: "#0a1018", cloud: "#000000", fog: "170,190,210" },
];

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}
function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
const f1 = (n: number) => n.toFixed(1);
function poly(pts: Pt[]) {
  return `M${pts.map((p) => `${f1(p.x)},${f1(p.y)}`).join("L")}Z`;
}
function blob(r: () => number, cx: number, cy: number, rx: number, ry: number, n = 8, jag = 0.28): Pt[] {
  const off = r() * Math.PI * 2;
  return Array.from({ length: n }, (_, k) => {
    const a = off + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.4;
    const m = 1 - jag / 2 + r() * jag;
    return { x: cx + Math.cos(a) * rx * m, y: cy + Math.sin(a) * ry * m };
  });
}

/** 一块浮冰 / 冰山：侧面（往下错开）→ 顶面 → 一刀切面高光 → 水圈 */
function Ice({ pts, h, c, ring = true }: { pts: Pt[]; h: number; c: (typeof PAL)[number]; ring?: boolean }) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const down = pts.map((p) => ({ x: p.x + h * 0.25, y: p.y + h }));
  const ringPts = pts.map((p) => ({ x: cx + (p.x - cx) * 1.22 + h * 0.2, y: cy + (p.y - cy) * 1.22 + h * 0.8 }));
  const i = pts.length;
  const facet = [pts[0], pts[1], pts[2 % i], { x: cx, y: cy }];
  const facet2 = [pts[Math.floor(i / 2)], pts[Math.floor(i / 2) + 1], { x: cx, y: cy }];
  return (
    <g>
      {ring && <path d={poly(ringPts)} fill={c.shine} opacity={0.16} />}
      <path d={poly(down.map((p) => ({ x: p.x + h * 0.5, y: p.y + h * 0.6 })))} fill={c.shade} opacity={0.5} />
      <path d={poly(down)} fill={c.side} />
      <path d={poly(pts.map((p) => ({ x: p.x + h * 0.12, y: p.y + h * 0.5 })))} fill={c.side} />
      <path d={poly(pts)} fill={c.top} />
      <path d={poly(facet)} fill="#fff" opacity={0.55} />
      <path d={poly(facet2)} fill={c.side} opacity={0.35} />
    </g>
  );
}

type Props = {
  act: number;
  layout: string;
  width: number; // 整个屏幕宽
  height: number; // 海图总高
  mapW: number; // 节点那一列的宽（居中）
  top: number; // 出发点 y
  row: number;
  floors: number;
  nodes: Pt[]; // 节点位置（已经加上居中偏移）
  aheadY: number; // 从这一行往下是雾
  scroller: React.RefObject<HTMLDivElement | null>;
};

function FogChartImpl({ act, layout, width, height, mapW, top, row, floors, nodes, aheadY, scroller }: Props) {
  const c = PAL[act] ?? PAL[0];
  const W = Math.max(320, width);
  const H = height;
  const off = (W - mapW) / 2;
  const para = useRef<HTMLDivElement>(null);

  // 视差：云影只走 0.35 倍（rAF 节流，直接写 transform，不走 React）
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const on = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (para.current) para.current.style.transform = `translate3d(0, ${(el.scrollTop * 0.35).toFixed(1)}px, 0)`;
      });
    };
    el.addEventListener("scroll", on, { passive: true });
    on();
    return () => {
      el.removeEventListener("scroll", on);
      cancelAnimationFrame(raf);
    };
  }, [scroller]);

  const art = useMemo(() => {
    const r = rng(hash(`${act}:${layout}:${Math.round(W / 80)}`));
    const near = (x: number, y: number, d: number) => nodes.some((p) => Math.hypot(p.x - x, p.y - y) < d);
    const area = (W * H) / 1e5;
    const boss = { x: W / 2, y: top + (floors + 1) * row + 40 };

    // 深浅水域：几大块浅水 + 一圈更浅的
    const shallows: string[] = [];
    const shallows2: string[] = [];
    for (let k = 0; k < Math.min(14, 4 + area * 0.5); k++) {
      const x = r() * W, y = top + r() * (H - top);
      const rx = 120 + r() * 260, ry = 60 + r() * 140;
      shallows.push(poly(blob(r, x, y, rx, ry, 9, 0.4)));
      if (r() < 0.5) shallows2.push(poly(blob(r, x + 20, y + 10, rx * 0.5, ry * 0.45, 7, 0.4)));
    }
    // 洋流：从上往下的长曲线（静止虚线）
    const currents: string[] = [];
    for (let k = 0; k < 3 + Math.round(W / 700); k++) {
      let x = r() * W;
      let d = `M${f1(x)},${f1(top - 40)}`;
      for (let y = top - 40; y < H; y += 220) {
        const nx = x + (r() - 0.5) * 220;
        d += ` Q${f1(x + (r() - 0.5) * 180)},${f1(y + 110)} ${f1(nx)},${f1(y + 220)}`;
        x = nx;
      }
      currents.push(d);
    }
    // 浮冰：避开节点；越往外越大
    const floes: { pts: Pt[]; h: number }[] = [];
    const nFloe = Math.min(70, Math.round(area * (layout === "wide" ? 3.2 : layout === "storm" ? 1.6 : 2.4)));
    for (let k = 0, tries = 0; k < nFloe && tries < nFloe * 8; tries++) {
      const x = r() * W, y = top + 40 + r() * (H - top - 120);
      const edge = Math.min(1, Math.abs(x - W / 2) / (mapW / 2 + 1));
      const s = 8 + r() * 18 + (edge > 0.9 ? r() * 30 : 0);
      if (near(x, y, 52 + s) || Math.hypot(x - boss.x, y - boss.y) < 160) continue;
      floes.push({ pts: blob(r, x, y, s * (1.2 + r() * 0.6), s * (0.7 + r() * 0.3), 6 + Math.floor(r() * 3), 0.35), h: 3 + s * 0.18 });
      k++;
    }
    // 冰山：两边大的
    const bergs: { pts: Pt[]; h: number }[] = [];
    const nBerg = layout === "narrow" ? 0 : Math.min(10, Math.round(H / 420) + (W > 900 ? 2 : 0));
    for (let k = 0, tries = 0; k < nBerg && tries < 60; tries++) {
      const left = k % 2 === 0;
      const x = left ? r() * Math.max(60, off - 30) : W - r() * Math.max(60, off - 30);
      const y = top + 120 + r() * (H - top - 260);
      const s = 34 + r() * 46;
      if (near(x, y, 70 + s)) continue;
      bergs.push({ pts: blob(r, x, y, s * 1.3, s * 0.8, 9, 0.45), h: s * 0.55 });
      k++;
    }
    // 窄水道：两边冰崖（一长条锯齿）
    const cliffs: { pts: Pt[]; h: number }[] = [];
    if (layout === "narrow") {
      for (const side of [0, 1]) {
        const inner = side === 0 ? off + mapW * 0.04 : off + mapW * 0.96;
        const outer = side === 0 ? -40 : W + 40;
        const pts: Pt[] = [{ x: outer, y: top - 60 }];
        for (let y = top - 60; y <= H + 40; y += 46 + r() * 30) pts.push({ x: inner + (side === 0 ? -1 : 1) * (10 + r() * 60), y });
        pts.push({ x: outer, y: H + 40 });
        cliffs.push({ pts: side === 0 ? pts : pts.reverse(), h: 26 });
      }
    }
    // 群岛：石头 + 雪顶 + 浅滩
    const isles: { rock: Pt[]; snow: Pt[]; shoal: Pt[] }[] = [];
    if (layout === "islands" || layout === "classic") {
      const n = layout === "islands" ? Math.min(12, 4 + Math.round(H / 260)) : 2;
      for (let k = 0, tries = 0; k < n && tries < 80; tries++) {
        const x = r() * W, y = top + 80 + r() * (H - top - 200);
        const s = 26 + r() * 40;
        if (near(x, y, 60 + s)) continue;
        isles.push({ shoal: blob(r, x, y + 6, s * 1.7, s * 1.1, 9, 0.3), rock: blob(r, x, y, s * 1.2, s * 0.8, 8, 0.4), snow: blob(r, x - s * 0.15, y - s * 0.2, s * 0.7, s * 0.4, 6, 0.4) });
        k++;
      }
    }
    // 浪花（两层，动）
    const waves = [[], []] as string[][];
    const nWave = Math.min(260, Math.round(area * (layout === "storm" ? 12 : 6)));
    for (let k = 0; k < nWave; k++) {
      const x = r() * W, y = top - 20 + r() * (H - top);
      if (near(x, y, 36)) continue;
      const w = 10 + r() * 16;
      waves[k % 2].push(`M${f1(x)},${f1(y)}q${f1(w / 2)},${f1(-4 - r() * 3)} ${f1(w)},0`);
    }
    // 月光反光：一串横向小亮条
    const glints: string[] = [];
    const gx = W * (0.2 + r() * 0.6);
    for (let k = 0; k < 18; k++) {
      const y = top + 60 + k * ((H - top) / 18) + r() * 30;
      const w = 30 + r() * 70;
      const x = gx + (r() - 0.5) * 120;
      if (!near(x, y, 40)) glints.push(`M${f1(x - w / 2)},${f1(y)}h${f1(w)}`);
    }
    // 云影（视差层）
    const clouds = Array.from({ length: Math.min(10, 3 + Math.round(area * 0.35)) }, () =>
      poly(blob(r, r() * W, r() * H * 0.8, 160 + r() * 240, 60 + r() * 80, 10, 0.3)),
    );
    // 雾带（横移）：浓雾区多、风暴带少
    const nFog = layout === "fog" ? 9 : layout === "storm" ? 3 : 5;
    const fogs = Array.from({ length: nFog }, (_, k) => ({ y: top + 60 + (k + r() * 0.6) * ((H - top) / nFog), h: 40 + r() * 70, o: (layout === "fog" ? 0.13 : 0.07) + r() * 0.05, d: 30 + r() * 30, rev: k % 2 === 1 }));
    // 出发的冰架（最上面一条锯齿大冰）
    const shelf: Pt[] = [{ x: -40, y: -40 }, { x: W + 40, y: -40 }];
    for (let x = W + 40; x >= -40; x -= 50 + r() * 50) shelf.push({ x, y: top - 92 + (r() - 0.5) * 30 - (Math.abs(x - W / 2) < 90 ? -40 : 0) });
    return { shallows, shallows2, currents, floes, bergs, cliffs, isles, waves, glints, clouds, fogs, shelf, boss };
  }, [act, layout, W, H, mapW, top, row, floors, nodes, off]);

  return (
    <div className={`fc fc-${layout} fc-act${act}`} style={{ height: H }} aria-hidden>
      <div className="fc-para" ref={para}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          {art.clouds.map((d, i) => (
            <path key={i} d={d} fill={c.cloud} opacity={0.28} />
          ))}
        </svg>
      </div>
      <svg className="fc-base" width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <rect width={W} height={H} fill={c.deep} />
        {art.shallows.map((d, i) => (
          <path key={i} d={d} fill={c.mid} />
        ))}
        {art.shallows2.map((d, i) => (
          <path key={i} d={d} fill={c.hi} opacity={0.7} />
        ))}
        {art.currents.map((d, i) => (
          <path key={i} d={d} fill="none" stroke={c.shine} strokeOpacity={0.14} strokeWidth={10} strokeDasharray="40 26" strokeLinecap="round" />
        ))}
        {/* 大家伙那片：一圈圈暗水 */}
        <g opacity={0.9}>
          {[300, 230, 165, 105].map((rr, i) => (
            <ellipse key={rr} cx={art.boss.x} cy={art.boss.y} rx={rr} ry={rr * 0.55} fill={i % 2 ? c.deep : c.shade} opacity={0.35 + i * 0.12} />
          ))}
        </g>
        {art.isles.map((s, i) => (
          <g key={i}>
            <path d={poly(s.shoal)} fill={c.hi} opacity={0.55} />
            <path d={poly(s.rock.map((p) => ({ x: p.x + 4, y: p.y + 10 })))} fill={c.shade} opacity={0.6} />
            <path d={poly(s.rock)} fill={c.rock} />
            <path d={poly(s.snow)} fill={c.top} />
          </g>
        ))}
        {art.floes.map((f, i) => (
          <Ice key={i} pts={f.pts} h={f.h} c={c} />
        ))}
        {art.bergs.map((f, i) => (
          <Ice key={i} pts={f.pts} h={f.h} c={c} />
        ))}
        {art.cliffs.map((f, i) => (
          <Ice key={i} pts={f.pts} h={f.h} c={c} ring={false} />
        ))}
        <Ice pts={art.shelf} h={18} c={c} ring={false} />
      </svg>
      <svg className="fc-glint" width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <path d={art.glints.join("")} stroke={c.shine} strokeWidth={3} strokeLinecap="round" opacity={0.5} />
      </svg>
      {art.waves.map((ws, i) => (
        <svg key={i} className={`fc-wave w${i}`} width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          <path d={ws.join("")} fill="none" stroke={layout === "storm" ? "#fff" : c.shine} strokeOpacity={layout === "storm" ? 0.55 : 0.4} strokeWidth={2.4} strokeLinecap="round" />
        </svg>
      ))}
      {art.fogs.map((f, i) => (
        <i
          key={i}
          className={`fc-fog${f.rev ? " rev" : ""}`}
          style={{ top: f.y, height: f.h, opacity: f.o, animationDuration: `${f.d}s`, background: `rgb(${c.fog})` }}
        />
      ))}
      {layout === "storm" && <i className="fc-rain" />}
      {/* 前面的雾：还没漂到的地方越往下越浓 */}
      <i
        className="fc-ahead"
        style={{ top: aheadY, background: `linear-gradient(rgba(${c.fog},0), rgba(${c.fog},0.1) 140px, rgba(${c.fog},0.2) 480px)` }}
      />
    </div>
  );
}

const FogChart = memo(FogChartImpl);
export default FogChart;
