import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { api, type CaveHistoryRun, type CavePast, type CaveOverview } from "./api";
import Confirm from "./Confirm";
import { FindBox, hits, mark } from "./Find";
import { ease, spring } from "./motion";
import { play } from "./sfx";

/**
 * 冰窟的回看（用户 2026-11-26："怎么还不能回看或者是重置"）：
 * - 这一趟里走过的格子，点一下就能看那个房间里发生了什么（PeekCard）；
 * - 入口卡上"以前走过的"：每一趟都留着，能搜、能展开，也能一键清空（CaveHistory）。
 */

const OUTCOME: Record<string, string> = { good: "一下就想起来了", hard: "提示了一下才想起来", again: "翻了本子" };
const HOW: Record<string, string> = { won: "走到了最深处", cold: "冻得回家了", left: "先回家了" };
const TYPE: Record<string, string> = { echo: "回声", quiz: "冰壁上的题", rest: "温泉", treasure: "冰晶匣", boss: "回声墙", quiet: "安静的冰洞" };

/** 一个走完的房间：问了什么、你怎么答的、结果 */
export function PastRoom({ d, q = "" }: { d: CavePast; q?: string }) {
  if (d.type === "boss")
    return (
      <div className="cl-boss">
        {d.stages.map((s, i) => (
          <PastRoom key={i} d={s} q={q} />
        ))}
      </div>
    );
  if (d.type === "echo")
    return (
      <div className="cl-room">
        <span className="cl-k slant">回声 · {mark(d.title, q)}</span>
        {d.ask && <p className="cl-ask">他问：{mark(d.ask, q)}</p>}
        {d.answer && <p className="cl-ans">你说：{mark(d.answer, q)}</p>}
        <p className={`cl-out ${d.outcome ?? ""}`}>{OUTCOME[d.outcome ?? ""] ?? "还没答"}</p>
        {d.point && <p className="cl-point">{mark(d.point, q)}</p>}
      </div>
    );
  if (d.type === "quiz")
    return (
      <div className="cl-room">
        <span className="cl-k slant">冰壁上的题 · {mark(d.title, q)}</span>
        <p className="cl-ask">{mark(d.q, q)}</p>
        <p className="cl-ans">看山答：{mark(d.a, q)}</p>
        {d.verdict !== null && (
          <p className={`cl-out ${d.right ? "good" : "again"}`}>
            你判他{d.verdict ? "对" : "错"}，{d.right ? "判对了" : "判错了"}
          </p>
        )}
        {d.why && <p className="cl-point">{mark(d.why, q)}</p>}
      </div>
    );
  return (
    <div className="cl-room">
      <span className="cl-k slant">{TYPE[d.type] ?? d.type}</span>
      {d.line && <p className="cl-ask">{mark(d.line, q)}</p>}
    </div>
  );
}

function pastText(d: CavePast): string {
  if (d.type === "boss") return d.stages.map(pastText).join(" ");
  return Object.values(d).filter((v) => typeof v === "string").join(" ");
}

/** 这一趟里走过的格子：点开回看 */
export function PeekCard({ d, onClose }: { d: CavePast; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <motion.section
      className="cl-peek"
      initial={{ y: 60, opacity: 0, rotate: 2 }}
      animate={{ y: 0, opacity: 1, rotate: -1 }}
      exit={{ y: 40, opacity: 0, transition: { duration: 0.16, ease: ease.in } }}
      transition={spring.pop}
    >
      <header>
        <b className="slant">回看</b>
        <span>这一格里发生过的事</span>
        <button type="button" className="cl-x" onClick={onClose} aria-label="收起">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <PastRoom d={d} />
    </motion.section>
  );
}

function when(at: string) {
  const d = new Date(at);
  return Number.isNaN(+d) ? at.slice(0, 10) : `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 以前走过的每一趟 */
export function CaveHistory({ onClose, onReset }: { onClose: () => void; onReset: (o: CaveOverview) => void }) {
  const [runs, setRuns] = useState<CaveHistoryRun[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    api.caveHistory().then((r) => setRuns(r.runs)).catch(() => setRuns([]));
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && !asking && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose, asking]);
  const shown = useMemo(
    () => (runs ?? []).filter((r) => hits(q, HOW[r.result.how], ...r.result.echoed.map((e) => e.title), ...r.rooms.map(pastText))),
    [runs, q],
  );
  return (
    <motion.aside
      className="cl-hist"
      initial={{ x: "100%" }}
      animate={{ x: 0 }}
      exit={{ x: "100%", transition: { duration: 0.25, ease: ease.in } }}
      transition={spring.swing}
    >
      <header>
        <b className="slant">以前走过的</b>
        <button type="button" className="cl-x" onClick={onClose} aria-label="收起">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      {runs && runs.length > 2 && <FindBox value={q} onChange={setQ} placeholder="找一课、一道题、你说过的话" label="在走过的路里找" />}
      <ol className="cl-list">
        {runs === null && <li className="cl-empty">正在翻……</li>}
        {runs?.length === 0 && <li className="cl-empty">还没有记下来的一趟。走完一趟（或者先回家），这里就会多一条。</li>}
        {runs && runs.length > 0 && shown.length === 0 && <li className="cl-empty">没找到"{q.trim()}"。</li>}
        {shown.map((r) => {
          const on = open === r.id || !!q.trim();
          return (
            <li key={r.id} className={`cl-run ${r.result.how}`}>
              <button type="button" className="cl-run-head" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={on}>
                <span className="cl-when">{when(r.at)}</span>
                <b>{HOW[r.result.how]}</b>
                <span className="cl-meta">
                  第 {Math.min(r.result.depth, 6)} 层 · {r.result.crystals} 颗冰晶
                </span>
                <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden style={{ rotate: on ? "180deg" : "0deg" }}>
                  <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <AnimatePresence initial={false}>
                {on && (
                  <motion.div className="cl-rooms" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring.swing}>
                    {r.rooms.length ? r.rooms.map((d, i) => <PastRoom key={i} d={d} q={q} />) : <p className="cl-empty">这一趟没留下房间的记录。</p>}
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ol>
      {runs && runs.length > 0 && (
        <button type="button" className="cl-reset" onClick={() => setAsking(true)}>
          清空冰窟的记录
        </button>
      )}
      {asking && (
        <Confirm
          question="清空走过几趟、最深到哪、每一趟的回看？他学会的东西和记忆不会动。"
          okText="清空"
          danger
          onCancel={() => setAsking(false)}
          onOk={async () => {
            setAsking(false);
            const o = await api.caveReset();
            play("close");
            setRuns([]);
            onReset(o);
          }}
        />
      )}
    </motion.aside>
  );
}
