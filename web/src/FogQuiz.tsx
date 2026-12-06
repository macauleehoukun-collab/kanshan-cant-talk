import { AnimatePresence, motion } from "motion/react";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, type FogBook, type FogQ } from "./api";
import { speak, SpeakIcon } from "./Camp";
import { ChoiceStage, StageCards } from "./Stage";
import { FogCard } from "./FogFight";
import { LV_ZH } from "./fogrules";
import { ease, spring } from "./motion";
import { play } from "./sfx";
import { Ransom } from "./WordMenu";
import "./fogquiz.css";

/**
 * 雾海的题（后端 server/app/fogquiz.py 出题，答案跟着来，这里当场判、当场讲）。
 * 用户 11-27："多搞几种做题的题型"、"加一个收藏，可以把题目收藏起来"。
 * 九种题型共用一个 QuizCard：选项题直接用 ChoiceStage 那套大号斜卡（StageCards），拼写 / 连词成句 / 找错 / 配对各有自己的摆法。
 */
const TTS = "en-GB";

// ---------- 收藏：整个雾海共用一份 ----------
type Fav = { ids: Set<string>; toggle: (q: FogQ) => void };
const FavCtx = createContext<Fav>({ ids: new Set(), toggle: () => {} });
export function FavProvider({ children }: { children: React.ReactNode }) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    api.fogBook().then((b) => setIds(new Set(b.fav.map((x) => x.q.id)))).catch(() => {});
  }, []);
  const toggle = (q: FogQ) => {
    const on = !ids.has(q.id);
    play(on ? "chime" : "tap");
    setIds((s) => {
      const n = new Set(s);
      if (on) n.add(q.id);
      else n.delete(q.id);
      return n;
    });
    api.fogFav(q, on).catch(() =>
      setIds((s) => {
        const n = new Set(s);
        if (on) n.delete(q.id);
        else n.add(q.id);
        return n;
      }),
    );
  };
  return <FavCtx.Provider value={{ ids, toggle }}>{children}</FavCtx.Provider>;
}
export const useFav = () => useContext(FavCtx);

export function Star({ q, className = "" }: { q: FogQ; className?: string }) {
  const { ids, toggle } = useFav();
  const on = ids.has(q.id);
  return (
    <motion.button type="button" className={`fq-star${on ? " on" : ""} ${className}`} onClick={(e) => { e.stopPropagation(); toggle(q); }} whileTap={{ scale: 0.8, rotate: -20 }} aria-pressed={on} aria-label={on ? "取消收藏" : "收藏这道题"}>
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M12 2.6 14.9 8.7 21.5 9.5 16.6 14 17.9 20.6 12 17.3 6.1 20.6 7.4 14 2.5 9.5 9.1 8.7Z" />
      </svg>
      <span>{on ? "已收藏" : "收藏"}</span>
    </motion.button>
  );
}

/** 题目一行话（结算、题本列表里用） */
export function qLine(q: FogQ): string {
  switch (q.kind) {
    case "en2zh":
      return `${q.prompt} → ${q.options?.[q.answer as number]}`;
    case "zh2en":
    case "spell":
      return `${q.prompt} → ${q.kind === "spell" ? q.answer : q.options?.[q.answer as number]}`;
    case "listen":
      return `${q.say}`;
    case "match":
      return (q.pairs ?? []).map(([a, b]) => `${a} ${b}`).join(" · ");
    case "phrase":
      return `${(q.prompt ?? "").replace("___", String(q.options?.[q.answer as number] ?? ""))}　${q.sub ?? ""}`;
    default:
      return q.full ?? q.prompt ?? "";
  }
}

