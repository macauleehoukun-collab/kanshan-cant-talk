import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FogCatalog, FogRun } from "./api";
import { speak } from "./Camp";
import { RelicIcon } from "./FogArt";
import { AskPanel } from "./FogQuiz";
import * as F from "./fogrules";
import { ease, spring } from "./motion";
import { play as sfx } from "./sfx";
import { Ransom } from "./WordMenu";

/**
 * 雾海的牌战画面。规则在 fogrules.ts；这里只管画和动：
 *   左边看山站在浮冰上（官方动图），Archie 在后面；右边是雾；顶上是这回合拼出来的句子；底下扇形手牌。
 * 构图跟主界面同一套平面色阶：海是几条平涂的色带，雾是慢慢横移的白带；没有 blur。
 */
const TTS = "en-GB";
const KEY = (seed: number) => `fg-fight-${seed}`;

export const POS_CLASS: Record<F.Pos, string> = { n: "noun", v: "verb", adj: "adj", fn: "fn" };

/** 一张单词卡（战斗、奖励、商店、卡组里都用这一个） */
export function FogCard({
  c, relics = [], s, dim = false, big = false, onClick, sel = false, className = "",
}: {
  c: F.Card | F.DeckCard; relics?: string[]; s?: F.State; dim?: boolean; big?: boolean; onClick?: () => void; sel?: boolean; className?: string;
}) {
  const card = c as F.Card;
  if (card.muddle) {
    return (
      <button type="button" className={`fg-card muddle${big ? " big" : ""}${sel ? " sel" : ""} ${className}`} onClick={onClick} disabled={!onClick}>
        <span className="fg-banner"><b>{card.muddle.letters.join("")}</b><small>混词</small></span>
        <span className="fg-art"><span className="fg-scramble">{card.muddle.letters.map((l, i) => <i key={i} style={{ rotate: `${((i * 47) % 30) - 15}deg` }}>{l}</i>)}</span></span>
        <span className="fg-type">混词</span>
        <span className="fg-type-en">MUDDLE</span>
        <span className="fg-desc"><span>拼回去就能用</span><span className="bad">留在手里冻 2</span></span>
        <i className="fg-cost">0</i>
      </button>
    );
  }
  const d = F.def(c, relics);
  const lines = F.describe(c, relics);
  const pv = s ? F.preview(s, card) : null;
  const times = s ? F.previewTimes(s, card) : 1;
  const hint = s && onClick && !dim ? F.sentenceHint(s, card) : null;
  return (
    <button
      type="button"
      className={`fg-card ${POS_CLASS[d.pos]}${c.up ? " up" : ""}${c.half ? " half" : ""}${dim ? " dim" : ""}${big ? " big" : ""}${sel ? " sel" : ""} ${className}`}
      onClick={onClick}
      disabled={!onClick}
      aria-label={`${d.word}，${d.zh}，${F.POS_ZH[d.pos]}，${d.cost} 口热气。${lines.join("，")}`}
    >
      {d.gen ? (
        <span className="fg-art gen" aria-hidden>
          <i className="fg-gen-rows">
            {[0, 1, 2, 3, 4].map((r) => (
              <i key={r}>{`${d.word} `.repeat(4)}</i>
            ))}
          </i>
          <i className="fg-gen-cap">{d.word.charAt(0).toUpperCase()}</i>
          {d.lv && <i className="fg-gen-lv slant">{F.LV_ZH[d.lv]}</i>}
        </span>
      ) : (
        <span className="fg-art">
          <img src={`/fogsea/cards/${d.id}.webp`} alt="" draggable={false} loading="lazy" decoding="async" />
        </span>
      )}
      <span className="fg-banner">
        <b>
          {d.word}
          {c.up && <sup>+</sup>}
        </b>
        <small>{c.half ? `${d.zh}？` : d.zh}</small>
      </span>
      <span className="fg-type">{F.POS_ZH[d.pos]}</span>
      <span className="fg-type-en">{POS_EN[d.pos]}</span>
      <span className="fg-desc">
        {pv != null && s && (s.pending.plus || s.weak) ? (
          <em className={pv > (d.fx.dmg ?? 0) ? "hi" : "lo"}>
            打 {pv}
            {times > 1 ? ` ×${times}` : ""}
          </em>
        ) : null}
        {lines.map((l, i) => (
          <span key={i}>{l.split(/(\d+)/).map((p, j) => (/^\d+$/.test(p) ? <b key={j}>{p}</b> : p))}</span>
        ))}
      </span>
      <i className="fg-cost">{d.cost}</i>
      {c.up && <em className="fg-up" aria-hidden>+</em>}
      {c.half && <em className="fg-half slant">半懂</em>}
      {(c as F.Card).temp && <em className="fg-half slant ok">拼好了</em>}
      {hint && <em className={`fg-hint ${hint}`}>{hint === "make" ? "成句" : "会断句"}</em>}
    </button>
  );
}
const POS_EN: Record<F.Pos, string> = { n: "NOUN", v: "VERB", adj: "ADJ", fn: "WORD" };

