import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { ChoiceStage, StageCards } from "./Stage";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type LangCard, type LangDeck, type LangHint, type LangResult, type LangState, type Visitor } from "./api";
import { ease, spring } from "./motion";
import { play } from "./sfx";
import "./camp.css";
import { speak } from "./speak";
export { speak };

/**
 * 来客营地：远征路边住着从远方来的朋友（docs/PLAN.md 2026-11-26 的决定）。
 * 朋友站在看山旁边说话，你帮看山记住、想起来——一串多邻国式的小练习，每一步都有提示。
 * 朋友的话用浏览器自带的语音合成读出来（Web Speech API，不花钱；看山自己不配音）。
 */
export type CampSay = { key: number; say: string; zh?: string; tts?: string } | null;

let sayKey = 0;
export function SpeakIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden>
      <path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor" />
      <path d="M13 7a4 4 0 0 1 0 6M15.4 4.6a7.4 7.4 0 0 1 0 10.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
/** 提示：一小簇冰晶闪一下 */
function HintIcon() {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
      <path d="M10 1.5 12 8l6.5 2-6.5 2-2 6.5L8 12l-6.5-2L8 8z" fill="currentColor" />
    </svg>
  );
}
function Back() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
      <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const MEM_TAG: Record<string, string> = { fading: "有点模糊", faint: "快忘了" };
const HOW: Record<string, string> = { taught: "一次就记住", hinted: "看了提示", missed: "错过一次", revealed: "翻过卡" };