// ---------- 一道题 ----------
export function QuizCard({
  q, onDone, feedback = true, review = false, report = true, nextLabel = "下一题", compact = false,
}: {
  q: FogQ;
  /** 答完（有讲解时是点了"下一题"） */
  onDone: (ok: boolean, answer: unknown) => void;
  /** false：答完直接交（教看山那种，结果由外面演） */
  feedback?: boolean;
  /** 错题本里重做：答对了就从错题本拿出来 */
  review?: boolean;
  report?: boolean;
  nextLabel?: string;
  compact?: boolean;
}) {
  const [res, setRes] = useState<{ ok: boolean; a: unknown } | null>(null);
  useEffect(() => setRes(null), [q.id]);
  function answer(a: unknown, ok: boolean) {
    if (res) return;
    play(ok ? "right" : "wrong");
    if (report && (!ok || review)) api.fogAnswered(q, ok, review).catch(() => {});
    if (!feedback) {
      onDone(ok, a);
      return;
    }
    setRes({ ok, a });
    if (q.say && (q.kind === "order" || q.kind === "error" || q.kind === "choice" || ok)) setTimeout(() => speak(q.full ?? q.say!, TTS), 350);
  }
  const lv = LV_ZH[q.lv] ?? "";
  return (
    <div className={`fq k-${q.kind}${compact ? " compact" : ""}${res ? (res.ok ? " is-ok" : " is-bad") : ""}`}>
      <div className="fq-head">
        <span className="fq-kind slant">{q.kind_zh}</span>
        {q.topic_zh && q.topic !== "words" && <span className="fq-topic">{q.topic_zh}</span>}
        {lv && <span className="fq-lv">{lv}</span>}
        <Star q={q} />
      </div>
      <Prompt q={q} res={res} />
      <Body q={q} res={res} onAnswer={answer} />
      <AnimatePresence>
        {res && feedback && (
          <motion.div className={`fq-res ${res.ok ? "ok" : "bad"}`} initial={{ scaleX: 0, rotate: -3 }} animate={{ scaleX: 1, rotate: -1.5 }} exit={{ opacity: 0 }} transition={{ duration: 0.32, ease: ease.out }}>
            <b className="fq-res-big">{res.ok ? "对了" : "不对"}</b>
            <div className="fq-res-txt">
              {q.full && (
                <button type="button" className="fq-full" onClick={() => speak(q.full!, TTS)}>
                  <SpeakIcon size={14} /> {q.full}
                </button>
              )}
              {q.explain && <p>{q.explain}</p>}
            </div>
            <button type="button" className="fg-go slant fq-next" onClick={() => onDone(res.ok, res.a)} ref={(el) => el?.focus({ preventScroll: true })}>
              {nextLabel}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Prompt({ q, res }: { q: FogQ; res: { ok: boolean; a: unknown } | null }) {
  useEffect(() => {
    if (q.kind === "listen" || q.kind === "en2zh") {
      const t = setTimeout(() => speak(q.say ?? q.prompt ?? "", TTS), 420);
      return () => clearTimeout(t);
    }
  }, [q.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.kind === "en2zh") {
    return (
      <div className="fq-prompt word">
        <button type="button" className="fq-say" onClick={() => speak(q.prompt!, TTS)} aria-label="听一遍">
          <SpeakIcon size={18} />
        </button>
        <b lang="en">{q.prompt}</b>
        {q.sub && <small>{q.sub}</small>}
      </div>
    );
  }
  if (q.kind === "zh2en" || q.kind === "spell") {
    return (
      <div className="fq-prompt zh">
        <b>{q.prompt}</b>
        {q.sub && <small>{q.sub}</small>}
      </div>
    );
  }
  if (q.kind === "listen") {
    return (
      <div className="fq-prompt listen">
        <motion.button type="button" className="fq-bigsay" onClick={() => speak(q.say!, TTS)} whileTap={{ scale: 0.9 }} aria-label="再听一遍">
          <SpeakIcon size={34} />
          <i aria-hidden />
          <i aria-hidden />
        </motion.button>
        <small>听到的是哪个词？点喇叭再听一遍</small>
      </div>
    );
  }
  if (q.kind === "choice" || q.kind === "phrase") {
    const parts = (q.prompt ?? "").split("___");
    const shown = res ? String(q.options?.[q.answer as number] ?? "") : "";
    return (
      <div className="fq-prompt sent" lang="en">
        <p>
          {parts.map((p, i) => (
            <span key={i}>
              {p}
              {i < parts.length - 1 && <i className={`fq-blank${res ? " fill" : ""}`}>{res ? (parts.length > 2 ? shown.split(";")[i]?.trim() : shown) : ""}</i>}
            </span>
          ))}
        </p>
        {q.sub && <small>{q.sub}</small>}
      </div>
    );
  }
  if (q.kind === "order") return <div className="fq-prompt hint"><small>把词排成一句话</small></div>;
  if (q.kind === "error") return <div className="fq-prompt hint"><small>这句话里有一处错了，点出错的那个词</small></div>;
  if (q.kind === "match") return <div className="fq-prompt hint"><small>左边的词和右边的意思配成对</small></div>;
  return null;
}

function Body({ q, res, onAnswer }: { q: FogQ; res: { ok: boolean; a: unknown } | null; onAnswer: (a: unknown, ok: boolean) => void }) {
  if (q.kind === "spell") return <Spell q={q} res={res} onAnswer={onAnswer} />;
  if (q.kind === "order") return <Order q={q} res={res} onAnswer={onAnswer} />;
  if (q.kind === "error") return <ErrorPick q={q} res={res} onAnswer={onAnswer} />;
  if (q.kind === "match") return <Match q={q} res={res} onAnswer={onAnswer} />;
  const opts = q.options ?? [];
  const ans = q.answer as number;
  const words = opts.every((o) => o.length <= 14);
  return (
    <StageCards
      id={`fq:${q.id}`}
      words={words}
      keys={!res}
      pickLabel="就是它"
      items={opts.map((o, i) => ({
        key: String(i),
        text: <span lang={q.kind === "en2zh" ? "zh" : "en"}>{o}</span>,
        disabled: !!res,
        state: res ? (i === ans ? "right" : res.a === i ? "wrong" : "out") : undefined,
        stamp: res && i === ans ? "对" : res && res.a === i ? "错" : undefined,
      }))}
      onPick={(k) => {
        const i = Number(k);
        if (q.kind === "en2zh" || q.kind === "zh2en" || q.kind === "listen") speak(q.kind === "en2zh" ? q.prompt! : opts[i], TTS);
        onAnswer(i, i === ans);
      }}
    />
  );
}

function Spell({ q, res, onAnswer }: { q: FogQ; res: { ok: boolean; a: unknown } | null; onAnswer: (a: unknown, ok: boolean) => void }) {
  const letters = q.letters ?? [];
  const target = String(q.answer);
  const [picked, setPicked] = useState<number[]>([]);
  useEffect(() => setPicked([]), [q.id]);
  const word = picked.map((i) => letters[i]).join("");
  useEffect(() => {
    if (picked.length === target.length && !res) {
      const t = setTimeout(() => onAnswer(word, word.toLowerCase() === target.toLowerCase()), 240);
      return () => clearTimeout(t);
    }
  }, [picked.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fq-spell">
      <div className="fq-slots" lang="en">
        {Array.from({ length: target.length }, (_, i) => (
          <motion.b key={i} className={picked[i] != null ? "on" : ""} animate={picked[i] != null ? { y: [-10, 0] } : {}} transition={spring.pop}>
            {res ? target[i] : picked[i] != null ? letters[picked[i]] : ""}
          </motion.b>
        ))}
      </div>
      <div className="fq-tiles" lang="en">
        {letters.map((ch, i) => (
          <motion.button key={i} type="button" className="slant" disabled={!!res || picked.includes(i)} style={{ rotate: ((i * 37) % 11) - 5 }} whileTap={{ scale: 0.88 }}
            onClick={() => { play("tap"); setPicked((p) => [...p, i]); }}>
            {ch}
          </motion.button>
        ))}
      </div>
      {!res && (
        <div className="fq-row">
          <button type="button" className="fq-mini" disabled={!picked.length} onClick={() => setPicked((p) => p.slice(0, -1))}>退一个</button>
          <button type="button" className="fq-mini" disabled={!picked.length} onClick={() => setPicked([])}>重来</button>
          {letters.length > target.length && <small>有 {letters.length - target.length} 个字母用不上</small>}
        </div>
      )}
    </div>
  );
}

function Order({ q, res, onAnswer }: { q: FogQ; res: { ok: boolean; a: unknown } | null; onAnswer: (a: unknown, ok: boolean) => void }) {
  const toks = q.tokens ?? [];
  const [line, setLine] = useState<number[]>([]);
  useEffect(() => setLine([]), [q.id]);
  const left = toks.map((t, i) => ({ t, i })).filter((x) => !line.includes(x.i));
  const full = line.length === toks.length;
  function submit() {
    const a = line.map((i) => toks[i]);
    const ok = a.map((x) => x.toLowerCase()).join(" ") === (q.answer as string[]).map((x) => x.toLowerCase()).join(" ");
    onAnswer(a, ok);
  }
  return (
    <div className="fq-order" lang="en">
      <div className={`fq-line${full ? " full" : ""}`}>
        {line.length === 0 && <span className="fq-ph">从下面点词，按顺序排</span>}
        <AnimatePresence initial={false}>
          {line.map((i, k) => (
            <motion.button key={i} type="button" layout className="fq-tok on slant" disabled={!!res} onClick={() => { play("tap"); setLine((l) => l.filter((x) => x !== i)); }}
              initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1, rotate: ((k * 29) % 7) - 3 }} exit={{ opacity: 0, scale: 0.6 }} transition={spring.pop}>
              {k === 0 && toks[i][0] !== "I" ? toks[i][0].toUpperCase() + toks[i].slice(1) : toks[i]}
            </motion.button>
          ))}
        </AnimatePresence>
        {full && <span className="fq-end">{q.end}</span>}
      </div>
      {res && !res.ok && <p className="fq-right-line">{q.full}</p>}
      <div className="fq-pool">
        {left.map(({ t, i }) => (
          <motion.button key={i} type="button" layout className="fq-tok slant" disabled={!!res} onClick={() => { play("tap"); setLine((l) => [...l, i]); }} whileTap={{ scale: 0.9 }}>
            {t}
          </motion.button>
        ))}
      </div>
      {!res && (
        <div className="fq-row">
          <button type="button" className="fq-mini" disabled={!line.length} onClick={() => setLine([])}>全拿下来</button>
          <button type="button" className="fg-go slant fq-submit" disabled={!full} onClick={submit}>就这样</button>
        </div>
      )}
    </div>
  );
}

function ErrorPick({ q, res, onAnswer }: { q: FogQ; res: { ok: boolean; a: unknown } | null; onAnswer: (a: unknown, ok: boolean) => void }) {
  const toks = q.tokens ?? [];
  const span = q.answer as number[];
  return (
    <div className="fq-error" lang="en">
      <p>
        {toks.map((t, i) => (
          <motion.button key={i} type="button" className={`fq-etok${res && span.includes(i) ? " bad" : ""}${res && res.a === i && !span.includes(i) ? " miss" : ""}`} disabled={!!res}
            onClick={() => onAnswer(i, span.includes(i))} whileHover={!res ? { y: -4 } : undefined} whileTap={{ scale: 0.9 }}>
            {t}
            {res && span.includes(i) && i === span[0] && <em className="slant">{q.right}</em>}
          </motion.button>
        ))}
        <span className="fq-end">{q.end}</span>
      </p>
    </div>
  );
}

function Match({ q, res, onAnswer }: { q: FogQ; res: { ok: boolean; a: unknown } | null; onAnswer: (a: unknown, ok: boolean) => void }) {
  const pairs = q.pairs ?? [];
  const right = q.right ?? [];
  const want = q.answer as number[];
  const [sel, setSel] = useState<number | null>(null);
  const [done, setDone] = useState<Record<number, number>>({});
  const [miss, setMiss] = useState(0);
  const [shake, setShake] = useState<number | null>(null);
  useEffect(() => {
    setSel(null);
    setDone({});
    setMiss(0);
  }, [q.id]);
  const usedR = new Set(Object.values(done));
  function tapR(j: number) {
    if (sel == null || res || usedR.has(j)) return;
    if (want[sel] === j) {
      play("right");
      const d = { ...done, [sel]: j };
      setDone(d);
      setSel(null);
      if (Object.keys(d).length === pairs.length) setTimeout(() => onAnswer(want, miss === 0), 300);
    } else {
      play("wrong");
      setMiss((m) => m + 1);
      setShake(j);
      setTimeout(() => setShake(null), 400);
    }
  }
  return (
    <div className="fq-match">
      <div className="fq-mcol l" lang="en">
        {pairs.map(([w], i) => (
          <motion.button key={i} type="button" className={`slant${sel === i ? " sel" : ""}${done[i] != null ? " done" : ""}`} disabled={done[i] != null || !!res}
            onClick={() => { play("tap"); setSel(i); speak(w, TTS); }} whileTap={{ scale: 0.94 }}>
            {w}
          </motion.button>
        ))}
      </div>
      <div className="fq-mcol r">
        {right.map((z, j) => (
          <motion.button key={j} type="button" className={`slant${usedR.has(j) ? " done" : ""}`} disabled={usedR.has(j) || !!res}
            animate={shake === j ? { x: [0, -10, 10, -5, 0] } : { x: 0 }} transition={{ duration: 0.35 }} onClick={() => tapR(j)}>
            {z}
          </motion.button>
        ))}
      </div>
      {miss > 0 && !res && <small className="fq-miss">配错 {miss} 次</small>}
    </div>
  );
}

const PUFFIN: [string, string][] = [
  ["I carved these myself!", "这些题是我刻的！"],
  ["Read it twice.", "读两遍再答。"],
  ["Halfway there.", "做一半了。"],
  ["Don't rush.", "别急。"],
  ["Last one!", "最后一道！"],
];
// ---------- 冰碑：五道题 ----------
export function QuizRoom({
  qs, done, results, gold, upgraded, relic, relicName, busy, onSubmit, onClose,
}: {
  qs: FogQ[]; done: boolean; results: boolean[] | null; gold?: number; upgraded?: string; relic?: string; relicName?: string;
  busy: boolean; onSubmit: (r: boolean[]) => void; onClose: () => void;
}) {
  const [i, setI] = useState(0);
  const [got, setGot] = useState<boolean[]>([]);
  const sent = useRef(false);
  const fin = done && results;
  if (fin) {
    const n = results.filter(Boolean).length;
    return (
      <ChoiceStage look="ice" hero={n >= 4 ? "/kanshan/pose/aha.webp" : "/kanshan/pose/think.webp"} heroKey={`res${n}`} title="冰碑" en="THE ICE STONE" ghost={`${n}/${qs.length}`}
        count={<>对了 <b>{n}</b> / {qs.length}</>} sub={n === qs.length ? "一道没错，冰碑亮了一下" : "冰碑上的字慢慢化开了"}
        bubble={{ who: "看山", text: n === qs.length ? "全对了！冰碑在发光。" : n >= 3 ? "错的那几道，我记住了。" : "……下回再来。点星星的题会留在题本里。" }}
        label="冰碑做完了">
        {(gold || upgraded || relic) && (
          <motion.div className="fq-gains" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.4, ease: ease.out, delay: 0.15 }}>
            {gold ? <span className="g"><b>+{gold}</b> 冰晶</span> : null}
            {upgraded ? (
              <>
                {/* 磨亮的那张卡翻过来、扫一道光，落在条子上 */}
                <motion.div className="fq-upcard" aria-hidden initial={{ rotateY: 180, scale: 1.9, y: -50, opacity: 0 }} animate={{ rotateY: 0, scale: 1, y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.45 }}>
                  <FogCard c={{ w: upgraded, up: true }} />
                </motion.div>
                <span className="u"><b lang="en">{upgraded}</b> 磨亮了</span>
              </>
            ) : null}
            {relic ? <span className="r">冰碑底下压着<b>{relicName ?? "一样东西"}</b></span> : null}
          </motion.div>
        )}
        <ul className="fq-sum">
          {qs.map((q, k) => (
            <motion.li key={q.id} className={results[k] ? "ok" : "bad"} initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.2 + k * 0.06 }}>
              <i aria-label={results[k] ? "对" : "错"}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                  <path d={results[k] ? "M4 12.5 9.5 18 20 6" : "M6 6l12 12M18 6 6 18"} fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </i>
              <span className="fq-sum-k">{q.kind_zh}</span>
              <button type="button" className="fq-sum-q" onClick={() => speak(q.full ?? q.say ?? q.prompt ?? "", TTS)} lang="en">{qLine(q)}</button>
              <Star q={q} className="mini" />
            </motion.li>
          ))}
        </ul>
        <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
          接着漂
        </button>
      </ChoiceStage>
    );
  }
  const q = qs[i];
  const pl = i === qs.length - 1 ? PUFFIN[4] : PUFFIN[i % 4];
  return (
    <ChoiceStage look="ice" hero="/fogsea/npc/puffin.webp" heroClass="fq-puffin" title="冰碑" en="THE ICE STONE" ghost="QUIZ"
      count={<>第 <b>{i + 1}</b> / {qs.length} 道</>} sub="海鹦把题刻在冰上了。对一道给一把冰晶" label={`冰碑，第 ${i + 1} 道`}
      bubble={{ who: "海鹦", text: <>{pl[0]}<small className="fg-bub-zh">{pl[1]}</small></> }}>
      <Pips n={qs.length} at={i} got={got} />
      {q && (
        <QuizCard
          key={q.id}
          q={q}
          nextLabel={i + 1 < qs.length ? "下一道" : "交卷"}
          onDone={(ok) => {
            const g = [...got, ok];
            setGot(g);
            if (i + 1 < qs.length) setI(i + 1);
            else if (!sent.current && !busy) {
              sent.current = true;
              onSubmit(g);
            }
          }}
        />
      )}
    </ChoiceStage>
  );
}

