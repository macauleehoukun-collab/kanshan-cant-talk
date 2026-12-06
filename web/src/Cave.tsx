import { animate, AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import Loader from "./Loader";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { api, type CaveNode, type CaveOverview, type CaveRoom, type CaveRun, type EchoRoom, type Mem, type QuizRoom } from "./api";
import "./cave.css";
import { CaveHistory, PeekCard } from "./CaveLog";
import Confirm from "./Confirm";
import { lerp, spring } from "./motion";
import { play } from "./sfx";

/**
 * 冰窟：每次进去都不一样的复习冒险（docs/PLAN.md 2026-11-25 深夜）。
 * 回声全是你教过他的东西；他快忘的那一课先冒出来（后端 FSRS）。帮他想起来 = 一次复习。
 *
 * 画面全用代码画（用户："能用代码画的画面就用代码画"），跟主界面同一套平面色阶：
 *   - 冰壁：抖动网格三角剖分出来的低多边形冰面，按"离光多远 + 深度"量化成 6 个蓝，越往下越暗
 *   - 冰晶脉络：几条发青光的折线；冰锥从顶上垂下来
 *   - 地图：Slay the Spire 式分层分叉（后端生成），节点是不规则六边形冰晶 + 线条图标
 *   - 看山：官方动图的色阶版（tone/*.webp），沿着路一格一格走下去
 * 进房间 = 从那个节点"推进去"（圆形窗口从节点长开），不是弹窗。
 */

const ROW = 128; // 每一层的高度
const TOP = 150; // 入口那一层的 y
const COLS = 5;

// ---------- 小工具 ----------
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

// ---------- 冰壁（低多边形，平面色阶） ----------
const TONES = ["#050a2e", "#0b1254", "#10208a", "#1428c8", "#1772f6", "#3fd8ff"];
function Backdrop({ height }: { height: number }) {
  const W = 1000;
  const H = Math.max(1400, height);
  const shapes = useMemo(() => {
    const r = rng(20261125);
    const cols = 11;
    const rows = Math.ceil(H / 110) + 1;
    const cw = W / (cols - 1);
    const rh = H / (rows - 1);
    const P: [number, number][][] = [];
    for (let j = 0; j < rows; j++) {
      P.push([]);
      for (let i = 0; i < cols; i++) {
        const edgeX = i === 0 || i === cols - 1;
        const edgeY = j === 0 || j === rows - 1;
        P[j].push([i * cw + (edgeX ? 0 : (r() - 0.5) * cw * 0.7), j * rh + (edgeY ? 0 : (r() - 0.5) * rh * 0.7)]);
      }
    }
    const tris: { d: string; fill: string }[] = [];
    for (let j = 0; j < rows - 1; j++)
      for (let i = 0; i < cols - 1; i++) {
        const a = P[j][i], b = P[j][i + 1], c = P[j + 1][i], d = P[j + 1][i + 1];
        const pair = r() > 0.5 ? [[a, b, d], [a, d, c]] : [[a, b, c], [b, d, c]];
        for (const t of pair) {
          const cx = (t[0][0] + t[1][0] + t[2][0]) / 3;
          const cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
          // 冰洞中间（看山走的那一条）亮、两边暗；越往下越暗；每块面再随机偏一点 = 切面
          const center = 1 - Math.min(1, Math.abs(cx - W / 2) / (W * 0.62));
          const depth = 1 - Math.min(1, cy / H) * 0.75;
          const v = center * 0.55 + depth * 0.35 + (r() - 0.5) * 0.32;
          const k = Math.max(0, Math.min(TONES.length - 2, Math.floor(v * (TONES.length - 1))));
          tris.push({ d: `M${t.map((p) => p.map((n) => n.toFixed(1)).join(" ")).join("L")}Z`, fill: TONES[k] });
        }
      }
    // 冰晶脉络：从两侧往中间伸的折线
    const veins: string[] = [];
    for (let k = 0; k < 9; k++) {
      const left = k % 2 === 0;
      let x = left ? 0 : W;
      let y = 120 + r() * (H - 240);
      const pts = [[x, y]];
      for (let s = 0; s < 4; s++) {
        x += (left ? 1 : -1) * (40 + r() * 70);
        y += (r() - 0.5) * 120;
        pts.push([x, y]);
      }
      veins.push(`M${pts.map((p) => p.map((n) => n.toFixed(0)).join(" ")).join("L")}`);
    }
    // 冰锥：顶上一排三角
    const icicles: string[] = [];
    for (let x = 0; x < W; ) {
      const w = 26 + r() * 40;
      const h = 40 + r() * 90;
      icicles.push(`M${x} 0L${x + w / 2} ${h}L${x + w} 0Z`);
      x += w * (0.7 + r() * 0.4);
    }
    return { tris, veins, icicles };
  }, [H]);
  // 性能（用户 2026-11-26："滑动的时候屏幕卡"）：冰壁是一张 260 多块三角的大 SVG，
  // 以前脉络在它里面逐条动 opacity → 每一帧整面墙重画。现在墙是静止的一层，
  // 脉络分成三张单独的 SVG 叠在上面，只动整张的 opacity（合成器做，不重画）。
  const box = { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "xMidYMin slice" } as const;
  return (
    <>
      <svg className="cv-wall" {...box} aria-hidden>
        {shapes.tris.map((t, i) => (
          <path key={i} d={t.d} fill={t.fill} />
        ))}
        {shapes.icicles.map((d, i) => (
          <path key={`i${i}`} d={d} fill="#b8f3ff" />
        ))}
      </svg>
      {[0, 1, 2].map((g) => (
        <svg key={g} className={`cv-wall cv-veins g${g}`} {...box} aria-hidden>
          {shapes.veins
            .filter((_, i) => i % 3 === g)
            .map((d, i) => (
              <path key={i} d={d} className="cv-vein" />
            ))}
        </svg>
      ))}
    </>
  );
}

// ---------- 节点图标（线条，自己画，不用 emoji） ----------
function Icon({ type }: { type: CaveNode["type"] | "start" }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
      {type === "echo" && (
        <>
          <circle cx="6" cy="12" r="1.8" fill="currentColor" stroke="none" />
          <path {...p} d="M10 8.5a5 5 0 0 1 0 7" />
          <path {...p} d="M13.5 5.5a9.5 9.5 0 0 1 0 13" />
          <path {...p} d="M17 2.8a13.5 13.5 0 0 1 0 18.4" />
        </>
      )}
      {type === "quiz" && (
        <>
          <path {...p} d="M4 21V5l4-2 4 2 4-2 4 2v16" />
          <path {...p} d="M9.5 10a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.6v.6" />
          <circle cx="12" cy="17.6" r="1.3" fill="currentColor" stroke="none" />
        </>
      )}
      {type === "rest" && (
        <>
          <path {...p} d="M3 15c0 3.5 4 6 9 6s9-2.5 9-6z" />
          <path {...p} d="M8 11c-1.5-1.5 1.5-3 0-4.5M12 11c-1.5-1.5 1.5-3 0-4.5M16 11c-1.5-1.5 1.5-3 0-4.5" />
        </>
      )}
      {type === "treasure" && (
        <>
          <path {...p} d="M6 4h12l4 6-10 11L2 10z" />
          <path {...p} d="M2 10h20M9 4l3 6 3-6M12 10v11" />
        </>
      )}
      {type === "boss" && (
        <>
          <path {...p} d="M12 2 21 7v10l-9 5-9-5V7z" />
          <path {...p} d="M8 10a4.5 4.5 0 0 1 8 0M6.5 14a7.5 7.5 0 0 1 11 0" />
          <circle cx="12" cy="16" r="1.6" fill="currentColor" stroke="none" />
        </>
      )}
      {type === "start" && <path {...p} d="M12 4v15M6 13l6 6 6-6" />}
      {type === "quiet" && <path {...p} d="M4 14c2.5-3 5.5-3 8 0s5.5 3 8 0" />}
    </svg>
  );
}

