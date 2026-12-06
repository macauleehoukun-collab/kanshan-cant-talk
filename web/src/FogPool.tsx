/**
 * 雾海 · 词库：哪些词不要 / 只要哪些词。
 * 手画的 51 张牌 + 词库按学段分的六千多个词（后端 /fogsea/bank，一次拿全，在前端筛）。
 */
import { motion } from "motion/react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { api, type FogOverview, type FogPrefs } from "./api";
import { FogCard } from "./FogFight";
import { ease } from "./motion";
import { play } from "./sfx";
import { Ransom } from "./WordMenu";

const POS_NAME: Record<string, [string, string]> = { n: ["名词", "NOUNS"], adj: ["形容词", "ADJECTIVES"], v: ["动词", "VERBS"], fn: ["小词", "LITTLE WORDS"] };
type BankRow = [string, string, string, number];
let bankP: Promise<BankRow[]> | null = null;
export function loadBank() {
  bankP ??= api.fogBank().then((r) => r.rows).catch((e) => {
    bankP = null;
    throw e;
  });
  return bankP;
}
const SHELF: Record<number, [string, string]> = { 0: ["手画的牌", "CARDS"], 1: ["小学", "PRIMARY"], 2: ["初中", "JUNIOR"], 3: ["高中", "SENIOR"], 4: ["四级", "CET-4"], 5: ["六级", "CET-6"] };
const TILT = [-2, 1.5, -1, 2, -1.5, 1, -0.5];
const PAGE = 240;

