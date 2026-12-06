import { AnimatePresence, motion, type PanInfo } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type NightEntry } from "./api";
import { coverR, irisClose, spring } from "./motion";
import { play } from "./sfx";
import { useLandscape } from "./Stage";
import "./night.css";

/**
 * 夜间日记（计划书 4.2）：日历上点他写过日记的那天，从那一格圆形展开成夜里的一页。
 * 左边贴边竖排的巨型日期，中间一页撕下来的横线纸（一行一行写出来、边上的涂鸦一笔一笔画出来），
 * 右边是戴睡帽写日记的看山，头顶一盏油灯。←/→、底下两块斜牌、手机左右滑翻到前后一篇。
 */

const CN = "〇一二三四五六七八九";
function cnNum(n: number) {
  if (n <= 10) return n === 10 ? "十" : CN[n];
  if (n < 20) return "十" + CN[n % 10];
  return CN[Math.floor(n / 10)] + "十" + (n % 10 ? CN[n % 10] : "");
}
function short(day: string) {
  const [, m, d] = day.split("-");
  return `${+m}.${+d}`;
}

/** 他画的涂鸦：一笔一笔画出来（48×48，线条） */
const DOODLES: Record<string, string[]> = {
  bulb: ["M24 7c-8 0-13 6-13 12 0 5 3 8 6 11v5h14v-5c3-3 6-6 6-11 0-6-5-12-13-12z", "M18 39h12M19 43h10", "M24 26v-6M21 20h6"],
  book: ["M8 12c6-2 11-1 16 3v26c-5-4-10-5-16-3z", "M40 12c-6-2-11-1-16 3v26c5-4 10-5 16-3z"],
  speech: ["M8 10h32v20H22l-9 8v-8H8z", "M15 18h18M15 23h11"],
  bottle: ["M20 6h8v8c5 2 8 6 8 12v14c0 2-2 3-4 3H16c-2 0-4-1-4-3V26c0-6 3-10 8-12z", "M18 26h12M18 31h8", "M19 6h10"],
  flag: ["M14 42V6", "M14 8c8-4 14 4 24 0v16c-10 4-16-4-24 0", "M8 42h14"],
  gavel: ["M10 20l12-12 8 8-12 12z", "M24 22l14 14", "M8 42h18"],
  hourglass: ["M12 6h24M12 42h24", "M15 6c0 10 9 13 9 18s-9 8-9 18", "M33 6c0 10-9 13-9 18s9 8 9 18", "M19 38h10"],
  wave: ["M4 20c5-5 9-5 13 0s9 5 14 0 9-5 13 0", "M4 30c5-5 9-5 13 0s9 5 14 0 9-5 13 0", "M10 40c4-3 7-3 10 0s7 3 10 0"],
  boat: ["M6 32h36l-5 8H11z", "M16 32v-8c0-3 4-3 4 0v8", "M28 32v-10c0-3 4-3 4 0v10", "M4 44c6-3 10-3 14 0s10 3 14 0 8-3 12 0"],
  coin: ["M24 8a16 16 0 1 0 0.1 0z", "M24 15v18M19 19c0-3 10-3 10 1s-10 3-10 8 10 4 10 0"],
  window: ["M24 6a18 18 0 1 0 0.1 0z", "M24 6v36M6 24h36"],
  cake: ["M10 26h28v14H10z", "M10 32c5 3 9-3 14 0s9 3 14 0", "M24 26v-8", "M24 12c-2 2-2 4 0 6 2-2 2-4 0-6z"],
  paper: ["M8 10h28v28c0 3 2 4 4 4H12c-2 0-4-2-4-4z", "M40 18v20c0 2-1 4-4 4", "M14 17h16M14 23h16M14 29h10"],
  snow: ["M24 6v36M8.4 15l31.2 18M8.4 33l31.2-18", "M20 9l4 4 4-4M20 39l4-4 4 4"],
  you: ["M24 8a6 6 0 1 0 0.1 0z", "M14 42c0-9 4-16 10-16s10 7 10 16"],
};

function Doodle({ kind, delay, big }: { kind: string; delay: number; big?: boolean }) {
  const paths = DOODLES[kind] ?? DOODLES.snow;
  return (
    <svg viewBox="0 0 48 48" className={`nd-doodle${big ? " big" : ""}`} aria-hidden>
      {paths.map((d, i) => (
        <motion.path
          key={i}
          d={d}
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ pathLength: { duration: 0.5, delay: delay + i * 0.28, ease: "easeInOut" }, opacity: { duration: 0.01, delay: delay + i * 0.28 } }}
        />
      ))}
    </svg>
  );
}