/** 体温：小火苗（自己画） */
function Flame({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 16 20" width="14" height="18" className={`cv-flame${on ? " on" : ""}`} aria-hidden>
      <path d="M8 1c1 3.5 6 5.5 6 11a6 6 0 0 1-12 0c0-3 1.6-4.6 3-6 .3 2 1.3 3 2.3 3C6.6 6.5 7 3.5 8 1z" />
    </svg>
  );
}
function Gem({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 22" width={size} height={size * 1.1} className="cv-gem" aria-hidden>
      <path d="M10 1 18 6v10l-8 5-8-5V6z" />
      <path d="M2 6l8 5 8-5M10 11v10" fill="none" />
    </svg>
  );
}

/** 不规则六边形冰晶（节点外形）：每个节点按 id 抖一点，不一样但都是冰 */
function hexPath(id: string, R: number) {
  const r = rng(hash(id));
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k - Math.PI / 2 + (r() - 0.5) * 0.35;
    const rr = R * (0.86 + r() * 0.2);
    pts.push(`${(Math.cos(a) * rr).toFixed(1)} ${(Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${pts.join("L")}Z`;
}

const ROOM_NAME: Record<string, string> = { echo: "回声", quiz: "冰壁上的题", rest: "温泉", treasure: "冰晶匣", boss: "回声墙", quiet: "安静的冰洞", start: "入口" };
const MEM_TONE: Record<string, string> = { clear: "clear", fading: "fading", faint: "faint" };

// ---------- 主组件 ----------
export default function Cave({ onClose, onExpedition }: { onClose: () => void; onExpedition: () => void }) {
  const [ov, setOv] = useState<CaveOverview | null>(null);
  const [run, setRun] = useState<CaveRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [walking, setWalking] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const [roomFrom, setRoomFrom] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [err, setErr] = useState<string | null>(null);
  const [vw, setVw] = useState(() => Math.min(window.innerWidth, 860));
  const scroller = useRef<HTMLDivElement>(null);
  const meRef = useRef<HTMLDivElement>(null);
  // 回看 / 重来（用户 2026-11-26）
  const [peek, setPeek] = useState<string | null>(null);
  const [hist, setHist] = useState(false);
  const [askRestart, setAskRestart] = useState(false);

  useEffect(() => {
    const on = () => setVw(Math.min(window.innerWidth, 860));
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  // Esc：先收起摊开的回声卡；没有别的东西开着就回主界面（房间里正答题时不动，免得一下丢了进度）
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "")) return;
      if (peek) return setPeek(null);
      if (roomOpen || hist || askRestart || walking) return;
      onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [peek, roomOpen, hist, askRestart, walking, onClose]);

  useEffect(() => {
    api
      .cave()
      .then((o) => {
        setOv(o);
        if (o.run) setRun(o.run);
      })
      .catch(() => setErr("冰窟里有点暗，看不清。等一下再进来。"));
  }, []);

  // ---------- 节点坐标 ----------
  const W = vw;
  const pos = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>();
    m.set("start", { x: W / 2, y: TOP });
    if (!run) return m;
    for (const n of run.map.nodes) {
      const j = rng(hash(n.id));
      const x = n.type === "boss" ? W / 2 : W * (0.13 + (0.74 * n.c) / (COLS - 1)) + (j() - 0.5) * W * 0.06;
      m.set(n.id, { x, y: TOP + (n.f + 1) * ROW + (n.type === "boss" ? 30 : (j() - 0.5) * 26) });
    }
    return m;
  }, [run?.map, W]); // eslint-disable-line react-hooks/exhaustive-deps
  const height = TOP + 7 * ROW + 220;
  const here = pos.get(run?.pos ?? "start") ?? { x: W / 2, y: TOP };

  // 看山走到哪，镜头就跟到哪
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const target = Math.max(0, here.y - window.innerHeight * 0.38);
    animate(el.scrollTop, target, { duration: 0.8, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => (el.scrollTop = v) });
  }, [here.y]);

  const nextSet = new Set(run?.next ?? []);
  const visited = new Set(run?.visited ?? []);
  const pathPairs = new Set<string>();
  if (run) for (let i = 1; i < run.visited.length; i++) pathPairs.add(`${run.visited[i - 1]}>${run.visited[i]}`);

  async function start() {
    if (busy) return;
    setBusy(true);
    setErr(null);
    play("open");
    try {
      const r = await api.caveStart();
      setRun(r);
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "没进去。再试一次。");
    } finally {
      setBusy(false);
    }
  }

  async function go(id: string) {
    if (!run || busy || walking || !nextSet.has(id)) return;
    setBusy(true);
    setWalking(true);
    setErr(null);
    play("select");
    const to = pos.get(id)!;
    // 看山沿线走过去（同时去问后端这个房间里是什么）
    const walk = meRef.current
      ? animate(meRef.current, { left: to.x, top: to.y }, { duration: 0.75, ease: [0.45, 0, 0.25, 1] })
      : Promise.resolve();
    try {
      const [r] = await Promise.all([api.caveGo(id), walk]);
      setWalking(false);
      setRun(r);
      // 房间从那个节点推开
      const nr = document.querySelector(`.cv-node[data-id="${id}"]`)?.getBoundingClientRect();
      if (nr) setRoomFrom({ x: nr.left + nr.width / 2, y: nr.top + nr.height / 2 });
      setRoomOpen(true);
      play("open");
    } catch (e) {
      setWalking(false);
      if (meRef.current) animate(meRef.current, { left: here.x, top: here.y }, { duration: 0.4 });
      setErr((e as Error & { detail?: string }).detail ?? "那边走不过去。");
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (!run || busy) return;
    setBusy(true);
    try {
      setRun(await api.caveLeave());
      setRoomOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function restart() {
    setAskRestart(false);
    if (busy) return;
    setBusy(true);
    try {
      setRun(await api.caveRestart());
      setRoomOpen(false);
      setPeek(null);
      play("open");
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "没能重来。再试一次。");
    } finally {
      setBusy(false);
    }
  }

  function again() {
    play("tap");
    setRun(null);
    setRoomOpen(false);
    api.cave().then(setOv).catch(() => {});
  }

  const ended = run && run.status !== "active";
  const lobby = !run;

  return (
    <>
      <Guide id="cave" />
    <motion.div className="cv" initial={false} exit={{ opacity: 1 }}>
      <div className="cv-scroll" ref={scroller}>
        <div className="cv-map" style={{ width: W, height }}>
          <Backdrop height={height} />
          {/* 路 */}
          {run && (
            <svg className="cv-links" width={W} height={height} aria-hidden>
              {run.map.links.map(([a, b]) => {
                const p = pos.get(a), q = pos.get(b);
                if (!p || !q) return null;
                const walked = pathPairs.has(`${a}>${b}`);
                const open = a === run.pos && nextSet.has(b);
                if (open) return null; // 在下面那一层画
                return (
                  <line
                    key={`${a}-${b}`}
                    x1={p.x}
                    y1={p.y}
                    x2={q.x}
                    y2={q.y}
                    className={walked ? "walked" : open ? "open" : visited.has(a) ? "dim" : ""}
                  />
                );
              })}
            </svg>
          )}
          {run && (
            <svg className="cv-links cv-open" width={W} height={height} aria-hidden>
              {run.map.links
                .filter(([a, b]) => a === run.pos && nextSet.has(b))
                .map(([a, b]) => {
                  const p = pos.get(a), q = pos.get(b);
                  return p && q ? <line key={`${a}-${b}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="open" /> : null;
                })}
            </svg>
          )}
          {/* 入口 */}
          <div className="cv-node start" style={{ left: W / 2, top: TOP }}>
            <svg viewBox="-34 -34 68 68" width="68" height="68" aria-hidden>
              <path d={hexPath("start", 30)} />
            </svg>
            <span className="cv-ico">
              <Icon type="start" />
            </span>
          </div>
          {run?.map.nodes.map((n) => {
            const p = pos.get(n.id)!;
            const isNext = nextSet.has(n.id) && !walking;
            const isHere = run.pos === n.id;
            const R = n.type === "boss" ? 44 : 30;
            const past = run.past?.[n.id];
            return (
              <motion.button
                key={n.id}
                data-id={n.id}
                type="button"
                className={`cv-node ${n.type}${isNext ? " next" : ""}${visited.has(n.id) ? " seen" : ""}${isHere ? " here" : ""}${past && !isNext ? " peek" : ""}`}
                style={{ left: p.x, top: p.y }}
                disabled={!isNext && !past}
                onClick={() => {
                  if (isNext) go(n.id);
                  else if (past) {
                    setPeek(n.id);
                    play("open");
                  }
                }}
                aria-label={`${ROOM_NAME[n.type]}${isNext ? "，可以走过去" : past ? "，点开回看" : ""}`}
                initial={{ scale: 0, rotate: -30 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ ...spring.pop, delay: 0.15 + n.f * 0.06 + n.c * 0.02 }}
                whileHover={isNext ? { scale: 1.12 } : undefined}
                whileTap={isNext ? { scale: 0.94 } : undefined}
              >
                <svg viewBox={`${-R - 4} ${-R - 4} ${2 * R + 8} ${2 * R + 8}`} width={2 * R + 8} height={2 * R + 8} aria-hidden>
                  <path d={hexPath(n.id, R)} />
                </svg>
                <span className="cv-ico">
                  <Icon type={n.type} />
                </span>
                {isNext && <span className="cv-tag slant">{ROOM_NAME[n.type]}</span>}
              </motion.button>
            );
          })}
          {/* 看山：站在现在这一格的上面 */}
          <div className="cv-me-wrap" ref={meRef} style={{ left: here.x, top: here.y }}>
            <div className="cv-me">
              <img src={`/kanshan/tone/${walking ? "sway" : run && run.status === "active" ? "idle" : "greet"}.webp`} alt="看山" draggable={false} />
            </div>
          </div>
        </div>
      </div>

      {/* 左上：回主界面 + 这一趟的状态 */}
      <div className="cv-hud">
        <motion.button
          className="to-menu slant"
          onClick={onClose}
          whileTap={{ scale: 0.92 }}
          aria-label="回主界面"
          initial={{ x: -30, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.5 }}
        >
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          主界面
        </motion.button>
        <motion.div className="cv-plate" initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.6 }}>
          <b className="slant">冰窟</b>
          <span>{run && run.floor >= 0 ? (run.floor >= 5 ? "最深处" : `第 ${run.floor + 1} 层`) : "入口"}</span>
        </motion.div>
        {run && run.status === "active" && (
          <motion.div className="cv-stats" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={lerp(0.3)}>
            <span className="cv-warm" aria-label={`体温 ${run.warmth} / ${run.max_warmth}`}>
              {Array.from({ length: run.max_warmth }, (_, k) => (
                <Flame key={k} on={k < run.warmth} />
              ))}
            </span>
            <span className="cv-crys" aria-label={`冰晶 ${run.crystals}`}>
              <Gem /> {run.crystals}
            </span>
            {run.relic_info.map((r) => (
              <span key={r.id} className="cv-relic slant" title={r.note}>
                {r.name}
              </span>
            ))}
          </motion.div>
        )}
      </div>
      {run && run.status === "active" && !roomOpen && (
        <motion.div className="cv-acts" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <button type="button" className="cv-leave" onClick={() => setAskRestart(true)} disabled={busy}>
            重新走一趟
          </button>
          <button type="button" className="cv-leave" onClick={leave} disabled={busy}>
            今天先到这儿
          </button>
        </motion.div>
      )}
      <AnimatePresence>
        {peek && run?.past?.[peek] && !roomOpen && <PeekCard key={peek} d={run.past[peek]} onClose={() => setPeek(null)} />}
      </AnimatePresence>
      <AnimatePresence>
        {hist && (
          <CaveHistory
            key="hist"
            onClose={() => setHist(false)}
            onReset={(o) => {
              setOv(o);
              setHist(false);
            }}
          />
        )}
      </AnimatePresence>
      {askRestart && (
        <Confirm question="这一趟不走了，换一条新路重新进？这一趟会记成先回家。" okText="重新走" onCancel={() => setAskRestart(false)} onOk={restart} />
      )}
      {walking && <div className="cv-wait"><Loader size="sm" tone="dark" say="回声传过来了……" /></div>}
      {err && (
        <div className="cv-err" role="status">
          {err}
        </div>
      )}

      {/* 入口：这一趟之前 */}
      <AnimatePresence>{lobby && ov && !hist && <Lobby key="lobby" ov={ov} busy={busy} onStart={start} onExpedition={onExpedition} onHistory={() => setHist(true)} />}</AnimatePresence>

      {/* 房间 */}
      <AnimatePresence>
        {roomOpen && run?.room && !ended && (
          <Room
            key={`room-${run.pos}`}
            run={run}
            room={run.room}
            from={roomFrom}
            onRun={setRun}
            onClose={() => {
              play("close");
              setRoomOpen(false);
            }}
          />
        )}
      </AnimatePresence>

      {/* 这一趟结束 */}
      <AnimatePresence>{ended && run?.result && <CaveResultView key="res" run={run} onAgain={again} onClose={onClose} />}</AnimatePresence>
    </motion.div>
    </>
  );
}

// ---------- 入口卡 ----------
function Lobby({ ov, busy, onStart, onExpedition, onHistory }: { ov: CaveOverview; busy: boolean; onStart: () => void; onExpedition: () => void; onHistory: () => void }) {
  const best = ov.stats.best_floor;
  const fading = ov.memory.filter((m) => m.level !== "clear").length;
  // 整屏入口：和房间反过来——左边巨字 + 要复习的课排成错落的冰片，右边半屏立绘。往里走 = 斜板抹走、露出后面的冰壁地图
  return (
    <motion.section className={`cv-lobby${ov.locked ? " locked" : ""}`} initial="h" animate="s" exit="x" aria-label="冰窟">
      <motion.i
        className="cv-lb-band"
        aria-hidden
        variants={{ h: { x: "-105%" }, s: { x: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1], delay: 0.2 } }, x: { x: "-110%", transition: { duration: 0.42, ease: [0.65, 0, 0.35, 1] } } }}
      />
      <motion.i
        className="cv-lb-stripe"
        aria-hidden
        variants={{ h: { scaleX: 0 }, s: { scaleX: 1, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.4 } }, x: { scaleX: 0, transition: { duration: 0.2 } } }}
      />
      <motion.b
        className="cv-lb-ghost"
        aria-hidden
        variants={{ h: { x: 140, opacity: 0 }, s: { x: 0, opacity: 1, transition: { ...spring.swing, delay: 0.3 } }, x: { x: 120, opacity: 0, transition: { duration: 0.2 } } }}
      >
        ICE CAVE
      </motion.b>
      <motion.img
        className="cv-lb-hero"
        src={ov.locked ? "/kanshan/feel/cold.webp" : "/kanshan/pose/book.webp"}
        alt=""
        draggable={false}
        variants={{ h: { x: 160, opacity: 0, rotate: 6 }, s: { x: 0, opacity: 1, rotate: 2, transition: { ...spring.swing, delay: 0.35 } }, x: { x: 200, opacity: 0, transition: { duration: 0.3 } } }}
      />
      <motion.header
        className="cv-lb-title"
        variants={{ h: { y: -40, opacity: 0, rotate: -6 }, s: { y: 0, opacity: 1, rotate: 0, transition: { ...spring.pop, delay: 0.4 } }, x: { x: -80, opacity: 0, transition: { duration: 0.2 } } }}
      >
        <b>
          <span className="r0">冰</span>
          <span className="r1">窟</span>
        </b>
        <em>ICE CAVE</em>
      </motion.header>

      <motion.div
        className="cv-lb-side"
        variants={{ h: { x: -50, opacity: 0 }, s: { x: 0, opacity: 1, transition: { ...spring.swing, delay: 0.45 } }, x: { x: -90, opacity: 0, transition: { duration: 0.22 } } }}
      >
        {ov.locked ? (
          <>
            <p className="cv-lead">冰窟里的回声，都是你教过他的东西。他现在还什么都没学会，这里一片安静。</p>
            <button className="cv-go big slant" onClick={onExpedition}>
              先去远征教他一课
            </button>
          </>
        ) : (
          <>
            <p className="cv-lead">
              冰壁会把你教过他的话传回来。<b>他快忘的会先冒出来</b>，你帮他想起来，就是又教了一遍。
            </p>
            <div className="cv-lb-count">
              <span>
                <em>{ov.memory.length}</em>课
              </span>
              {fading > 0 && (
                <span className="warn">
                  <em>{fading}</em>课快忘了
                </span>
              )}
            </div>
            <ul className="cv-mem">
              {ov.memory.map((m: Mem, i) => (
                <motion.li
                  key={m.id}
                  className={MEM_TONE[m.level]}
                  style={{ "--i": i % 3 } as CSSProperties}
                  initial={{ opacity: 0, x: -24 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ ...spring.swing, delay: 0.6 + Math.min(i, 12) * 0.04 }}
                >
                  <span className="cv-mem-t">{m.title}</span>
                  <span className={`cv-mem-l slant ${m.level}`}>{m.level_name}</span>
                </motion.li>
              ))}
            </ul>
            <div className="cv-lobby-foot">
              <span>
                {ov.stats.runs ? `走过 ${ov.stats.runs} 次 · 最深到第 ${Math.min(best, 6)} 层${ov.stats.wins ? ` · 走到底 ${ov.stats.wins} 次` : ""}` : "每次进去，路都不一样。"}
                {ov.stats.runs > 0 && (
                  <button type="button" className="cv-hist-btn" onClick={onHistory}>
                    以前走过的
                  </button>
                )}
              </span>
              <button className="cv-go big slant" onClick={onStart} disabled={busy} autoFocus>
                {busy ? "……" : "往里走"}
              </button>
            </div>
          </>
        )}
      </motion.div>
    </motion.section>
  );
}

// ---------- 房间 ----------
function Room({
  run,
  room,
  from,
  onRun,
  onClose,
}: {
  run: CaveRun;
  room: CaveRoom;
  from: { x: number; y: number };
  onRun: (r: CaveRun) => void;
  onClose: () => void;
}) {
  const stage: CaveRoom = room.type === "boss" ? room.stages[room.i] : room;
  const isBoss = room.type === "boss";
  // 回声墙：一段过了 i 会往前走；上一段的结果先留在屏幕上，点"下一段"再换
  const [shownStage, setShownStage] = useState(isBoss ? room.i : 0);
  const viewStage: CaveRoom = isBoss ? room.stages[Math.min(shownStage, room.stages.length - 1)] : stage;
  const stageDone = isBoss ? shownStage < room.i || room.done || (viewStage as EchoRoom | QuizRoom).done : room.done;
  const R = Math.hypot(Math.max(from.x, window.innerWidth - from.x), Math.max(from.y, window.innerHeight - from.y));

  // 整屏构图（用户长期要求：选项 / 确认画面不能"抠"）：半屏立绘 + 竖排巨字 + 斜切色板 + 右列大气泡
  const kind = isBoss ? "boss" : viewStage.type;
  const hero = roomHero(viewStage);
  const stamp =
    viewStage.type === "echo" && viewStage.done ? (viewStage.outcome === "again" ? "重学一遍" : "想起来了") : viewStage.type === "quiz" && viewStage.verdict !== null ? (viewStage.right ? "判对了" : "判错了") : null;
  const stampOk = viewStage.type === "echo" ? viewStage.outcome !== "again" : viewStage.type === "quiz" ? !!viewStage.right : true;
  const titleText = isBoss ? "回声墙" : ROOM_BIG[viewStage.type] ?? ROOM_NAME[viewStage.type];

  return (
    <motion.div
      className={`cv-room k-${viewStage.type}${isBoss ? " boss" : ""}`}
      initial={{ clipPath: `circle(0px at ${from.x}px ${from.y}px)` }}
      animate={{ clipPath: `circle(${R}px at ${from.x}px ${from.y}px)` }}
      exit={{ clipPath: `circle(0px at ${from.x}px ${from.y}px)`, transition: { duration: 0.45, ease: [0.65, 0, 0.35, 1] } }}
      transition={{ duration: 0.6, ease: [0.65, 0, 0.35, 1] }}
    >
      <div className="cv-room-bg" aria-hidden />
      <motion.i className="cv-rm-slab" aria-hidden initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.25 }} />
      <motion.i className="cv-rm-stripe" aria-hidden initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.38 }} />
      <motion.b className="cv-rm-ghost" aria-hidden initial={{ x: 120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.3 }}>
        {ROOM_EN[kind]}
      </motion.b>
      <div className="cv-room-ring" aria-hidden />
      <AnimatePresence mode="popLayout">
        <motion.img
          key={hero}
          className={`cv-rm-hero${hero.endsWith("point.webp") ? " flip" : ""}`}
          src={hero}
          alt=""
          draggable={false}
          initial={{ x: -140, opacity: 0, rotate: -6 }}
          animate={{ x: 0, opacity: 1, rotate: -2 }}
          exit={{ x: -100, opacity: 0, transition: { duration: 0.2 } }}
          transition={{ ...spring.swing, delay: 0.32 }}
        />
      </AnimatePresence>
      <AnimatePresence>
        {stamp && (
          <motion.b
            key={stamp}
            className={`cv-rm-stamp ${stampOk ? "ok" : "no"}`}
            aria-hidden
            initial={{ scale: 2.6, rotate: -26, opacity: 0 }}
            animate={{ scale: 1, rotate: -12, opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            transition={spring.pop}
          >
            {stamp}
          </motion.b>
        )}
      </AnimatePresence>
      <motion.header className="cv-rm-title" initial={{ y: -50, opacity: 0, rotate: 6 }} animate={{ y: 0, opacity: 1, rotate: 0 }} transition={{ ...spring.pop, delay: 0.36 }}>
        <b className="cv-rm-big" aria-label={titleText}>
          {[...titleText].map((c, i) => (
            <span key={i} className={i % 2 ? "r1" : "r0"}>
              {c}
            </span>
          ))}
        </b>
        <em>{ROOM_EN[kind]}</em>
        {isBoss && (
          <span className="cv-rm-count slant">
            <b>{Math.min(shownStage, 2) + 1}</b>/3
          </span>
        )}
      </motion.header>

      <motion.div className="cv-room-body" initial={{ x: 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.42 }}>
        {(viewStage.type === "echo" || viewStage.type === "quiz") && (
          <header className="cv-room-head">
            <span className={`cv-room-kind slant ${viewStage.type}`}>
              <Icon type={isBoss ? "boss" : viewStage.type} />
              {viewStage.title}
            </span>
            {viewStage.type === "echo" && <span className={`cv-mem-l slant ${viewStage.memory}`}>{viewStage.memory_name}</span>}
          </header>
        )}

        {viewStage.type === "echo" && <EchoView room={viewStage} live={!isBoss || shownStage === room.i} onRun={onRun} />}
        {viewStage.type === "quiz" && <QuizView room={viewStage} live={!isBoss || shownStage === room.i} onRun={onRun} />}
        {viewStage.type === "rest" && (
          <div className="cv-simple">
            <div className="cv-bubble big">
              <b>看山</b>
              <p>{viewStage.line}</p>
            </div>
            <p className="cv-gain slant">{viewStage.gain ? `体温 +${viewStage.gain}` : "体温是满的，泡一泡也好"}</p>
          </div>
        )}
        {viewStage.type === "quiet" && (
          <div className="cv-simple">
            <div className="cv-bubble big">
              <b>看山</b>
              <p>{viewStage.line}</p>
            </div>
            <p className="cv-gain slant">
              <Gem size={16} /> +{viewStage.crystals}
            </p>
          </div>
        )}
        {viewStage.type === "treasure" && (
          <div className="cv-simple">
            <motion.div className="cv-relic-big" initial={{ scale: 0.2, rotate: -25 }} animate={{ scale: 1, rotate: -6 }} transition={{ ...spring.pop, delay: 0.6 }}>
              <Gem size={168} />
            </motion.div>
            {viewStage.relic ? (
              <div className="cv-bubble big">
                <b>冰晶匣里有一样东西</b>
                <p>{viewStage.relic.name}</p>
                <span className="cv-relic-note">{viewStage.relic.note}</span>
              </div>
            ) : (
              <p className="cv-gain slant">
                <Gem size={16} /> {viewStage.crystals} 颗冰晶
              </p>
            )}
          </div>
        )}

        {stageDone && (
          <motion.div className="cv-room-foot" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.swing, delay: 0.35 }}>
            {isBoss && shownStage < room.i ? (
              <button className="cv-go slant" onClick={() => setShownStage((s) => s + 1)} autoFocus>
                下一段
              </button>
            ) : run.status === "active" ? (
              <button className="cv-go slant" onClick={onClose} autoFocus>
                {run.warmth > 0 ? "接着往里走" : "回去"}
              </button>
            ) : null}
          </motion.div>
        )}
      </motion.div>
    </motion.div>
  );
}

const ROOM_BIG: Record<string, string> = { echo: "回声", quiz: "冰壁题", rest: "温泉", treasure: "冰晶匣", quiet: "静洞" };
const ROOM_EN: Record<string, string> = { echo: "ECHO", quiz: "ON THE WALL", rest: "HOT SPRING", treasure: "CRYSTAL BOX", quiet: "QUIET", boss: "ECHO WALL" };
const P = "/kanshan/pose/";
function roomHero(st: CaveRoom): string {
  if (st.type === "echo") return st.done ? (st.outcome === "again" ? P + "book.webp" : P + "aha.webp") : st.tries > 0 ? P + "shy.webp" : P + "think.webp";
  if (st.type === "quiz") return st.verdict === null ? P + "raise.webp" : st.right ? P + "aha.webp" : "/kanshan/feel/sad.webp";
  if (st.type === "rest") return "/kanshan/feel/warm.webp";
  if (st.type === "treasure") return P + "point.webp";
  return P + "write.webp";
}

function EchoView({ room, live, onRun }: { room: EchoRoom; live: boolean; onRun: (r: CaveRun) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!room.done && live) setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 650);
  }, [room.tries, room.done, live]);

  async function send(t: string | null) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    play("tap");
    try {
      const r = await api.caveEcho(t);
      const after = (r.room && (r.room.type === "boss" ? r.room.stages.find((s) => s.lid === room.lid && s.type === "echo") : r.room)) as EchoRoom | undefined;
      if (after?.outcome === "good" || after?.outcome === "hard") play("right");
      else if (after?.outcome === "again") play("drop");
      setText("");
      onRun(r);
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "……我再想想。你再说一次？");
    } finally {
      setBusy(false);
    }
  }

  const line = room.reply?.line ?? "";
  return (
    <div className="cv-echo">
      <div className="cv-talk">
        <div className="cv-bubble">
          {!room.done && room.tries === 0 && <span className="cv-pre">冰壁把这一课传回来了。他只记得一半——</span>}
          <b>看山</b>
          <motion.p key={line} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={lerp(0.3)}>
            {line}
          </motion.p>
          {!room.done && (room.show_label || room.tries > 0) && (
            <p className="cv-hint">
              {room.show_label ? (
                <>
                  他想不起来的是：<b>{room.label}</b>
                </>
              ) : null}
              {room.hint && (
                <>
                  {room.show_label ? <br /> : null}你那时候说过：「{room.hint}」
                </>
              )}
            </p>
          )}
          {room.done && room.outcome !== "again" && (
            <p className="cv-ok">
              想起来了：<b>{room.label}</b>
              <span className="cv-plus">
                <Gem size={13} /> +{room.gained}
              </span>
            </p>
          )}
          {room.done && room.outcome === "again" && (
            <div className="cv-reveal">
              <span className="slant">本子上写着</span>
              <p>{room.reveal}</p>
              <em>{room.saved ? "燕鸥羽毛挡了一下，体温没掉。" : "体温掉了 1 点。"}这一课他又学了一遍。</em>
            </div>
          )}
          {room.safety && <p className="cv-hint">先不玩了。我们说说话。</p>}
        </div>
      </div>
      {room.answer && room.done && <p className="cv-you slant">你说：{room.answer}</p>}
      {!room.done && live && (
        <form
          className="cv-input"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send(text.trim());
          }}
        >
          <textarea
            ref={inputRef}
            value={text}
            rows={2}
            maxLength={300}
            placeholder="讲给看山听，帮他想起来……"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (text.trim()) send(text.trim());
              }
              e.stopPropagation();
            }}
            disabled={busy}
          />
          <div className="cv-input-row">
            <button type="button" className="cv-ghost" onClick={() => send(null)} disabled={busy}>
              我也想不起来了，翻本子吧
            </button>
            <button type="submit" className="cv-send slant" disabled={busy || !text.trim()}>
              {busy ? "他在想……" : "讲给他"}
            </button>
          </div>
          {err && <p className="cv-err-in">{err}</p>}
        </form>
      )}
    </div>
  );
}

function QuizView({ room, live, onRun }: { room: QuizRoom; live: boolean; onRun: (r: CaveRun) => void }) {
  const [busy, setBusy] = useState(false);
  async function judge(v: boolean) {
    if (busy) return;
    setBusy(true);
    play("tap");
    try {
      const r = await api.caveJudge(v);
      const after = (r.room && (r.room.type === "boss" ? r.room.stages.find((s) => s.type === "quiz" && s.q === room.q) : r.room)) as QuizRoom | undefined;
      play(after?.right ? "right" : "wrong");
      onRun(r);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cv-quiz">
      <p className="cv-q">
        <span className="slant">冰壁上刻着</span>
        {room.q}
      </p>
      <div className="cv-talk">
        <div className="cv-bubble">
          <b>看山</b>
          <p>{room.a}</p>
        </div>
      </div>
      {room.verdict === null && live ? (
        <div className="cv-judge">
          <button className="no slant" onClick={() => judge(false)} disabled={busy}>
            他答错了
          </button>
          <button className="yes slant" onClick={() => judge(true)} disabled={busy}>
            他答对了
          </button>
        </div>
      ) : room.verdict !== null ? (
        <motion.div className="cv-why" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring.swing}>
          <p>{room.why}</p>
          <em>
            {room.right ? (
              <>
                <Gem size={13} /> +{room.gained}
              </>
            ) : room.saved ? (
              "燕鸥羽毛挡了一下，体温没掉。"
            ) : (
              "体温掉了 1 点。"
            )}
          </em>
        </motion.div>
      ) : null}
    </div>
  );
}

// ---------- 这一趟的结果 ----------
function CaveResultView({ run, onAgain, onClose }: { run: CaveRun; onAgain: () => void; onClose: () => void }) {
  const r = run.result!;
  const title = r.how === "won" ? "走到最深处" : r.how === "cold" ? "冻得受不了了" : "今天先到这儿";
  const sub = r.how === "won" ? "回声墙后面，是他记得的所有事。" : r.how === "cold" ? "先回家暖一暖。带回来的都算数。" : "下次进来，路会不一样。";
  useEffect(() => {
    play(r.how === "won" ? "clear" : "chime");
  }, [r.how]);
  const HOW: Record<string, string> = { good: "一次就想起来", hard: "提示了一下", again: "翻了本子，重新学了" };
  return (
    <motion.div className="result cv-result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }}>
      <motion.div className="rs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={lerp(0.4)} />
      <motion.div className={`rs-band ${r.how === "won" ? "ok" : "no"}`} initial={{ x: "-120%", skewX: -20 }} animate={{ x: 0, skewX: 0 }} transition={{ ...spring.swing, delay: 0.1 }}>
        <b>{title}</b>
        <span>{sub}</span>
      </motion.div>
      <motion.div className="cv-res-nums" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.swing, delay: 0.5 }}>
        <span>
          <em>{r.depth >= 6 ? "最深处" : `第 ${Math.max(1, r.depth)} 层`}</em>走到
        </span>
        <span>
          <em>
            <Gem size={22} /> {r.crystals}
          </em>
          冰晶
        </span>
      </motion.div>
      <motion.ul className="rs-why" initial="h" animate="s" variants={{ s: { transition: { staggerChildren: 0.09, delayChildren: 0.8 } } }}>
        {r.echoed.length ? (
          r.echoed.map((e) => (
            <motion.li key={e.id} variants={{ h: { opacity: 0, x: -16 }, s: { opacity: 1, x: 0 } }} transition={spring.swing}>
              「{e.title}」
              <small>
                {" "}
                · {e.times > 1 ? `听到 ${e.times} 次回声，自己想起来 ${e.recalled} 次` : HOW[e.how] ?? ""}
              </small>
            </motion.li>
          ))
        ) : (
          <motion.li variants={{ h: { opacity: 0, x: -16 }, s: { opacity: 1, x: 0 } }}>这一趟没听到回声。</motion.li>
        )}
        <motion.li className="rs-item" variants={{ h: { opacity: 0, x: -16 }, s: { opacity: 1, x: 0 } }}>
          <span>想起来的那几课，他会记得更久。</span>
        </motion.li>
      </motion.ul>
      <motion.div className="rs-actions" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.swing, delay: 1.2 }}>
        <button className="rs-retry slant" onClick={onClose}>
          回主界面
        </button>
        <button className="rs-map slant" onClick={onAgain} autoFocus>
          再进一次
        </button>
      </motion.div>
    </motion.div>
  );
}