export default function WordPool({ ov, onClose }: { ov: FogOverview; onClose: (p?: FogPrefs) => void }) {
  const p0 = ov.prefs ?? { diff: "normal", word_mode: "all" as const, off: [], only: [], level: 3, topics: [] };
  const [mode, setMode] = useState<"all" | "only">(p0.word_mode);
  const [off, setOff] = useState<Set<string>>(() => new Set(p0.off));
  const [only, setOnly] = useState<Set<string>>(() => new Set(p0.only));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rows, setRows] = useState<BankRow[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [shelf, setShelf] = useState<number>(p0.level || 3);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  // 上一次随便抽的那一批：words 是抽到的，src 是从哪些词里抽的（换一批还从这里抽）
  const [roll, setRoll] = useState<{ words: string[]; src: string[]; n: number; from: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const cards = useMemo(() => Object.values(ov.catalog.cards), [ov.catalog.cards]);
  const handRows = useMemo<BankRow[]>(() => cards.map((c) => [c.id, c.zh, c.pos, 0]), [cards]);
  const all = rows ?? handRows;
  const posOf = useMemo(() => new Map(all.map((r) => [r[0], r[2]])), [all]);

  function fetchBank() {
    setLoadErr(false);
    loadBank().then(setRows, () => setLoadErr(true));
  }
  useEffect(fetchBank, []);
  // 架子在手机上横着滑：选中的那一档滑进来
  useEffect(() => {
    const rail = railRef.current;
    const on = rail?.querySelector<HTMLElement>("button.on");
    if (rail && on) rail.scrollTo({ left: Math.max(0, on.offsetLeft - rail.clientWidth / 2 + on.offsetWidth / 2), behavior: "smooth" });
  }, [shelf]);
  // 换了一档 / 搜了别的：回到顶上，从头一页页铺
  useEffect(() => {
    setLimit(PAGE);
    bodyRef.current?.scrollTo({ top: 0 });
  }, [shelf, q, pos, mode]);
  useEffect(() => {
    const el = moreRef.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && setLimit((n) => n + PAGE), { root: bodyRef.current, rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  });

  const picked = mode === "only" ? only : off;
  const qt = q.trim().toLowerCase();
  const counts = useMemo(() => {
    const c: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of all) c[r[3]]++;
    return c;
  }, [all]);
  const list = useMemo(() => {
    let src: BankRow[];
    if (qt) {
      const zh = q.trim();
      const hit = all.filter((r) => r[0].toLowerCase().includes(qt) || r[1].includes(zh));
      src = [...hit.filter((r) => r[0].toLowerCase().startsWith(qt)), ...hit.filter((r) => !r[0].toLowerCase().startsWith(qt))];
    } else if (shelf === -1) src = all.filter((r) => picked.has(r[0]));
    else src = all.filter((r) => r[3] === shelf);
    if (pos !== "all") src = src.filter((r) => r[2] === pos);
    return src;
  }, [all, qt, q, shelf, pos, picked]);
  const cardView = !qt && shelf === 0;

  const isIn = (w: string) => (mode === "only" ? only.has(w) : !off.has(w));
  const nouns = [...only].filter((w) => posOf.get(w) === "n").length;
  const total = all.length;
  const problem = mode === "only" ? (only.size < 4 ? `再挑 ${4 - only.size} 个` : nouns === 0 ? "里面要有名词" : null) : total - off.size < 6 ? "至少留 6 个词" : null;

  function tap(w: string) {
    play("tap");
    setErr(null);
    const flip = (s: Set<string>) => {
      const n = new Set(s);
      if (n.has(w)) n.delete(w);
      else n.add(w);
      return n;
    };
    if (mode === "only") setOnly(flip);
    else setOff(flip);
  }
  const nIn = list.reduce((k, r) => k + (isIn(r[0]) ? 1 : 0), 0);
  function bulk(keep: boolean) {
    play("select");
    setErr(null);
    const ws = list.map((r) => r[0]);
    // keep = 这些都留下（all：从 off 里拿掉；only：放进 only）
    const add = mode === "only" ? keep : !keep;
    (mode === "only" ? setOnly : setOff)((s) => {
      const n = new Set(s);
      for (const w of ws) {
        if (add) n.add(w);
        else n.delete(w);
      }
      return n;
    });
  }
  // 随便抽 n 个：从眼前这一档（搜索 / 词性筛过的）里抽，切到"只要我挑的"，翻到"挑了的"给你看
  const srcRows = !qt && shelf === -1 ? all.filter((r) => r[3] === (p0.level || 3) && (pos === "all" || r[2] === pos)) : list;
  const srcName = (qt ? "搜到的词" : SHELF[shelf === -1 ? p0.level || 3 : shelf][0]) + (pos !== "all" ? ` · ${POS_NAME[pos][0]}` : "");
  function draw(n: number, src: string[], from: string, again: boolean) {
    const base = new Set(mode === "only" ? only : []);
    if (again && roll) for (const w of roll.words) base.delete(w);
    const cand = src.filter((w) => !base.has(w));
    for (let i = cand.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cand[i], cand[j]] = [cand[j], cand[i]];
    }
    const got = cand.slice(0, n);
    // 一个名词都没有就出不了牌：换进来一个
    if (![...base, ...got].some((w) => posOf.get(w) === "n")) {
      const nouns = all.filter((r) => r[2] === "n" && r[3] === (p0.level || 3) && !base.has(r[0]));
      const noun = cand.slice(n).find((w) => posOf.get(w) === "n") ?? nouns[Math.floor(Math.random() * nouns.length)]?.[0];
      if (noun) got[Math.max(0, Math.min(got.length, n) - 1)] = noun;
    }
    if (!got.length) return;
    play("select");
    setErr(null);
    setMode("only");
    setOnly(new Set([...base, ...got]));
    setRoll({ words: got, src, n, from });
    setQ("");
    setPos("all");
    setShelf(-1);
  }

  async function save() {
    if (problem || saving) return;
    setSaving(true);
    try {
      const pr = await api.fogPrefs({ word_mode: mode, off: [...off], only: [...only] });
      play("select");
      onClose(pr);
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "没存上，再试一次。");
    } finally {
      setSaving(false);
    }
  }

  const posOpts = cardView ? ["all", "n", "v", "adj", "fn"] : ["all", "n", "v", "adj"];
  const shown = list.slice(0, limit);
  const flat = !!qt || shelf === -1;
  let lastL = "";

  let body: React.ReactNode;
  if (cardView) {
    body = (["n", "adj", "v", "fn"] as const)
      .filter((g) => pos === "all" || pos === g)
      .map((g) => {
        const gl = cards.filter((c) => c.pos === g).sort((a, b) => a.tier - b.tier || a.word.localeCompare(b.word));
        return (
          <section key={g} className="fg-pool-group">
            <h3>
              {POS_NAME[g][0]}
              <small>{POS_NAME[g][1]}</small>
            </h3>
            <div className="fg-deck-grid">
              {gl.map((c) => {
                const out = !isIn(c.id);
                const pk = mode === "only" && only.has(c.id);
                return (
                  <div key={c.id} className={`fg-deck-cell fg-pool-cell${out ? " out" : ""}${pk ? " picked" : ""}`}>
                    <FogCard c={{ w: c.id }} dim={out} onClick={() => tap(c.id)} />
                    {mode === "all" && out && <i className="fg-pool-stamp">不要</i>}
                    {pk && <i className="fg-pool-check" aria-hidden />}
                  </div>
                );
              })}
            </div>
          </section>
        );
      });
  } else if (!rows && loadErr) {
    body = (
      <p className="fg-pool-note">
        词库没拿到。
        <button type="button" className="fg-link" onClick={fetchBank}>
          再试一次
        </button>
      </p>
    );
  } else if (!rows && shelf !== -1) {
    body = <p className="fg-pool-note">词库搬过来……</p>;
  } else if (list.length === 0) {
    body = <p className="fg-pool-note">{qt ? "没有这个词" : shelf === -1 ? (mode === "only" ? "还没挑" : "一个都没去掉") : "这一档没有"}</p>;
  } else {
    body = (
      <div className="fg-pool-words">
        {shown.map((r) => {
          const L = flat ? "" : r[0][0].toUpperCase();
          const head = !!L && L !== lastL;
          if (L) lastL = L;
          const inn = isIn(r[0]);
          const ri = shelf === -1 && roll ? roll.words.indexOf(r[0]) : -1;
          return (
            <Fragment key={r[0]}>
              {head && <h4 className="fg-pool-letter">{L}</h4>}
              <button
                type="button"
                className={`fg-pool-w p-${r[2]}${mode === "all" && !inn ? " out" : ""}${mode === "only" && inn ? " picked" : ""}${ri >= 0 ? " rolled" : ""}`}
                style={ri >= 0 ? { animationDelay: `${Math.min(ri, 40) * 22}ms` } : undefined}
                onClick={() => tap(r[0])}
                aria-pressed={mode === "only" ? inn : !inn}
              >
                <b>{r[0]}</b>
                <span>{r[1]}</span>
                {flat && <i>{r[3] === 0 ? "牌" : SHELF[r[3]][0]}</i>}
              </button>
            </Fragment>
          );
        })}
        {list.length > limit && <div ref={moreRef} className="fg-pool-more" />}
      </div>
    );
  }

  return (
    <motion.div
      className="fg-deck fg-pool"
      initial={{ clipPath: "inset(0 0 100% 0)" }}
      animate={{ clipPath: "inset(0 0 0% 0)" }}
      exit={{ clipPath: "inset(100% 0 0 0)", transition: { duration: 0.3, ease: ease.in } }}
      transition={{ duration: 0.45, ease: ease.out }}
    >
      <header>
        <Ransom text="词库" />
        <b className="fg-pool-total">
          {total}
          <small>WORDS</small>
        </b>
        <small>路上的奖励只从这里出</small>
        <button type="button" className="fg-close slant" onClick={() => onClose()}>
          算了
        </button>
      </header>
      <div className="fg-pool-mode" role="tablist">
        <button type="button" role="tab" aria-selected={mode === "all"} className={`slant${mode === "all" ? " on" : ""}`} onClick={() => { setMode("all"); setErr(null); setRoll(null); }}>
          <b>全部的词</b>
          <small>点掉不想要的</small>
        </button>
        <button type="button" role="tab" aria-selected={mode === "only"} className={`slant${mode === "only" ? " on" : ""}`} onClick={() => { setMode("only"); setErr(null); }}>
          <b>只要我挑的</b>
          <small>点上想练的</small>
        </button>
      </div>
      <nav ref={railRef} className={`fg-pool-rail${qt ? " dim" : ""}`}>
        {[0, 1, 2, 3, 4, 5].map((k, i) => (
          <button key={k} type="button" className={`slant${!qt && shelf === k ? " on" : ""}${k === p0.level ? " mylv" : ""}`} style={{ rotate: `${TILT[i]}deg` }} onClick={() => { play("tap"); setQ(""); setShelf(k); }}>
            <b>{SHELF[k][0]}</b>
            <small>{SHELF[k][1]}</small>
            <i>{k === 0 || rows ? counts[k] : "…"}</i>
            {k === p0.level && <em>你的学段</em>}
          </button>
        ))}
        <button type="button" className={`slant mine${!qt && shelf === -1 ? " on" : ""}`} style={{ rotate: `${TILT[6]}deg` }} onClick={() => { play("tap"); setQ(""); setShelf(-1); }}>
          <b>{mode === "only" ? "挑了的" : "不要的"}</b>
          <small>{mode === "only" ? "PICKED" : "LEFT OUT"}</small>
          <i>{picked.size}</i>
        </button>
      </nav>
      <div className="fg-pool-tools">
        <label className="fg-pool-search slant">
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5 21 21" />
          </svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜英文或中文" enterKeyHint="search" autoComplete="off" spellCheck={false} />
          {q && (
            <button type="button" aria-label="清掉" onClick={() => setQ("")}>
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          )}
        </label>
        <div className="fg-pool-pos">
          {posOpts.map((k) => (
            <button key={k} type="button" className={`p-${k}${pos === k ? " on" : ""}`} onClick={() => setPos(k)}>
              {k === "all" ? "都看" : POS_NAME[k][0]}
            </button>
          ))}
        </div>
        {list.length > 0 && (
          <div className="fg-pool-bulks">
            {mode === "only" ? (
              <>
                {nIn > 0 && <button type="button" className="fg-pool-bulk ghost slant" onClick={() => bulk(false)}>这些都不挑</button>}
                {nIn < list.length && <button type="button" className="fg-pool-bulk slant" onClick={() => bulk(true)}>这 {list.length} 个全挑上</button>}
              </>
            ) : (
              <>
                {nIn < list.length && <button type="button" className="fg-pool-bulk ghost slant" onClick={() => bulk(true)}>都要回来</button>}
                {nIn > 0 && <button type="button" className="fg-pool-bulk slant" onClick={() => bulk(false)}>这 {list.length} 个都不要</button>}
              </>
            )}
          </div>
        )}
      </div>
      <div className="fg-pool-body" ref={bodyRef}>
        {qt && rows && <p className="fg-pool-hits">搜到 {list.length} 个</p>}
        {body}
      </div>
      <footer className="fg-pool-foot">
        <div className="fg-pool-dice">
          <svg viewBox="0 0 32 32" aria-hidden>
            <path d="M6 9.5 16 4l10 5.5v13L16 28 6 22.5z" />
            <path d="M6 9.5 16 15l10-5.5M16 15v13" />
            <circle cx="16" cy="9.3" r="1.6" />
            <circle cx="10" cy="16.5" r="1.4" />
            <circle cx="12.5" cy="21" r="1.4" />
            <circle cx="21.5" cy="17" r="1.4" />
            <circle cx="20" cy="22" r="1.4" />
          </svg>
          <span>
            <b>随便抽</b>
            <small>从{roll && shelf === -1 && !qt ? roll.from : srcName}里</small>
          </span>
          {[10, 20, 50].map((n) => (
            <button key={n} type="button" className="slant" disabled={!rows && !cardView} onClick={() => draw(n, srcRows.map((r) => r[0]), srcName, false)}>
              {n}
            </button>
          ))}
          {roll && shelf === -1 && !qt && (
            <button type="button" className="again slant" onClick={() => draw(roll.n, roll.src, roll.from, true)}>
              换一批
            </button>
          )}
        </div>
        <span>
          {mode === "only" ? `挑了 ${only.size} 个` : off.size ? `去掉 ${off.size} 个，还剩 ${total - off.size} 个` : `${total} 个词都在`}
          {(err || problem) && <em>{err ?? problem}</em>}
        </span>
        <button type="button" className="fg-go slant" disabled={!!problem || saving} onClick={save}>
          {saving ? "……" : "就这些"}
        </button>
      </footer>
    </motion.div>
  );
}