export default function NightDiary({
  day: first,
  origin,
  onClose,
}: {
  day: string;
  origin: { x: number; y: number };
  onClose: () => void;
}) {
  const wide = useLandscape();
  const [day, setDay] = useState(first);
  const [e, setE] = useState<NightEntry | null>(null);
  const [err, setErr] = useState(false);
  const [dir, setDir] = useState(1);
  const cache = useRef(new Map<string, NightEntry>());

  useEffect(() => {
    const hit = cache.current.get(day);
    if (hit) {
      setE(hit);
      return;
    }
    let live = true;
    api
      .night(day)
      .then((r) => {
        cache.current.set(day, r);
        if (live) setE(r);
        // 顺手把前后两篇拉好，翻页不等
        for (const n of [r.prev, r.next]) if (n && !cache.current.has(n)) api.night(n).then((x) => cache.current.set(n, x)).catch(() => {});
      })
      .catch(() => live && setErr(true));
    return () => {
      live = false;
    };
  }, [day]);

  function go(to: string | null | undefined, d: number) {
    if (!to) return;
    play("select");
    setDir(d);
    setDay(to);
  }
  const ref = useRef({ e, go });
  ref.current = { e, go };
  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopImmediatePropagation();
        onClose();
      }
      if (ev.key === "ArrowLeft") ref.current.go(ref.current.e?.prev, -1);
      if (ev.key === "ArrowRight") ref.current.go(ref.current.e?.next, 1);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);

  function onPan(_: unknown, info: PanInfo) {
    if (Math.abs(info.offset.x) < 70 || Math.abs(info.offset.x) < Math.abs(info.offset.y)) return;
    if (info.offset.x < 0) go(e?.next, 1);
    else go(e?.prev, -1);
  }

  const ox = (origin.x / window.innerWidth) * 100;
  const oy = (origin.y / window.innerHeight) * 100;
  const young = e && ["egg", "infant", "child"].includes(e.stage);
  const drawing = e?.stage === "egg";
  // 每行写出来的节奏：越短的行越快
  let t = 0.55;
  const at = (e?.lines ?? []).map((ln) => {
    const s = t;
    t += 0.25 + Math.min(ln.length, 40) * 0.022;
    return s;
  });

  const node = (
    <motion.div
      className={`nd${wide ? "" : " narrow"}`}
      role="dialog"
      aria-label={e ? `看山的日记 ${e.month} 月 ${e.date} 日` : "看山的日记"}
      initial={{ clipPath: `circle(0% at ${ox}% ${oy}%)` }}
      animate={{ clipPath: `circle(150% at ${ox}% ${oy}%)`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(origin.x, origin.y)}px at ${ox}% ${oy}%)`, `circle(0px at ${ox}% ${oy}%)`], transition: irisClose }}
      transition={{ duration: 0.7, ease: [0.6, 0, 0.3, 1] }}
      onPanEnd={onPan}
    >
      <div className="nd-bg" aria-hidden>
        <i className="nd-stars" />
        <i className="nd-aurora" />
        <i className="nd-lamp" />
      </div>

      {/* 贴左边、被裁掉一截的竖排日期 */}
      <AnimatePresence mode="popLayout" initial={false}>
        {e && (
          <motion.b
            key={e.day}
            className="nd-giant"
            aria-hidden
            initial={{ y: dir * 140, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: dir * -140, opacity: 0 }}
            transition={spring.swing}
          >
            {cnNum(e.month)}月{cnNum(e.date)}
          </motion.b>
        )}
      </AnimatePresence>

      {/* 斜着压过去的一条橙色光带：灯照过来的方向 */}
      <motion.i
        className="nd-beam"
        aria-hidden
        initial={{ x: "-120vw", rotate: -14 }}
        animate={{ x: 0, rotate: -14 }}
        transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1], delay: 0.1 }}
      />

      <header className="nd-top">
        <motion.button
          type="button"
          className="nd-close slant"
          onClick={onClose}
          whileTap={{ scale: 0.92 }}
          initial={{ x: -30, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.3 }}
        >
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          日历
        </motion.button>
        {e && (
          <motion.p className="nd-meta" initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.4 }}>
            <b className="slant">{e.tonight ? "今晚" : `星期${e.weekday}`}</b>
            <span>
              他的日记 · 第 {e.n} 篇
            </span>
          </motion.p>
        )}
      </header>

      {/* 看山：戴着睡帽写日记 */}
      <motion.img
        className="nd-hero"
        src="/kanshan/pose/write.webp"
        onError={(ev) => {
          const img = ev.currentTarget;
          if (!img.src.endsWith("book.webp")) img.src = "/kanshan/pose/book.webp";
        }}
        alt=""
        draggable={false}
        initial={{ x: "40vw", rotate: 6, opacity: 0 }}
        animate={{ x: 0, rotate: wide ? -3 : 2, opacity: 1 }}
        transition={{ ...spring.swing, delay: 0.2 }}
      />

      <main className="nd-stage">
        {err && <p className="nd-err">日记本一时翻不开。等一下再来。</p>}
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          {e && (
            <motion.article
              key={e.day}
              className={`nd-page${drawing ? " drawing" : ""}`}
              initial={{ x: dir * 260, y: 30, rotate: dir * 8, opacity: 0 }}
              animate={{ x: 0, y: 0, rotate: wide ? -2.5 : -1.2, opacity: 1 }}
              exit={{ x: dir * -320, y: -10, rotate: dir * -10, opacity: 0, transition: { duration: 0.22 } }}
              transition={spring.swing}
            >
              <i className="nd-hole h1" aria-hidden />
              <i className="nd-hole h2" aria-hidden />
              <i className="nd-hole h3" aria-hidden />
              <aside className="nd-margin" aria-hidden>
                {e.doodles.map((k, i) => (
                  <Doodle key={k + i} kind={k} delay={0.7 + i * 0.6} big={drawing} />
                ))}
              </aside>
              <div className="nd-lines">
                <p className="nd-date">
                  {e.month} 月 {e.date} 日 · 星期{e.weekday}
                </p>
                {e.lines.map((ln, i) => (
                  <motion.p
                    key={i}
                    className={ln.startsWith("（") ? "draw" : ""}
                    initial={{ clipPath: "inset(0 100% 0 0)" }}
                    animate={{ clipPath: "inset(0 0% 0 0)", transitionEnd: { clipPath: "none" } }}
                    transition={{ duration: 0.25 + Math.min(ln.length, 40) * 0.02, delay: at[i], ease: "linear" }}
                  >
                    {ln}
                    {e.tonight && i === e.lines.length - 1 && <i className="nd-caret" aria-hidden />}
                  </motion.p>
                ))}
              </div>
              {e.words.length > 0 && (
                <div className="nd-words" aria-label="这天学的外语词">
                  {e.words.map((w, i) => (
                    <motion.span
                      key={w}
                      initial={{ scale: 1.8, rotate: -20, opacity: 0 }}
                      animate={{ scale: 1, rotate: [-6, 4, -3][i % 3], opacity: 1 }}
                      transition={{ ...spring.pop, delay: t + 0.1 + i * 0.12 }}
                    >
                      {w}
                    </motion.span>
                  ))}
                </div>
              )}
              {young && (
                <motion.b
                  className="nd-seal"
                  initial={{ scale: 2.6, rotate: -40, opacity: 0 }}
                  animate={{ scale: 1, rotate: -12, opacity: 1 }}
                  transition={{ ...spring.pop, delay: t + 0.2 }}
                >
                  {e.stage_name}
                  <small>那时候写的</small>
                </motion.b>
              )}
              {e.tonight && <span className="nd-wip">还在写</span>}
            </motion.article>
          )}
        </AnimatePresence>
      </main>

      {/* 前后一篇：两块斜切大牌 */}
      {e && (
        <nav className="nd-nav" aria-label="前后一篇">
          <motion.button
            type="button"
            className="nd-turn prev"
            disabled={!e.prev}
            onClick={() => go(e.prev, -1)}
            whileTap={{ scale: 0.94 }}
            initial={{ x: -80, opacity: 0 }}
            animate={{ x: 0, opacity: e.prev ? 1 : 0.35 }}
            transition={{ ...spring.swing, delay: 0.5 }}
          >
            <small>前一篇</small>
            <b>{e.prev ? short(e.prev) : "——"}</b>
          </motion.button>
          <motion.button
            type="button"
            className="nd-turn next"
            disabled={!e.next}
            onClick={() => go(e.next, 1)}
            whileTap={{ scale: 0.94 }}
            initial={{ x: 80, opacity: 0 }}
            animate={{ x: 0, opacity: e.next ? 1 : 0.35 }}
            transition={{ ...spring.swing, delay: 0.55 }}
          >
            <small>后一篇</small>
            <b>{e.next ? short(e.next) : "——"}</b>
          </motion.button>
        </nav>
      )}
    </motion.div>
  );
  return createPortal(node, document.body);
}
