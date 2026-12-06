import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, type StarHot, type ZhihuPick, type StarMapData, type StarUnit } from "./api";
import { lerp, spring } from "./motion";
import { play } from "./sfx";
import "./starmap.css";

/**
 * 学科星图（计划书第二部分第 3 章）：冰屋圆窗外的极夜星空。
 * 每个单元是一颗星；学段是一片星区，越往上越深（最上面是北极星）；同一学科前后单元细线相连；
 * 同一个概念在不同学段的几颗星用彩色的线串起来（螺旋上升）。
 *
 * 一镜到底：点圆窗 → 镜头推近窗口 → 窗里的天空长大铺满屏幕（clip-path 圆从窗洞长出来）；
 * 回冰屋 = 天空缩回那扇窗里。天空、极光、星星全是代码画的平面色块。
 */

const BAND_ROW = 54; // 星区里每一行的高度
const PAD_TOP = 150; // 北极星和极光留的空
const PAD_BOTTOM = 120; // 地平线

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

/** 四角星（自己画） */
function Star({ size, lit }: { size: number; lit: boolean }) {
  const r = size / 2;
  const k = lit ? 0.26 : 0.34;
  const d = `M0 ${-r}L${r * k} ${-r * k}L${r} 0L${r * k} ${r * k}L0 ${r}L${-r * k} ${r * k}L${-r} 0L${-r * k} ${-r * k}Z`;
  return (
    <svg viewBox={`${-r} ${-r} ${size} ${size}`} width={size} height={size} aria-hidden>
      <path d={d} />
    </svg>
  );
}

type Placed = StarUnit & { x: number; y: number };

