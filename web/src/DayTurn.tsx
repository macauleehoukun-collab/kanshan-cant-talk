import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { DayInfo } from "./api";
import "./dayturn.css";

/**
 * 每天第一次打开：整屏"第 N 天"（用户 11-27："每天登录做一个动画，顺便记录一下多少天"）。
 *
 * 手法来自 P3R 日历（02_纯UI展示 · P3R_UI全展示 1:35–1:41 逐帧看过）：
 *   贴左的巨大月份数字压着一行小英文、两边是上个 / 下个月的小数字；日期一格一格排开，
 *   粉色三角光标从一天跳到另一天；背景是蓝色海水的大圆盘被一大块白色斜切掉一角。
 * 换成看山自己的：巨字是"一起过的第 N 天"（个位数字像里程表一样从昨天滚到今天），
 * 日期条往左挪一格、知乎橙三角落到今天；来过的那天画一片雪花（和冰屋日历一样）。
 * 右边是看山和一根身高尺：那天长了一格，尺子从旧刻度涨到新刻度、他跟着变高，橙色横带砸下新阶段名。
 * 他是睡一觉长大的（后端只在今天第一次来时结算），所以长高总出现在这个画面里。
 *
 * 出场：整块压扁成一条横带往左抹走（和 Loader 一样），露出底下的主界面。点哪儿都能跳过。
 */
const DOW = ["一", "二", "三", "四", "五", "六", "日"];
const RULER = [30, 40, 50, 60, 70, 80];
const GROW_LINE: Record<string, string> = {
  infant: "……雪。",
  child: "我够得着窗台了。",
  teen: "门框上那道线，我又过了一格。",
  youth: "我现在能看见冰屋顶上的雪了。",
  adult: "爸爸的书架，我比它高了。",
};

/** 里程表：每一位从昨天的数字滚到今天的 */
function Odometer({ from, to, delay }: { from: number; to: number; delay: number }) {
  const a = String(from).padStart(String(to).length, " ");
  const b = String(to);
  return (
    <span className="dt-odo" aria-hidden>
      {Array.from(b).map((d, i) => {
        const was = a[i] ?? " ";
        const same = was === d;
        return (
          <span key={i} className={`dt-digit k${i % 3}`}>
            {same ? (
              <span className="dt-roll">{d}</span>
            ) : (
              <motion.span
                className="dt-roll col"
                initial={{ y: "0%" }}
                animate={{ y: "-50%" }}
                transition={{ delay: delay + i * 0.08, type: "spring", stiffness: 210, damping: 19 }}
              >
                <span>{was.trim() || " "}</span>
                <span>{d}</span>
              </motion.span>
            )}
          </span>
        );
      })}
    </span>
  );
}

function Snow() {
  return (
    <svg viewBox="-10 -10 20 20" className="dt-snow" aria-hidden>
      <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M0-8V8M-7-4L7 4M-7 4L7-4" />
      </g>
    </svg>
  );
}