function Pips({ n, at, got }: { n: number; at: number; got: boolean[] }) {
  return (
    <div className="fq-pips" aria-hidden>
      {Array.from({ length: n }, (_, k) => (
        <i key={k} className={k < got.length ? (got[k] ? "ok" : "bad") : k === at ? "at" : ""} />
      ))}
    </div>
  );
}

// ---------- 牌战里大家伙考你 ----------
export function AskPanel({ q, who, whoImg, onDone }: { q: FogQ; who: string; whoImg?: string; onDone: (ok: boolean) => void }) {
  return (
    <motion.div className="fq-ask" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.22 } }} role="dialog" aria-label={`${who}考你`}>
      <motion.i className="fq-ask-slab" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.4, ease: ease.out }} />
      {whoImg && <motion.img className="fq-ask-who" src={whoImg} alt="" draggable={false} initial={{ x: 160, opacity: 0 }} animate={{ x: 0, opacity: 0.95 }} transition={{ ...spring.swing, delay: 0.1 }} />}
      <motion.div className="fq-ask-in" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.15 }}>
        <header className="fq-ask-h">
          <Ransom text={`${who}考你`} />
          <small>答对了，它这回合愣住，你多 1 口热气；答错了它变强</small>
        </header>
        <QuizCard q={q} compact nextLabel="接着打" onDone={(ok) => onDone(ok)} />
      </motion.div>
    </motion.div>
  );
}