export default function StarMap({ from, onClose, onExpedition }: { from: { x: number; y: number; r: number } | null; onClose: () => void; onExpedition: () => void }) {
  const [data, setData] = useState<StarMapData | null>(null);
  const [pick, setPick] = useState<Placed | null>(null);
  // 热榜即课本：今天热榜上在问的单元；去知乎看看：点开那颗星的署名回答（off = 不接知乎 / 小朋友模式，整块不出现）
  const [hot, setHot] = useState<StarHot>({});
  const [zhOff, setZhOff] = useState<string | null>("loading");
  const [look, setLook] = useState<{ id: string; items: ZhihuPick[] | null; err?: boolean } | null>(null);
  const [vw, setVw] = useState(window.innerWidth);
  const scroller = useRef<HTMLDivElement>(null);

  // 只取一次数据（以前这个 effect 没写依赖，每次重渲染都重新取 → 排版重算 → 滚动被拉回点亮的那片）
  useEffect(() => {
    api.starmap().then(setData).catch(() => {});
    api
      .starHot()
      .then((r) => {
        setZhOff(r.off);
        setHot(r.units);
      })
      .catch(() => setZhOff("down"));
    const on = () => setVw(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") (pickRef.current ? setPick(null) : onClose());
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const W = Math.min(vw, 980);
  const off = Math.max(0, (vw - W) / 2); // 星星排在中间 W 宽里；天空和星区色带铺满整屏，大屏两边不留黑
  const phone = vw < 640;

  // ---------- 排星星：学段一条一条往上叠（S0 在最下面），学段里按学科分扇区 ----------
  const layout = useMemo(() => {
    if (!data) return null;
    const stars: Placed[] = [];
    const bands: { id: string; name: string; y0: number; y1: number; sectors: { name: string; color: string; x0: number; x1: number; top: number | null }[] }[] = [];
    const subj = Object.fromEntries(data.subjects.map((s) => [s.id, s]));
    let y = PAD_BOTTOM; // 从下往上数
    for (const st of data.stages) {
      const units = data.units.filter((u) => u.stage === st.id);
      if (!units.length) continue;
      const groups: { id: string; us: StarUnit[] }[] = [];
      for (const u of units) {
        const g = groups.find((x) => x.id === u.subject);
        g ? g.us.push(u) : groups.push({ id: u.subject, us: [u] });
      }
      // 电脑：同一学段的几门学科左右分扇区；手机：放不下就上下叠（每门占满一行宽）
      const total = units.length;
      const margin = phone ? 56 : 90;
      const usable = W - margin - 18;
      const cellW = phone ? 66 : 84;
      const stack = phone && groups.length > 1;
      const plan = groups.map((g) => {
        const w = stack ? usable : (usable * g.us.length) / total;
        const cols = Math.max(1, Math.min(g.us.length, Math.floor(w / cellW) || 1));
        return { ...g, w, cols, nrows: Math.ceil(g.us.length / cols) };
      });
      const SUB = 22; // 叠放时每门学科名字占的高度
      const bandH = stack
        ? plan.reduce((a, g) => a + g.nrows * BAND_ROW + SUB, 0) + 24
        : Math.max(...plan.map((g) => g.nrows)) * BAND_ROW + 40;
      const y0 = y;
      let x0 = margin;
      let yy = y0 + bandH - 24; // 叠放时从上往下摆（存的是离地平线多高）
      const sectors = [];
      for (const g of plan) {
        const { w, cols, nrows } = g;
        const gx = stack ? margin : x0;
        const gTop = stack ? yy - SUB : y0 + bandH - 12;
        const gH = stack ? nrows * BAND_ROW : bandH - 40;
        g.us.forEach((u, i) => {
          const r = rng(hash(u.id));
          const cx = i % cols;
          const cy = Math.floor(i / cols);
          stars.push({
            ...u,
            x: gx + ((cx + 0.5) / cols) * w + (r() - 0.5) * Math.min(22, w / cols / 3),
            // 先存"离地平线多高"，最后翻成屏幕坐标
            y: gTop - ((cy + 0.5) / nrows) * gH + (r() - 0.5) * 14 - (stack ? 0 : 16),
          });
        });
        sectors.push({ name: subj[g.id]?.name ?? g.id, color: subj[g.id]?.color ?? "#fff", x0: gx, x1: gx + w, top: stack ? yy : null });
        x0 += w;
        yy -= nrows * BAND_ROW + SUB;
      }
      y += bandH;
      bands.push({ id: st.id, name: st.name, y0, y1: y, sectors });
    }
    const H = y + PAD_TOP;
    for (const s of stars) s.y = H - s.y;
    for (const b of bands) {
      [b.y0, b.y1] = [H - b.y1, H - b.y0];
      for (const sec of b.sectors) if (sec.top !== null) sec.top = H - sec.top - b.y0; // 叠放的学科名：相对星区顶部
    }
    const byId = new Map(stars.map((s) => [s.id, s]));
    return { stars, bands, H, byId };
  }, [data, W, phone]);

  // 只在第一次打开时滚到点亮的星星那一片；之后用户自己滚到哪就停在哪（用户 11-26："星图不要强制拉回我们当前所在的"）
  const placed = useRef(false);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !layout || placed.current) return;
    placed.current = true;
    const lit = layout.stars.filter((s) => s.status !== "dark");
    const yc = lit.length ? lit.reduce((a, s) => a + s.y, 0) / lit.length : layout.H - 300;
    el.scrollTop = Math.max(0, yc - window.innerHeight * 0.5);
  }, [layout]);

  const R = from ? Math.hypot(Math.max(from.x, window.innerWidth - from.x), Math.max(from.y, window.innerHeight - from.y)) : 0;

  return (
    <>
      <Guide id="starmap" />
    <motion.div
      className="sm"
      initial={from ? { clipPath: `circle(${from.r}px at ${from.x}px ${from.y}px)` } : { opacity: 0 }}
      animate={from ? { clipPath: `circle(${R}px at ${from.x}px ${from.y}px)` } : { opacity: 1 }}
      exit={from ? { clipPath: `circle(${from.r}px at ${from.x}px ${from.y}px)`, transition: { duration: 0.55, ease: [0.65, 0, 0.35, 1] } } : { opacity: 0 }}
      transition={{ duration: 0.75, ease: [0.65, 0, 0.35, 1] }}
    >
      <div className="sm-scroll" ref={scroller}>
        {layout && data && (
          <div className="sm-sky" style={{ width: W, height: layout.H }}>
            <Sky W={W + off * 2} H={layout.H} left={-off} />
            {/* 星区：淡淡的横带 + 学段名 */}
            {layout.bands.map((b, i) => (
              <div key={b.id} className={`sm-band${i % 2 ? " alt" : ""}`} style={{ top: b.y0, height: b.y1 - b.y0, left: -off, right: -off }}>
                <span className="sm-band-name" style={off ? { left: off + 12 } : undefined}>
                  <b>{b.id}</b>
                  {b.name}
                </span>
                {b.sectors.length > 1 &&
                  b.sectors.map((s) => (
                    <span
                      key={s.name}
                      className={`sm-sector${s.top !== null ? " stacked" : ""}`}
                      style={{ left: s.x0 + off, width: s.x1 - s.x0, color: s.color, top: s.top ?? undefined }}
                    >
                      {s.name}
                    </span>
                  ))}
              </div>
            ))}
            {/* 连线：前后单元（细）、螺旋上升（彩色） */}
            <svg className="sm-lines" width={W} height={layout.H} aria-hidden>
              {data.prereq.map(([a, b]) => {
                const p = layout.byId.get(a), q = layout.byId.get(b);
                // 换行、跨星区的那种长线不画（只是排版上的相邻，不好看也没信息）
                if (!p || !q || Math.abs(p.y - q.y) > 260 || Math.abs(p.x - q.x) > W * 0.45) return null;
                return <line key={`${a}-${b}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="pre" />;
              })}
              {data.threads.map((t) => {
                const pts = t.units.map((u) => layout.byId.get(u)).filter(Boolean) as Placed[];
                return (
                  <polyline
                    key={t.id}
                    points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                    className={`thread${pick && t.units.includes(pick.id) ? " on" : ""}`}
                    style={{ stroke: t.color }}
                  />
                );
              })}
            </svg>
            {/* 星星 */}
            {layout.stars.map((s, i) => (
              <motion.button
                key={s.id}
                type="button"
                className={`sm-star ${s.status}${s.memory && s.memory !== "clear" ? ` fade-${s.memory}` : ""}${pick?.id === s.id ? " on" : ""}`}
                style={{ left: s.x, top: s.y }}
                onClick={() => {
                  play(s.status === "dark" ? "tap" : "select");
                  setPick(s);
                }}
                aria-label={`${s.title}${s.status === "lit" ? "，你教会他的" : s.status === "ready" ? "，可以去教" : ""}`}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ ...spring.pop, delay: 0.5 + (i % 30) * 0.012 }}
              >
                <Star size={s.status === "lit" ? 26 : s.status === "ready" ? 18 : 10} lit={s.status === "lit"} />
                {s.status !== "dark" && <span className="sm-label">{s.title}</span>}
                {hot[s.id] && <i className="sm-hot slant">热</i>}
              </motion.button>
            ))}
            {/* 螺旋线的名字（挂在每条线最上面那颗星旁边） */}
            {data.threads.map((t) => {
              const top = t.units.map((u) => layout.byId.get(u)).filter(Boolean).sort((a, b) => a!.y - b!.y)[0];
              return top ? (
                <span key={t.id} className="sm-thread-name" style={{ left: top.x, top: top.y - 30, color: t.color }}>
                  {t.name}
                </span>
              ) : null;
            })}
          </div>
        )}
      </div>

      {/* 左上：回冰屋 + 点亮了几颗 */}
      <div className="sm-hud">
        <motion.button className="to-menu slant" onClick={onClose} whileTap={{ scale: 0.92 }} initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.5 }}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          回冰屋
        </motion.button>
        <motion.div className="sm-plate" initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.6 }}>
          <b className="slant">星图</b>
          {data && (
            <span>
              点亮 <em>{data.lit}</em> / {data.total}
            </span>
          )}
        </motion.div>
        <motion.ul className="sm-legend" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={lerp(0.4, 0.8)}>
          <li className="lit">你教会他的</li>
          <li className="ready">做好了，在远征路上</li>
          <li className="dark">还在路上</li>
        </motion.ul>
      </div>

      <AnimatePresence>
        {pick && (
          <motion.section
            key={pick.id}
            className="sm-card"
            initial={{ y: 60, opacity: 0, rotate: 1.5 }}
            animate={{ y: 0, opacity: 1, rotate: 0 }}
            exit={{ y: 60, opacity: 0, transition: { duration: 0.2 } }}
            transition={spring.swing}
          >
            <button className="sm-card-x" onClick={() => setPick(null)} aria-label="收起">
              <svg viewBox="0 0 14 14" width="13" height="13" aria-hidden>
                <path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
            </button>
            <p className="sm-card-meta">
              <span className="slant" style={{ background: data?.subjects.find((x) => x.id === pick.subject)?.color }}>
                {data?.subjects.find((x) => x.id === pick.subject)?.name}
              </span>
              {pick.stage} · {data?.stages.find((x) => x.id === pick.stage)?.name}
            </p>
            <h3>{pick.title}</h3>
            {hot[pick.id] && (
              <a className="sm-hotline" href={hot[pick.id].url} target="_blank" rel="noopener noreferrer">
                <b className="slant">今天的知乎热榜</b>
                <span>{hot[pick.id].title}</span>
                {hot[pick.id].why && <small>{hot[pick.id].why}</small>}
              </a>
            )}
            {pick.status === "lit" && (
              <>
                <p className="sm-card-text">
                  这颗星是你点亮的：你教会了他<b>「{pick.lesson_title}」</b>
                  {pick.memory && pick.memory !== "clear" ? "。他最近有点忘了——去冰窟帮他想起来。" : "。"}
                </p>
                {pick.quote && <blockquote>你那时候说：「{pick.quote}」</blockquote>}
              </>
            )}
            {pick.status === "ready" && (
              <>
                <p className="sm-card-text">
                  这一课已经在远征路上了：<b>「{pick.lesson_title}」</b>。教会他，这颗星就亮。
                </p>
                <button className="sm-go slant" onClick={onExpedition}>
                  去远征
                </button>
              </>
            )}
            {pick.status === "dark" && <p className="sm-card-text">这颗星还暗着——这一课还在做，做好了会出现在远征路上。</p>}
            {!zhOff && look?.id !== pick.id && (
              <button
                type="button"
                className="sm-zh slant"
                onClick={() => {
                  play("select");
                  const id = pick.id;
                  setLook({ id, items: null });
                  api
                    .starLook(id)
                    .then((r) => setLook((l) => (l?.id === id ? { id, items: r.items } : l)))
                    .catch(() => setLook((l) => (l?.id === id ? { id, items: [], err: true } : l)));
                }}
              >
                去知乎看看
              </button>
            )}
            {look?.id === pick.id && (
              <div className="sm-zh-list">
                <small>知乎上的人是这么讲的</small>
                {look.items === null && <p className="sm-zh-wait">在知乎上找……</p>}
                {look.items !== null && look.items.length === 0 && (
                  <p className="sm-zh-wait">{look.err ? "知乎那边没连上，等一下再试。" : "没找到署名的回答。宁可不放，也不放认不出是谁写的。"}</p>
                )}
                {look.items?.map((it) => (
                  <a key={it.url} className="sm-zh-item" href={it.url} target="_blank" rel="noopener noreferrer">
                    <span className="sm-zh-who">
                      {it.author.avatar && <img src={it.author.avatar} alt="" referrerPolicy="no-referrer" />}
                      <b>@{it.author.name}</b>
                      {it.author.badge && <em>{it.author.badge}</em>}
                      <small>
                        {it.kind} · 赞同 {it.author.votes}
                      </small>
                    </span>
                    <strong>{it.title}</strong>
                    <span className="sm-zh-text">{it.text}</span>
                  </a>
                ))}
              </div>
            )}
            {data && data.threads.some((t) => t.units.includes(pick.id)) && (
              <p className="sm-card-thread">
                {data.threads
                  .filter((t) => t.units.includes(pick.id))
                  .map((t) => (
                    <span key={t.id} style={{ color: t.color }}>
                      「{t.name}」这条线：{t.units.length} 颗星，从
                      {data.stages.find((x) => x.id === data.units.find((u) => u.id === t.units[0])?.stage)?.name}一直到
                      {data.stages.find((x) => x.id === data.units.find((u) => u.id === t.units[t.units.length - 1])?.stage)?.name}，越学越深
                    </span>
                  ))}
              </p>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </motion.div>
    </>
  );
}

/** 极夜的天：平面色带 + 两条代码画的极光 + 北极星 + 地平线上的雪山 */
function Sky({ W, H, left = 0 }: { W: number; H: number; left?: number }) {
  const bg = useMemo(() => {
    const r = rng(7);
    const dust = Array.from({ length: Math.round((W * H) / 9000) }, () => ({ x: r() * W, y: r() * H, s: r() < 0.15 ? 2 : 1 }));
    const ridge: string[] = [`M0 ${H}`];
    for (let x = 0; x <= W + 40; x += 40 + r() * 60) ridge.push(`L${x.toFixed(0)} ${(H - 40 - r() * 70).toFixed(0)}`);
    ridge.push(`L${W} ${H}Z`);
    return { dust, ridge: ridge.join("") };
  }, [W, H]);
  return (
    <svg className="sm-bg" width={W} height={H} style={left ? { left } : undefined} aria-hidden>
      {/* 平面色带：越往上越深 */}
      <rect width={W} height={H} fill="#060b33" />
      <rect y={H * 0.45} width={W} height={H * 0.55} fill="#0a1450" />
      <rect y={H * 0.75} width={W} height={H * 0.25} fill="#0e1c6e" />
      {bg.dust.map((d, i) => (
        <rect key={i} x={d.x} y={d.y} width={d.s} height={d.s} fill="#b8f3ff" opacity={0.5} />
      ))}
      {/* 极光：两条会慢慢摆的色带 */}
      <path className="sm-aurora a" d={`M-40 150 C ${W * 0.25} 40, ${W * 0.5} 200, ${W * 0.75} 90 S ${W + 40} 120, ${W + 40} 120 L ${W + 40} 170 C ${W * 0.75} 150, ${W * 0.5} 260, ${W * 0.25} 110 S -40 210, -40 210 Z`} />
      <path className="sm-aurora b" d={`M-40 220 C ${W * 0.3} 150, ${W * 0.55} 280, ${W + 40} 170 L ${W + 40} 200 C ${W * 0.55} 300, ${W * 0.3} 190, -40 250 Z`} />
      {/* 北极星 */}
      <g transform={`translate(${W / 2} 56)`} className="sm-polaris">
        <path d="M0 -26L5 -5L26 0L5 5L0 26L-5 5L-26 0L-5 -5Z" />
      </g>
      <text x={W / 2} y={100} textAnchor="middle" className="sm-polaris-t">
        北极星 · 学得越深，离它越近
      </text>
      <path d={bg.ridge} fill="#eaf6ff" />
      <path d={bg.ridge} fill="none" stroke="#3fd8ff" strokeWidth="3" />
    </svg>
  );
}