export default function Camp({
  visitor: v0,
  onLeave,
  onVisitorSay,
  onKanshan,
  say,
}: {
  visitor: Visitor;
  /** 朋友正在说的话（手机上气泡放不下，写在抽屉顶上） */
  say?: CampSay;
  onLeave: () => void;
  /** 朋友说的话（画在朋友头上的气泡里） */
  onVisitorSay: (s: CampSay) => void;
  /** 看山的反应：nod / jump / tilt / ears_down */
  onKanshan?: (action: string) => void;
}) {
  const [visitor, setVisitor] = useState<Visitor>(v0);
  const [st, setSt] = useState<LangState | null>(null);
  const [fb, setFb] = useState<{ result: LangResult; after: LangState } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<LangHint | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<LangState["finished"] | null>(null);
  const tts = st?.tts ?? (visitor.decks[0]?.lang === "ja" ? "ja-JP" : "en-GB");

  // 一见面：朋友先打招呼
  useEffect(() => {
    const t = setTimeout(() => {
      const ttsFirst = visitor.decks[0]?.lang === "ja" ? "ja-JP" : "en-GB";
      onVisitorSay({ key: ++sayKey, say: visitor.first[0], zh: visitor.first[1], tts: ttsFirst });
      speak(visitor.first[0], ttsFirst);
    }, 900);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function refresh() {
    try {
      const ov = await api.lang();
      const v = ov.visitors.find((x) => x.id === visitor.id);
      if (v) setVisitor(v);
    } catch {
      /* 留着旧的 */
    }
  }

  async function startDeck(d: LangDeck) {
    if (busy || d.status === "locked") return;
    setBusy(true);
    setErr(null);
    try {
      const s = await api.langStart(d.id);
      play("select");
      setDone(null);
      setFb(null);
      setHint(null);
      setSt(s);
    } catch {
      setErr("营地里有点吵，没听清。再点一下？");
    } finally {
      setBusy(false);
    }
  }

  // 每一步开始时：认识新词那一步，朋友把这个词说出来
  const step = st?.step ?? null;
  const stepKey = st ? `${st.deck}-${st.i}` : "";
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    if (!st || !step) return;
    if (step.kind === "intro") {
      onVisitorSay({ key: ++sayKey, say: step.say, zh: step.gesture, tts: st.tts });
      speak(step.say, st.tts);
    } else if (step.kind !== "build") {
      onVisitorSay(null);
    }
  }, [stepKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function answer(a: string | boolean | number | string[] | null) {
    if (!st || busy || fb) return;
    setBusy(true);
    try {
      const r = await api.langAnswer(st.deck, a);
      const res = r.result!;
      if (step?.kind === "intro") {
        // 认识新词：没有对错，直接下一步
        play("tap");
        advance(r);
        return;
      }
      setFb({ result: res, after: r });
      if (step?.kind === "type" && res.got === "skip") play("tap");
      else play(res.ok ? "right" : "wrong");
      onKanshan?.(res.ok ? "nod" : "ears_down");
      if (res.reply) {
        onVisitorSay({ key: ++sayKey, say: res.reply.say, zh: res.reply.zh, tts: r.tts });
        speak(res.reply.say, r.tts);
      } else if (res.word && step?.kind !== "pick") {
        speak(res.word, r.tts);
      } else if (step?.kind === "pick" && res.word) {
        speak(res.word, r.tts);
      }
    } catch {
      setErr("没听清，再来一次？");
    } finally {
      setBusy(false);
    }
  }
  function advance(next: LangState) {
    setFb(null);
    setHint(null);
    if (next.finished) {
      setDone(next.finished);
      setSt(null);
      play("chime");
      onKanshan?.("jump");
      refresh();
      return;
    }
    setSt(next);
  }
  async function askHint() {
    if (!st || busy || fb || !step || step.kind === "intro") return;
    setBusy(true);
    try {
      const r = await api.langHint(st.deck);
      if (r.hint) {
        setHint(r.hint);
        play("freeze");
        setSt({ ...st, hints: r.hints, step: r.step ?? st.step });
      }
    } catch {
      /* 没提示也能答 */
    } finally {
      setBusy(false);
    }
  }

  // Enter 继续
  useEffect(() => {
    if (!fb) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        advance(fb.after);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fb]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = st?.total ?? 1;
  const pct = st ? Math.min(1, ((st.i ?? 0) + (fb ? 1 : 0)) / total) : 0;

  return (
    <>
      <Guide id="camp" />
    <motion.aside
      className="cp-sheet"
      initial={{ x: 60, opacity: 0, rotate: 2 }}
      animate={{ x: 0, opacity: 1, rotate: 0 }}
      exit={{ x: 60, opacity: 0, transition: { duration: 0.25, ease: ease.in } }}
      transition={{ ...spring.swing, delay: 0.5 }}
    >
      <header className="cp-head">
        <button className="cp-back slant" onClick={st ? () => { setSt(null); setFb(null); onVisitorSay(null); refresh(); } : onLeave}>
          <Back />
          {st ? "歇一会儿" : "回地图"}
        </button>
        {st ? (
          <div className="cp-progress" aria-label={`第 ${(st.i ?? 0) + 1} 步，共 ${total} 步`}>
            <motion.i animate={{ scaleX: pct }} transition={spring.swing} />
          </div>
        ) : (
          <div className="cp-who">
            <b>{visitor.name}</b>
            <span>{visitor.who}</span>
          </div>
        )}
        {st && step && step.kind !== "intro" && (
          <button className="cp-hint slant" onClick={askHint} disabled={busy || !!fb} aria-label="提示">
            <HintIcon />
            提示
          </button>
        )}
      </header>

      <AnimatePresence mode="popLayout">
        {say && (
          <motion.button
            key={say.key}
            className="cp-vsay"
            onClick={() => say.tts && speak(say.say, say.tts)}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
          >
            <span className="vf-name slant">{visitor.name}</span>
            <b>{say.say}</b>
            {say.zh && <small>{say.zh}</small>}
          </motion.button>
        )}
      </AnimatePresence>
      <div className="cp-body" ref={bodyRef}>
        <AnimatePresence mode="wait" initial={false}>
          {done ? (
            <Finished key="done" done={done} visitor={visitor} onAgain={() => setDone(null)} onLeave={onLeave} tts={tts} />
          ) : st && step ? (
            <motion.div
              key={stepKey}
              className="cp-step"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -40, opacity: 0, transition: { duration: 0.16, ease: ease.in } }}
              transition={spring.swing}
            >
              <p className="cp-ks">
                <span className="cp-ks-tag slant">看山</span>
                {hint?.line ?? step.line}
                {step.again && <em className="cp-again">再来一次</em>}
              </p>
              <Step
                st={st}
                hint={hint}
                fb={fb}
                busy={busy}
                onAnswer={answer}
                stage={{
                  visitor,
                  onNext: () => fb && advance(fb.after),
                  onHint: askHint,
                  onRest: () => {
                    setSt(null);
                    setFb(null);
                    onVisitorSay(null);
                    refresh();
                  },
                }}
              />
            </motion.div>
          ) : (
            <Lobby key="lobby" visitor={visitor} busy={busy} onStart={startDeck} />
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {fb && step?.kind !== "pick" && (
          <motion.div
            key="fb"
            className={`cp-fb ${fb.result.ok ? "ok" : fb.result.got === "skip" ? "skip" : "no"}`}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%", transition: { duration: 0.18, ease: ease.in } }}
            transition={spring.swing}
          >
            <Feedback r={fb.result} kind={step?.kind} tts={tts} ta={visitor.ta} />
            <button className="cp-next slant" onClick={() => advance(fb.after)} autoFocus>
              继续
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {err && <p className="cp-err">{err}</p>}
    </motion.aside>
    </>
  );
}

// ---------- 营地门口：朋友、几组词 ----------
function Lobby({ visitor, busy, onStart }: { visitor: Visitor; busy: boolean; onStart: (d: LangDeck) => void }) {
  return (
    <motion.div className="cp-lobby" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
      <p className="cp-camp">{visitor.camp}</p>
      <p className="cp-ks">
        <span className="cp-ks-tag slant">看山</span>
        {visitor.done ? `${visitor.name}教我的，我都记下来了。还想再练练。` : visitor.intro}
      </p>
      <div className="cp-decks">
        {visitor.decks.map((d, k) => (
          <motion.button
            key={d.id}
            className={`cp-deck ${d.status}`}
            onClick={() => onStart(d)}
            disabled={busy || d.status === "locked"}
            initial={{ y: 20, opacity: 0, rotate: k % 2 ? 2 : -2 }}
            animate={{ y: 0, opacity: 1, rotate: k % 2 ? 1 : -1 }}
            transition={{ ...spring.pop, delay: 0.1 + k * 0.06 }}
            whileHover={d.status !== "locked" ? { y: -4, rotate: 0 } : undefined}
            whileTap={d.status !== "locked" ? { scale: 0.96 } : undefined}
          >
            <img src={d.cover} alt="" />
            <span className="cp-deck-lang">{d.lang_name}</span>
            <b>{d.title}</b>
            <small>
              {d.status === "locked"
                ? d.need ?? "先学上一组"
                : d.status === "learned"
                  ? d.memory && MEM_TAG[d.memory]
                    ? `${MEM_TAG[d.memory]} · 再练练`
                    : "学会了 · 再练一遍"
                  : d.status === "learning"
                    ? "练到一半"
                    : `${d.n} 个词`}
            </small>
            {d.status === "learned" && <i className="cp-deck-stamp">收进词卡盒</i>}
          </motion.button>
        ))}
      </div>
    </motion.div>
  );
}

// ---------- 一步练习 ----------
function Step({
  st,
  hint,
  fb,
  busy,
  onAnswer,
  stage,
}: {
  st: LangState;
  hint: LangHint | null;
  fb: { result: LangResult } | null;
  busy: boolean;
  onAnswer: (a: string | boolean | number | string[] | null) => void;
  /** 选词那一步是整屏构图，要自己画"提示 / 继续 / 歇一会儿" */
  stage: PickStage;
}) {
  const step = st.step!;
  const locked = busy || !!fb;
  if (step.kind === "intro") {
    return (
      <div className="cp-intro">
        <span className="cp-new slant">新词</span>
        <motion.div className="cp-word-card" initial={{ rotateY: 90 }} animate={{ rotateY: 0 }} transition={spring.swing}>
          <img src={step.card.img} alt="" />
          <b>{step.card.word}</b>
          {step.card.romaji && <small>{step.card.romaji}</small>}
          <span className="cp-zh">{step.card.zh}</span>
          <button className="cp-say" onClick={() => speak(step.say, st.tts)} aria-label="再听一遍">
            <SpeakIcon />
          </button>
        </motion.div>
        <button className="cp-go slant" onClick={() => onAnswer(null)} disabled={busy} autoFocus>
          记住了
        </button>
      </div>
    );
  }
  if (step.kind === "pick") return <Pick st={st} hint={hint} fb={fb} locked={locked} busy={busy} onAnswer={onAnswer} stage={stage} />;
  if (step.kind === "match") return <Match st={st} hint={hint} locked={locked} onAnswer={onAnswer} />;
  if (step.kind === "judge") {
    const r = fb?.result;
    return (
      <div className="cp-judge">
        <div className={`cp-sentence${r ? (r.truth ? " ok" : " no") : ""}`}>
          <b>{step.s}</b>
          <button className="cp-say" onClick={() => speak(step.s.replace(/（.*?）|\(.*?\)/g, ""), st.tts)} aria-label="听一遍">
            <SpeakIcon size={16} />
          </button>
        </div>
        <div className="cp-yn">
          <button className="no slant" disabled={locked} onClick={() => onAnswer(false)}>
            不能这么说
          </button>
          <button className="yes slant" disabled={locked} onClick={() => onAnswer(true)}>
            能这么说
          </button>
        </div>
      </div>
    );
  }
  if (step.kind === "build") return <Build st={st} hint={hint} fb={fb} locked={locked} onAnswer={onAnswer} />;
  return <TypeIt st={st} hint={hint} locked={locked} onAnswer={onAnswer} />;
}

type PickStage = { visitor: Visitor; onNext: () => void; onHint: () => void; onRest: () => void };

/**
 * 选词：整屏构图（MOTION 十一；用户 2026-11-26 晚"太抠了、只是文字、角色图太少"）。
 * 左边半屏是朋友举着卡出题的立绘，右边上面是这张词卡的图 + 中文（大贴纸），下面 No·N 大卡。
 * 点一张先读出来、选中（再点"就是这个"或回车交）；判完卡上盖章，朋友的回话放进大气泡。
 * 抽屉（cp-sheet）在后面不动，"继续"以后下一步是别的题型就回到抽屉里。
 */
function Pick({ st, hint, fb, locked, busy, onAnswer, stage }: { st: LangState; hint: LangHint | null; fb: { result: LangResult } | null; locked: boolean; busy: boolean; onAnswer: (a: string) => void; stage: PickStage }) {
  const step = st.step as Extract<LangState["step"], { kind: "pick" }>;
  const [sel, setSel] = useState<string | null>(null);
  const removed = new Set(hint?.remove ?? []);
  const { visitor } = stage;
  const ja = st.tts.startsWith("ja");
  // 回车：没交就交，交了就继续（继续由 Camp 管）
  const selRef = useRef(sel);
  selRef.current = sel;
  useEffect(() => {
    if (fb) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Enter" && selRef.current && !locked) {
        e.preventDefault();
        onAnswer(selRef.current);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [fb, locked]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = fb?.result;
  const reply = r?.reply;
  return (
    <>
      {/* 抽屉里留一行字：整屏让开的那一瞬间不至于空着 */}
      <p className="cp-pick-ph">{step.card.zh}</p>
      <ChoiceStage
        look="sun"
        hero={visitor.quiz || visitor.img}
        heroClass={visitor.id === "tern" ? "wide" : ""}
        title="选词"
        en={ja ? "KOTOBA" : "WHICH WORD"}
        ghost={ja ? "ことば" : "WORDS"}
        label={`${visitor.name}出的题：哪个是"${step.card.zh}"`}
        count={
          <>
            第 <b>{(st.i ?? 0) + 1}</b>
            <small>/{st.total} 步</small>
          </>
        }
        sub={`${visitor.name} · ${visitor.who}`}
        onFold={stage.onRest}
        foldLabel="歇一会儿"
        bubble={
          reply
            ? { who: visitor.name, text: <>{reply.say}{reply.zh && <small className="tcs-zh">{reply.zh}</small>}</> }
            : { who: "看山", text: hint?.line ?? step.line }
        }
      >
        {/* 这张卡画的是什么：大贴纸 + 中文大字 */}
        <motion.div className="tcs-prompt" key={step.card.zh} initial={{ scale: 0.5, rotate: 14, opacity: 0 }} animate={{ scale: 1, rotate: -3, opacity: 1 }} transition={{ ...spring.pop, delay: 0.2 }}>
          <img src={step.card.img} alt="" />
          <span>
            <small>{step.again ? "再来一次 · AGAIN" : ja ? "日语怎么说" : "英语怎么说"}</small>
            <b>{step.card.zh}</b>
          </span>
        </motion.div>
        <StageCards
          id={`pick:${st.deck}-${st.i}`}
          words
          pickLabel={sel ? "选这张" : "听一听"}
          items={step.options.map((o) => ({
            key: o.id,
            text: o.word,
            sub: o.romaji || undefined,
            disabled: locked && !fb,
            state: removed.has(o.id) ? "out" : r ? (o.id === r.correct ? "right" : o.id === sel ? "wrong" : undefined) : sel === o.id ? "sel" : undefined,
            stamp: r ? (o.id === r.correct ? "就是它" : o.id === sel ? "不是这个" : undefined) : removed.has(o.id) ? "划掉了" : undefined,
          }))}
          onPick={(id) => {
            const o = step.options.find((x) => x.id === id);
            if (o) speak(o.word, st.tts);
            if (locked || fb || removed.has(id)) return;
            setSel(id);
          }}
        />
        {r ? (
          <motion.div className={`tcs-fb ${r.ok ? "ok" : "no"}`} initial={{ x: 120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.pop}>
            <b className="slant">{r.ok ? "对了" : "不对"}</b>
            <p>
              {r.ok ? (
                <>
                  就是 <strong>{r.word}</strong>
                  {r.romaji ? `（${r.romaji}）` : ""}
                </>
              ) : (
                <>
                  {stage.visitor.ta ?? "他"}说的是 <strong>{r.word}</strong>
                  {r.romaji ? `（${r.romaji}）` : ""}。等会儿再考你一次。
                </>
              )}
            </p>
            {r.word && (
              <button type="button" className="tcs-say" onClick={() => speak(r.word!, st.tts)} aria-label="听一遍">
                <SpeakIcon size={18} />
              </button>
            )}
            <button type="button" className="tcs-go slant" onClick={stage.onNext} autoFocus>
              继续
            </button>
          </motion.div>
        ) : (
          <div className="tcs-row">
            <button type="button" className="tcs-go slant ghosty" onClick={stage.onHint} disabled={busy}>
              <HintIcon /> 提示
            </button>
            <button type="button" className="tcs-go slant" disabled={locked || !sel} onClick={() => sel && onAnswer(sel)}>
              就是这个
            </button>
          </div>
        )}
      </ChoiceStage>
    </>
  );
}

function Match({ st, hint, locked, onAnswer }: { st: LangState; hint: LangHint | null; locked: boolean; onAnswer: (a: number) => void }) {
  const step = st.step as Extract<LangState["step"], { kind: "match" }>;
  const [left, setLeft] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [bad, setBad] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const miss = useRef(0);
  // 提示：闪一对还没配上的
  useEffect(() => {
    if (!hint) return;
    const p = step.left.find((x) => !done.includes(x.id));
    if (p) {
      setFlash(p.id);
      const t = setTimeout(() => setFlash(null), 1600);
      return () => clearTimeout(t);
    }
  }, [hint]); // eslint-disable-line react-hooks/exhaustive-deps
  function tapRight(id: string, word: string) {
    if (!left || locked) return;
    speak(word, st.tts);
    if (id === left) {
      play("right", { rate: 1.2 });
      const nd = [...done, id];
      setDone(nd);
      setLeft(null);
      if (nd.length === step.left.length) setTimeout(() => onAnswer(miss.current), 350);
    } else {
      play("wrong");
      miss.current += 1;
      setBad(id);
      setTimeout(() => setBad(null), 450);
    }
  }
  return (
    <div className="cp-match">
      <div className="cp-col">
        {step.left.map((x) => (
          <button
            key={x.id}
            className={`cp-m${left === x.id ? " sel" : ""}${done.includes(x.id) ? " done" : ""}${flash === x.id ? " flash" : ""}`}
            disabled={locked || done.includes(x.id)}
            onClick={() => {
              play("tap");
              setLeft(x.id);
            }}
          >
            <img src={x.img} alt="" />
            <b>{x.zh}</b>
          </button>
        ))}
      </div>
      <div className="cp-col">
        {step.right.map((x) => (
          <motion.button
            key={x.id}
            className={`cp-m word${done.includes(x.id) ? " done" : ""}${flash === x.id ? " flash" : ""}`}
            disabled={locked || done.includes(x.id)}
            animate={bad === x.id ? { x: [0, -6, 6, -4, 0] } : { x: 0 }}
            transition={{ duration: 0.35 }}
            onClick={() => tapRight(x.id, x.word)}
          >
            <b>{x.word}</b>
            {x.romaji && <small>{x.romaji}</small>}
          </motion.button>
        ))}
      </div>
    </div>
  );
}

function Build({ st, hint, fb, locked, onAnswer }: { st: LangState; hint: LangHint | null; fb: { result: LangResult } | null; locked: boolean; onAnswer: (a: string[]) => void }) {
  const step = st.step as Extract<LangState["step"], { kind: "build" }>;
  const [put, setPut] = useState<number[]>([]);
  // 提示：先把开头几块放好
  useEffect(() => {
    if (!hint?.prefix) return;
    const used = new Set<number>();
    const idx = hint.prefix.map((t) => {
      const k = step.tiles.findIndex((x, j) => x === t && !used.has(j));
      used.add(k);
      return k;
    });
    setPut(idx.filter((k) => k >= 0));
  }, [hint]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = put.map((k) => step.tiles[k]);
  return (
    <div className="cp-build">
      <div className="cp-zh-line">{step.zh}</div>
      <div className={`cp-slots${fb ? (fb.result.ok ? " ok" : " no") : ""}`}>
        <AnimatePresence initial={false}>
          {put.map((k) => (
            <motion.button
              layout
              layoutId={`tile-${k}`}
              key={k}
              className="cp-tile"
              disabled={locked}
              onClick={() => {
                play("tap");
                setPut(put.filter((x) => x !== k));
              }}
            >
              {step.tiles[k]}
            </motion.button>
          ))}
        </AnimatePresence>
      </div>
      <div className="cp-bank">
        {step.tiles.map((t, k) => (
          <span key={k} className="cp-tile-hole">
            {!put.includes(k) && (
              <motion.button
                layoutId={`tile-${k}`}
                className="cp-tile"
                disabled={locked}
                onClick={() => {
                  play("tap");
                  setPut([...put, k]);
                }}
              >
                {t}
              </motion.button>
            )}
          </span>
        ))}
      </div>
      {!fb && (
        <button className="cp-go slant" disabled={locked || !put.length} onClick={() => onAnswer(words)}>
          说给{st.visitor.name}听
        </button>
      )}
    </div>
  );
}

function TypeIt({ st, hint, locked, onAnswer }: { st: LangState; hint: LangHint | null; locked: boolean; onAnswer: (a: string | null) => void }) {
  const step = st.step as Extract<LangState["step"], { kind: "type" }>;
  const [text, setText] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <form
      className="cp-type"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onAnswer(text.trim());
      }}
    >
      <div className="cp-prompt">
        <img src={step.card.img} alt="" />
        <b>{step.card.zh}</b>
        <span className="cp-bonus slant">加分题</span>
      </div>
      <input
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={hint?.text ? `提示：${hint.text}` : st.lang === "ja" ? "假名、汉字、罗马字都行" : "写在这里"}
        maxLength={40}
        disabled={locked}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      <div className="cp-yn">
        <button type="button" className="no slant" disabled={locked} onClick={() => onAnswer(null)}>
          跳过
        </button>
        <button type="submit" className="yes slant" disabled={locked || !text.trim()}>
          写好了
        </button>
      </div>
    </form>
  );
}

function Feedback({ r, kind, tts, ta = "他" }: { r: LangResult; kind?: string; tts: string; ta?: string }) {
  let title = r.ok ? "对了" : "不对";
  let body: React.ReactNode = null;
  if (kind === "pick") {
    if (!r.ok) body = <>{ta}说的是 <b>{r.word}</b>{r.romaji ? `（${r.romaji}）` : ""}。等会儿再考你一次。</>;
  } else if (kind === "judge") {
    body = r.why;
  } else if (kind === "build") {
    body = r.ok ? <>你们说的是：<b>{r.show}</b></> : <>应该是：<b>{r.show}</b>。再拼一次。</>;
  } else if (kind === "type") {
    if (r.got === "skip") title = "没关系";
    else if (r.got === "close") title = "差一点";
    body = <>写作 <b>{r.word}</b>{r.romaji ? `（${r.romaji}）` : ""}</>;
  } else if (kind === "match") {
    title = r.ok ? "全对" : "理清楚了";
  }
  return (
    <div className="cp-fb-text">
      <b className="slant">{title}</b>
      {body && <p>{body}</p>}
      {r.word && kind !== "judge" && (
        <button className="cp-say" onClick={() => speak(r.word!, tts)} aria-label="听一遍">
          <SpeakIcon size={16} />
        </button>
      )}
    </div>
  );
}

// ---------- 一组学完：朋友送词卡 ----------
function Finished({
  done,
  visitor,
  onAgain,
  onLeave,
  tts,
}: {
  done: NonNullable<LangState["finished"]>;
  visitor: Visitor;
  onAgain: () => void;
  onLeave: () => void;
  tts: string;
}) {
  const cards: LangCard[] = done.cards;
  const more = useMemo(() => visitor.decks.find((d) => d.status === "new" || d.status === "learning"), [visitor]);
  return (
    <motion.div className="cp-done" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <p className="cp-ks">
        <span className="cp-ks-tag slant">看山</span>
        {done.line}
      </p>
      <div className="cp-fan">
        {cards.map((c, k) => (
          <motion.button
            key={c.id}
            className="cp-fan-card"
            initial={{ y: -80, opacity: 0, rotate: 0 }}
            animate={{ y: 0, opacity: 1, rotate: (k - (cards.length - 1) / 2) * 7 }}
            transition={{ ...spring.pop, delay: 0.25 + k * 0.09 }}
            whileHover={{ y: -10, rotate: 0, zIndex: 5 }}
            onClick={() => c.word && speak(c.word, tts)}
          >
            <img src={c.img} alt="" />
            <b>{c.word}</b>
            <small>{c.zh}</small>
            {c.how && c.how !== "taught" && <i>{HOW[c.how]}</i>}
          </motion.button>
        ))}
      </div>
      <div className="cp-tally">
        <span>提示 {done.hints} 次</span>
        <span>答错 {done.mistakes} 次</span>
        {done.bonus && <span className="bonus">不看卡也写对了</span>}
      </div>
      <p className="cp-note">词卡放进了冰屋的词卡盒。过几天他可能会忘，冰窟里会有回声。</p>
      <div className="cp-yn">
        <button className="no slant" onClick={onLeave}>
          回地图
        </button>
        <button className="yes slant" onClick={onAgain}>
          {more ? `下一组：${more.title}` : "回营地"}
        </button>
      </div>
    </motion.div>
  );
}

// ---------- 朋友站在场景里：图 + 头上的气泡 ----------
export function VisitorFigure({
  visitor,
  height,
  left,
  bottom,
  say,
}: {
  visitor: { name: string; img: string };
  height: number;
  left: number;
  bottom: number;
  say: CampSay;
}) {
  return (
    <motion.div
      className="vf"
      style={{ left, bottom, height }}
      initial={{ x: -80, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: -80, opacity: 0, transition: { duration: 0.3 } }}
      transition={{ ...spring.swing, delay: 0.35 }}
    >
      <motion.img
        src={visitor.img}
        alt={visitor.name}
        animate={{ y: [0, -4, 0], rotate: [-1, 1, -1] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
      />
      <AnimatePresence mode="popLayout">
        {say && (
          <motion.div
            key={say.key}
            className="vf-say"
            initial={{ scale: 0.4, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.15 } }}
            transition={spring.pop}
            onClick={() => say.tts && speak(say.say, say.tts)}
          >
            <span className="vf-name slant">{visitor.name}</span>
            <b>{say.say}</b>
            {say.zh && <small>{say.zh}</small>}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
