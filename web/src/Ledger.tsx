import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type LedgerClaim, type LedgerView } from "./api";
import { FindBox, hits, mark } from "./Find";
import { coverR, irisClose, spring } from "./motion";
import { play } from "./sfx";
import { Ransom } from "./WordMenu";
import "./ledger.css";

/**
 * 账本 = 算术课（后端 server/app/ledger.py）。
 * 冰屋地上一本小账本；点开 = 圆形展开成一整页账。
 * 左：深色斜板，你在这里记一笔，看山来算今天一共花了多少——他可能算错（忘进位、小数点、漏一笔），
 *     双色块"对 / 算错了"：你抓到他就改，你没抓到他自己也会回头改。
 * 右：横线账页（这个月的每一笔，按天分组）+ 一条按类分的百分比色条 + 看山用百分比做的小结。
 */

export function LedgerProp({ height, left, bottom, onOpen }: { height: number; left: number; bottom: number; onOpen: (r: DOMRect) => void }) {
  return (
    <motion.button
      type="button"
      className="ld-prop"
      style={{ height, left, bottom }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      whileTap={{ scale: 0.96 }}
      aria-label="账本"
    >
      <img src="/scene/items/ledger.webp" alt="" draggable={false} />
      <span className="bk-tag slant">账本</span>
    </motion.button>
  );
}

const CAT_COLOR: Record<string, string> = { 吃的: "#f77a31", 路上: "#1772f6", 学习: "#18afff", 家里: "#7b61ff", 玩: "#e2483d", 别的: "#9aa3b5" };

export default function Ledger({ origin, onClose }: { origin: { x: number; y: number } | null; onClose: () => void }) {
  const [v, setV] = useState<LedgerView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [item, setItem] = useState("");
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState<"out" | "in">("out");
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<string>("记一笔吧。我来算。");
  const [claim, setClaim] = useState<LedgerClaim | null>(null);
  const [verdict, setVerdict] = useState<"caught" | "self" | null>(null);
  const [q, setQ] = useState("");
  const itemRef = useRef<HTMLInputElement>(null);
  const o = origin ?? { x: window.innerWidth * 0.2, y: window.innerHeight * 0.8 };
  const at = `${((o.x / window.innerWidth) * 100).toFixed(2)}% ${((o.y / window.innerHeight) * 100).toFixed(2)}%`;

  useEffect(() => {
    api
      .ledger()
      .then(setV)
      .catch(() => setErr("账本翻不开。等一下再来。"));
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

  function add(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    if (busy || !item.trim() || !(n > 0)) return;
    setBusy(true);
    setVerdict(null);
    api
      .ledgerAdd(item.trim(), n, kind)
      .then((r) => {
        setV(r);
        setSay(r.say);
        setClaim(r.claim);
        setItem("");
        setAmount("");
        play("drop");
        if (!r.claim) itemRef.current?.focus();
      })
      .catch((x: Error & { detail?: string }) => setSay(x.detail || "风把账本吹翻页了。再记一次？"))
      .finally(() => setBusy(false));
  }
  function check(ok: boolean) {
    if (!claim || busy) return;
    setBusy(true);
    api
      .ledgerCheck(claim.id, ok)
      .then((r) => {
        setV(r);
        setSay(r.say);
        setClaim(null);
        // 你说"算错了"且真错了 = 你抓到他；你说"对"却不对 = 他自己回头改的
        setVerdict(!ok && r.right ? "caught" : ok && !r.right ? "self" : null);
        play(r.right ? (ok ? "select" : "chime") : "wrong");
        itemRef.current?.focus();
      })
      .catch(() => setSay("我没听清。再说一次？"))
      .finally(() => setBusy(false));
  }

  // 按天分组（新的在上）
  const days = useMemo(() => {
    const es = (v?.entries ?? []).filter((e) => !q.trim() || hits(q, e.item, e.cat, e.text));
    const g: { day: string; list: typeof es }[] = [];
    for (const e of es) {
      const last = g[g.length - 1];
      if (last && last.day === e.day) last.list.push(e);
      else g.push({ day: e.day, list: [e] });
    }
    return g;
  }, [v, q]);
  const md = (d: string) => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`;

  return (
    <>
      <Guide id="ledger" />
    <motion.div
      className="ld"
      initial={{ clipPath: `circle(0% at ${at})` }}
      animate={{ clipPath: `circle(150% at ${at})`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${at})`, `circle(0px at ${at})`], transition: irisClose }}
      transition={{ duration: 0.75, ease: [0.6, 0, 0.3, 1] }}
      role="dialog"
      aria-label="账本"
    >
      <header className="ld-hud">
        <button type="button" className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </button>
      </header>

      <div className="ld-wrap">
        {/* ---------- 左：看山算账 ---------- */}
        <section className="ld-calc">
          <div className="ld-ks">
            <img src={`/kanshan/tone/${busy ? "sway" : verdict === "caught" ? "greet" : "computer"}.webp`} alt="看山" draggable={false} />
            <AnimatePresence mode="wait">
              <motion.p
                key={say}
                className={`ld-bubble${claim ? " ask" : ""}`}
                initial={{ scale: 0.6, opacity: 0, y: 10 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={spring.pop}
              >
                {claim ? (
                  <>
                    {say.split(claim.text)[0]}
                    <b className="ld-claim">{claim.text}</b>
                    {say.split(claim.text).slice(1).join(claim.text)}
                  </>
                ) : (
                  say
                )}
              </motion.p>
            </AnimatePresence>
          </div>

          <AnimatePresence mode="wait">
            {claim ? (
              <motion.div key="check" className="ld-check" initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -30, opacity: 0 }} transition={spring.swing}>
                <button type="button" className="ok" disabled={busy} onClick={() => check(true)}>
                  对
                </button>
                <button type="button" className="no" disabled={busy} onClick={() => check(false)}>
                  算错了
                </button>
              </motion.div>
            ) : (
              <motion.form key="add" className="ld-add" onSubmit={add} initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -30, opacity: 0 }} transition={spring.swing}>
                <div className="ld-kind" role="radiogroup" aria-label="花出去还是进来">
                  {(["out", "in"] as const).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
                      {k === "out" ? "花了" : "进账"}
                    </button>
                  ))}
                </div>
                <input ref={itemRef} value={item} onChange={(e) => setItem(e.target.value)} maxLength={24} placeholder={kind === "out" ? "买了什么：午饭、地铁、一本书" : "哪来的：工资、压岁钱"} aria-label="是什么" autoFocus />
                <input
                  className="num"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                  inputMode="decimal"
                  placeholder="多少钱"
                  aria-label="多少钱"
                />
                <button type="submit" className="ld-go slant" disabled={busy || !item.trim() || !(Number(amount) > 0)}>
                  记一笔
                </button>
              </motion.form>
            )}
          </AnimatePresence>
          {v && v.caught > 0 && (
            <p className="ld-caught">
              你抓到他算错 <b>{v.caught}</b> 次了
            </p>
          )}
        </section>

        {/* ---------- 右：账页 ---------- */}
        <article className="ld-page">
          <div className="ld-mast">
            <Ransom text="看山记账" />
            <p>{v ? `${Number(v.month.slice(5))} 月` : ""}</p>
          </div>
          {err && <p className="ld-empty">{err}</p>}
          {v && (
            <>
              <dl className="ld-sums">
                <div>
                  <dt>今天花了</dt>
                  <dd>{v.today_out}</dd>
                </div>
                <div>
                  <dt>这个月花了</dt>
                  <dd>{v.month_out}</dd>
                </div>
                <div className="in">
                  <dt>这个月进账</dt>
                  <dd>{v.month_in}</dd>
                </div>
              </dl>
              {v.cats.length > 0 && (
                <div className="ld-bar" aria-label="按类分的百分比">
                  {v.cats.map((c, i) => (
                    <motion.span
                      key={c.name}
                      style={{ background: CAT_COLOR[c.name] ?? "#9aa3b5" }}
                      initial={{ flexGrow: 0 }}
                      animate={{ flexGrow: Math.max(c.pct, 3) }}
                      transition={{ ...spring.swing, delay: 0.3 + i * 0.06 }}
                      title={`${c.name} ${c.pct}%`}
                    >
                      {c.pct >= 9 && (
                        <>
                          {c.name} <b>{c.pct}%</b>
                        </>
                      )}
                    </motion.span>
                  ))}
                </div>
              )}
              <p className="ld-summary">
                <span className="slant">看山的小结</span>
                {v.summary}
              </p>
              {v.entries.length > 6 && <FindBox value={q} onChange={setQ} placeholder={`在 ${v.entries.length} 笔里找`} label="在账本里找" />}
              {v.entries.length === 0 && <p className="ld-empty">这个月还没记过。左边记第一笔。</p>}
              <div className="ld-days">
                {days.map((g) => (
                  <section key={g.day}>
                    <h4>
                      {md(g.day)}
                      {g.day === v.today && <em>今天</em>}
                    </h4>
                    <ol>
                      {g.list.map((e) => (
                        <motion.li key={e.id} layout initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={spring.swing} className={e.kind}>
                          <i style={{ background: e.kind === "in" ? "#2bb673" : CAT_COLOR[e.cat] ?? "#9aa3b5" }} aria-hidden />
                          <span>{mark(e.item, q)}</span>
                          <small>{e.kind === "in" ? "进账" : e.cat}</small>
                          <b>
                            {e.kind === "in" ? "+" : "−"}
                            {e.text}
                          </b>
                        </motion.li>
                      ))}
                    </ol>
                  </section>
                ))}
                {q.trim() && days.length === 0 && <p className="ld-empty">没找到"{q.trim()}"。</p>}
              </div>
            </>
          )}
        </article>
      </div>
    </motion.div>
    </>
  );
}