/** 拼字：点字母按顺序拼（混词、海鹦问拼写都用这个） */
export function Speller({ letters, onDone, onCancel, title = "拼回去", hint }: { letters: string[]; onDone: (w: string) => void; onCancel?: () => void; title?: string; hint?: string }) {
  const [picked, setPicked] = useState<number[]>([]);
  const word = picked.map((i) => letters[i]).join("");
  useEffect(() => {
    if (picked.length === letters.length) {
      const t = setTimeout(() => {
        onDone(word);
        setPicked([]);
      }, 260);
      return () => clearTimeout(t);
    }
  }, [picked.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <motion.div className="fg-spell" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} exit={{ scaleY: 0, transition: { duration: 0.2 } }} transition={{ duration: 0.32, ease: ease.out }}>
      <div className="fg-spell-in">
        <header>
          <Ransom text={title} />
          {hint && <small>{hint}</small>}
        </header>
        <div className="fg-spell-slots">
          {letters.map((_, i) => (
            <motion.b key={i} className={picked[i] != null ? "on" : ""} animate={picked[i] != null ? { y: [-10, 0] } : {}} transition={spring.pop}>
              {picked[i] != null ? letters[picked[i]] : ""}
            </motion.b>
          ))}
        </div>
        <div className="fg-spell-tiles">
          {letters.map((ch, i) => (
            <motion.button
              key={i}
              type="button"
              className="slant"
              disabled={picked.includes(i)}
              onClick={() => {
                sfx("tap");
                setPicked((p) => [...p, i]);
              }}
              style={{ rotate: ((i * 37) % 11) - 5 }}
              whileTap={{ scale: 0.9 }}
            >
              {ch}
            </motion.button>
          ))}
        </div>
        <footer>
          <button type="button" onClick={() => setPicked([])} disabled={!picked.length}>
            重来
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel}>
              先不拼
            </button>
          )}
        </footer>
      </div>
    </motion.div>
  );
}

type Float = { id: number; to: number | "me"; text: string; kind: "dmg" | "block" | "heal" | "status" | "info"; delay: number };

