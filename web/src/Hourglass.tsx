import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type FocusSummary } from "./api";
import { FindBox, hits, mark } from "./Find";
import { coverR, irisClose, spring } from "./motion";
import { play } from "./sfx";
import WordMenu, { Ransom } from "./WordMenu";
import "./hourglass.css";

/**
 * 冰沙漏：陪你专注（后端 server/app/focus.py）。
 * 窗台上一只冰沙漏。点开 = 从沙漏那儿圆形展开成一整屏深蓝的"专注"：中间是用代码画的大沙漏，雪当沙；
 * 选 25 / 15 / 5 分钟（WordMenu），翻过来就开始。看山在左下角安静看书，不说话。
 * 计时按"结束时刻"存在 localStorage：关掉这一屏、切到别的地方，沙漏照样在漏（窗台上那只会显示还剩几分钟）。
 * 漏完了，看山问你这段时间想到什么问题——记下来（以后进问题箱）。半路停下不记，也不怪你。
 */

const KEY = "ks-focus";
type Run = { end: number; minutes: number };

export function readRun(): Run | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as Run) : null;
  } catch {
    return null;
  }
}
function writeRun(r: Run | null) {
  try {
    if (r) localStorage.setItem(KEY, JSON.stringify(r));
    else localStorage.removeItem(KEY);
  } catch {
    /* 存不了：这一屏开着时照样能用 */
  }
}

/** 每秒看一次沙漏：还剩多少毫秒（没在漏 = null；漏完了 = 0） */
export function useRun(): [Run | null, number | null] {
  const [run, setRun] = useState<Run | null>(readRun);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => {
      setRun(readRun());
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(iv);
  }, []);
  return [run, run ? Math.max(0, run.end - now) : null];
}