export default function DayTurn({ day, onDone }: { day: DayInfo; onDone: () => void }) {
  const grew = day.grew;
  const [phase, setPhase] = useState<"count" | "grow" | "hold">("count");
  const doneRef = useRef(false);
  const close = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  };

  // 身高尺：长了一格的那天从旧刻度涨到新刻度
  const cm = useMotionValue(grew ? grew.from_cm : day.cm);
  const fill = useTransform(cm, (v) => `${((v - 25) / (85 - 25)) * 100}%`);
  const ksScale = useTransform(cm, (v) => v / (grew ? grew.to_cm : day.cm));
  const cmText = useTransform(cm, (v) => `${Math.round(v)}`);

  useEffect(() => {
    const ts: number[] = [];
    if (grew) {
      ts.push(window.setTimeout(() => {
        setPhase("grow");
        animate(cm, grew.to_cm, { duration: 1.3, ease: [0.3, 1.4, 0.5, 1] });
      }, 1900));
      ts.push(window.setTimeout(() => setPhase("hold"), 3300));
      ts.push(window.setTimeout(close, 7200));
    } else {
      ts.push(window.setTimeout(close, 4300));
    }
    const onKey = (e: KeyboardEvent) => {
      if (["Enter", " ", "Escape"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      ts.forEach(clearTimeout);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const todayIdx = day.strip.findIndex((s) => s.today);
  const month = Number(day.date.slice(5, 7));
  const label = grew ? `第 ${day.n} 天 · ${grew.from_name}到${grew.to_name}` : `第 ${day.n} 天`;

  return (
    <motion.div
      className={`dt${grew ? " grew" : ""}`}
      role="dialog"
      aria-label={label}
      onPointerDown={close}
      initial={{ opacity: 1 }}
      exit={{
        scaleY: [1, 0.05, 0.05],
        scaleX: [1, 1.3, 1.3],
        x: [0, 0, -window.innerWidth * 0.6],
        opacity: [1, 1, 0],
        transition: { duration: 0.46, times: [0, 0.55, 1], ease: "easeIn" },
      }}
    >
      {/* 海水大圆盘从中间张开；白色斜切从右下扫进来 */}
      <motion.div
        className="dt-disc"
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 120, damping: 18 }}
      >
        {[0, 1, 2].map((i) => (
          <i key={i} style={{ animationDelay: `${-i * 1.1}s` }} />
        ))}
      </motion.div>
      <motion.div
        className="dt-slab"
        initial={{ x: "110%" }}
        animate={{ x: "0%" }}
        transition={{ delay: 0.12, type: "spring", stiffness: 180, damping: 24 }}
      />

      {/* 巨字：第 N 天 */}
      <div className="dt-count">
        <motion.span
          className="dt-tag slant"
          initial={{ x: -120, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ delay: 0.2, type: "spring", stiffness: 300, damping: 24 }}
        >
          DAY · 和看山一起
        </motion.span>
        <motion.div
          className="dt-big"
          initial={{ y: 80, opacity: 0, skewX: -8 }}
          animate={{ y: 0, opacity: 1, skewX: -8 }}
          transition={{ delay: 0.25, type: "spring", stiffness: 240, damping: 20 }}
        >
          <span className="dt-di k0">第</span>
          <Odometer from={Math.max(0, day.n - 1)} to={day.n} delay={0.7} />
          <span className="dt-di k1">天</span>
        </motion.div>
        <motion.div
          className="dt-sub"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.9 }}
        >
          <b>{month}</b>月<b>{Number(day.date.slice(8))}</b>日
          {day.streak > 1 && <span className="dt-streak">连着来了 {day.streak} 天</span>}
        </motion.div>
      </div>

      {/* 日期条：往左挪一格，橙色三角从昨天跳到今天 */}
      <motion.ol
        className="dt-strip"
        initial={{ x: "calc(var(--cell) * 1)", opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ x: { delay: 0.5, type: "spring", stiffness: 160, damping: 20 }, opacity: { delay: 0.3, duration: 0.2 } }}
      >
        {day.strip.map((s, i) => (
          <li key={s.day} className={`${s.today ? "today" : ""}${s.came ? " came" : ""}${i > todayIdx ? " after" : ""}`}>
            <small>{DOW[s.dow]}</small>
            <b>{s.dom}</b>
            {s.came && !s.today && <Snow />}
            {s.today && (
              <motion.span
                className="dt-cursor"
                initial={{ x: "calc(var(--cell) * -1)", y: -6 }}
                animate={{ x: 0, y: 0 }}
                transition={{ delay: 1.05, type: "spring", stiffness: 420, damping: 16 }}
              />
            )}
          </li>
        ))}
      </motion.ol>

      {/* 看山 + 身高尺 */}
      <motion.div
        className="dt-me"
        initial={{ x: 140, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ delay: 0.35, type: "spring", stiffness: 200, damping: 22 }}
      >
        <div className="dt-ruler-wrap" aria-hidden>
          <div className="dt-ruler" />
          {RULER.map((r) => (
            <span key={r} className="tick" style={{ bottom: `${((r - 25) / 60) * 100}%` }}>
              {r}
            </span>
          ))}
          <motion.span className="dt-fill" style={{ height: fill }} />
          {day.next && <span className="dt-ghost" style={{ bottom: `${((day.next.cm - 25) / 60) * 100}%` }} />}
          <motion.span className="dt-cm" style={{ bottom: fill }}>
            <motion.b>{cmText}</motion.b>
            <small>cm</small>
          </motion.span>
        </div>
        <motion.img
          className="dt-ks"
          src={grew && phase !== "count" ? "/kanshan/pose/aha.webp" : "/kanshan/idle.webp"}
          alt=""
          draggable={false}
          style={{ scale: ksScale }}
        />
      </motion.div>

      {/* 长了一格：橙色横带砸下来 */}
      {grew && phase !== "count" && (
        <motion.div
          className="dt-grow"
          initial={{ scaleY: 0.05, scaleX: 1.6, opacity: 0 }}
          animate={{ scaleY: 1, scaleX: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 520, damping: 22 }}
        >
          <small>长高了</small>
          <b className="slant">{grew.to_name}</b>
          <span>
            {grew.from_cm} → {grew.to_cm} cm
          </span>
          {GROW_LINE[grew.to] && <q>{GROW_LINE[grew.to]}</q>}
        </motion.div>
      )}

      {/* 平常的日子：下一次长高还差什么 */}
      {!grew && day.next && (
        <motion.div
          className="dt-next"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.3 }}
        >
          <small>下一次长高 · {day.next.name} {day.next.cm} cm</small>
          <ul>
            {day.next.need.map((n) => (
              <li key={n.key} className={n.have >= n.need ? "ok" : ""}>
                <span>{n.label}</span>
                <i style={{ width: `${(n.have / n.need) * 100}%` }} />
                <b>
                  {n.have}/{n.need}
                </b>
              </li>
            ))}
          </ul>
        </motion.div>
      )}
      {day.preview && <span className="dt-preview">预览</span>}
    </motion.div>
  );
}
