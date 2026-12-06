/**
 * 问题街的场景（平面色块 + 深色描边）。用户 11-28："场景太一成不变、没有随机性""背景很多东西飞起来了不着地"。
 * - 路按路程分段，每段随机一个区：雪原 / 冰屋村 / 针叶林 / 冰湖 / 海边 / 温泉；区开头路边立木牌。
 * - 中景雪丘是高度函数 hy(x)（两端回到基线，块与块接得上），东西一律摆在 hy(px) 上、往下沉一点，绝不悬空。
 * - 路边的东西都站在地线 y 上；冰湖的冰缝、温泉池画在路面那一条里。
 */

const INK = "#0b1254";

export function rnd(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export const ZONES = ["field", "village", "forest", "lake", "coast", "spring"] as const;
export type Zone = (typeof ZONES)[number];
export const ZONE_NAME: Record<Zone, string> = { field: "雪原", village: "冰屋村", forest: "针叶林", lake: "冰湖", coast: "海边", spring: "温泉" };
/** 一个区多长（路上的像素，乘 u） */
export const ZLEN = 3000;
/** 六段一轮，每轮随机洗牌：六种都会走到，顺序每次不一样，相邻两段不重样 */
function bag(b: number): number[] {
  const r = rnd(b * 131 + 7);
  const p = [0, 1, 2, 3, 4, 5];
  for (let k = 5; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [p[k], p[j]] = [p[j], p[k]];
  }
  const prevLast = b === 0 ? 0 : bag(b - 1)[5]; // 第一轮前面是开头的雪原
  if (p[0] === prevLast) [p[0], p[1]] = [p[1], p[0]];
  return p;
}
/** 第几段是什么区；第 0 段固定雪原 */
export function zoneOfSeg(seg: number): Zone {
  if (seg <= 0) return "field";
  return ZONES[bag(Math.floor((seg - 1) / 6))[(seg - 1) % 6]];
}
export const segAt = (roadX: number, u: number) => Math.floor(roadX / (ZLEN * u));
export const zoneAt = (roadX: number, u: number) => zoneOfSeg(segAt(roadX, u));
/** 每段的天气（随机）：小雪 / 大雪 / 晴 / 起雾 */
export function weatherOfSeg(seg: number): "light" | "heavy" | "clear" | "fog" {
  const t = rnd(seg * 53 + 7)();
  return t < 0.4 ? "light" : t < 0.62 ? "heavy" : t < 0.84 ? "clear" : "fog";
}

// ---------- 小物件（原点 = 落地点） ----------
function Pine({ s = 1, snow = true }: { s?: number; snow?: boolean }) {
  return (
    <g transform={`scale(${s})`}>
      <path d="M-3,2 V-10 H3 V2Z" fill="#7a5236" stroke={INK} strokeWidth="2" />
      <path d="M-20,-8 L0,-48 L20,-8 Z M-15,-28 L0,-62 L15,-28Z" fill="#2c6b78" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      {snow && <path d="M-9,-42 Q0,-50 9,-42 M-12,-20 Q0,-28 12,-20" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" />}
    </g>
  );
}
function Igloo({ s = 1 }: { s?: number }) {
  return (
    <g transform={`scale(${s})`}>
      <path d="M-34,2 A34,32 0 0 1 34,2 Z" fill="#f4f8ff" stroke={INK} strokeWidth="2.5" />
      <path d="M-10,2 A10,13 0 0 1 10,2 Z" fill="#3546a8" stroke={INK} strokeWidth="2" />
      <path d="M-24,-13 H24 M-31,-5 H31 M-14,-23 H14 M-6,-13 V-23 M10,-5 V-13 M-18,-5 V-13" stroke={INK} strokeOpacity="0.3" strokeWidth="1.5" />
    </g>
  );
}
function Flag({ s = 1 }: { s?: number }) {
  return (
    <g transform={`scale(${s})`}>
      <path d="M0,2 V-46" stroke={INK} strokeWidth="3" />
      <path d="M0,-46 L26,-38 L0,-30 Z" fill="#1772f6" stroke={INK} strokeWidth="2" />
    </g>
  );
}
function Rock({ s = 1 }: { s?: number }) {
  return (
    <g transform={`scale(${s})`}>
      <path d="M-18,3 L-14,-10 L-2,-16 L12,-12 L18,3Z" fill="#8a93b8" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M-12,-9 L-2,-14 L10,-11" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" />
    </g>
  );
}
function Hut({ s = 1 }: { s?: number }) {
  // 冰钓小屋
  return (
    <g transform={`scale(${s})`}>
      <path d="M-20,2 V-24 H20 V2Z" fill="#c8553d" stroke={INK} strokeWidth="2.5" />
      <path d="M-24,-24 L0,-40 L24,-24Z" fill="#fff" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="-6" y="-14" width="12" height="16" fill="#3b2a4d" stroke={INK} strokeWidth="2" />
      <path d="M12,-30 V-46" stroke={INK} strokeWidth="2.5" />
    </g>
  );
}
function Steam({ s = 1, d = 0 }: { s?: number; d?: number }) {
  return (
    <g transform={`scale(${s})`} className="st-steam" style={{ animationDelay: `${d}s` }}>
      <path d="M-10,-6 q-8,-12 2,-22 q10,-10 0,-24 M8,-8 q-6,-10 2,-18 q8,-8 0,-18" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.85" />
    </g>
  );
}

// ---------- 中景 ----------
export function Mid({ i, x, tw, y, u, zone, prev, next }: { i: number; x: number; tw: number; y: number; u: number; zone: Zone; prev: Zone; next: Zone }) {
  const r = rnd(i * 13 + 5);
  // 高度函数：两段正弦，两端回到 y（左右两块接得上）
  const amp = zone === "lake" || zone === "coast" ? 4 + r() * 4 : zone === "village" ? 14 + r() * 20 : 24 + r() * 46;
  const amp2 = amp * (r() * 0.5 - 0.25);
  const hy = (px: number) => y - u * (amp * Math.sin((Math.PI * px) / tw) + amp2 * Math.sin((2 * Math.PI * px) / tw));
  const N = 24;
  let d = `M0,${hy(0)}`;
  for (let k = 1; k <= N; k++) d += ` L${((tw * k) / N).toFixed(1)},${hy((tw * k) / N).toFixed(1)}`;
  const top = d; // 只描上沿：块的左右两条竖边不描，不然接缝处会多出一道竖线
  d += ` L${tw},${y + 70 * u} L0,${y + 70 * u}Z`;
  const at = (px: number, sink = 3) => `translate(${px},${hy(px) + sink * u})`;
  const items: JSX.Element[] = [];
  const add = (el: JSX.Element) => items.push(el);
  let k = 0;
  if (zone === "forest") {
    const n = 4 + Math.floor(r() * 4);
    for (let q = 0; q < n; q++) {
      const px = tw * ((q + 0.2 + r() * 0.6) / n);
      add(<g key={k++} transform={`${at(px, 4)} scale(${u})`}><Pine s={0.7 + r() * 0.7} /></g>);
    }
  } else if (zone === "village") {
    const n = 1 + Math.floor(r() * 3);
    for (let q = 0; q < n; q++) {
      const px = tw * ((q + 0.25 + r() * 0.5) / n);
      add(<g key={k++} transform={`${at(px, 3)} scale(${u})`}><Igloo s={0.6 + r() * 0.5} /></g>);
    }
    if (r() < 0.7) {
      // 彩旗绳：两根杆都插在雪丘上，绳子挂在中间
      const a = tw * (0.1 + r() * 0.2), b = a + tw * (0.3 + r() * 0.3);
      const ya = hy(a) - 52 * u, yb = hy(b) - 52 * u;
      add(
        <g key={k++}>
          <path d={`M${a},${hy(a) + 3 * u} V${ya} M${b},${hy(b) + 3 * u} V${yb}`} stroke={INK} strokeWidth={3 * u} />
          <path d={`M${a},${ya} Q${(a + b) / 2},${(ya + yb) / 2 + 26 * u} ${b},${yb}`} stroke={INK} strokeWidth={1.5 * u} fill="none" />
          {Array.from({ length: 7 }, (_, q) => {
            const t = (q + 1) / 8, fx = a + (b - a) * t, fy = (1 - t) * (1 - t) * ya + 2 * (1 - t) * t * ((ya + yb) / 2 + 26 * u) + t * t * yb;
            return <path key={q} d={`M${fx - 6 * u},${fy} L${fx + 6 * u},${fy} L${fx},${fy + 12 * u}Z`} fill={q % 2 ? "#f77a31" : "#1772f6"} stroke={INK} strokeWidth={1.2 * u} />;
          })}
        </g>,
      );
    }
  } else if (zone === "lake") {
    // 平平的冰面，带几道反光；偶尔一座冰钓小屋
    add(<path key={k++} d={`M0,${y - 2 * u} H${tw}`} stroke="#fff" strokeWidth={5 * u} opacity="0.7" />);
    for (let q = 0; q < 3; q++) {
      const px = r() * tw;
      add(<path key={k++} d={`M${px},${hy(px) + 12 * u} l${40 * u},${-4 * u}`} stroke="#fff" strokeWidth={3 * u} strokeLinecap="round" opacity="0.8" />);
    }
    if (r() < 0.6) add(<g key={k++} transform={`${at(tw * (0.2 + r() * 0.6), 3)} scale(${u * (0.7 + r() * 0.3)})`}><Hut /></g>);
  } else if (zone === "coast") {
    // 一条海：冰山的底边压在水线上，前面再盖一层水，看起来是浮在海里
    const sea = y - 30 * u;
    // 跟不是海边的块相接的一头，海面斜着收到地线上（不然一块方方的海突然冒出来）
    const l0 = prev === "coast" ? 0 : 90 * u, r0 = next === "coast" ? tw : tw - 90 * u;
    const seaTop = `M0,${prev === "coast" ? sea : y} L${l0},${sea} L${r0},${sea} L${tw},${next === "coast" ? sea : y}`;
    add(<path key={k++} d={`${seaTop} L${tw},${y + 4 * u} L0,${y + 4 * u}Z`} fill="#3b6fd4" />);
    add(<path key={k++} d={seaTop} fill="none" stroke={INK} strokeWidth={2 * u} strokeLinejoin="round" />);
    const n = 1 + Math.floor(r() * 2);
    for (let q = 0; q < n; q++) {
      const w0 = (40 + r() * 50) * u, h0 = (34 + r() * 50) * u;
      const cx = Math.min(r0 - w0, Math.max(l0 + w0, tw * ((q + 0.3 + r() * 0.4) / n)));
      add(<path key={k++} d={`M${cx - w0},${sea + 8 * u} L${cx - w0 * 0.6},${sea - h0 * 0.6} L${cx - w0 * 0.1},${sea - h0} L${cx + w0 * 0.5},${sea - h0 * 0.5} L${cx + w0},${sea + 8 * u}Z`} fill="#eaf6ff" stroke={INK} strokeWidth={2.5 * u} strokeLinejoin="round" />);
      add(<path key={k++} d={`M${cx - w0 * 0.1},${sea - h0} L${cx + w0 * 0.1},${sea + 6 * u}`} stroke="#9cc8f0" strokeWidth={3 * u} />);
    }
    add(<rect key={k++} x={l0} y={sea + 6 * u} width={r0 - l0} height={10 * u} fill="#3b6fd4" />);
    for (let q = 0; q < 4; q++) {
      const px = l0 + r() * (r0 - l0 - 16 * u);
      add(<path key={k++} d={`M${px},${sea + 14 * u} q${8 * u},${-5 * u} ${16 * u},0`} stroke="#bfe0ff" strokeWidth={2.5 * u} fill="none" strokeLinecap="round" />);
    }
  } else if (zone === "spring") {
    const px = tw * (0.3 + r() * 0.4);
    add(
      <g key={k++} transform={`${at(px, 4)} scale(${u})`}>
        <ellipse cx="0" cy="-4" rx="46" ry="10" fill="#7fd6e6" stroke={INK} strokeWidth="2.5" />
        <Steam s={1} d={r() * 2} />
        <g transform="translate(24,0)"><Steam s={0.8} d={r() * 2} /></g>
      </g>,
    );
    if (r() < 0.6) add(<g key={k++} transform={`${at(tw * 0.1, 3)} scale(${u})`}><Rock s={1.2} /></g>);
  } else {
    // 雪原：稀稀拉拉
    const t = r();
    const px = tw * (0.15 + r() * 0.7);
    if (t < 0.35) add(<g key={k++} transform={`${at(px, 3)} scale(${u})`}><Flag /></g>);
    else if (t < 0.65) add(<g key={k++} transform={`${at(px, 4)} scale(${u})`}><Pine s={0.8} /></g>);
    else if (t < 0.85) add(<g key={k++} transform={`${at(px, 4)} scale(${u})`}><Rock /></g>);
  }
  return (
    <g transform={`translate(${x},0)`}>
      {zone === "coast" ? null : (
        <>
          <path d={d} style={{ fill: "var(--mid)" }} />
          <path d={top} fill="none" stroke={INK} strokeWidth={2.5 * u} strokeLinejoin="round" />
        </>
      )}
      {items}
      {zone === "coast" && (
        <>
          <path d={`M0,${y} H${tw} V${y + 70 * u} H0Z`} style={{ fill: "var(--mid)" }} />
          <path d={`M0,${y} H${tw}`} stroke={INK} strokeWidth={2.5 * u} />
        </>
      )}
    </g>
  );
}

// ---------- 路边 ----------
function Lamp() {
  return (
    <g>
      <path d="M0,2 V-150" stroke={INK} strokeWidth="5" />
      <path d="M0,-150 Q0,-160 14,-160 H22" stroke={INK} strokeWidth="5" fill="none" />
      <rect className="st-bulb" x="14" y="-162" width="20" height="16" rx="3" stroke={INK} strokeWidth="3" />
      <circle className="st-glow" cx="24" cy="-140" r="34" fill="#ffb35c" />
    </g>
  );
}
function Sign({ ch, tilt }: { ch: string; tilt: number }) {
  return (
    <g transform={`rotate(${tilt})`}>
      <path d="M0,2 V-70" stroke={INK} strokeWidth="4" />
      <path d="M-26,-92 H30 L38,-80 L30,-68 H-26 Z" fill="#1772f6" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <text x="2" y="-73" textAnchor="middle" fontSize="17" fontWeight="900" fill="#fff">{ch}</text>
    </g>
  );
}
function Fence({ n }: { n: number }) {
  return (
    <g>
      {Array.from({ length: n }, (_, q) => (
        <g key={q} transform={`translate(${q * 26},0)`}>
          <path d="M0,2 V-34" stroke={INK} strokeWidth="4" strokeLinecap="round" />
          <path d="M-5,-34 Q0,-42 5,-34" fill="#fff" stroke={INK} strokeWidth="2" />
        </g>
      ))}
      <path d={`M0,-22 H${(n - 1) * 26}`} stroke={INK} strokeWidth="2.5" />
    </g>
  );
}
function Lump({ rr }: { rr: number }) {
  return <path d={`M${-rr * 1.6},2 Q${-rr},${-rr * 1.3} 0,${-rr * 1.1} Q${rr},${-rr * 1.4} ${rr * 1.7},2 Z`} fill="#fff" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />;
}
function Stall({ ch, c }: { ch: string; c: string }) {
  return (
    <g>
      <path d="M-34,2 V-40 M34,2 V-40" stroke={INK} strokeWidth="4" />
      <rect x="-30" y="-26" width="60" height="28" fill="#c89a6a" stroke={INK} strokeWidth="2.5" />
      <path d="M-40,-40 H40 L34,-58 H-34Z" fill={c} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M-40,-40 q10,10 20,0 q10,10 20,0 q10,10 20,0 q10,10 20,0" fill="#fff" stroke={INK} strokeWidth="2" />
      <text x="0" y="-6" textAnchor="middle" fontSize="15" fontWeight="900" fill={INK}>{ch}</text>
    </g>
  );
}
function Snowman() {
  return (
    <g>
      <circle cx="0" cy="-16" r="18" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <circle cx="0" cy="-44" r="12" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <path d="M0,-44 l10,3 l-10,2z" fill="#f77a31" stroke={INK} strokeWidth="1.5" />
      <circle cx="-4" cy="-48" r="1.8" fill={INK} />
      <path d="M-12,-34 q12,6 24,0" stroke="#e0383e" strokeWidth="5" fill="none" />
    </g>
  );
}
function Log() {
  return (
    <g>
      <rect x="-40" y="-16" width="80" height="18" rx="9" fill="#9b6a43" stroke={INK} strokeWidth="2.5" />
      <ellipse cx="40" cy="-7" rx="6" ry="9" fill="#d9b48a" stroke={INK} strokeWidth="2" />
      <path d="M-30,-16 q20,-8 50,0" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" />
    </g>
  );
}
function Bucket() {
  return (
    <g>
      {/* 冰钓洞开在路下面的冰面上，桶放在洞边 */}
      <ellipse cx="0" cy="92" rx="28" ry="8" fill="#1b3f8f" stroke={INK} strokeWidth="2.5" />
      <path d="M-8,92 V60 M-8,60 q14,-10 26,4" stroke={INK} strokeWidth="2" fill="none" />
      <path d="M30,96 L34,74 H50 L54,96Z" fill="#d6dcef" stroke={INK} strokeWidth="2.5" />
      <path d="M34,74 Q42,60 50,74" stroke={INK} strokeWidth="2" fill="none" />
    </g>
  );
}
function Buoy() {
  return (
    <g>
      <path d="M0,2 V-40" stroke={INK} strokeWidth="4" />
      <path d="M-30,2 V-26 M30,2 V-26" stroke={INK} strokeWidth="4" />
      <path d="M-30,-22 Q-15,-12 0,-22 Q15,-12 30,-22" stroke="#c89a6a" strokeWidth="3" fill="none" />
      <circle cx="0" cy="-46" r="9" fill="#f77a31" stroke={INK} strokeWidth="2.5" />
    </g>
  );
}
function Reeds() {
  return <path d="M0,2 q-4,-20 -10,-34 M6,2 q0,-24 4,-40 M12,2 q4,-16 12,-28" stroke="#8a6a3c" strokeWidth="3" fill="none" strokeLinecap="round" />;
}
function ZoneBoard({ name }: { name: string }) {
  return (
    <g>
      <path d="M-4,2 V-84 M4,2 V-84" stroke={INK} strokeWidth="4" />
      <path d="M-44,-110 H40 L50,-96 L40,-82 H-44Z" fill="#c89a6a" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <text x="0" y="-90" textAnchor="middle" fontSize="18" fontWeight="900" fill={INK}>{name}</text>
    </g>
  );
}

export function Road({ i, x, tw, y, u }: { i: number; x: number; tw: number; y: number; u: number }) {
  const r = rnd(i * 31 + 11);
  // 这一块里有没有换区：有就在换区的地方立一块区牌，牌子前后各按各的区摆
  const s0 = segAt(x, u), s1 = segAt(x + tw, u);
  const boundary = s1 !== s0 ? { at: s1 * ZLEN * u - x, zone: zoneOfSeg(s1) } : null;
  let zone: Zone = zoneOfSeg(s0);
  const items: JSX.Element[] = [];
  let px = r() * 120 * u;
  let k = 0;
  const put = (el: JSX.Element, gap: number) => {
    items.push(<g key={k++} transform={`translate(${px},${y}) scale(${u})`}>{el}</g>);
    px += gap * u;
  };
  while (px < tw - 40 * u) {
    const t = r();
    if (boundary && Math.abs(px - boundary.at) < 160 * u) {
      px = boundary.at + 170 * u; // 区牌旁边留空
      continue;
    }
    zone = zoneAt(x + px, u);
    switch (zone) {
      case "village":
        if (t < 0.32) put(<Stall ch={["问", "答", "热", "想"][Math.floor(r() * 4)]} c={r() < 0.5 ? "#e0383e" : "#1772f6"} />, 140 + r() * 90);
        else if (t < 0.5) put(<Lamp />, 150 + r() * 90);
        else if (t < 0.66) put(<Snowman />, 110 + r() * 80);
        else if (t < 0.8) put(<Fence n={2 + Math.floor(r() * 3)} />, 150 + r() * 80);
        else put(<Lump rr={10 + r() * 14} />, 80 + r() * 90);
        break;
      case "forest":
        if (t < 0.45) put(<Pine s={1.4 + r() * 0.9} />, 70 + r() * 110);
        else if (t < 0.6) put(<Log />, 140 + r() * 80);
        else if (t < 0.75) put(<Sign ch="林" tilt={(r() - 0.5) * 8} />, 160 + r() * 100);
        else put(<Lump rr={12 + r() * 14} />, 70 + r() * 80);
        break;
      case "lake":
        if (t < 0.3) put(<Bucket />, 180 + r() * 120);
        else if (t < 0.55) put(<Reeds />, 90 + r() * 100);
        else if (t < 0.7) put(<Lamp />, 200 + r() * 120);
        else {
          // 冰缝：画在路面那一条里
          items.push(<path key={k++} d={`M${px},${y + 12 * u} l${18 * u},${8 * u} l${10 * u},${-6 * u} l${20 * u},${14 * u}`} stroke="#8fb0e8" strokeWidth={2.2 * u} fill="none" strokeLinejoin="round" />);
          px += (90 + r() * 90) * u;
        }
        break;
      case "coast":
        if (t < 0.3) put(<Buoy />, 150 + r() * 100);
        else if (t < 0.5) put(<Rock s={0.9 + r() * 0.6} />, 90 + r() * 90);
        else if (t < 0.65) put(<Log />, 140 + r() * 80);
        else if (t < 0.78) put(<Lamp />, 200 + r() * 120);
        else put(<Lump rr={8 + r() * 10} />, 80 + r() * 80);
        break;
      case "spring":
        if (t < 0.3) {
          items.push(
            <g key={k++} transform={`translate(${px},${y}) scale(${u})`}>
              <ellipse cx="0" cy="96" rx="54" ry="13" fill="#7fd6e6" stroke={INK} strokeWidth="2.5" />
              <path d="M-30,92 q12,-4 24,0" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" />
              <g transform="translate(-6,90)"><Steam s={1} d={r() * 2} /></g>
            </g>,
          );
          px += (170 + r() * 100) * u;
        } else if (t < 0.55) put(<Rock s={1 + r() * 0.5} />, 100 + r() * 90);
        else if (t < 0.7) put(<Sign ch="泉" tilt={(r() - 0.5) * 8} />, 160 + r() * 100);
        else put(<Lump rr={10 + r() * 12} />, 80 + r() * 80);
        break;
      default:
        if (t < 0.22) put(<Lamp />, 180 + r() * 160);
        else if (t < 0.36) put(<Sign ch={["问", "答", "想", "知"][Math.floor(r() * 4)]} tilt={(r() - 0.5) * 8} />, 160 + r() * 140);
        else if (t < 0.6) {
          const n = 2 + Math.floor(r() * 4);
          put(<Fence n={n} />, n * 26 + 90 + r() * 120);
        } else put(<Lump rr={10 + r() * 16} />, 80 + r() * 140);
    }
  }
  if (boundary) items.push(<g key="zb" transform={`translate(${boundary.at},${y}) scale(${u})`}><ZoneBoard name={ZONE_NAME[boundary.zone]} /></g>);
  // 路下面的雪地：零星的草尖、小石子、冰面反光（随机）
  const below = Math.floor(r() * 4) + 2;
  for (let q = 0; q < below; q++) {
    const bx = r() * tw, by = y + (56 + r() * 120) * u, t = r();
    items.push(
      t < 0.4 ? (
        <path key={`b${q}`} d={`M${bx},${by} l${-4 * u},${-12 * u} M${bx + 4 * u},${by} l0,${-15 * u} M${bx + 8 * u},${by} l${4 * u},${-11 * u}`} stroke="#5d6fa8" strokeWidth={2.2 * u} strokeLinecap="round" />
      ) : t < 0.7 ? (
        <ellipse key={`b${q}`} cx={bx} cy={by} rx={(7 + r() * 8) * u} ry={(4 + r() * 3) * u} fill="#c3cff0" stroke={INK} strokeOpacity="0.4" strokeWidth={1.5 * u} />
      ) : (
        <path key={`b${q}`} d={`M${bx},${by} l${30 * u},${-6 * u} M${bx + 10 * u},${by + 6 * u} l${22 * u},${-5 * u}`} stroke="#fff" strokeWidth={3 * u} strokeLinecap="round" />
      ),
    );
  }
  return <g transform={`translate(${x},0)`}>{items}</g>;
}
