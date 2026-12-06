/**
 * 冰屋里小物件的摆放（用户 2026-11-26："那些小物件总是会贴在一起"）。
 *
 * 以前每样东西各按各的百分比摆，有的按宽、有的按高、有的按看山的身高，屏幕比例一变就撞在一起。
 * 现在：每样东西有一个首选位置 + 能往哪个方向挪；看山、圆窗、名牌、设置钮、身高雪柱是障碍。
 * 按重要程度一样一样放：撞了就沿能挪的方向找最近的空位，找不到就缩小一点再找。
 * 墙上的东西不落到地上，地上的东西不离开地面。
 */
import type { Geo } from "./Scene";

type Rect = { x: number; y: number; w: number; h: number };
type Axis = "x" | "xy";

const GAP = 12; // 两样东西之间至少留这么多

function hit(a: Rect, b: Rect, gap = GAP) {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

type Spec = {
  id: string;
  /** 首选位置（屏幕坐标，左上角） */
  r: Rect;
  /** 实际占地比图片大的部分：标签、小旗、冰架上摆的东西 */
  pad?: { t?: number; r?: number; b?: number; l?: number };
  axis: Axis;
  /** y 的允许范围（墙上的东西不落地、地上的东西不离地） */
  yMin: number;
  yMax: number;
  /** 最多缩到多小 */
  minScale: number;
  /** 缩小时以哪边为准：地上的东西脚不能离地 */
  anchor: "top" | "bottom";
};

function grow(r: Rect, p: Spec["pad"] = {}): Rect {
  const t = p.t ?? 0, rr = p.r ?? 0, b = p.b ?? 0, l = p.l ?? 0;
  return { x: r.x - l, y: r.y - t, w: r.w + l + rr, h: r.h + t + b };
}

function overlapArea(a: Rect, b: Rect) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

/**
 * 硬规矩：小物件之间、和名牌 / 圆窗 / 雪柱之间不能碰（用户说的"贴在一起"）。
 * 软规矩：别挡看山。真没地方（窄手机、竖平板），可以躲到看山身后一点——他在前面，看着是前后关系。
 */
function place(spec: Spec, hard: Rect[], soft: Rect[], W: number): Rect {
  // 先在原来那一侧找（信箱在看山右边、冰钓桶在左边，用户定过两边布局）；实在不行才允许换边
  const side = spec.r.x + spec.r.w / 2 < W / 2 ? -1 : 1;
  for (const keepSide of [true, false]) {
    const r = search(spec, [...hard, ...soft], W, keepSide ? side : 0);
    if (r) return r;
  }
  // 放不下又不挡看山：在所有尺寸、所有位置里挑——不碰别的物件为先，其次被看山挡得最少，再其次离原位近
  const base0 = spec.r;
  let best: Rect | null = null, bestScore = Infinity;
  // 极小 / 极扁的屏幕（360×640、横着的手机）：为了不碰别的东西，可以缩到 45%
  for (let scale = 1; scale >= Math.min(spec.minScale, 0.45) - 1e-6; scale -= 0.06) {
    const w = base0.w * scale, h = base0.h * scale;
    const base = { x: base0.x + (base0.w - w) / 2, y: spec.anchor === "bottom" ? base0.y + base0.h - h : base0.y, w, h };
    const pad = { t: (spec.pad?.t ?? 0) * scale, r: (spec.pad?.r ?? 0) * scale, b: (spec.pad?.b ?? 0) * scale, l: (spec.pad?.l ?? 0) * scale };
    for (let dx = -W; dx <= W; dx += 6) {
      for (const dy of spec.axis === "x" ? [0] : [-120, -80, -40, 0, 40, 80, 120]) {
        const r = { ...base, x: base.x + dx, y: base.y + dy };
        const g = grow(r, pad);
        if (g.x < 8 || g.x + g.w > W - 8 || r.y < spec.yMin || r.y + r.h > spec.yMax) continue;
        const touch = hard.some((o) => hit(g, o)) ? 1 : 0;
        const hidden = soft.reduce((t, o) => t + overlapArea(r, o), 0) / (w * h); // 被看山挡住的比例
        const score = touch * 1e6 + hidden * 1000 + (1 - scale) * 120 + (scale < spec.minScale ? 400 : 0) + Math.hypot(dx, dy) * 0.05 + (Math.sign(r.x + w / 2 - W / 2) === side ? 0 : 40);
        if (score < bestScore) (bestScore = score), (best = r);
      }
    }
  }
  return best ?? spec.r;
}

function search(spec: Spec, taken: Rect[], W: number, side: number): Rect | null {
  for (let scale = 1; scale >= spec.minScale - 1e-6; scale -= 0.08) {
    const w = spec.r.w * scale;
    const h = spec.r.h * scale;
    // 缩小时绕着原来的中心缩（地上的东西保持脚在原地）
    const cx = spec.r.x + spec.r.w / 2;
    const base: Rect = {
      x: cx - w / 2,
      y: spec.anchor === "bottom" ? spec.r.y + spec.r.h - h : spec.r.y + (spec.r.h - h) / 2,
      w,
      h,
    };
    const pad = { t: (spec.pad?.t ?? 0) * scale, r: (spec.pad?.r ?? 0) * scale, b: (spec.pad?.b ?? 0) * scale, l: (spec.pad?.l ?? 0) * scale };
    const ok = (r: Rect) => {
      const g = grow(r, pad);
      if (g.x < 8 || g.x + g.w > W - 8) return false;
      if (side && Math.sign(r.x + r.w / 2 - W / 2) !== side) return false;
      if (r.y < spec.yMin || r.y + r.h > spec.yMax) return false;
      return !taken.some((t) => hit(g, t));
    };
    // 从近到远找：x 方向左右交替，xy 方向一圈一圈往外
    const step = 6;
    const maxD = Math.max(W, 600);
    for (let d = 0; d <= maxD; d += step) {
      const cands: [number, number][] =
        spec.axis === "x"
          ? [[d, 0], [-d, 0]]
          : d === 0
            ? [[0, 0]]
            : Array.from({ length: 16 }, (_, k) => {
                const a = (k / 16) * Math.PI * 2;
                return [Math.round(Math.cos(a) * d), Math.round(Math.sin(a) * d * 0.7)] as [number, number];
              });
      for (const [dx, dy] of cands) {
        const r = { ...base, x: base.x + dx, y: base.y + dy };
        if (ok(r)) return r;
      }
    }
  }
  return null;
}

export type IglooLayout = {
  map: { left: number; top: number; width: number };
  calendar: { left: number; top: number; height: number };
  shelf: { left: number; top: number; width: number };
  mailbox: { left: number; bottom: number; height: number };
  cardbox: { left: number; bottom: number; height: number };
  bucket: { left: number; bottom: number; height: number };
  pot: { left: number; bottom: number; height: number };
  paper: { left: number; bottom: number; height: number };
  ledger: { left: number; bottom: number; height: number };
  /** 地板上的活板门（误会博物馆）：平躺在看山脚边，不进碰撞，挑一块空地 */
  hatch: { left: number; bottom: number; width: number };
  /** 门边的小旗（冰湖法庭）：插在信箱右后方的雪堆里，不进碰撞（信箱右边留的 pad 里） */
  flag: { left: number; bottom: number; height: number };
  /** 调试用：每样东西最后占的地方 */
  rects: Record<string, Rect>;
  obstacles: Rect[];
};

export function iglooLayout(g: Geo, o: { heightCm: number; rulerLeft: number; cardbox: boolean }): IglooLayout {
  const { w: W, h: H } = g;
  const phone = W < 700;
  const floorY = H - g.stageBottom; // 看山脚下那条地面线（屏幕坐标）
  const KS = g.ksBase * Math.max(0.4, o.heightCm / 75); // 看山画框的边长
  const ks: Rect = { x: W / 2 - KS * 0.33, y: floorY - KS * 0.9, w: KS * 0.66, h: KS * 0.9 };
  // 头顶右上会冒想法泡泡
  const bubble: Rect = { x: W / 2 - KS * 0.05, y: ks.y - Math.max(56, KS * 0.18), w: KS * 0.62, h: Math.max(56, KS * 0.18) + KS * 0.1 };
  // 左上的名牌 + 下面那行"冰屋 · 冬天"
  const hud: Rect = phone ? { x: 0, y: 0, w: W * 0.6, h: 100 } : { x: 0, y: 0, w: 270, h: 124 };
  const gear: Rect = { x: W - 64, y: 0, w: 64, h: 64 };
  const perCm = (g.ksBase * 0.7) / 75;
  const rulerH = 80 * perCm;
  const ruler: Rect = { x: o.rulerLeft - 4, y: floorY - rulerH - 20, w: 44, h: rulerH + 20 };
  const obstacles: Rect[] = [ks, bubble, hud, gear, ruler];
  if (g.r > 0) obstacles.push({ x: g.cx - g.r * 1.08, y: g.cy - g.r * 1.08, w: g.r * 2.16, h: g.r * 2.16 });

  const wallTop = phone ? 88 : 64;
  const wallBottom = floorY - g.ksBase * 0.22; // 墙上的东西不低于这条线
  const floorTop = floorY - g.ksBase * 0.75; // 地上的东西最高长到这里

  // ---- 首选位置（和以前的摆法一致，只是现在会互相让） ----
  const mbH = g.ksBase * (phone ? 0.34 : 0.4);
  const mbW = mbH * (407 / 520);
  const mbLeft = phone ? W - mbW * 1.3 - W * 0.03 : W * 0.85 - mbW * 1.3;
  const mbBottom = g.stageBottom + g.ksBase * 0.14;

  const bkH = g.ksBase * (phone ? 0.24 : 0.3);
  const bkW = bkH * (396 / 480);
  const bkLeft = phone ? o.rulerLeft + 4 : W * 0.13;
  const bkBottom = g.stageBottom + g.ksBase * (phone ? 0.02 : 0.08);

  // 北极熊的汤锅（海龟汤）：放在冰钓桶和看山之间的地上
  const ptH = g.ksBase * (phone ? 0.2 : 0.25);
  const ptW = ptH * (241 / 340);

  // 每天的报纸：卷着放在信箱前面的地上（送报的和送信的是同一只燕鸥）
  const ppH = g.ksBase * (phone ? 0.14 : 0.13);
  const ppW = ppH * (420 / 278);

  // 账本：墙角地上一本小本子（左边，冰钓桶旁边）
  const ldH = g.ksBase * (phone ? 0.11 : 0.13);
  const ldW = ldH * (298 / 300);

  const cbH = g.ksBase * (phone ? 0.15 : 0.19);
  const cbW = cbH * 0.83;

  const mapW = phone ? W * 0.3 : Math.min(230, W * 0.15);
  const mapH = mapW * (928 / 1128);
  const shW = phone ? W * 0.3 : Math.min(230, W * 0.16);
  const shH = shW / 1.834;

  const floorRect = (left: number, bottom: number, w: number, h: number): Rect => ({ x: left, y: H - bottom - h, w, h });
  // 2026-11-26 用户："整个场景太乱了"。小东西不再各占一块地，跟着一样主件成组摆（像真的屋子：东西是堆在一处的）：
  //   左边地上 = 冰钓桶 + 汤锅（玩的）；门口 = 信箱 + 报纸 + 词卡盒（外面来的）；墙上 = 地图 + 钉在角上的日历。
  //   账本跟沙漏一起放到圆窗窗台上（App.tsx 里按窗户算）。主件的占地把卫星算进去，卫星本身不进碰撞。
  const calH2 = mapW * (phone ? 0.5 : 0.46);
  const calW2 = calH2 * 0.74;
  const specs: Spec[] = [
    // 地上：只左右挪
    { id: "mailbox", r: floorRect(mbLeft, mbBottom, mbW, mbH), pad: { r: mbW * 0.32, t: 4, l: (o.cardbox ? Math.max(cbW * 0.78, ppW * 0.62) : ppW * 0.5) }, axis: "x", yMin: floorTop - mbH, yMax: H, minScale: phone ? 0.6 : 0.72, anchor: "bottom" },
    { id: "bucket", r: floorRect(bkLeft, bkBottom, bkW, bkH), pad: { t: 26, r: ptW * 0.88 }, axis: "x", yMin: floorTop - bkH, yMax: H, minScale: phone ? 0.6 : 0.72, anchor: "bottom" },
    // 墙上：哪个方向都能挪，但不落地
    { id: "map", r: { x: phone ? W * 0.13 : W * 0.2, y: phone ? H * 0.16 : H * 0.17, w: mapW, h: mapH }, pad: { b: 26, r: calW2 * 0.45, t: calH2 * 0.22 }, axis: "xy", yMin: wallTop + calH2 * 0.22, yMax: wallBottom, minScale: 0.7, anchor: "top" },
    { id: "shelf", r: { x: phone ? W * 0.14 : W * 0.6, y: phone ? H * 0.335 : H * 0.15, w: shW, h: shH }, pad: { t: shH * 0.75 }, axis: "xy", yMin: wallTop + shH * 0.75, yMax: wallBottom, minScale: 0.7, anchor: "top" },
  ];

  const hard = obstacles.filter((o) => o !== ks && o !== bubble);
  const soft = [ks, bubble];
  const rects: Record<string, Rect> = {};
  for (const s of specs) {
    const r = place(s, hard, soft, W);
    rects[s.id] = r;
    hard.push(grow(r, s.pad));
  }
  const m = rects.map, sh = rects.shelf, mb = rects.mailbox, bk = rects.bucket;
  // ---- 卫星：跟着主件缩放、贴着主件放 ----
  const sBk = bk.h / bkH;
  const pt: Rect = { w: ptW * sBk, h: ptH * sBk, x: bk.x + bk.w * 0.84, y: bk.y + bk.h - ptH * sBk + g.ksBase * 0.03 * sBk }; // 汤锅稍微靠前，压住桶边一点
  const sMb = mb.h / mbH;
  const pp: Rect = { w: ppW * sMb, h: ppH * sMb, x: mb.x - ppW * sMb * (o.cardbox ? 0.62 : 0.42), y: mb.y + mb.h - ppH * sMb + g.ksBase * 0.085 * sMb }; // 报纸扔在信箱脚边，最靠前
  const cb: Rect = o.cardbox ? { w: cbW * sMb, h: cbH * sMb, x: mb.x - cbW * sMb * 0.8, y: mb.y + mb.h - cbH * sMb - g.ksBase * 0.01 } : { x: 0, y: 0, w: 0, h: 0 }; // 词卡盒靠在信箱后面
  const sMap = m.w / mapW;
  const c: Rect = { w: calW2 * sMap, h: calH2 * sMap, x: m.x + m.w - calW2 * sMap * 0.55, y: m.y - calH2 * sMap * 0.22 }; // 日历钉在地图右上角
  // 没有圆窗时账本的退路：汤锅旁边
  const ld: Rect = { w: ldW * sBk, h: ldH * sBk, x: pt.x + pt.w * 0.9, y: bk.y + bk.h - ldH * sBk + g.ksBase * 0.04 * sBk };
  // 活板门：平躺在地上，按顺序试几块空地（看山右脚边 → 左脚边 → 更远），第一块不压别的东西的就用
  const htW = g.ksBase * (phone ? 0.26 : 0.24);
  const htH = htW * 0.62;
  const htBottom = g.stageBottom - htH * 0.28;
  const busy = [mb, pp, o.cardbox ? cb : null, bk, pt, { x: ks.x + ks.w * 0.15, y: ks.y, w: ks.w * 0.7, h: ks.h }].filter(Boolean) as Rect[];
  const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const cands = [W / 2 + KS * 0.26, W / 2 - KS * 0.26 - htW, W * 0.36 - htW / 2, W * 0.62 - htW / 2, W / 2 + KS * 0.5];
  let htLeft = cands[0];
  for (const x of cands) {
    const r = floorRect(x, htBottom, htW, htH);
    if (x > 4 && x + htW < W - 4 && !busy.some((b) => hit(r, b))) {
      htLeft = x;
      break;
    }
  }
  const ht = floorRect(htLeft, htBottom, htW, htH);
  // 门边小旗：比信箱略高、站得靠后一点（底边抬高），旗杆贴着信箱右边，三角旗伸进信箱右边留出来的那块
  const fgH = mb.h * 1.3;
  const fgW = fgH * (492 / 900);
  const fg: Rect = { w: fgW, h: fgH, x: Math.min(mb.x + mb.w * 0.74, W - fgW - 4), y: mb.y + mb.h - fgH - g.ksBase * 0.04 * sMb };
  Object.assign(rects, { pot: pt, paper: pp, cardbox: cb, calendar: c, ledger: ld, hatch: ht, flag: fg });
  return {
    map: { left: m.x, top: m.y, width: m.w },
    calendar: { left: c.x + c.w / 2, top: c.y, height: c.h },
    shelf: { left: sh.x, top: sh.y, width: sh.w },
    mailbox: { left: mb.x, bottom: H - (mb.y + mb.h), height: mb.h },
    cardbox: { left: cb.x + cb.w / 2, bottom: H - (cb.y + cb.h), height: cb.h },
    bucket: { left: bk.x, bottom: H - (bk.y + bk.h), height: bk.h },
    pot: { left: pt.x, bottom: H - (pt.y + pt.h), height: pt.h },
    paper: { left: pp.x, bottom: H - (pp.y + pp.h), height: pp.h },
    ledger: { left: ld.x, bottom: H - (ld.y + ld.h), height: ld.h },
    hatch: { left: ht.x, bottom: H - (ht.y + ht.h), width: ht.w },
    flag: { left: fg.x, bottom: H - (fg.y + fg.h), height: fg.h },
    rects,
    obstacles,
  };
}