/** 窗台上的冰沙漏：在漏的时候小标签写还剩几分钟；漏完了轻轻跳 */
export function HourglassProp({ height, left, bottom, onOpen }: { height: number; left: number; bottom: number; onOpen: (r: DOMRect) => void }) {
  const [run, left_ms] = useRun();
  const wasRunning = useRef(false);
  const doneNow = run != null && left_ms === 0;
  useEffect(() => {
    // 在冰屋里看着它漏完：叮一声
    if (wasRunning.current && doneNow) play("chime");
    wasRunning.current = run != null && !doneNow;
  }, [doneNow, run]);
  const tag = run == null ? "冰沙漏" : doneNow ? "漏完了" : `还剩 ${Math.ceil((left_ms ?? 0) / 60000)} 分钟`;
  return (
    <motion.button
      type="button"
      className={`hg-prop${run && !doneNow ? " running" : ""}${doneNow ? " done" : ""}`}
      style={{ height, left, bottom }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      whileTap={{ scale: 0.95 }}
      aria-label={`冰沙漏：${tag}`}
    >
      <img src="/scene/items/hourglass.webp" alt="" draggable={false} />
      <span className="bk-tag slant">{tag}</span>
    </motion.button>
  );
}

/** 代码画的大沙漏：上面的雪随时间变少，下面堆起一座小雪山，中间一条细细的雪线 */
function Glass({ p, running }: { p: number; running: boolean }) {
  // 上半：雪面从 y=34 降到瓶颈下面；下半：雪堆从 y=236 升到 y=150
  const topY = 34 + 98 * p; // 漏完时雪面落到瓶颈以下，上半一点不剩
  const pileY = 236 - 86 * p;
  return (
    <svg className="hg-glass" viewBox="0 0 200 270" aria-hidden>
      <defs>
        <clipPath id="hg-top">
          <path d="M40 30 C40 80 88 104 96 128 L104 128 C112 104 160 80 160 30 Z" />
        </clipPath>
        <clipPath id="hg-bot">
          <path d="M96 142 C88 166 40 190 40 240 L160 240 C160 190 112 166 104 142 Z" />
        </clipPath>
        <linearGradient id="hg-ice" x1="0" x2="1">
          <stop offset="0" stopColor="#c9ecff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.12" />
          <stop offset="1" stopColor="#9fd6ff" stopOpacity="0.5" />
        </linearGradient>
      </defs>
      {/* 雪 */}
      <g clipPath="url(#hg-top)">
        <motion.rect x="30" width="140" height="120" fill="#fffdf8" animate={{ y: topY }} transition={{ duration: 1, ease: "linear" }} />
      </g>
      <g clipPath="url(#hg-bot)">
        <motion.path
          fill="#fffdf8"
          animate={{ d: `M20 245 L20 245 Q100 ${pileY - 18} 180 245 Z` }}
          initial={false}
          transition={{ duration: 1, ease: "linear" }}
        />
        <motion.rect x="20" width="160" height="20" y="236" fill="#fffdf8" />
      </g>
      {running && p < 1 && <line className="hg-stream" x1="100" y1="126" x2="100" y2={pileY - 6} />}
      {/* 冰做的瓶身 + 上下两块冰盖 */}
      <path className="hg-body" d="M40 30 C40 80 88 104 96 135 C88 166 40 190 40 240 L160 240 C160 190 112 166 104 135 C112 104 160 80 160 30 Z" fill="url(#hg-ice)" />
      <path className="hg-shine" d="M54 44 C56 74 78 94 88 112" />
      <rect className="hg-cap" x="22" y="12" width="156" height="22" rx="10" />
      <rect className="hg-cap" x="22" y="238" width="156" height="22" rx="10" />
      <path className="hg-frost" d="M30 16 q8 10 14 0 q10 12 20 0 q6 8 14 0 q12 10 22 0 q8 8 16 0 q10 12 22 0 q6 8 14 0" />
    </svg>
  );
}

const MENU = [
  { key: "25", zh: "二十五分钟", en: "FOCUS", note: "一个番茄钟。做一件事，中间不看手机。漏完了看山会问你一个问题。" },
  { key: "15", zh: "十五分钟", en: "SHORT", note: "读一篇长回答、背一页单词，刚刚好。" },
  { key: "5", zh: "五分钟", en: "BREATHE", note: "什么都不做，看雪落下来。也算专注。" },
];

export default function Hourglass({ origin, onClose, onSay }: { origin: { x: number; y: number } | null; onClose: () => void; onSay?: (line: string) => void }) {
  const [run, leftMs] = useRun();
  const [sum, setSum] = useState<FocusSummary | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [stopAsk, setStopAsk] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [q, setQ] = useState("");
  const [, force] = useState(0);
  const o = origin ?? { x: window.innerWidth * 0.75, y: window.innerHeight * 0.4 };
  const at = `${((o.x / window.innerWidth) * 100).toFixed(2)}% ${((o.y / window.innerHeight) * 100).toFixed(2)}%`;

  useEffect(() => {
    api.focus().then(setSum).catch(() => {});
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // 输入框里写了字：第一下 Esc 只是放下笔；空着的输入框（打开就自动聚焦的那个）直接关
      const t = e.target as HTMLInputElement | null;
      if (t && t.tagName === "INPUT" && t.value.trim()) return t.blur();
      onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const phase: "pick" | "run" | "ask" = run == null ? "pick" : leftMs === 0 ? "ask" : "run";
  const total = run ? run.minutes * 60000 : 1;
  const p = run ? 1 - (leftMs ?? 0) / total : 0;
  const mm = Math.floor((leftMs ?? 0) / 60000);
  const ss = Math.floor(((leftMs ?? 0) % 60000) / 1000);

  function start(k: string) {
    const minutes = Number(k);
    play("freeze");
    writeRun({ end: Date.now() + minutes * 60000, minutes });
    setLine(null);
    setStopAsk(false);
    force((n) => n + 1);
  }
  function stop() {
    writeRun(null);
    setStopAsk(false);
    play("close");
    setLine("停下也没关系。沙漏在窗台上，想用再翻过来。");
    force((n) => n + 1);
  }
  function finish(withNote: boolean) {
    if (!run || busy) return;
    setBusy(true);
    api
      .focusDone(run.minutes, withNote ? note : "")
      .then((r) => {
        writeRun(null);
        setNote("");
        setSum(r);
        setLine(r.line);
        onSay?.(r.line);
        play(withNote && note.trim() ? "chime" : "select");
      })
      .catch(() => setLine("没记上。风太大了，再点一次？"))
      .finally(() => {
        setBusy(false);
        force((n) => n + 1);
      });
  }

  const notes = useMemo(() => (sum?.notes ?? []).filter((n) => !q.trim() || hits(q, n.text)), [sum, q]);

  return (
    <>
      <Guide id="hourglass" />
    <motion.div
      className={`hg phase-${phase}`}
      initial={{ clipPath: `circle(0% at ${at})` }}
      animate={{ clipPath: `circle(150% at ${at})`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${at})`, `circle(0px at ${at})`], transition: irisClose }}
      transition={{ duration: 0.75, ease: [0.6, 0, 0.3, 1] }}
      role="dialog"
      aria-label="冰沙漏"
    >
      <div className="hg-band" aria-hidden />
      <p className="hg-ghost" aria-hidden>
        专注
      </p>
      <header className="hg-hud">
        <button type="button" className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </button>
        {sum && (
          <span className="hg-today slant">
            今天 <b>{sum.today.sessions}</b> 次 · <b>{sum.today.minutes}</b> 分钟
          </span>
        )}
      </header>

      <div className="hg-wrap">
        <motion.div className="hg-stage" animate={{ rotate: phase === "run" ? 0 : -6 }} transition={spring.swing}>
          <Glass p={phase === "pick" ? 0 : phase === "ask" ? 1 : p} running={phase === "run"} />
          <AnimatePresence mode="wait">
            {phase === "run" && (
              <motion.p key="clock" className="hg-clock" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                {String(mm).padStart(2, "0")}
                <i>:</i>
                {String(ss).padStart(2, "0")}
              </motion.p>
            )}
          </AnimatePresence>
        </motion.div>

        <div className="hg-side">
          <AnimatePresence mode="wait">
            {phase === "pick" && (
              <motion.div key="pick" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
                {line && <p className="hg-line">{line}</p>}
                <WordMenu
                  ask="翻一下沙漏？"
                  title="冰沙漏"
                  items={MENU}
                  onPick={start}
                  foot={<span>看山会在旁边看书，不吵你。漏完之前，可以回冰屋做别的。</span>}
                />
              </motion.div>
            )}
            {phase === "run" && (
              <motion.div key="run" className="hg-run" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
                <Ransom text="正在漏" />
                <p className="hg-sub">{run?.minutes} 分钟。看山在看书，你做你的。</p>
                <div className="hg-acts">
                  <button type="button" className="hg-btn ghost slant" onClick={onClose}>
                    回冰屋，让它漏着
                  </button>
                  {!stopAsk ? (
                    <button type="button" className="hg-btn slant" onClick={() => setStopAsk(true)}>
                      先停下
                    </button>
                  ) : (
                    <span className="hg-confirm">
                      <button type="button" className="no" onClick={() => setStopAsk(false)}>
                        接着漏
                      </button>
                      <button type="button" className="ok" onClick={stop}>
                        停下
                      </button>
                    </span>
                  )}
                </div>
              </motion.div>
            )}
            {phase === "ask" && (
              <motion.form
                key="ask"
                className="hg-ask"
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -30 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  finish(true);
                }}
              >
                <Ransom text="漏完了" />
                <p className="hg-q">这 {run?.minutes} 分钟里，你想到什么问题了吗？</p>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={120}
                  placeholder="比如：为什么冬天的天特别蓝"
                  aria-label="你想到的问题"
                  autoFocus
                />
                <div className="hg-acts">
                  <button type="button" className="hg-btn ghost slant" disabled={busy} onClick={() => finish(false)}>
                    没有，就是专心了
                  </button>
                  <button type="submit" className="hg-btn slant" disabled={busy || !note.trim()}>
                    记下来
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {phase === "pick" && sum && sum.notes.length > 0 && (
            <section className={`hg-notes${notesOpen ? " open" : ""}`}>
              <button type="button" className="hg-notes-head" onClick={() => setNotesOpen((v) => !v)} aria-expanded={notesOpen}>
                <b className="slant">你记下的问题</b>
                <small>{sum.notes.length} 个</small>
                <span>{notesOpen ? "收起" : "展开"}</span>
              </button>
              <AnimatePresence initial={false}>
                {notesOpen && (
                  <motion.div key="list" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: "hidden" }}>
                    {sum.notes.length > 4 && <FindBox value={q} onChange={setQ} placeholder={`在 ${sum.notes.length} 个问题里找`} label="在记下的问题里找" />}
                    <ol>
                      {notes.map((n, i) => (
                        <li key={i}>
                          <span>{mark(n.text, q)}</span>
                          <small>
                            {n.day.slice(5).replace("-", " 月 ")} 日 · {n.minutes} 分钟
                          </small>
                        </li>
                      ))}
                      {notes.length === 0 && <li className="none">没找到"{q.trim()}"。</li>}
                    </ol>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          )}
        </div>
      </div>

      <div className="hg-ks" aria-hidden>
        <img src={`/kanshan/tone/${phase === "ask" ? "greet" : phase === "run" ? "computer" : "idle"}.webp`} alt="" draggable={false} />
      </div>
    </motion.div>
    </>
  );
}