export default function FogFight({
  run, cat, onEnd,
}: {
  run: FogRun; cat: FogCatalog; onEnd: (won: boolean, hp: number, said: string[], quiz?: { asked: number; right: number }) => void;
}) {
  const room = run.room as Extract<FogRun["room"], { type: "fight" | "elite" | "boss" }>;
  const look = cat.acts[run.act]?.look ?? run.act;
  const [s, setS] = useState<F.State>(() => {
    F.setCatalog(cat.cards);
    F.addDefs(run.defs);
    try {
      const raw = localStorage.getItem(KEY(room.seed));
      if (raw) {
        const saved = JSON.parse(raw) as F.State;
        if (saved && !saved.over) return saved;
      }
    } catch {
      /* 没存上就重新开 */
    }
    return F.newFight({ deck: run.deck, enemies: room.enemies, hp: run.hp, maxHp: run.max_hp, relics: run.relics, kids: run.kids, seed: room.seed, dmgMul: room.dmg_mul ?? run.dmg_mul ?? 1 });
  });
  // 大家伙每隔一回合考一道（第 1、3、5… 回合）；大雾在第 1、4 回合各考一道
  const [asking, setAsking] = useState<number | null>(null);
  const [floats, setFloats] = useState<Float[]>([]);
  const [shake, setShake] = useState<Record<string, number>>({});
  const [lunge, setLunge] = useState<Record<number, number>>({});
  const [selCard, setSelCard] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [spell, setSpell] = useState<F.Card | null>(null);
  const [band, setBand] = useState<{ text: string; n: number; key: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [intro, setIntro] = useState(room.type === "boss" && !!room.line);
  const [tip, setTip] = useState<string | null>(null);
  // 撤回（用户 11-27："不小心点错了都没有办法修改"）：这一回合每出一张牌前的样子都存着，能一张张退回去；
  // 随机数种子也在状态里，退回去再出同一张牌结果一样，不能拿来刷抽牌。回合结束、答完考题就清空
  const [hist, setHist] = useState<F.State[]>([]);
  // 出过的牌飞走的那 0.3 秒里还点得到，点它拿到的是旧状态：按最新的手牌核一下
  const cur = useRef(s);
  cur.current = s;
  const fid = useRef(1);
  const ended = useRef(false);

  useEffect(() => {
    try {
      if (s.over) localStorage.removeItem(KEY(room.seed));
      else localStorage.setItem(KEY(room.seed), JSON.stringify({ ...s, ev: [] }));
    } catch {
      /* 存不了也能打 */
    }
  }, [s, room.seed]);

  // 大家伙出场的台词：[英, 中, 英, 中…] 两两一组轮着放，点一下跳到下一句
  const lines = useMemo(() => {
    const l = room.line ?? [];
    const out: [string, string][] = [];
    for (let i = 0; i + 1 < l.length; i += 2) out.push([l[i], l[i + 1]]);
    return out;
  }, [room.line]);
  const [li, setLi] = useState(0);
  const nextLine = () => (li + 1 < lines.length ? setLi(li + 1) : setIntro(false));
  useEffect(() => {
    if (intro) {
      const t = setTimeout(nextLine, li === 0 ? 2600 : 2400);
      return () => clearTimeout(t);
    }
  }, [intro, li]); // eslint-disable-line react-hooks/exhaustive-deps

  // 打完了：横带"雾散了"/"冻得受不了了"，停一下再交给外面
  useEffect(() => {
    if (!s.over || ended.current) return;
    ended.current = true;
    sfx(s.over === "won" ? "clear" : "freeze");
    const t = setTimeout(() => onEnd(s.over === "won", s.hp, s.said, room.qs?.length ? { asked: s.asked ?? 0, right: s.right ?? 0 } : undefined), 1900);
    return () => clearTimeout(t);
  }, [s.over]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 把引擎吐出来的事件变成飘字和抖动；base 是整体往后推的时间 */
  function consume(n: F.State, base = 0) {
    const fl: Float[] = [];
    const sh: Record<string, number> = {};
    const lg: Record<number, number> = {};
    n.ev.forEach((e, i) => {
      const delay = base + i * 0.12;
      if (e.t === "hit") {
        fl.push({ id: fid.current++, to: e.to, text: e.n ? `-${e.n}` : e.blocked ? "挡住了" : "0", kind: e.n ? "dmg" : "block", delay });
        sh[String(e.to)] = Date.now() + i;
      } else if (e.t === "block") fl.push({ id: fid.current++, to: e.to, text: `挡 ${e.n}`, kind: "block", delay });
      else if (e.t === "heal") fl.push({ id: fid.current++, to: "me", text: `+${e.n}`, kind: "heal", delay });
      else if (e.t === "status") fl.push({ id: fid.current++, to: e.to, text: `${{ weak: "虚弱", vuln: "易伤", str: "变强" }[e.s]} ${e.n}`, kind: "status", delay });
      else if (e.t === "muddle") fl.push({ id: fid.current++, to: "me", text: `混词 ×${e.n} 进了弃牌堆`, kind: "info", delay });
      else if (e.t === "forget") fl.push({ id: fid.current++, to: "me", text: `忘了：${e.words.join("、")}`, kind: "info", delay });
      else if (e.t === "cancel") fl.push({ id: fid.current++, to: e.to, text: "NOT!", kind: "status", delay });
      else if (e.t === "ally") fl.push({ id: fid.current++, to: e.to, text: "Archie!", kind: "status", delay });
      else if (e.t === "say") setTip(e.text);
    });
    if (fl.length) {
      setFloats((f) => [...f.slice(-14), ...fl]);
      const ids = new Set(fl.map((x) => x.id));
      setTimeout(() => setFloats((f) => f.filter((x) => !ids.has(x.id))), 1600 + base * 1000);
    }
    if (Object.keys(sh).length) setTimeout(() => setShake((o) => ({ ...o, ...sh })), base * 1000);
    if (Object.keys(lg).length) setLunge((o) => ({ ...o, ...lg }));
    n.ev = [];
  }

  useEffect(() => {
    const qs = room.qs ?? [];
    const n = s.asked ?? 0;
    if (intro || s.over || busy || asking != null || n >= qs.length || s.lastAsk === s.turn) return;
    const due = room.ask === "boss" ? s.turn % 2 === 1 : room.ask === "elite" ? (s.turn === 1 || s.turn === 4) && n < 2 : false;
    if (!due) return;
    const t = setTimeout(() => {
      sfx("open");
      setAsking(n);
    }, 450);
    return () => clearTimeout(t);
  }, [s.turn, intro, busy, s.over]); // eslint-disable-line react-hooks/exhaustive-deps

  function answered(ok: boolean) {
    const n = structuredClone(s);
    F.answerAsk(n, ok);
    n.lastAsk = n.turn;
    consume(n);
    setS(n);
    setHist([]);
    setAsking(null);
    setTip(ok ? "它愣住了，这回合的招落空。多 1 口热气。" : "答错了，它变强了。");
  }

  const chk = useMemo(() => F.check(s.sentence), [s.sentence]);
  const words = useMemo(() => F.render(s.sentence), [s.sentence]);

  function tryPlay(c: F.Card, target?: number) {
    if (busy || s.over || intro || asking != null) return;
    if (cur.current !== s || !s.hand.some((x) => x.uid === c.uid)) return;
    if (c.muddle) {
      setSpell(c);
      sfx("open");
      return;
    }
    if (!F.playable(s, c)) {
      setTip("热气不够了。");
      sfx("wrong");
      return;
    }
    if (target == null && F.needsTarget(s, c)) {
      setSelCard(c.uid);
      sfx("select");
      return;
    }
    const n = structuredClone(s);
    if (!F.play(n, c.uid, target)) return;
    sfx(F.def(c, s.relics).pos === "n" ? "drop" : "tap");
    speak(F.def(c).word, TTS);
    setSelCard(null);
    setTip(null);
    consume(n);
    setHist((h) => [...h, s]);
    setS(n);
  }

  function undo() {
    if (!hist.length || busy || s.over || intro || asking != null) return;
    setS(structuredClone(hist[hist.length - 1]));
    setHist((h) => h.slice(0, -1));
    setSelCard(null);
    setSpell(null);
    setTip(null);
    sfx("select");
  }

  function end() {
    if (busy || s.over || asking != null) return;
    setBusy(true);
    setSelCard(null);
    setHist([]);
    sfx("select");
    const sentence = chk.ok ? { text: chk.text, n: 2 * chk.words * (s.relics.includes("grammar") ? 1.5 : 1) } : null;
    if (sentence) {
      setBand({ text: sentence.text, n: Math.round(sentence.n), key: Date.now() });
      speak(sentence.text, TTS);
      sfx("chime");
    }
    setTimeout(
      () => {
        const n = structuredClone(s);
        const before = new Map(n.enemies.map((e) => [e.uid, e.intent]));
        F.endTurn(n);
        // 雾挨个扑过来
        const lg: Record<number, number> = {};
        n.enemies.forEach((e, i) => {
          if (before.get(e.uid)?.dmg) lg[e.uid] = Date.now() + i;
        });
        setLunge(lg);
        consume(n, 0.1);
        setS(n);
        setBand(null);
        setTimeout(() => setBusy(false), 500);
      },
      sentence ? 1500 : 250,
    );
  }

  function solved(w: string) {
    if (!spell) return;
    const n = structuredClone(s);
    if (F.solve(n, spell.uid, w)) {
      sfx("right");
      speak(w, TTS);
      setHist((h) => [...h, s]);
      setS(n);
      setSpell(null);
    } else {
      sfx("wrong");
      setTip("不对，再拼一次。");
    }
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelCard(null);
      if ((e.key === "z" || e.key === "Z") && !spell) {
        e.preventDefault();
        undo();
        return;
      }
      if ((e.key === "e" || e.key === "E") && !spell) end();
      const n = Number(e.key);
      if (n >= 1 && n <= 9 && s.hand[n - 1] && !spell) tryPlay(s.hand[n - 1]);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const hand = s.hand;
  const mid = (hand.length - 1) / 2;
  const meShake = shake.me;
  const p = s.pending;
  const pend = [p.plus ? `+${p.plus}` : "", p.times && p.times > 1 ? `×${p.times}` : "", p.aoe ? "打全部" : "", p.weak ? `虚弱 ${p.weak}` : "", p.vuln ? `易伤 ${p.vuln}` : "", p.also_block ? "同时挡" : "", p.also_heal ? "同时暖" : "", p.amp ? "下个形容词 ×2" : ""].filter(Boolean);

  return (
    <>
      <Guide id="fogfight" />
    <motion.div className="fg-fight" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }} onClick={() => selCard && setSelCard(null)}>
      <SeaBack act={look} />
      {/* 看山和 Archie 在浮冰上 */}
      <div className="fg-me">
        <motion.div className="fg-me-fig" key={meShake} animate={meShake ? { x: [0, -16, 10, -5, 0] } : {}} transition={{ duration: 0.4 }}>
          <img className="fg-archie" src="/visitors/archie.webp" alt="" draggable={false} />
          <img className="fg-ks" src={s.hp < s.maxHp * 0.3 ? "/kanshan/sleepy.webp" : "/kanshan/idle.webp"} alt="看山" draggable={false} />
        </motion.div>
        <i className="fg-floe" aria-hidden />
        <div className="fg-bars">
          <Bar hp={s.hp} max={s.maxHp} block={s.block} />
          <div className="fg-stat-row">
            {s.weak > 0 && <span className="fg-st weak">虚弱 {s.weak}</span>}
            {s.vuln > 0 && <span className="fg-st vuln">易伤 {s.vuln}</span>}
          </div>
        </div>
        <Floats list={floats} to="me" />
      </div>

      {/* 雾 */}
      <div className={`fg-foes n${s.enemies.length}`}>
        {s.enemies.map((e) => {
          const def = cat.enemies[e.kind];
          const dmg = F.intentDamage(s, e);
          const it = e.intent;
          const dead = e.hp <= 0;
          const targetable = selCard != null && !dead;
          return (
            <motion.button
              key={e.uid}
              type="button"
              className={`fg-foe${targetable ? " target" : ""}${dead ? " dead" : ""}${def?.boss ? " boss" : def?.elite ? " elite" : ""}${room.glow ? " glow" : ""}`}
              disabled={!targetable}
              onClick={(ev) => {
                ev.stopPropagation();
                const c = hand.find((x) => x.uid === selCard);
                if (c) tryPlay(c, e.uid);
              }}
              animate={dead ? { scaleY: 0.05, scaleX: 1.5, opacity: 0 } : lunge[e.uid] ? { x: [0, -60, 0] } : { x: 0 }}
              transition={dead ? { duration: 0.5, ease: ease.in } : { duration: 0.45, delay: 0.15 }}
              aria-label={`${def?.zh}，${e.hp}/${e.max}${it ? `，接下来：${it.en} ${it.zh}` : ""}`}
            >
              {!dead && it && (
                <motion.div className={`fg-intent slant${e.canceled ? " off" : ""}`} key={`${e.uid}-${s.turn}`} initial={{ y: -14, opacity: 0, rotate: -8 }} animate={{ y: 0, opacity: 1, rotate: -3 }} transition={spring.pop}>
                  <IntentIcon it={it} />
                  <b>{it.en}</b>
                  {dmg != null && (
                    <em>
                      {dmg}
                      {it.hits && it.hits > 1 ? `×${it.hits}` : ""}
                    </em>
                  )}
                  <small>
                    {it.zh}
                    {it.muddle ? ` · 塞 ${it.muddle} 张混词` : ""}
                    {it.forget ? ` · 让你忘 ${it.forget} 张` : ""}
                    {it.block ? ` · 挡 ${it.block}` : ""}
                    {it.weakP ? ` · 你虚弱 ${it.weakP}` : ""}
                    {it.vulnP ? ` · 你易伤 ${it.vulnP}` : ""}
                    {it.str ? ` · 变强 ${it.str}` : ""}
                    {it.strAll ? ` · 大家变强 ${it.strAll}` : ""}
                  </small>
                </motion.div>
              )}
              <motion.div className="fg-mon" key={shake[String(e.uid)]} animate={shake[String(e.uid)] ? { x: [0, 14, -10, 6, 0], filter: ["brightness(1)", "brightness(2.2)", "brightness(1)"] } : {}} transition={{ duration: 0.36 }}>
                <img className="fg-mon-img" src={`/fogsea/foes/${e.kind}.webp`} alt="" draggable={false} />
              </motion.div>
              <div className="fg-foe-info">
                <span className="fg-foe-name">
                  {def?.zh} <small>{def?.en}</small>
                </span>
                <Bar hp={e.hp} max={e.max} block={e.block} foe />
                <div className="fg-stat-row">
                  {e.weak > 0 && <span className="fg-st weak">虚弱 {e.weak}</span>}
                  {e.vuln > 0 && <span className="fg-st vuln">易伤 {e.vuln}</span>}
                  {e.str > 0 && <span className="fg-st str">变强 {e.str}</span>}
                </div>
              </div>
              <Floats list={floats} to={e.uid} />
            </motion.button>
          );
        })}
      </div>

      {/* 这回合拼出来的句子 */}
      <div className={`fg-sent${chk.ok ? " ok" : ""}`} aria-live="polite">
        <span className="fg-sent-l">{chk.ok ? "完整的句子" : s.sentence.length ? "这回合说的" : "出牌，拼一句英语"}</span>
        <div className="fg-sent-w">
          <AnimatePresence initial={false}>
            {words.map((w, i) => (
              <motion.b key={`${s.turn}-${i}`} className={`slant ${POS_CLASS[s.sentence[i].pos]}`} initial={{ y: -30, opacity: 0, rotate: 12 }} animate={{ y: 0, opacity: 1, rotate: ((i * 29) % 7) - 3 }} exit={{ opacity: 0, y: 20 }} transition={spring.pop}>
                {w}
              </motion.b>
            ))}
          </AnimatePresence>
          {chk.ok && <em className="fg-sent-n">回合结束 全场 {Math.round(2 * chk.words * (s.relics.includes("grammar") ? 1.5 : 1))}</em>}
        </div>
        {pend.length > 0 && <span className="fg-pend slant">下一个名词 {pend.join(" ")}</span>}
      </div>

      {/* 左上：第几片海、遗物 */}
      <div className="fg-fhud">
        <b className="slant">{cat.acts[run.act]?.zh}</b>
        <span>第 {s.turn} 回合{room.qs?.length ? ` · 考题 ${s.right ?? 0}/${s.asked ?? 0}` : ""}</span>
        <div className="fg-relics">
          {s.relics.map((r) => (
            <button key={r} type="button" className="fg-relic" title={`${cat.relics[r]?.zh}：${cat.relics[r]?.note}`} onClick={(ev) => { ev.stopPropagation(); setTip(`${cat.relics[r]?.zh}：${cat.relics[r]?.note}`); }}>
              <RelicIcon id={r} size={18} />
            </button>
          ))}
        </div>
      </div>

      {/* 底下：热气、牌堆、手牌、结束回合 */}
      <div className="fg-bottom">
        <div className="fg-energy" aria-label={`热气 ${s.energy}`}>
          <svg viewBox="-50 -50 100 100" aria-hidden>
            <path d="M0 -46 L40 -22 L42 24 L0 46 L-40 24 L-42 -22 Z" />
          </svg>
          <b>{s.energy}</b>
          <small>热气</small>
        </div>
        <span className="fg-pile l" title="抽牌堆">
          <b>{s.draw.length}</b>
          <small>抽牌堆</small>
        </span>
        <div className="fg-hand" onClick={(ev) => ev.stopPropagation()}>
          <AnimatePresence>
            {hand.map((c, i) => {
              const off = i - mid;
              const isHover = hover === c.uid;
              const can = c.muddle || F.playable(s, c);
              return (
                <motion.div
                  key={c.uid}
                  className={`fg-slot${isHover ? " hover" : ""}`}
                  style={{ zIndex: isHover || selCard === c.uid ? 50 : 10 + i }}
                  initial={{ y: 220, x: -300, rotate: -40, opacity: 0 }}
                  animate={{
                    x: `calc(${off} * var(--fan))`,
                    y: isHover || selCard === c.uid ? "calc(var(--lift) * -1)" : Math.abs(off) * Math.abs(off) * 3,
                    rotate: isHover || selCard === c.uid ? 0 : off * 4,
                    scale: isHover || selCard === c.uid ? 1.18 : 1,
                    opacity: 1,
                  }}
                  exit={{ y: -260, opacity: 0, scale: 0.6, rotate: 0, transition: { duration: 0.28, ease: ease.in } }}
                  transition={{ ...spring.swing, delay: 0.02 * i }}
                  onPointerEnter={(ev) => ev.pointerType === "mouse" && setHover(c.uid)}
                  onPointerLeave={() => setHover(null)}
                >
                  <FogCard c={c} relics={s.relics} s={s} dim={!can} sel={selCard === c.uid} onClick={() => tryPlay(c)} />
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
        <span className="fg-pile r" title="弃牌堆">
          <b>{s.discard.length}</b>
          <small>弃牌堆</small>
        </span>
        <motion.button type="button" className="fg-undo slant" onClick={undo} disabled={!hist.length || busy || !!s.over} whileTap={{ scale: 0.92 }} aria-label={`撤回上一张牌（这回合还能撤 ${hist.length} 张）`} title="撤回上一张（Z）">
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M7.5 4.5 3.5 8.5l4 4" />
            <path d="M4 8.5h7.5a5 5 0 0 1 0 10H9" />
          </svg>
          撤回
          {hist.length > 0 && <small>{hist.length}</small>}
        </motion.button>
        <motion.button type="button" className={`fg-end slant${chk.ok ? " say" : ""}`} onClick={end} disabled={busy || !!s.over} whileTap={{ scale: 0.94 }} animate={chk.ok ? { scale: [1, 1.06, 1] } : { scale: 1 }} transition={chk.ok ? { repeat: Infinity, duration: 1.2 } : {}}>
          {chk.ok ? "说出来！" : "结束回合"}
          <small>{chk.ok ? "然后轮到雾" : "轮到雾了"}</small>
        </motion.button>
      </div>

      {selCard != null && <div className="fg-aim slant">点一团雾，打它</div>}
      <AnimatePresence>
        {tip && (
          <motion.div className="fg-tip" key={tip} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} onAnimationComplete={() => setTimeout(() => setTip((t) => (t === tip ? null : t)), 2200)}>
            {tip}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 说出完整的句子：一条斜着横穿的大字带 */}
      <AnimatePresence>
        {band && (
          <motion.div className="fg-band" key={band.key} initial={{ scaleX: 0, rotate: -6 }} animate={{ scaleX: 1, rotate: -4 }} exit={{ scaleY: 0, transition: { duration: 0.22, ease: ease.in } }} transition={{ duration: 0.4, ease: ease.out }}>
            <b>{band.text}</b>
            <em>全场 -{band.n}</em>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 大家伙出场 */}
      <AnimatePresence>
        {intro && lines.length > 0 && (
          <motion.div className="fg-bossin" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }} onClick={nextLine}>
            <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.45, ease: ease.out }} />
            <motion.b initial={{ x: 200, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.2 }}>
              {cat.enemies[room.enemies[0].kind]?.zh}
            </motion.b>
            <AnimatePresence mode="wait">
              <motion.p key={li} initial={{ x: -120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 120, opacity: 0, transition: { duration: 0.18 } }} transition={{ ...spring.swing, delay: li === 0 ? 0.45 : 0 }}>
                {lines[li][0]}
                <small>{lines[li][1]}</small>
              </motion.p>
            </AnimatePresence>
            {lines.length > 1 && (
              <span className="fg-bossin-dots" aria-hidden>
                {lines.map((_, i) => <em key={i} className={i === li ? "on" : i < li ? "done" : ""} />)}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {asking != null && room.qs?.[asking] && (
          <AskPanel
            key={`ask-${asking}`}
            q={room.qs[asking]}
            who={cat.enemies[room.enemies[0].kind]?.zh ?? "雾"}
            whoImg={`/fogsea/foes/${room.enemies[0].kind}.webp`}
            onDone={answered}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>{spell?.muddle && <Speller key={spell.uid} letters={spell.muddle.letters} onDone={solved} onCancel={() => setSpell(null)} hint="点字母，按顺序拼成一个词" />}</AnimatePresence>

      <AnimatePresence>
        {s.over && (
          <motion.div className={`fg-over ${s.over}`} initial={{ scaleX: 0, rotate: -5 }} animate={{ scaleX: 1, rotate: -3 }} transition={{ duration: 0.45, ease: ease.out }}>
            <Ransom text={s.over === "won" ? "雾散了" : "冻得受不了了"} />
            <small>{s.over === "won" ? "THE FOG CLEARS" : "TOO COLD TO GO ON"}</small>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
    </>
  );
}

function Bar({ hp, max, block, foe = false }: { hp: number; max: number; block: number; foe?: boolean }) {
  return (
    <div className={`fg-bar${foe ? " foe" : ""}`}>
      <i style={{ width: `${Math.max(0, (hp / max) * 100)}%` }} />
      <b>
        {hp} / {max}
      </b>
      {block > 0 && (
        <span className="fg-block">
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M12 2 3 5v7c0 5 4 9 9 10 5-1 9-5 9-10V5z" />
          </svg>
          <em>{block}</em>
        </span>
      )}
    </div>
  );
}

function Floats({ list, to }: { list: Float[]; to: number | "me" }) {
  return (
    <div className="fg-floats" aria-hidden>
      {list
        .filter((f) => f.to === to)
        .map((f, i) => (
          <motion.span key={f.id} className={`fg-float ${f.kind}`} initial={{ y: 0, opacity: 0, scale: 0.4 }} animate={{ y: -70 - i * 6, opacity: [0, 1, 1, 0], scale: [0.4, 1.3, 1, 1] }} transition={{ duration: 1.3, delay: f.delay, times: [0, 0.15, 0.7, 1] }}>
            {f.text}
          </motion.span>
        ))}
    </div>
  );
}

function IntentIcon({ it }: { it: F.Intent }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      {it.dmg ? <path {...p} d="M4 20 18 6M13 5h6v6M4 15l5 5" /> : it.muddle ? <path {...p} d="M4 8h5l6 8h5M4 16h5l6-8h5" /> : it.forget ? <path {...p} d="M5 12a7 7 0 1 0 2-5M5 4v4h4" /> : it.block ? <path {...p} d="M12 3 4 6v6c0 5 4 8 8 9 4-1 8-4 8-9V6z" /> : <path {...p} d="M12 4v16M4 12h16" />}
    </svg>
  );
}

/** 海：几条平涂的色带 + 慢慢横移的雾（三片海颜色不一样） */
export function SeaBack({ act }: { act: number }) {
  return (
    <div className={`fg-sea act${act}`} aria-hidden>
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
        <rect className="sky0" width="1600" height="900" />
        <path className="sky1" d="M0 0H1600V300L1200 260 800 310 400 250 0 290Z" />
        {/* 远景：每片海一套剪影，平面几何；海面会盖住它们的下半截 */}
        <circle className="moon" cx={[1320, 520, 1240, 800, 300][act] ?? 1320} cy={act === 1 ? 140 : act === 3 ? 170 : 120} r={act === 2 ? 70 : act === 3 ? 120 : 54} />
        {act === 0 && (
          <g className="far">
            <path d="M80 430 L190 300 L240 340 L300 270 L420 430Z" />
            <path className="far2" d="M190 300 L240 340 L215 430 L170 430Z" />
            <path d="M980 430 L1060 350 L1120 380 L1180 330 L1290 430Z" />
            <path className="far2" d="M1180 330 L1290 430 L1210 430Z" />
            <path d="M1440 430 L1500 380 L1600 400 V430Z" />
          </g>
        )}
        {act === 1 && (
          <g className="far">
            <path d="M0 430 V330 L120 300 L210 340 L330 320 L420 360 L460 430Z" />
            <path d="M1120 430 L1200 350 L1330 330 L1460 360 L1600 340 V430Z" />
            <path className="far2" d="M1262 340 h26 l8 -120 h-42Z" />
            <path className="lamp" d="M1258 290 h34 l-2 -22 h-30Z" />
            <path className="lamp" d="M1254 220 h42 l-6 -26 h-30Z" />
            <path className="beam" d="M1296 205 L1600 150 V260Z" />
          </g>
        )}
        {act === 2 && (
          <g className="far">
            <path d="M0 430 C200 330 380 330 560 400 C700 340 860 350 980 430Z" />
            <path d="M860 430 C1040 320 1260 320 1600 380 V430Z" />
            <path className="far2" d="M330 360 v-60 h14 v-14 h14 v14 h14 v-14 h14 v14 h14 v60 h16 v-80 h14 v-14 h14 v14 h14 v94Z" />
          </g>
        )}
        {act === 3 && (
          <g className="far letters">
            {["A", "w", "o", "r", "d", "s", "?", "e"].map((ch, i) => (
              <text key={i} x={90 + i * 200} y={330 + ((i * 53) % 90)} fontSize={120 + ((i * 37) % 80)} transform={`rotate(${((i * 23) % 30) - 15} ${90 + i * 200} 330)`}>
                {ch}
              </text>
            ))}
          </g>
        )}
        {act === 4 && (
          <g className="far shards">
            <path d="M160 430 L240 220 L300 430Z" />
            <path d="M420 430 L470 300 L560 260 L600 430Z" />
            <path d="M1040 430 L1120 240 L1150 330 L1240 200 L1300 430Z" />
            <path className="far2" d="M1120 240 L1150 330 L1130 430 L1080 430Z" />
          </g>
        )}
        <path className="sea0" d="M0 420 L200 400 L420 430 L700 395 L980 425 L1250 398 L1600 420 V900 H0Z" />
        <path className="sea1" d="M0 560 L240 530 L520 570 L800 535 L1100 572 L1360 540 L1600 566 V900 H0Z" />
        <path className="sea2" d="M0 720 L300 690 L640 730 L960 696 L1280 730 L1600 700 V900 H0Z" />
        <path className="floe" d="M1100 470 L1230 455 L1290 470 L1180 486Z M180 640 L300 625 L360 645 L250 660Z" />
      </svg>
      <i className="fog f1" />
      <i className="fog f2" />
      <i className="fog f3" />
    </div>
  );
}