// ---------- 题本：收藏 / 做错的 / 随便练 ----------
export function QuizBook({ onClose, study }: { onClose: () => void; study?: { lv: string; topics: string[] } }) {
  const [book, setBook] = useState<FogBook | null>(null);
  const [tab, setTab] = useState<"fav" | "wrong" | "free">("fav");
  const [doing, setDoing] = useState<{ list: FogQ[]; i: number; ok: number; review: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { ids } = useFav();
  const load = () => api.fogBook().then(setBook).catch(() => setErr("题本打不开，等一下再试。"));
  useEffect(() => {
    load();
  }, []);
  const favs = useMemo(() => (book?.fav ?? []).filter((x) => ids.has(x.q.id)), [book, ids]);
  const list = tab === "fav" ? favs : tab === "wrong" ? book?.wrong ?? [] : [];
  function free(n = 8) {
    setErr(null);
    play("select");
    api.fogPractice(n).then((r) => setDoing({ list: r.qs, i: 0, ok: 0, review: false })).catch(() => setErr("没出成题，再试一次。"));
  }
  const cur = doing?.list[doing.i];
  return (
    <motion.div className="fg-deck fq-book" initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} exit={{ clipPath: "inset(100% 0 0 0)", transition: { duration: 0.3, ease: ease.in } }} transition={{ duration: 0.45, ease: ease.out }}>
      <header>
        <Ransom text="题本" />
        <small>收藏的题、做错的题都在这儿</small>
        <button type="button" className="fg-close slant" onClick={onClose}>收起</button>
      </header>
      <div className="fg-pool-mode fq-tabs" role="tablist">
        {([["fav", "收藏的", favs.length], ["wrong", "做错的", book?.wrong.length ?? 0], ["free", "随便练", null]] as const).map(([k, t, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`slant${tab === k ? " on" : ""}`} onClick={() => { play("select"); setTab(k); }}>
            <b>{t}</b>
            <small>{n != null ? `${n} 道` : "按学段出题"}</small>
          </button>
        ))}
      </div>
      <div className="fq-book-body">
        {tab === "free" ? (
          <div className="fq-free">
            {!doing && <motion.img className="fq-free-hero" src="/fogsea/npc/puffin.webp" alt="" draggable={false} initial={{ x: -120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.1 }} />}
            <div className="fq-free-main">
              <motion.div className="fq-free-study" initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.15 }}>
                <small>不出海，就在冰碑前做几道</small>
                <b>{study?.lv ?? "按出发前挑的"}</b>
                <span>
                  {(study?.topics.length ? study.topics : ["什么都练"]).map((x) => (
                    <i key={x} className="slant">{x}</i>
                  ))}
                </span>
              </motion.div>
              <div className="fq-free-n">
                {[5, 8, 12].map((n, i) => (
                  <motion.button key={n} type="button" className={`slant${n === 8 ? " mid" : ""}`} onClick={() => free(n)} initial={{ y: 40, opacity: 0, rotate: 6 }} animate={{ y: 0, opacity: 1, rotate: [-3, 1.5, -1.5][i] }} transition={{ ...spring.pop, delay: 0.25 + i * 0.07 }} whileHover={{ y: -6, rotate: 0 }}>
                    <b>{n}</b>
                    <small>{["来几道", "一组", "多做点"][i]}</small>
                  </motion.button>
                ))}
              </div>
              {err && <em className="fq-free-err">{err}</em>}
            </div>
          </div>
        ) : !book ? (
          <p className="fq-empty">{err ?? "……"}</p>
        ) : list.length === 0 ? (
          <p className="fq-empty">{tab === "fav" ? "还没收藏过题。做题时点右上角的星星，就收进来了。" : "没有做错的题。"}</p>
        ) : (
          <>
            <button type="button" className="fg-go slant fq-redo" onClick={() => setDoing({ list: list.map((x) => x.q), i: 0, ok: 0, review: tab === "wrong" })}>
              全部重做 {list.length} 道
            </button>
            <ul className="fq-list">
              {list.map((x, k) => (
                <motion.li key={x.q.id} initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: Math.min(k, 16) * 0.03 }}>
                  <button type="button" className="fq-li" onClick={() => setDoing({ list: [x.q], i: 0, ok: 0, review: tab === "wrong" })}>
                    <span className="fq-kind slant">{x.q.kind_zh}</span>
                    {x.q.topic !== "words" && <span className="fq-topic">{x.q.topic_zh}</span>}
                    <span className="fq-li-q" lang="en">{qLine(x.q)}</span>
                    {tab === "wrong" && x.times > 1 && <em>错过 {x.times} 次</em>}
                  </button>
                  <Star q={x.q} className="mini" />
                </motion.li>
              ))}
            </ul>
          </>
        )}
        {err && book && <p className="fq-empty">{err}</p>}
      </div>
      <AnimatePresence>
        {doing && cur && (
          <motion.div className="fq-ask practice" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.i className="fq-ask-slab" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.4, ease: ease.out }} />
            <motion.img className="fq-ask-who fq-ask-puffin" src="/fogsea/npc/puffin.webp" alt="" draggable={false} initial={{ x: 160, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.1 }} />
            <div className="fq-ask-in">
              <header className="fq-ask-h">
                <Ransom text={doing.review ? "重做" : "练一练"} />
                <small>第 {doing.i + 1} / {doing.list.length} 道 · 对了 {doing.ok}</small>
                <button type="button" className="fg-close slant" onClick={() => { setDoing(null); load(); }}>不做了</button>
              </header>
              <QuizCard
                key={`${cur.id}-${doing.i}`}
                q={cur}
                compact
                review={doing.review}
                nextLabel={doing.i + 1 < doing.list.length ? "下一道" : "做完了"}
                onDone={(ok) => {
                  if (doing.i + 1 < doing.list.length) setDoing({ ...doing, i: doing.i + 1, ok: doing.ok + Number(ok) });
                  else {
                    setDoing(null);
                    load();
                  }
                }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
