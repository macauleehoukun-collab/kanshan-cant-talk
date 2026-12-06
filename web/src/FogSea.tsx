import { animate, AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type FogCatalog, type FogOverview, type FogPrefs, type FogRoom, type FogRun } from "./api";
import { speak, SpeakIcon } from "./Camp";
import Confirm from "./Confirm";
import { NodeIcon, Puffin, RelicIcon } from "./FogArt";
import FogChart from "./FogChart";
import { FavProvider, QuizBook, QuizCard, QuizRoom } from "./FogQuiz";
import FogFight, { FogCard, SeaBack, Speller } from "./FogFight";
import * as F from "./fogrules";
import WordPool from "./FogPool";
import "./fogsea.css";
import Loader from "./Loader";
import { coverR, ease, irisClose, spring } from "./motion";
import { play } from "./sfx";
import { ChoiceStage, StageCards } from "./Stage";
import { Ransom } from "./WordMenu";

/**
 * 雾海 FOG SEA：学英语的肉鸽牌战（2026-11-27 用户："做成学英语的类杀戮尖塔肉鸽，记得做完整，全部都你自己设计"、"单独做"）。
 * 看山和 Archie 坐一块浮冰，从北极漂去 Archie 在苏格兰海边的家；雾会吃掉词。
 * 规则：fogrules.ts（战斗）+ server/app/fogsea.py（一趟的进度、奖励、教词）。
 */
const TTS = "en-GB";
const ROW = 120;
const TOP0 = 215;
const NODE_NAME: Record<string, string> = { fight: "雾", elite: "大雾", event: "路上", rest: "篝火", shop: "海鹦小铺", chest: "漂流木箱", boss: "大家伙", gate: "雾墙", quiz: "冰碑", start: "出发", spell: "拼词岛", listen: "回声礁", wreck: "沉船", mystery: "浓雾", bottle: "漂流瓶", shells: "海豹的贝壳", aurora: "极光", whale: "鲸背" };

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
function scrambleWord(w: string, seed: number) {
  const r = rng(seed);
  const a = w.split("");
  for (let k = 0; k < 5; k++) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    if (a.join("") !== w) break;
  }
  return a;
}
function hexPath(id: string, R: number) {
  const r = rng(hash(id));
  const pts = Array.from({ length: 6 }, (_, k) => {
    const a = ((k * 60 - 90 + (r() - 0.5) * 18) * Math.PI) / 180;
    const rr = R * (0.82 + r() * 0.3);
    return `${(Math.cos(a) * rr).toFixed(1)},${(Math.sin(a) * rr).toFixed(1)}`;
  });
  return `M${pts.join("L")}Z`;
}

export default function FogSea({ onClose }: { onClose: () => void }) {
  return (
    <FavProvider>
      <FogSeaIn onClose={onClose} />
    </FavProvider>
  );
}

function FogSeaIn({ onClose }: { onClose: () => void }) {
  const [ov, setOv] = useState<FogOverview | null>(null);
  const [study, setStudy] = useState(false);
  const [qbook, setQbook] = useState(false);
  const [endings, setEndings] = useState(false);
  const [run, setRun] = useState<FogRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [roomOpen, setRoomOpen] = useState(false);
  const [intro, setIntro] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const [book, setBook] = useState(false);
  const [pool, setPool] = useState(false);
  const [askRestart, setAskRestart] = useState(false);
  const [askLeave, setAskLeave] = useState(false);
  const [actBanner, setActBanner] = useState<number | null>(null);
  const [reveal, setReveal] = useState<{ key: number; type: string } | null>(null);
  // Esc：没有房间、题本、牌组之类开着的时候回主界面（和点左上角返回一样，这一局留着）
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "")) return;
      if (roomOpen || study || qbook || endings || deckOpen || book || pool || askRestart || askLeave || intro) return;
      onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [roomOpen, study, qbook, endings, deckOpen, book, pool, askRestart, askLeave, intro, onClose]);

  useEffect(() => {
    api
      .fog()
      .then((o) => {
        F.setCatalog(o.catalog.cards);
        F.addDefs(o.run?.defs);
        setOv(o);
        if (o.run) {
          setRun(o.run);
          // 上次停在房间里：先让看山从主界面飞到浮冰上落稳，再把房间推出来（不然一进来就被整屏盖住，飞的那一下看不见）
          if (o.run.room && (!o.run.room.done || o.run.room.type === "shop")) setTimeout(() => setRoomOpen(true), 1300);
        }
      })
      .catch(() => setErr("海上起雾了，看不清。等一下再来。"));
  }, []);

  const cat = ov?.catalog;

  async function call(p: Promise<FogRun>, after?: (r: FogRun) => void) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await p;
      F.addDefs(r.defs);
      setRun(r);
      after?.(r);
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "浪太大了，再试一次。");
    } finally {
      setBusy(false);
    }
  }

  // 接着上一个请求再发一个（call 本身在 busy 时不发）
  function call2(p: Promise<FogRun>) {
    p.then((r) => {
      F.addDefs(r.defs);
      setRun(r);
    }).catch((e) => setErr((e as Error & { detail?: string }).detail ?? "浪太大了，再试一次。"));
  }

  function start() {
    play("open");
    if (!ov?.stats.intro_done) {
      setIntro(true);
      return;
    }
    call(api.fogStart(), () => setRoomOpen(false));
  }

  function go(id: string) {
    call(api.fogGo(id), (r) => {
      setRoomOpen(true);
      play("open");
      // 浓雾格子：进去才知道是什么，先让雾散开
      const t = r.map.nodes.find((n) => n.id === r.pos)?.revealed;
      if (r.room && "mystery" in r.room && r.room.mystery && t) setReveal({ key: Date.now(), type: t });
    });
  }

  // 进了下一片海：横带报一下
  useEffect(() => {
    if (run?.act_start && run.pos === "start" && run.status === "active") setActBanner(run.act);
  }, [run?.act, run?.act_start, run?.pos, run?.status]);

  // 结算画面"再漂一趟"：直接开新的一趟（大厅的统计顺手刷新）
  function again() {
    setRoomOpen(false);
    api.fog().then(setOv).catch(() => {});
    call(api.fogStart(), () => setRoomOpen(false));
  }

  if (!ov || !cat) {
    return (
      <div className="fg">
        <SeaBack act={0} />
        <div className="fg-wait">{err ? <p className="fg-err">{err}</p> : <Loader size="sm" tone="dark" say="雾在散开……" />}</div>
        <BackBtn onClose={onClose} />
      </div>
    );
  }

  const room = run?.room ?? null;
  const pending = run?.pending ?? null;
  const ended = run && run.status !== "active";
  let screen: React.ReactNode = null;
  if (run && !ended) {
    if (pending === "reward" && room && "reward" in room && room.reward) {
      screen = <Reward key="reward" run={run} cat={cat} busy={busy} onPick={(w) => call(api.fogPick(w))} />;
    } else if ((pending === "teach" || pending === "fix") && run.teach) {
      screen = <Teach key={`teach-${run.teach.word}`} run={run} busy={busy} onAnswer={(a) => call(api.fogTeach(a))} />;
    } else if (pending === "taught" && run.teach) {
      screen = (
        <Taught
          key="taught"
          run={run}
          onOk={() =>
            call(api.fogTaught(), (r) => {
              // 商店、事件回到原来的画面；篝火复习完不用再多一屏"复习好了"，直接回地图
              const t = r.room?.type;
              const stay = t === "shop" || t === "event" || (t === "rest" && (r.room as { choice?: string }).choice !== "fix");
              if (!r.pending && r.room?.done && !stay) setRoomOpen(false);
            })
          }
        />
      );
    } else if (pending === "boss_relic" && room && "reward" in room) {
      screen = <BossRelic key="boss" run={run} cat={cat} busy={busy} onPick={(id) => call(api.fogBossRelic(id), (r) => r.pending !== "fork" && setRoomOpen(false))} />;
    } else if (pending === "fork" && run.fork) {
      screen = <Fork key="fork" run={run} cat={cat} busy={busy} onPick={(c) => call(api.fogFork(c), () => setRoomOpen(false))} />;
    } else if (roomOpen && room) {
      if ((room.type === "fight" || room.type === "elite" || room.type === "boss") && !room.done) {
        screen = <FogFight key={`fight-${room.seed}`} run={run} cat={cat} onEnd={(won, hp, said, quiz) => call(api.fogFight(won, hp, said, quiz))} />;
      } else if (room.type === "gate" && !room.done) {
        screen = <Gate key="gate" run={run} cat={cat} busy={busy} onGo={() => call(api.fogGate(), () => setRoomOpen(false))} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "quiz") {
        screen = (
          <QuizRoom key="quiz" qs={room.qs} done={room.done} results={room.results} gold={room.gold} upgraded={room.upgraded} relic={room.relic} relicName={room.relic ? cat.relics[room.relic]?.zh : undefined}
            busy={busy} onSubmit={(r) => call(api.fogQuiz(r))} onClose={() => setRoomOpen(false)} />
        );
      } else if (room.type === "rest" && !room.done) {
        screen = <Rest key="rest" run={run} busy={busy} onChoose={(c, i) => call(api.fogRest(c, i))} />;
      } else if (room.type === "rest") {
        screen = <RestDone key="restdone" run={run} cat={cat} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "shop") {
        screen = <Shop key="shop" run={run} cat={cat} busy={busy} onBuy={(k, i) => call(api.fogBuy(k, i))} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "event") {
        screen = <Event key={`ev-${room.id}`} run={run} cat={cat} busy={busy} onChoose={(c, extra) => call(api.fogEvent(c, extra))} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "chest") {
        screen = <Chest key="chest" room={room} cat={cat} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "spell") {
        screen = <SpellRoom key="spell" run={run} busy={busy} onSubmit={(a) => call(api.fogSpell(a))} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "listen") {
        screen = <ListenRoom key="listen" run={run} busy={busy} onSubmit={(p) => call(api.fogListen(p))} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "bottle") {
        screen = <BottleRoom key="bottle" run={run} busy={busy} onPick={(i) => call(api.fogRoom("bottle", i))} onReward={() => call(api.fogRewardOpen())} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "shells") {
        screen = <ShellsRoom key="shells" run={run} cat={cat} busy={busy} onPick={(i) => call(api.fogRoom("shells", i))} onClose={() => setRoomOpen(false)} />;
      } else if (room.type === "aurora") {
        screen = (
          <AuroraRoom
            key="aurora"
            run={run}
            busy={busy}
            onTurn={(i) => call(api.fogRoom("aurora", 1, i), (r) => r.room && "reward" in r.room && r.room.reward && call2(api.fogRewardOpen()))}
            onRest={() => call(api.fogRoom("aurora", 0))}
            onClose={() => setRoomOpen(false)}
          />
        );
      } else if (room.type === "whale") {
        screen = <WhaleRoom key="whale" run={run} busy={busy} onPick={(i) => call(api.fogRoom("whale", i))} onClose={() => setRoomOpen(false)} />;
      }
    }
  }

  return (
    <motion.div className="fg" initial={false} exit={{ opacity: 1 }}>
      {run && !ended ? (
        <SeaMap run={run} cat={cat} busy={busy} onGo={go} />
      ) : (
        <SeaBack act={ended && run?.result ? cat.acts[run.result.act]?.look ?? 0 : 0} />
      )}

      {/* 大厅：这一趟之前 */}
      <AnimatePresence>
        {!run && !intro && (
          <Lobby key="lobby" ov={ov} busy={busy} onStart={start} onBook={() => setBook(true)} onPool={() => setPool(true)} onStudy={() => setStudy(true)} onQbook={() => setQbook(true)} onEndings={() => setEndings(true)}
            onPrefs={(pr) => setOv((o) => (o ? { ...o, prefs: pr } : o))} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {study && (
          <StudyPick key="study" ov={ov} onClose={(pr) => { if (pr) setOv((o) => (o ? { ...o, prefs: pr } : o)); setStudy(false); }} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {qbook && <QuizBook key="qbook" study={ov ? { lv: ov.catalog.study.levels[String(ov.prefs?.level ?? 3)] ?? "", topics: (ov.prefs?.topics ?? []).map((k) => ov.catalog.study.study[k] ?? k) } : undefined} onClose={() => { setQbook(false); api.fog().then((o) => setOv((x) => (x ? { ...x, qbook: o.qbook } : o))).catch(() => {}); }} />}
      </AnimatePresence>
      <AnimatePresence>{endings && <Endings key="endings" ov={ov} onClose={() => setEndings(false)} />}</AnimatePresence>
      <AnimatePresence>
        {intro && (
          <Intro
            key="intro"
            words={ov.intro}
            busy={busy}
            onGo={() =>
              call(api.fogStart(), () => {
                setIntro(false);
                setOv((o) => (o ? { ...o, stats: { ...o.stats, intro_done: 1 } } : o));
              })
            }
          />
        )}
      </AnimatePresence>

      {/* 一趟里的 HUD：体温、冰晶、遗物、卡组 */}
      {run && !ended && !screen && (
        <TopHud run={run} cat={cat} onDeck={() => setDeckOpen(true)} onRestart={() => setAskRestart(true)} onLeave={() => setAskLeave(true)} />
      )}

      <AnimatePresence>{screen}</AnimatePresence>
      <AnimatePresence>{reveal && <FogReveal key={reveal.key} type={reveal.type} onDone={() => setReveal(null)} />}</AnimatePresence>
      <AnimatePresence>{ended && run?.result && <Result key="res" run={run} cat={cat} onAgain={again} onClose={onClose} />}</AnimatePresence>
      <AnimatePresence>{deckOpen && run && <DeckView key="deck" run={run} title="卡组" sub={`${run.deck.length} 张`} onClose={() => setDeckOpen(false)} />}</AnimatePresence>
      <AnimatePresence>{book && <SentenceBook key="book" ov={ov} onClose={() => setBook(false)} />}</AnimatePresence>
      <AnimatePresence>
        {pool && (
          <WordPool
            key="pool"
            ov={ov}
            onClose={(pr) => {
              if (pr) setOv((o) => (o ? { ...o, prefs: pr } : o));
              setPool(false);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {actBanner != null && cat && (
          <ActBanner key={`act-${actBanner}`} act={actBanner} cat={cat} onDone={() => setActBanner(null)} />
        )}
      </AnimatePresence>
      {askRestart && <Confirm question="这一趟不漂了，换一片新的海重新出发？" okText="重新出发" onCancel={() => setAskRestart(false)} onOk={() => { setAskRestart(false); call(api.fogRestart(), () => setRoomOpen(false)); }} />}
      {askLeave && <Confirm question="今天先漂到这儿？这一趟就结束了，教会的词都还在。" okText="上岸" onCancel={() => setAskLeave(false)} onOk={() => { setAskLeave(false); call(api.fogLeave()); }} />}
      {err && createPortal(<div className="fg-err" role="status">{err}</div>, document.body)}
      {(!screen || !run) && <BackBtn onClose={onClose} />}
    </motion.div>
  );
}

function BackBtn({ onClose }: { onClose: () => void }) {
  return (
    <motion.button className="to-menu slant fg-back" onClick={onClose} whileTap={{ scale: 0.92 }} aria-label="回主界面" initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.5 }}>
      <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
        <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      主界面
    </motion.button>
  );
}

// ---------- 大厅 ----------
function Lobby({ ov, busy, onStart, onBook, onPool, onStudy, onQbook, onEndings, onPrefs }: {
  ov: FogOverview; busy: boolean; onStart: () => void; onBook: () => void; onPool: () => void; onStudy: () => void; onQbook: () => void; onEndings: () => void; onPrefs: (p: FogPrefs) => void;
}) {
  const best = ov.stats.best;
  const acts = ov.catalog.acts.filter((a) => !a.hidden);
  const prefs = ov.prefs ?? { diff: "normal", word_mode: "all", off: [], only: [], level: 3, topics: [] };
  const st = ov.catalog.study;
  const studyText = `${st?.levels[String(prefs.level)] ?? ""} · ${prefs.topics.length ? prefs.topics.slice(0, 3).map((t) => st?.study[t]).join("、") + (prefs.topics.length > 3 ? ` 等 ${prefs.topics.length} 个` : "") : "什么都练"}`;
  const endN = ov.stats.endings?.length ?? 0;
  const endAll = Object.keys(ov.catalog.endings ?? {}).length;
  const diffs = Object.entries(ov.catalog.diffs ?? {});
  const lengths = Object.entries(ov.catalog.lengths ?? {});
  const len = prefs.length ?? "mid";
  function setLen(l: string) {
    if (l === len) return;
    play("select");
    onPrefs({ ...prefs, length: l });
    api.fogPrefs({ length: l }).then(onPrefs).catch(() => onPrefs(prefs));
  }
  const cur = ov.catalog.diffs?.[prefs.diff];
  function setDiff(d: string) {
    if (d === prefs.diff) return;
    play("select");
    onPrefs({ ...prefs, diff: d });
    api.fogPrefs({ diff: d }).then(onPrefs).catch(() => onPrefs(prefs));
  }
  const poolText = prefs.word_mode === "only" ? `只用 ${prefs.only.length} 个词` : prefs.off.length ? `去掉了 ${prefs.off.length} 个词` : "全部的词";
  return (
    <>
      <Guide id="fogsea" />
    <motion.section className="fg-lobby" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }}>
      <motion.i className="fg-lobby-slab" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} exit={{ scaleY: 0 }} transition={{ duration: 0.5, ease: ease.out }} />
      <motion.b className="fg-lobby-ghost" aria-hidden initial={{ x: 160, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.1 }}>
        FOG SEA
      </motion.b>
      <motion.img className="fg-lobby-archie" src="/visitors/archie_quiz.webp" alt="Archie" draggable={false} initial={{ x: 200, opacity: 0, rotate: 6 }} animate={{ x: 0, opacity: 1, rotate: 2 }} transition={{ ...spring.swing, delay: 0.15 }} />
      <motion.img className="fg-lobby-ks" src="/kanshan/greet.webp" alt="看山" draggable={false} initial={{ x: -120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.25 }} />
      <motion.header className="fg-lobby-title" initial={{ x: -60, opacity: 0, rotate: -8 }} animate={{ x: 0, opacity: 1, rotate: -4 }} transition={{ ...spring.pop, delay: 0.2 }}>
        <Ransom text="雾海" />
        <em>FOG SEA · 和 Archie 漂去他家</em>
      </motion.header>
      <motion.div className="fg-lobby-body" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.35 }}>
        <p className="fg-lobby-lead">
          海上的雾会把词吃掉。你教看山的英语单词就是他的牌：名词打雾，形容词、动词帮下一个名词使劲。一共五层，第三层、第五层的大家伙会考你。
          <b>一回合拼出一句完整的英语，全场多打一下。</b>
        </p>
        <ol className="fg-lobby-acts">
          {acts.map((a, i) => (
            <li key={a.id} className={`${best && (best.won || best.act > i) ? "done" : ""}${a.end === "boss" ? " big" : ""}`}>
              <i>{i + 1}</i>
              <b>{a.zh}</b>
              <small>{a.end === "boss" ? (a.mini ? "小大家伙" : "大家伙") : a.en}</small>
            </li>
          ))}
          <li className={`hid${(ov.stats.endings ?? []).some((e) => e === "clear" || e === "other") ? " done" : ""}`} title="还有一层">
            <i>6</i>
            <b>？</b>
            <small>藏着</small>
          </li>
        </ol>
        {lengths.length > 0 && (
          <div className="fg-len" role="radiogroup" aria-label="漂多远">
            {lengths.map(([k, l], i) => (
              <button key={k} type="button" role="radio" aria-checked={len === k} className={`slant l${i}${len === k ? " on" : ""}`} onClick={() => setLen(k)}>
                <span className="fg-len-waves" aria-hidden>
                  {Array.from({ length: 3 }, (_, j) => (
                    <i key={j} className={j <= i ? "on" : ""} />
                  ))}
                </span>
                <b>{l.zh}</b>
                <small>{l.en}</small>
              </button>
            ))}
            <p className="fg-len-note">{ov.catalog.lengths?.[len]?.note}</p>
          </div>
        )}
        <div className="fg-lobby-opts">
          <div className="fg-diff" role="radiogroup" aria-label="难度">
            {diffs.map(([k, d], i) => (
              <button key={k} type="button" role="radio" aria-checked={prefs.diff === k} className={`slant d${i}${prefs.diff === k ? " on" : ""}`} onClick={() => setDiff(k)}>
                <b>{d.zh}</b>
                <small>{d.en}</small>
              </button>
            ))}
          </div>
          <button type="button" className="fg-pool-btn fg-study-btn slant" onClick={onStudy}>
            <small>学什么</small>
            <b>{studyText}</b>
          </button>
          <button type="button" className="fg-pool-btn slant" onClick={onPool}>
            <small>词库</small>
            <b>{poolText}</b>
          </button>
          {cur && <p className="fg-diff-note">{cur.note}</p>}
        </div>
        <div className="fg-lobby-foot">
          <span>
            {ov.stats.runs ? `漂过 ${ov.stats.runs} 次${ov.stats.wins ? ` · 走到头 ${ov.stats.wins} 次` : best ? ` · 最远到第 ${best.act + 1} 层${ov.catalog.acts[best.act]?.zh ?? ""}` : ""}` : "每次出发，海都不一样。"}
            {ov.known.length > 0 && ` · 他会 ${ov.known.length} 个词`}
          </span>
          {ov.sentences.length > 0 && (
            <button type="button" className="fg-link" onClick={onBook}>
              说过的句子 {ov.sentences.length}
            </button>
          )}
          <button type="button" className="fg-link" onClick={onQbook}>
            题本{ov.qbook && ov.qbook.fav + ov.qbook.wrong > 0 ? ` · 收藏 ${ov.qbook.fav} · 错题 ${ov.qbook.wrong}` : ""}
          </button>
          <button type="button" className="fg-link end" onClick={onEndings}>
            结局 {endN}/{endAll}
          </button>
        </div>
        <motion.button className="fg-go slant" onClick={onStart} disabled={busy} autoFocus whileTap={{ scale: 0.95 }}>
          {busy ? "……" : "出发"}
          <small>SET SAIL</small>
        </motion.button>
      </motion.div>
    </motion.section>
    </>
  );
}

// ---------- 出发前：Archie 先教他几个词 ----------
function Intro({ words, busy, onGo }: { words: F.CardDef[]; busy: boolean; onGo: () => void }) {
  const [heard, setHeard] = useState<Set<string>>(new Set());
  return (
    <ChoiceStage
      hero="/visitors/archie_quiz.webp"
      title="出发前"
      en="BEFORE WE SET SAIL"
      ghost="WORDS"
      count={<>先学 {words.length} 个词</>}
      sub="这些词就是他一开始的牌"
      bubble={{ who: "Archie", text: <>Let's teach him some words first!<small className="fg-bub-zh">先教他几个词吧！点一下听听怎么念。</small></> }}
      label="出发前先学几个词"
    >
      <div className="fg-intro-cards">
        {words.map((d, i) => (
          <motion.div key={d.id} initial={{ y: 40, opacity: 0, rotate: 8 }} animate={{ y: 0, opacity: 1, rotate: ((i * 23) % 9) - 4 }} transition={{ ...spring.pop, delay: 0.3 + i * 0.06 }}>
            <FogCard
              c={{ w: d.id }}
              className={heard.has(d.id) ? "heard" : ""}
              onClick={() => {
                speak(d.word, TTS);
                play("tap");
                setHeard((h) => new Set(h).add(d.id));
              }}
            />
          </motion.div>
        ))}
      </div>
      <button type="button" className="fg-go slant" onClick={onGo} disabled={busy}>
        {busy ? "……" : "记住了，出发"}
        <small>LET'S GO</small>
      </button>
    </ChoiceStage>
  );
}

// ---------- 海图 ----------
function SeaMap({ run, cat, busy, onGo }: { run: FogRun; cat: FogCatalog; busy: boolean; onGo: (id: string) => void }) {
  const [vw, setVw] = useState(() => Math.min(window.innerWidth, 640));
  const [sw, setSw] = useState(() => window.innerWidth);
  const scroller = useRef<HTMLDivElement>(null);
  const meRef = useRef<HTMLDivElement>(null);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const rid = useRef(0);
  const last = useRef(0);
  useEffect(() => {
    const on = () => {
      setVw(Math.min(window.innerWidth, 640));
      setSw(window.innerWidth);
    };
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const W = vw;
  // 手机上 HUD 换到第二行（在"主界面"下面），海图整体往下让一点，标题不被盖住
  const TOP = vw < 600 ? TOP0 + 64 : TOP0;
  const cols = run.map.cols ?? 5;
  const floors = run.map.floors ?? 7;
  const layout = run.map.layout ? cat.layouts?.[run.map.layout] : undefined;
  const sea = run.map.sea ? cat.seas?.[run.map.sea] : undefined;
  const pos = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>();
    m.set("start", { x: W / 2, y: TOP });
    for (const n of run.map.nodes) {
      const j = rng(hash(`${run.act}:${n.id}`));
      const x = n.type === "boss" ? W / 2 : W * (0.13 + (0.74 * n.c) / (cols - 1)) + (j() - 0.5) * W * (0.3 / cols);
      m.set(n.id, { x, y: TOP + (n.f + 1) * ROW + (n.type === "boss" ? 40 : (j() - 0.5) * 24) });
    }
    return m;
  }, [run.map, run.act, W, TOP, cols]);
  const height = TOP + (floors + 2) * ROW + 200;
  const here = pos.get(run.pos) ?? { x: W / 2, y: TOP };
  const nextSet = new Set(run.next);
  // 海面上要避开的点（加上居中偏移）、前面的雾从哪一行开始
  const chartNodes = useMemo(() => {
    const dx = (Math.max(320, sw) - W) / 2;
    return [...pos.values()].map((p) => ({ x: p.x + dx, y: p.y }));
  }, [pos, sw, W]);
  const aheadY = Math.max(here.y, ...run.next.map((id) => pos.get(id)?.y ?? 0)) + 70;
  const visited = new Set(run.visited);
  const walked = new Set<string>();
  for (let i = 1; i < run.visited.length; i++) walked.add(`${run.visited[i - 1]}>${run.visited[i]}`);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const target = Math.max(0, here.y - window.innerHeight * 0.4);
    animate(el.scrollTop, target, { duration: 0.8, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => (el.scrollTop = v) });
  }, [here.y]);

  function goTo(id: string) {
    if (busy || !nextSet.has(id)) return;
    play("select");
    const to = pos.get(id)!;
    if (meRef.current) animate(meRef.current, { left: to.x, top: to.y }, { duration: 0.7, ease: [0.45, 0, 0.25, 1] });
    setTimeout(() => onGo(id), 520);
  }

  // 鼠标划过海面：一圈圈涟漪（只在鼠标上，节流）
  function ripple(e: React.PointerEvent) {
    if (e.pointerType !== "mouse") return;
    const t = performance.now();
    if (t - last.current < 90) return;
    last.current = t;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const id = rid.current++;
    setRipples((l) => [...l.slice(-6), { id, x: e.clientX - r.left, y: e.clientY - r.top }]);
    setTimeout(() => setRipples((l) => l.filter((x) => x.id !== id)), 900);
  }

  return (
    <div className="fg-scroll" ref={scroller}>
      <div className={`fg-mapsea act${cat.acts[run.act]?.look ?? run.act}`} aria-hidden>
        <i className="fog f1" />
        <i className="fog f2" />
      </div>
      <FogChart
        act={cat.acts[run.act]?.look ?? run.act}
        layout={run.map.layout ?? "classic"}
        width={sw}
        height={height}
        mapW={W}
        top={TOP}
        row={ROW}
        floors={floors}
        nodes={chartNodes}
        aheadY={aheadY}
        scroller={scroller}
      />
      <div className="fg-map" style={{ width: W, height }} onPointerMove={ripple}>
        {ripples.map((r) => (
          <i key={r.id} className="fg-ripple" style={{ left: r.x, top: r.y }} />
        ))}
        <div className={`fg-act-title act${cat.acts[run.act]?.look ?? run.act}`} style={{ top: TOP - 165 }}>
          <b>{cat.acts[run.act]?.zh}</b>
          <span className="fg-act-sub">
            <small>
              {cat.acts[run.act]?.hidden ? "第 6 层 · 藏着的" : `第 ${run.act + 1} / ${cat.layers ?? 5} 层`} · {cat.acts[run.act]?.en}
            </small>
            {layout && (
              <span className="fg-layout slant" title={layout.note}>
                {layout.zh}
                <i>{layout.en}</i>
              </span>
            )}
          </span>
          {sea && (
            <span className="fg-seastate slant">
              <b>{sea.zh}</b>
              {sea.note}
            </span>
          )}
        </div>
        <svg className="fg-links" width={W} height={height} aria-hidden>
          {run.map.links.map(([a, b]) => {
            const p = pos.get(a), q = pos.get(b);
            if (!p || !q) return null;
            const cls = walked.has(`${a}>${b}`) ? "walked" : a === run.pos && nextSet.has(b) ? "open" : "";
            return <line key={`${a}-${b}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={cls} />;
          })}
          {run.next
            .filter((b) => !run.map.links.some(([a, c]) => a === run.pos && c === b))
            .map((b) => {
              const q = pos.get(b);
              if (!q) return null;
              const mx = (here.x + q.x) / 2 + (q.x >= here.x ? 40 : -40);
              return <path key={`jump-${b}`} d={`M${here.x},${here.y} Q${mx},${(here.y + q.y) / 2} ${q.x},${q.y}`} className="jump" />;
            })}
        </svg>
        <div className="fg-node start" style={{ left: W / 2, top: TOP }}>
          <svg viewBox="-34 -34 68 68" width="68" height="68" aria-hidden>
            <path d={hexPath("start", 30)} />
          </svg>
          <span className="fg-ico">
            <NodeIcon type="start" />
          </span>
        </div>
        {run.map.nodes.map((n) => {
          const p = pos.get(n.id)!;
          const isNext = nextSet.has(n.id) && !busy;
          const R = n.type === "boss" || n.type === "gate" ? 46 : 30;
          const shown = n.revealed ?? n.type;
          return (
            <motion.button
              key={`${run.act}-${n.id}`}
              type="button"
              className={`fg-node ${shown}${n.revealed ? " was-fog" : ""}${isNext ? " next" : ""}${visited.has(n.id) ? " seen" : ""}${run.pos === n.id ? " here" : ""}${n.glow && !(run.keys ?? []).includes("page") ? " glow" : ""}`}
              style={{ left: p.x, top: p.y }}
              disabled={!isNext}
              onClick={() => goTo(n.id)}
              aria-label={`${NODE_NAME[shown]}${isNext ? "，可以漂过去" : ""}`}
              initial={{ scale: 0, rotate: -30 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ ...spring.pop, delay: 0.1 + n.f * 0.05 + n.c * 0.02 }}
              whileHover={isNext ? { scale: 1.12 } : undefined}
              whileTap={isNext ? { scale: 0.94 } : undefined}
            >
              {n.type === "boss" && <img className="fg-boss-art" src={`/fogsea/foes/${run.boss ?? cat.acts[run.act]?.boss}.webp`} alt="" draggable={false} />}
              <svg viewBox={`${-R - 4} ${-R - 4} ${2 * R + 8} ${2 * R + 8}`} width={2 * R + 8} height={2 * R + 8} aria-hidden>
                <path d={hexPath(`${run.act}:${n.id}`, R)} />
              </svg>
              <span className="fg-ico">
                <NodeIcon type={shown} size={n.type === "boss" || n.type === "gate" ? 38 : 26} />
              </span>
              {n.revealed && <i className="fg-was-fog" aria-hidden>?</i>}
              {isNext && <span className="fg-tag slant">{n.type === "boss" ? cat.enemies[run.boss ?? cat.acts[run.act].boss]?.zh : n.glow && !(run.keys ?? []).includes("page") ? "发光的大雾" : NODE_NAME[n.type]}</span>}
            </motion.button>
          );
        })}
        <div className="fg-me-wrap" ref={meRef} style={{ left: here.x, top: here.y }}>
          <i className="fg-me-floe" />
          <img className="fg-me-archie" src="/visitors/archie.webp" alt="" draggable={false} />
          <img className="fg-me-ks" src="/kanshan/tone/idle.webp" alt="看山" draggable={false} />
        </div>
      </div>
    </div>
  );
}

function TopHud({ run, cat, onDeck, onRestart, onLeave }: { run: FogRun; cat: FogCatalog; onDeck: () => void; onRestart: () => void; onLeave: () => void }) {
  const [tip, setTip] = useState<string | null>(null);
  const half = run.deck.filter((d) => d.half).length;
  return (
    <>
      <motion.div className="fg-hud" initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.4 }}>
        <span className="fg-hp" aria-label={`体温 ${run.hp} / ${run.max_hp}`}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M12 3c4 4 6 7 6 11a6 6 0 0 1-12 0c0-2 1-4 3-5 0 2 1 3 2 3 0-3-1-6 1-9z" />
          </svg>
          <b>{run.hp}</b>/{run.max_hp}
        </span>
        <span className="fg-gold" aria-label={`冰晶 ${run.gold}`}>
          <svg viewBox="0 0 20 22" aria-hidden>
            <path d="M10 1 18 7 15 20H5L2 7z" />
          </svg>
          <b>{run.gold}</b>
        </span>
        <button type="button" className="fg-deckbtn slant" onClick={onDeck}>
          卡组 {run.deck.length}
          {half > 0 && <em>{half} 张半懂</em>}
        </button>
        <div className="fg-relics">
          {run.relics.map((r) => (
            <button key={r} type="button" className={`fg-relic${cat.relics[r]?.pool === "mark" ? " mark" : ""}`} onClick={() => setTip(`${cat.relics[r]?.pool === "mark" ? "雾痕 · " : ""}${cat.relics[r]?.zh} ${cat.relics[r]?.en}：${cat.relics[r]?.note}`)} aria-label={cat.relics[r]?.zh}>
              <RelicIcon id={r} size={18} />
            </button>
          ))}
        </div>
        {!cat.acts[run.act]?.hidden && (
          <div className="fg-keys" aria-label="雾里藏着的三样东西">
            {Object.entries(cat.keys ?? {}).map(([k, v]) => {
              const have = (run.keys ?? []).includes(k);
              return (
                <button key={k} type="button" className={`fg-key${have ? " on" : ""}`} onClick={() => setTip(have ? `${v.zh}：拿到了。` : `还没找到。${v.where}。`)} aria-label={have ? v.zh : "还没找到"}>
                  {have ? <RelicIcon id={k} size={20} /> : <i aria-hidden>?</i>}
                </button>
              );
            })}
            {(run.marks?.length ?? 0) > 0 && <span className="fg-markn slant">雾痕 {run.marks!.length}/{cat.marks_need}</span>}
          </div>
        )}
      </motion.div>
      <div className="fg-acts">
        <button type="button" onClick={onRestart}>重新出发</button>
        <button type="button" onClick={onLeave}>今天先到这儿</button>
      </div>
      <AnimatePresence>
        {tip && (
          <motion.div className="fg-tip top" key={tip} initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setTip(null)} onAnimationComplete={() => setTimeout(() => setTip((t) => (t === tip ? null : t)), 3000)}>
            {tip}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// ---------- 战后挑一个新词 ----------
function Reward({ run, cat, busy, onPick }: { run: FogRun; cat: FogCatalog; busy: boolean; onPick: (w: string | null) => void }) {
  const room = run.room as Extract<FogRoom, { type: "fight" | "elite" | "boss" }>;
  const rw = room.reward!;
  const said = room.said ?? [];
  return (
    <ChoiceStage
      hero="/visitors/archie_quiz.webp"
      title="新词"
      en="NEW WORDS"
      ghost="REWARD"
      count={rw.gold || rw.relic ? <>+{rw.gold} 冰晶{rw.relic ? ` · 捡到${cat.relics[rw.relic]?.zh}` : ""}</> : undefined}
      sub="挑一个，教给看山"
      bubble={{ who: "Archie", text: run.room?.type === "bottle" ? <>Dad tucked these in the bottle.<small className="fg-bub-zh">爸爸在瓶底塞了几张卡。挑一个教给他。</small></> : run.room?.type === "aurora" ? <>The lights left us new words!<small className="fg-bub-zh">极光留下了几个新词！</small></> : said.length ? <>{said[0]}<small className="fg-bub-zh">你们刚才说的这句，我记下了。再挑个新词吧！</small></> : <>I found some words in the fog!<small className="fg-bub-zh">雾里捡到几个词！挑一个教给他。</small></> }}
      onFold={() => onPick(null)}
      foldLabel="都不要"
      label="挑一个新词"
    >
      {room.key && <KeyGot id={room.key} cat={cat} have={run.keys?.length ?? 1} />}
      <div className="fg-pick">
        {rw.words.map((w, i) => (
          <motion.div key={w} initial={{ y: 60, opacity: 0, rotate: 12 }} animate={{ y: i % 2 ? 16 : 0, opacity: 1, rotate: [-5, 3, -2, 4][i % 4] }} transition={{ ...spring.pop, delay: 0.3 + i * 0.08 }} whileHover={{ y: -10, rotate: 0, scale: 1.05 }}>
            <FogCard c={{ w }} big onClick={busy ? undefined : () => { speak(w, TTS); onPick(w); }} />
            {!run.deck.some((d) => d.w === w) && <em className="fg-new slant">新词</em>}
          </motion.div>
        ))}
      </div>
    </ChoiceStage>
  );
}

// ---------- 教他：这个词是什么意思 ----------
function Teach({ run, busy, onAnswer }: { run: FogRun; busy: boolean; onAnswer: (a: unknown) => void }) {
  const t = run.teach!;
  const d = F.CARDS[t.word];
  useEffect(() => {
    const id = setTimeout(() => speak(t.word, TTS), 500);
    return () => clearTimeout(id);
  }, [t.word]);
  return (
    <ChoiceStage
      hero="/kanshan/pose/think.webp"
      heroKey="think"
      title={run.pending === "fix" ? "复习" : "教他"}
      en={run.pending === "fix" ? "REVIEW" : "TEACH"}
      ghost={t.q?.kind === "en2zh" ? t.word.toUpperCase() : "TEACH"}
      count={<>{F.POS_ZH[d?.pos ?? "n"]}{d?.lv ? ` · ${F.LV_ZH[d.lv]}` : ""}</>}
      sub={t.q?.kind === "en2zh" ? t.word : t.q?.kind_zh}
      bubble={{
        who: "看山",
        text: (
          <>
            {t.q?.kind === "en2zh" && (
              <button type="button" className="fg-say" onClick={() => speak(t.word, TTS)} aria-label="再听一遍">
                <SpeakIcon size={16} /> {t.word}
              </button>
            )}
            {run.pending === "fix" ? "……上次我好像记岔了。" : t.q?.kind === "en2zh" ? "……这个是什么意思？" : t.q?.kind === "spell" ? "……教我拼这个词。" : "……教我这个。"}
          </>
        ),
      }}
      ask={t.q?.kind === "en2zh" ? `「${t.word}」是什么意思？` : t.q?.kind === "listen" ? "他念的是哪个词？" : t.q?.kind === "spell" ? "这个词怎么拼？" : "哪个词是这个意思？"}
      label={`教看山 ${t.word} 是什么意思`}
    >
      {t.q ? (
        <QuizCard q={t.q} feedback={false} report={false} onDone={(_ok, a) => !busy && onAnswer(a)} />
      ) : null}
    </ChoiceStage>
  );
}

function Taught({ run, onOk }: { run: FogRun; onOk: () => void }) {
  const t = run.teach!;
  const d = F.CARDS[t.word];
  const ok = !!t.ok;
  useEffect(() => {
    play(ok ? "right" : "wrong");
    if (ok) setTimeout(() => speak(t.word, TTS), 300);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ChoiceStage
      hero={ok ? "/kanshan/pose/aha.webp" : "/kanshan/pose/shy.webp"}
      heroKey={ok ? "aha" : "shy"}
      title={ok ? "学会了" : "记岔了"}
      en={ok ? "GOT IT" : "MIXED UP"}
      ghost={t.word.toUpperCase()}
      count={ok && t.new ? <>他会说的英语词 +1</> : undefined}
      sub={`${t.word} = ${d?.zh}`}
      bubble={{
        who: "看山",
        text: ok ? `${t.word}，${d?.zh}。记住了。` : `我……记岔了。这张先用着，到篝火边再教我一次。`,
      }}
      label={ok ? "他学会了" : "他记岔了"}
    >
      <motion.div className="fg-taught" initial={{ scale: 0.6, rotate: -10, opacity: 0 }} animate={{ scale: 1, rotate: -3, opacity: 1 }} transition={{ ...spring.pop, delay: 0.25 }}>
        <FogCard c={{ w: t.word, half: !ok }} className="hero" />
      </motion.div>
      <button type="button" className="fg-go slant" onClick={onOk} autoFocus>
        {ok ? "好" : "知道了"}
      </button>
    </ChoiceStage>
  );
}

function BossRelic({ run, cat, busy, onPick }: { run: FogRun; cat: FogCatalog; busy: boolean; onPick: (id: string | null) => void }) {
  const room = run.room as Extract<FogRoom, { type: "fight" | "elite" | "boss" }>;
  const opts = room.reward?.boss_relics ?? [];
  return (
    <ChoiceStage
      look="ice"
      hero="/visitors/archie_quiz.webp"
      title="宝物"
      en="TREASURE"
      ghost="RELIC"
      sub="大家伙身上掉下来的，挑一样带走"
      bubble={{ who: "Archie", text: <>Pick one. Just one!<small className="fg-bub-zh">挑一样，只能一样哦！</small></> }}
      onFold={() => onPick(null)}
      foldLabel="都不要"
      label="挑一样宝物"
    >
      <div className="fg-pick">
        {opts.map((r, i) => (
          <motion.button
            key={r}
            type="button"
            className="fg-relic-card"
            disabled={busy}
            onClick={() => onPick(r)}
            initial={{ y: 60, opacity: 0, rotate: 12 }}
            animate={{ y: i % 2 ? 16 : 0, opacity: 1, rotate: [-4, 3, -2][i % 3] }}
            transition={{ ...spring.pop, delay: 0.3 + i * 0.08 }}
            whileHover={{ y: -10, rotate: 0, scale: 1.05 }}
          >
            <span className="fg-relic-card-art">
              <i className="fg-chest-burst" aria-hidden />
              <RelicIcon id={r} size={200} />
            </span>
            <em>{cat.relics[r]?.en}</em>
            <b>{cat.relics[r]?.zh}</b>
            <small>{cat.relics[r]?.note}</small>
          </motion.button>
        ))}
      </div>
    </ChoiceStage>
  );
}

// ---------- 篝火 ----------
function Rest({ run, busy, onChoose }: { run: FogRun; busy: boolean; onChoose: (c: string, i?: number) => void }) {
  const room = run.room as Extract<FogRoom, { type: "rest" }>;
  const [pick, setPick] = useState<null | "upgrade" | "fix">(null);
  const halves = run.deck.filter((d) => d.half).length;
  const ups = run.deck.filter((d) => !d.up).length;
  if (pick) {
    return (
      <DeckView
        run={run}
        title={pick === "upgrade" ? "磨亮哪一张" : "复习哪一张"}
        sub={pick === "upgrade" ? "磨亮以后数值更大" : "再教他一次，教对了就不是半懂了"}
        filter={(d) => (pick === "upgrade" ? !d.up : !!d.half)}
        onPick={(i) => onChoose(pick, i)}
        onClose={() => setPick(null)}
        preview={pick === "upgrade"}
      />
    );
  }
  return (
    <ChoiceStage
      look="ember"
      hero="/kanshan/sleepy.webp"
      title="篝火"
      en="CAMPFIRE"
      ghost="REST"
      count={<>体温 {run.hp} / {run.max_hp}</>}
      sub="浮冰上生了一小堆火"
      bubble={{ who: "Archie", text: <>Let's rest here for a bit.<small className="fg-bub-zh">在这儿歇一会儿吧。</small></> }}
      ask="在篝火边做点什么？"
      label="篝火"
    >
      <StageCards
        id="rest"
        items={[
          { key: "heal", text: "睡一会儿", sub: `暖回 ${room.heal}`, disabled: busy },
          { key: "upgrade", text: "磨亮一张卡", sub: ups ? "这一趟一直更厉害" : "都磨亮了", disabled: busy || !ups },
          ...(halves ? [{ key: "fix", text: "复习一张半懂的", sub: `${halves} 张记岔了`, disabled: busy }] : []),
          ...(room.stars ? [{ key: "stars", text: "不睡了，看星星", sub: "不暖回、也不磨卡，把天上的星记下来", disabled: busy }] : []),
        ]}
        onPick={(k) => (k === "heal" || k === "stars" ? onChoose(k) : setPick(k as "upgrade" | "fix"))}
        pickLabel="就这个"
      />
    </ChoiceStage>
  );
}

function RestDone({ run, cat, onClose }: { run: FogRun; cat: FogCatalog; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "rest" }>;
  const line = room.choice === "heal" ? "……好暖。尾巴都烤热了。" : room.choice === "upgrade" ? `${room.card} 磨亮了。` : room.choice === "stars" ? "北极星在那边。Archie 把整片天画在了纸上。" : "复习好了。";
  return (
    <ChoiceStage look="ember" hero={room.choice === "heal" ? "/kanshan/sleepy.webp" : "/kanshan/pose/aha.webp"} title="篝火" en="CAMPFIRE" ghost="REST" count={<>体温 {run.hp} / {run.max_hp}</>} bubble={{ who: "看山", text: line }} label="篝火边">
      {room.key && <KeyGot id={room.key} cat={cat} have={run.keys?.length ?? 1} />}
      <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
        接着漂
      </button>
    </ChoiceStage>
  );
}

// ---------- 卡组 / 挑一张 ----------
function DeckView({ run, title, sub, filter, onPick, onClose, preview = false }: { run: FogRun; title: string; sub?: string; filter?: (d: F.DeckCard) => boolean; onPick?: (i: number) => void; onClose: () => void; preview?: boolean }) {
  const order = { n: 0, adj: 1, v: 2, fn: 3 } as const;
  const list = run.deck.map((d, i) => ({ d, i })).sort((a, b) => (order[F.CARDS[a.d.w]?.pos ?? "fn"] - order[F.CARDS[b.d.w]?.pos ?? "fn"]) || a.d.w.localeCompare(b.d.w));
  const [hover, setHover] = useState<number | null>(null);
  return (
    <motion.div className="fg-deck" initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} exit={{ clipPath: "inset(100% 0 0 0)", transition: { duration: 0.3, ease: ease.in } }} transition={{ duration: 0.45, ease: ease.out }} onAnimationComplete={(def) => { if ((def as { clipPath?: string }).clipPath === "inset(0 0 0% 0)") (document.querySelector(".fg-deck") as HTMLElement | null)?.style.removeProperty("clip-path"); }}>
      <header>
        <Ransom text={title} />
        {sub && <small>{sub}</small>}
        <button type="button" className="fg-close slant" onClick={onClose}>
          {onPick ? "算了" : "收起"}
        </button>
      </header>
      <div className="fg-deck-grid">
        {list.map(({ d, i }) => {
          const can = !filter || filter(d);
          return (
            <div key={i} className="fg-deck-cell" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <FogCard c={preview && hover === i && can ? { ...d, up: true } : d} dim={!!onPick && !can} onClick={onPick && can ? () => onPick(i) : () => speak(d.w, TTS)} />
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}

// ---------- 海鹦小铺 ----------
function Shop({ run, cat, busy, onBuy, onClose }: { run: FogRun; cat: FogCatalog; busy: boolean; onBuy: (k: string, i?: number) => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "shop" }>;
  const [removing, setRemoving] = useState(false);
  if (removing) {
    return <DeckView run={run} title="去掉哪一张" sub={`${room.remove} 冰晶，卡组更精`} onPick={(i) => { setRemoving(false); onBuy("remove", i); }} onClose={() => setRemoving(false)} />;
  }
  return (
    <motion.div className="fg-shop" initial={{ clipPath: "circle(0% at 50% 50%)" }} animate={{ clipPath: "circle(150% at 50% 50%)" }} exit={{ clipPath: [`circle(${coverR(window.innerWidth / 2, window.innerHeight / 2)}px at 50% 50%)`, "circle(0px at 50% 50%)"], transition: irisClose }} transition={{ duration: 0.6, ease: [0.65, 0, 0.35, 1] }}>
      <i className="fg-shop-slab" />
      <b className="fg-shop-ghost" aria-hidden>SHOP</b>
      <motion.div className="fg-shop-keeper" initial={{ x: -160, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.25 }}>
        <Puffin />
        <div className="tcs-bubble fg-shop-bub">
          <small>海鹦老板</small>
          <p>
            Words! Fresh words!
            <small className="fg-bub-zh">新鲜的词！买了也要教会他才算数哦。</small>
          </p>
        </div>
      </motion.div>
      <header className="fg-shop-title">
        <Ransom text="海鹦小铺" />
        <em>PUFFIN'S SHOP</em>
        <span className="fg-gold big">
          <svg viewBox="0 0 20 22" aria-hidden>
            <path d="M10 1 18 7 15 20H5L2 7z" />
          </svg>
          <b>{run.gold}</b>
        </span>
      </header>
      <div className="fg-shop-body">
        <div className="fg-shop-cards">
          {room.cards.map((it, i) => (
            <motion.div key={i} className={`fg-ware${it.sold ? " sold" : ""}`} initial={{ y: 50, opacity: 0, rotate: 8 }} animate={{ y: i % 2 ? 14 : 0, opacity: 1, rotate: [-4, 3, -2, 5, -3][i % 5] }} transition={{ ...spring.pop, delay: 0.3 + i * 0.06 }}>
              <FogCard c={{ w: it.w }} dim={it.sold || run.gold < it.price} onClick={!it.sold && run.gold >= it.price && !busy ? () => onBuy("card", i) : undefined} />
              <span className="fg-price slant">{it.sold ? "卖掉了" : it.price}</span>
            </motion.div>
          ))}
        </div>
        <div className="fg-shop-relics">
          {room.relics.map((it, i) => (
            <button key={i} type="button" className={`fg-relic-ware slant${it.sold ? " sold" : ""}`} disabled={it.sold || run.gold < it.price || busy} onClick={() => onBuy("relic", i)}>
              <RelicIcon id={it.id} size={64} />
              <b>{cat.relics[it.id]?.zh}</b>
              <small>{cat.relics[it.id]?.note}</small>
              <span className="fg-price">{it.sold ? "卖掉了" : it.price}</span>
            </button>
          ))}
          {(run.marks ?? []).map((m, k) => (
            <button key={m} type="button" className="fg-relic-ware slant mark" disabled={!!room.cleaned || run.gold < (room.clean ?? 90) || busy} onClick={() => onBuy("clean", k)}>
              <RelicIcon id={m} size={48} />
              <b>擦掉：{cat.relics[m]?.zh}</b>
              <small>{room.cleaned ? "今天擦过一道了" : cat.relics[m]?.note}</small>
              <span className="fg-price">{room.cleaned ? "做过了" : room.clean ?? 90}</span>
            </button>
          ))}
          <button type="button" className="fg-relic-ware slant remove" disabled={!!room.removed || run.gold < room.remove || busy || run.deck.length <= 5} onClick={() => setRemoving(true)}>
            <b>去掉一张卡</b>
            <small>{room.removed ? `去掉了 ${room.removed}` : "卡组越精，好牌越常来"}</small>
            <span className="fg-price">{room.removed ? "做过了" : room.remove}</span>
          </button>
        </div>
      </div>
      <button type="button" className="fg-go slant fg-shop-leave" onClick={onClose} disabled={busy}>
        走了
        <small>BYE!</small>
      </button>
    </motion.div>
  );
}

// ---------- 路上的事（英文小短文） ----------
function Event({ run, cat, busy, onChoose, onClose }: { run: FogRun; cat: FogCatalog; busy: boolean; onChoose: (c: number, extra?: Record<string, unknown>) => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "event" }>;
  const [zh, setZh] = useState(false);
  const [stage, setStage] = useState<null | { c: number; kind: "quiz" | "spell" | "remove" | "dup" | "pick_upgrade" }>(null);
  const needs: Record<string, Record<number, "quiz" | "spell" | "remove" | "dup" | "pick_upgrade">> = {
    story: { 0: "quiz" }, puffin: { 0: "spell" }, bottle: { 0: "remove" }, mirror: { 0: "dup" }, keeper: { 1: "pick_upgrade" }, ghostship: { 0: "remove" },
  };
  const text = room.text.join(" ");
  function choose(i: number) {
    const k = needs[room.id]?.[i];
    if (k) setStage({ c: i, kind: k });
    else onChoose(i);
  }
  if (stage && (stage.kind === "remove" || stage.kind === "dup" || stage.kind === "pick_upgrade")) {
    return (
      <DeckView
        run={run}
        title={{ remove: room.id === "ghostship" ? "给雾船哪一张" : "送他哪一张", dup: "复制哪一张", pick_upgrade: "磨亮哪一张" }[stage.kind]}
        filter={stage.kind === "pick_upgrade" ? (d) => !d.up : undefined}
        preview={stage.kind === "pick_upgrade"}
        onPick={(i) => { onChoose(stage.c, { index: i }); setStage(null); }}
        onClose={() => setStage(null)}
      />
    );
  }
  const done = room.done;
  const outcome: string[] = [...(room.outcome ?? [])];
  if (done) {
    if (room.relic) outcome.push(`得到了 ${cat.relics[room.relic]?.zh}：${cat.relics[room.relic]?.note}`);
    if (room.upgraded?.length) outcome.push(`磨亮了：${room.upgraded.join("、")}`);
    if (room.removed) outcome.push(`${room.removed} 送出去了。`);
    if (room.copied) outcome.push(`多了一张 ${room.copied}。`);
    if (room.quiz_ok) outcome.push("“Yes! You remembered.” Archie 很高兴。");
  }
  return (
    <>
      <ChoiceStage
        hero={room.kind === "wreck" ? "/kanshan/pose/aha.webp" : "/visitors/archie_quiz.webp"}
        title={room.kind === "wreck" ? "沉船" : "路上"}
        en={room.title[0].toUpperCase()}
        ghost={room.kind === "wreck" ? "WRECK" : "EVENT"}
        sub={room.title[1]}
        bubble={{
          who: "Archie 念给你听",
          text: (
            <>
              <button type="button" className="fg-say" onClick={() => speak(text, TTS)} aria-label="听一遍">
                <SpeakIcon size={16} />
              </button>
              {room.text.map((t, i) => (
                <span key={i} className="fg-ev-line">{t}</span>
              ))}
              {zh ? <small className="fg-bub-zh">{room.zh}</small> : <button type="button" className="fg-zh-btn" onClick={() => setZh(true)}>看中文</button>}
            </>
          ),
        }}
        ask={done ? undefined : stage?.kind === "quiz" ? room.quiz?.q : "你们怎么办？"}
        label={room.title[1]}
      >
        {!done && !stage && (
          <StageCards
            id={`ev-${room.id}`}
            items={room.choices.map((c, i) => ({ key: String(i), text: c.en, sub: c.zh, disabled: busy || c.off, state: c.off ? ("out" as const) : undefined }))}
            onPick={(k) => choose(Number(k))}
            pickLabel="就这样"
          />
        )}
        {!done && stage?.kind === "quiz" && room.quiz && (
          <StageCards id="ev-quiz" items={room.quiz.a.map((a, i) => ({ key: String(i), text: a, disabled: busy }))} onPick={(k) => onChoose(stage.c, { answer: Number(k) })} pickLabel="是这句" />
        )}
        {done && (
          <motion.div className="fg-ev-out" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.pop}>
            {outcome.length ? outcome.map((o, i) => <p key={i}>{o}</p>) : <p>你们接着往前漂。</p>}
            <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
              接着漂
            </button>
          </motion.div>
        )}
      </ChoiceStage>
      <AnimatePresence>
        {!done && stage?.kind === "spell" && room.spell && (
          <Speller
            key="spell"
            title="帮海鹦拼"
            hint={`${F.CARDS[room.spell]?.zh ?? ""} · 点字母按顺序拼`}
            letters={scrambleWord(room.spell, hash(room.spell + run.floor))}
            onDone={(w) => { onChoose(stage.c, { spell: w }); setStage(null); }}
            onCancel={() => setStage(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

// ---------- 浓雾散开：进了"？"格子，先揭开是什么 ----------
function FogReveal({ type, onDone }: { type: string; onDone: () => void }) {
  useEffect(() => {
    play("chime");
    const t = setTimeout(onDone, 1250);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <motion.div className="fg-reveal" aria-live="polite" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.35 } }}>
      <motion.i className="l1" initial={{ x: "0%" }} animate={{ x: "-110%" }} transition={{ duration: 1.1, ease: [0.6, 0, 0.3, 1], delay: 0.15 }} />
      <motion.i className="l2" initial={{ x: "0%" }} animate={{ x: "110%" }} transition={{ duration: 1.1, ease: [0.6, 0, 0.3, 1], delay: 0.22 }} />
      <motion.p initial={{ scale: 1.4, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: -4 }} transition={spring.pop}>
        <small>雾散开了</small>
        <b className="slant">{NODE_NAME[type]}</b>
      </motion.p>
    </motion.div>
  );
}

// ---------- 拼词岛：海鹦把卡组里的三个词打乱了 ----------
function SpellRoom({ run, busy, onSubmit, onClose }: { run: FogRun; busy: boolean; onSubmit: (a: string[]) => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "spell" }>;
  const [ans, setAns] = useState<(string | null)[]>(() => room.words.map(() => null));
  const [open, setOpen] = useState<number | null>(null);
  const res = room.done ? room.results : null;
  useEffect(() => {
    if (!room.done && ans.every((a) => a != null)) onSubmit(ans as string[]);
  }, [ans]); // eslint-disable-line react-hooks/exhaustive-deps
  const right = res?.filter((r) => r.ok).length ?? 0;
  return (
    <>
      <ChoiceStage
        hero="/fogsea/npc/puffin.webp"
        heroClass="fg-hero-puffin"
        title="拼词岛"
        en="SPELLING ISLE"
        ghost="SPELL"
        count={res ? <>拼对 {right} / {room.words.length}</> : <>{ans.filter((a) => a != null).length} / {room.words.length}</>}
        sub={room.mystery ? "雾里是一座小岛" : "海鹦在岛上等你们"}
        bubble={{
          who: "海鹦",
          text: res ? (
            right === room.words.length ? <>All right! Clever fox.<small className="fg-bub-zh">全对！聪明的小狐狸。</small></> : <>Not bad!<small className="fg-bub-zh">还不错嘛。</small></>
          ) : (
            <>Oops, I mixed up your words!<small className="fg-bub-zh">哎呀，我把你们的词弄乱了！拼对一个，那张卡就磨亮。</small></>
          ),
        }}
        ask={res ? undefined : "点一张，把字母拼回去"}
        label="拼词岛"
      >
        <StageCards
          id="spell"
          keys={!res && open == null}
          items={room.words.map((w, i) => {
            const r = res?.[i];
            return {
              key: String(i),
              text: <span className="fg-scram">{r ? w : ans[i] ?? room.letters[i].join("")}</span>,
              sub: F.CARDS[w]?.zh,
              state: r ? (r.ok ? ("right" as const) : ("wrong" as const)) : ans[i] != null ? ("sel" as const) : undefined,
              stamp: r ? (r.ok ? (r.up ? "磨亮了" : "+12") : "没拼对") : undefined,
              disabled: busy || !!res || ans[i] != null,
            };
          })}
          onPick={(k) => setOpen(Number(k))}
          pickLabel="拼这个"
        />
        {res && (
          <motion.div className="fg-ev-out" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.pop}>
            {room.bonus ? <p>全拼对了，海鹦多给了 {room.bonus} 冰晶。</p> : null}
            <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
              接着漂
            </button>
          </motion.div>
        )}
      </ChoiceStage>
      <AnimatePresence>
        {open != null && !res && (
          <Speller
            key={`sp-${open}`}
            title="拼回去"
            hint={`${F.CARDS[room.words[open]]?.zh ?? ""} · 点字母按顺序拼`}
            letters={room.letters[open]}
            onDone={(w) => {
              play(w === room.words[open] ? "right" : "wrong");
              setAns((a) => a.map((x, j) => (j === open ? w : x)));
              setOpen(null);
            }}
            onCancel={() => setOpen(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

// ---------- 回声礁：Archie 说一句，礁石弹回来三句差不多的 ----------
function ListenRoom({ run, busy, onSubmit, onClose }: { run: FogRun; busy: boolean; onSubmit: (p: number[]) => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "listen" }>;
  const [picks, setPicks] = useState<number[]>([]);
  const [flash, setFlash] = useState<number | null>(null);
  const q = Math.min(picks.length, room.qs.length - 1);
  const cur = room.qs[q];
  const res = room.done ? room.results : null;
  useEffect(() => {
    if (res) return;
    const t = setTimeout(() => speak(cur.say, TTS), 550);
    return () => clearTimeout(t);
  }, [q, !!res]); // eslint-disable-line react-hooks/exhaustive-deps
  function pick(k: string) {
    if (flash != null || busy) return;
    const i = Number(k);
    const ok = cur.options[i] === cur.say;
    play(ok ? "right" : "wrong");
    setFlash(i);
    setTimeout(() => {
      setFlash(null);
      const np = [...picks, i];
      setPicks(np);
      if (np.length === room.qs.length) onSubmit(np);
    }, 900);
  }
  const right = res?.filter((r) => r.ok).length ?? 0;
  return (
    <ChoiceStage
      hero="/visitors/archie_quiz.webp"
      title="回声礁"
      look="poster"
      en="ECHO REEF"
      ghost="ECHO"
      count={res ? <>听对 {right} / {room.qs.length}</> : <>第 {q + 1} / {room.qs.length} 句</>}
      sub={room.mystery ? "雾里传来回声" : "礁石会把话弹回来"}
      bubble={{
        who: "Archie",
        text: res ? (
          <>{right === room.qs.length ? "Wow, you have good ears!" : "The reef is tricky!"}<small className="fg-bub-zh">{right === room.qs.length ? "耳朵真好！" : "这片礁石真会捣乱！"}</small></>
        ) : (
          <>
            <button type="button" className="fg-say big" onClick={() => speak(cur.say, TTS)} aria-label="再听一遍">
              <SpeakIcon size={18} /> 再听一遍
            </button>
            Which one did I say?
            <small className="fg-bub-zh">回声把三句话搅在一起了，我说的是哪句？</small>
          </>
        ),
      }}
      ask={res ? undefined : "听，然后点他说的那句"}
      label="回声礁"
    >
      {!res && (
        <StageCards
          key={`q${q}`}
          id={`listen-${q}`}
          keys={flash == null}
          items={cur.options.map((o, i) => ({
            key: String(i),
            text: o,
            state: flash == null ? undefined : o === cur.say ? ("right" as const) : i === flash ? ("wrong" as const) : undefined,
            disabled: busy || flash != null,
          }))}
          onPick={pick}
          pickLabel="是这句"
        />
      )}
      {res && (
        <motion.div className="fg-ev-out fg-listen-out" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.pop}>
          {res.map((r, i) => (
            <button key={i} type="button" className={r.ok ? "ok" : "no"} onClick={() => speak(r.say, TTS)}>
              <SpeakIcon size={14} /> {r.say}
            </button>
          ))}
          {room.gold ? <p>+{room.gold} 冰晶</p> : <p>一句都没听出来，下次慢慢听。</p>}
          {room.upgraded && <p>全听对了，{room.upgraded} 磨亮了。</p>}
          <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
            接着漂
          </button>
        </motion.div>
      )}
    </ChoiceStage>
  );
}

// ---------- 漂流瓶：Archie 爸爸写的一句话，海水泡掉了一个词 ----------
const POS_ZH: Record<string, string> = { n: "名词", v: "动词", adj: "形容词", fn: "小词" };
function BottleRoom({ run, busy, onPick, onReward, onClose }: { run: FogRun; busy: boolean; onPick: (i: number) => void; onReward: () => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "bottle" }>;
  const done = room.done;
  useEffect(() => {
    if (done) {
      play(room.ok ? "right" : "wrong");
      const t = setTimeout(() => speak(room.full, TTS), 500);
      return () => clearTimeout(t);
    }
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  const parts = room.text.split("____");
  const fill = done && room.answer != null ? room.options[room.answer] : null;
  return (
    <ChoiceStage
      hero="/kanshan/pose/book.webp"
      title="漂流瓶"
      look="paper"
      en="MESSAGE IN A BOTTLE"
      ghost="BOTTLE"
      count={done ? (room.ok ? <>+{room.gold} 冰晶</> : <>+{room.gold} 冰晶</>) : <>缺一个词</>}
      sub={room.mystery ? "雾里漂来一只瓶子" : "一只瓶子撞上了浮冰"}
      bubble={{
        who: "Archie",
        text: done ? (
          room.ok ? (
            <>That's it! Dad always writes like that.<small className="fg-bub-zh">就是这个！爸爸写信就是这样。</small></>
          ) : (
            <>Hmm, that doesn't fit.<small className="fg-bub-zh">嗯……这个放不进去。缺的是一个{POS_ZH[room.need]}。</small></>
          )
        ) : (
          <>It's from my dad! The sea ate a word.<small className="fg-bub-zh">是我爸爸写的！有个词被海水泡掉了。</small></>
        ),
      }}
      ask={done ? undefined : "哪个词放得进去？"}
      label="漂流瓶"
    >
      <motion.div className="fg-note" initial={{ rotate: -10, y: -30, opacity: 0 }} animate={{ rotate: -3, y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.25 }}>
        <small>Dear Archie,</small>
        <p>
          {parts[0]}
          <span className={`fg-note-gap${fill ? " filled" : ""}`}>{fill ?? "?"}</span>
          {parts[1]}
        </p>
        {done && (
          <button type="button" className="fg-say" onClick={() => speak(room.full, TTS)} aria-label="再听一遍">
            <SpeakIcon size={14} /> {room.full}
          </button>
        )}
        <i>— Dad</i>
      </motion.div>
      {!done && (
        <StageCards
          id="bottle"
          keys
          items={room.options.map((o, i) => ({ key: String(i), text: o, disabled: busy }))}
          onPick={(k) => onPick(Number(k))}
          pickLabel="填这个"
        />
      )}
      {done && (
        <motion.div className="fg-ev-out" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.pop}>
          <p className="fg-pos-row">
            {room.options.map((o, i) => (
              <span key={o} className={i === room.answer ? "ok" : i === room.pick ? "no" : ""}>
                {o}
                <em>{POS_ZH[room.pos[i]]}</em>
              </span>
            ))}
          </p>
          {room.ok && room.reward && !room.reward.picked ? (
            <button type="button" className="fg-go slant" onClick={onReward} disabled={busy} autoFocus>
              瓶底还有一张卡
              <small>PICK A WORD</small>
            </button>
          ) : (
            <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
              接着漂
            </button>
          )}
        </motion.div>
      )}
    </ChoiceStage>
  );
}

// ---------- 海豹的贝壳：一只珍珠、一只螃蟹、一只空的；提示是英语 ----------
function Shell({ open, got }: { open: boolean; got?: "pearl" | "crab" | "empty" }) {
  return (
    <svg viewBox="0 0 120 110" className={`fg-shell-svg${open ? " open" : ""}`} aria-hidden>
      <g className="inside">
        <ellipse cx="60" cy="86" rx="46" ry="14" fill="#0b1254" opacity="0.35" />
        {got === "pearl" && (
          <g>
            <circle cx="60" cy="74" r="15" fill="#fff" />
            <circle cx="55" cy="69" r="5" fill="#dff7ff" />
            <path d="M42 56l-6-6M78 56l6-6M60 50v-8" stroke="#ff8a3d" strokeWidth="4" strokeLinecap="round" />
          </g>
        )}
        {got === "crab" && (
          <g>
            <ellipse cx="60" cy="78" rx="20" ry="12" fill="#e4573d" />
            <path d="M42 70c-8-4-10-12-6-16 2 6 6 8 10 8M78 70c8-4 10-12 6-16-2 6-6 8-10 8M44 84l-8 6M76 84l8 6" stroke="#e4573d" strokeWidth="5" strokeLinecap="round" fill="none" />
            <circle cx="54" cy="70" r="2.5" fill="#050a2e" />
            <circle cx="66" cy="70" r="2.5" fill="#050a2e" />
          </g>
        )}
      </g>
      <g className="lid">
        <path d="M10 82C10 40 34 14 60 14s50 26 50 68z" fill="#ffe3c4" stroke="#050a2e" strokeWidth="4" strokeLinejoin="round" />
        <path d="M60 18v62M36 26l12 54M84 26 72 80M18 50l24 30M102 50 78 80" stroke="#ff8a3d" strokeWidth="3.5" strokeLinecap="round" />
      </g>
      <path d="M6 86h108" stroke="#050a2e" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
function ShellsRoom({ run, cat, busy, onPick, onClose }: { run: FogRun; cat: FogCatalog; busy: boolean; onPick: (i: number) => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "shells" }>;
  const done = room.done;
  useEffect(() => {
    if (!done) {
      const t = setTimeout(() => speak(room.hint, TTS), 600);
      return () => clearTimeout(t);
    }
    play(room.got === "pearl" ? "unlock" : room.got === "crab" ? "wrong" : "select");
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  const gotAt = (i: number): "pearl" | "crab" | "empty" => (i === room.pearl ? "pearl" : i === room.crab ? "crab" : "empty");
  return (
    <ChoiceStage
      hero="/kanshan/pose/think.webp"
      title="贝壳"
      look="sun"
      en="THE SEAL'S SHELLS"
      ghost="SHELLS"
      count={done ? (room.got === "pearl" ? <>珍珠！</> : room.got === "crab" ? <>体温 -{room.hurt}</> : <>+{room.gold} 冰晶</>) : <>三选一</>}
      sub={room.mystery ? "雾里有只海豹在冰上晒太阳" : "一只海豹趴在冰上"}
      bubble={{
        who: "海豹",
        text: done ? (
          <>
            {room.hint}
            <small className="fg-bub-zh">{room.zh}</small>
          </>
        ) : (
          <>
            <button type="button" className="fg-say big" onClick={() => speak(room.hint, TTS)} aria-label="再听一遍">
              <SpeakIcon size={18} /> 再听一遍
            </button>
            {room.hint}
          </>
        ),
      }}
      ask={done ? undefined : "珍珠在哪只贝壳里？"}
      label="海豹的贝壳"
    >
      <div className="fg-shells">
        {[0, 1, 2].map((i) => (
          <motion.button
            key={i}
            type="button"
            className={`fg-shell s${i}${done && i === room.pick ? " picked" : ""}`}
            disabled={busy || done}
            onClick={() => onPick(i)}
            aria-label={["左边的贝壳", "中间的贝壳", "右边的贝壳"][i]}
            initial={{ y: 60, opacity: 0, rotate: [-8, 4, -4][i] }}
            animate={{ y: [0, 14, 4][i], opacity: 1, rotate: [-8, 4, -4][i] }}
            transition={{ ...spring.pop, delay: 0.25 + i * 0.08 }}
            whileHover={!done ? { y: [0, 14, 4][i] - 10 } : undefined}
            whileTap={!done ? { scale: 0.94 } : undefined}
          >
            <Shell open={done} got={done ? gotAt(i) : undefined} />
            <span className="slant">{["左", "中", "右"][i]}</span>
          </motion.button>
        ))}
      </div>
      {done && (
        <motion.div className="fg-ev-out" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.4 }}>
          <p>
            {room.got === "pearl"
              ? room.relic
                ? `珍珠底下压着${cat.relics[room.relic]?.zh}。`
                : `是珍珠，换了 ${room.gold} 冰晶。`
              : room.got === "crab"
                ? "螃蟹夹了看山的尾巴一下。"
                : "空的。海豹给了几颗冰晶当安慰。"}
          </p>
          {room.relic && (
            <span className="fg-shell-relic">
              <RelicIcon id={room.relic} size={96} />
              <small>{cat.relics[room.relic]?.note}</small>
            </span>
          )}
          <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
            接着漂
          </button>
        </motion.div>
      )}
    </ChoiceStage>
  );
}

// ---------- 极光：让一个词在光里换成另一个，或者躺着看一会儿 ----------
function AuroraRoom({ run, busy, onTurn, onRest, onClose }: { run: FogRun; busy: boolean; onTurn: (i: number) => void; onRest: () => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "aurora" }>;
  const [choosing, setChoosing] = useState(false);
  const canTurn = run.deck.length > 5;
  if (choosing && !room.done) {
    return (
      <DeckView
        run={run}
        title="交给极光"
        sub="挑一张，它会在光里换成别的词"
        onPick={(i) => {
          setChoosing(false);
          onTurn(i);
        }}
        onClose={() => setChoosing(false)}
      />
    );
  }
  return (
    <>
      <ChoiceStage
        hero="/kanshan/pose/aha.webp"
        title="极光"
      look="dusk"
        en="AURORA"
        ghost="AURORA"
        count={room.done ? (room.choice === "rest" ? <>体温 +{room.heal}</> : <>{room.lost} 换掉了</>) : undefined}
        sub={room.mystery ? "雾一散，天上全是光" : "天上亮起了绿色的光"}
        bubble={{
          who: "Archie",
          text: room.done ? (
            room.choice === "rest" ? <>Beautiful, isn't it?<small className="fg-bub-zh">好看吧？</small></> : <>Look, your word turned into light!<small className="fg-bub-zh">你看，那个词变成光了！</small></>
          ) : (
            <>Grandpa says the lights can change a word.<small className="fg-bub-zh">爷爷说，极光能把一个词换成别的词。</small></>
          ),
        }}
        label="极光"
      >
        {!room.done && (
          <StageCards
            id="aurora"
            keys={!choosing}
            items={[
              { key: "turn", text: "让极光换掉一个词", sub: canTurn ? "交出一张卡，换一个更难的新词" : "卡组太薄了，换不了", disabled: busy || !canTurn },
              { key: "rest", text: "躺在冰上看一会儿", sub: `暖回 ${room.heal}`, disabled: busy },
            ]}
            onPick={(k) => (k === "turn" ? setChoosing(true) : onRest())}
            pickLabel="就这样"
          />
        )}
        {room.done && (
          <motion.div className="fg-ev-out" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.pop}>
            <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
              接着漂
            </button>
          </motion.div>
        )}
      </ChoiceStage>
    </>
  );
}

// ---------- 鲸背：骑上去往前跳两层，或者跟它唱一句 ----------
function WhaleRoom({ run, busy, onPick, onClose }: { run: FogRun; busy: boolean; onPick: (i: number) => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "whale" }>;
  useEffect(() => {
    if (room.done) play(room.choice === "ride" ? "drop" : "chime");
  }, [room.done]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ChoiceStage
      hero="/visitors/archie_quiz.webp"
      title="鲸背"
      look="mirror"
      en="THE WHALE'S BACK"
      ghost="WHALE"
      count={room.done ? (room.choice === "ride" ? <>往前跳两层</> : <>体温 +{room.heal}</>) : undefined}
      sub="一头座头鲸浮上来，背比浮冰还大"
      bubble={{
        who: "Archie",
        text: room.done ? (
          room.choice === "ride" ? <>Hold on tight!<small className="fg-bub-zh">抓紧了！</small></> : <>It's singing back!<small className="fg-bub-zh">它在回我们！</small></>
        ) : (
          <>She wants to give us a ride!<small className="fg-bub-zh">它想驮我们一段！</small></>
        ),
      }}
      label="鲸背"
    >
      {!room.done && (
        <StageCards
          id="whale"
          keys
          items={[
            { key: "1", text: "骑上去", sub: room.to.length ? "越过下一层，直接到再往后那一层" : "前面没路了", disabled: busy || !room.to.length },
            { key: "0", text: "跟它唱一句", sub: `暖回 ${room.heal}`, disabled: busy },
          ]}
          onPick={(k) => onPick(Number(k))}
          pickLabel="就这样"
        />
      )}
      {room.done && (
        <motion.div className="fg-ev-out" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.pop}>
          {room.choice === "ride" && <p>海图上挑一个落脚的地方。</p>}
          <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
            {room.choice === "ride" ? "看海图" : "接着漂"}
          </button>
        </motion.div>
      )}
    </ChoiceStage>
  );
}

function Chest({ room, cat, onClose }: { room: Extract<FogRoom, { type: "chest" }>; cat: FogCatalog; onClose: () => void }) {
  useEffect(() => play("unlock"), []);
  return (
    <ChoiceStage
      hero="/kanshan/pose/aha.webp"
      title="木箱"
      en="DRIFTING CRATE"
      ghost="CRATE"
      count={<>+{room.gold} 冰晶</>}
      sub="一只漂过来的木箱"
      bubble={{ who: "看山", text: room.relic ? `里面有${cat.relics[room.relic]?.zh}。` : "里面只有冰晶。" }}
      label="漂流木箱"
    >
      {room.relic && (
        <motion.div className="fg-chest-relic" initial={{ scale: 0.3, rotate: -20, opacity: 0 }} animate={{ scale: 1, rotate: -3, opacity: 1 }} transition={{ ...spring.pop, delay: 0.35 }}>
          <span className="fg-chest-art">
            <i className="fg-chest-burst" aria-hidden />
            <RelicIcon id={room.relic} size={240} />
          </span>
          <span className="fg-chest-txt slant">
            <em>{cat.relics[room.relic]?.en}</em>
            <b>{cat.relics[room.relic]?.zh}</b>
            <small>{cat.relics[room.relic]?.note}</small>
          </span>
        </motion.div>
      )}
      <button type="button" className="fg-go slant" onClick={onClose} autoFocus>
        收下
      </button>
    </ChoiceStage>
  );
}

function ActBanner({ act, cat, onDone }: { act: number; cat: FogCatalog; onDone: () => void }) {
  useEffect(() => {
    play("open");
    const t = setTimeout(onDone, 2600);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const a = cat.acts[act];
  return (
    <motion.div className="fg-actban" onClick={onDone} initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }}>
      <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.5, ease: ease.out }} />
      <motion.small initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3 }}>
        {a?.hidden ? "第 6 层 · 藏着的" : `第 ${act + 1} 层`}
      </motion.small>
      <motion.b initial={{ x: 240, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.2 }}>
        {a?.zh}
      </motion.b>
      <motion.em initial={{ x: -200, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.35 }}>
        {a?.en}
      </motion.em>
    </motion.div>
  );
}

// ---------- 这一趟结束 ----------
// 四个结局的尾声：一句一句递上来，带 en 的那句是 Archie 说的英语（点了会念）
type EpiLine = { t: string; en?: string };
const EPI_GAP = 0.55;
const EPILOGUE: Record<string, (first?: string) => EpiLine[]> = {
  home: () => [
    { t: "浮冰撞上码头，咚的一声。" },
    { t: "Archie 的妈妈在门口等着，茶已经煮好了。" },
    { t: "看山憋了半天，憋出一句：", en: "Thank you." },
    { t: "大家都笑了。他也跟着笑，虽然不太知道在笑什么。" },
  ],
  ship: () => [
    { t: "灯塔亮了一下，又亮了一下。" },
    { t: "Archie 爸爸的船从灯塔后面开出来，把浮冰拴在船尾。" },
    { t: "Archie 冲他喊：抓紧了！", en: "Hold on tight!" },
    { t: "看山趴在船舷上，冲身后的雾挥了挥爪子。雾好像也挥了一下。" },
  ],
  clear: (first) => [
    { t: "无声的雾一下子散开了。" },
    { t: "里面全是没说出口的话，像纸片一样，一张一张落回海里。" },
    { t: "Archie 踮着脚往远处指：我看见我家了！", en: "I can see my house!" },
    { t: first ? `看山捡起一张，上面写着「${first}」。是他在雾海里学会的第一个词。` : "看山捡起一张，上面什么也没写。他想了想，写上了自己的名字。" },
  ],
  other: () => [
    { t: "雾里站着另一只看山，和他一模一样，只是一句话也不会说。" },
    { t: "它冲他笑了一下，往后退，退回了雾里。" },
    { t: "Archie 小声问：你还好吗？", en: "Are you okay?" },
    { t: "看山点点头，没有追。他想起了自己的名字。" },
  ],
  // 没走到结局的两种：冻得受不了、先上岸
  lost: () => [
    { t: "爪子冻得不听使唤了，浮冰也在往下沉。" },
    { t: "Archie 把他裹进格子围巾里，一路划回了北极。" },
    { t: "Archie 拍拍他的脑袋：下回一定行。", en: "Next time, for sure." },
    { t: "教会的词都还在。" },
  ],
  left: () => [
    { t: "浮冰慢慢靠了岸。" },
    { t: "Archie 跳上岸，回头冲他挥手：回头见！", en: "See you soon!" },
    { t: "教会的词都还在，下次接着漂。" },
  ],
};

function Result({ run, cat, onAgain, onClose }: { run: FogRun; cat: FogCatalog; onAgain: () => void; onClose: () => void }) {
  const r = run.result!;
  const won = r.how === "won";
  const ending = won ? r.ending ?? "home" : null;
  const home = ending === "home";
  const E = ending ? cat.endings?.[ending] : null;
  useEffect(() => {
    api.fogSeen().catch(() => {});
  }, []);
  const epi = EPILOGUE[ending ?? r.how]?.(r.taught[0]) ?? null;
  const after = epi ? 0.5 + epi.length * EPI_GAP + 0.1 : 0.55;
  // 英语那一句等它递上来再念
  useEffect(() => {
    const en = epi?.findIndex((l) => l.en) ?? -1;
    if (en < 0) return;
    const t = setTimeout(() => speak(epi![en].en!, TTS), (0.5 + en * EPI_GAP) * 1000 + 300);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = [
    { n: r.taught.length, t: "教会的词", c: "blue" },
    { n: r.said.length, t: "说过的句子", c: "orange" },
    { n: r.fights + r.elites + r.bosses, t: "打散的雾", c: "cyan" },
    { n: r.deck, t: "张卡", c: "navy" },
    ...(r.qstats?.asked ? [{ n: r.qstats.right, t: `道题答对（共 ${r.qstats.asked}）`, c: "blue" }] : []),
  ];
  return (
    <motion.section className={`fg-result ${won ? "won" : r.how}${ending ? ` e-${ending}` : ""}${won && !home ? " dark" : ""}`} initial={{ clipPath: "inset(0 100% 0 0)" }} animate={{ clipPath: "inset(0 0% 0 0)" }} transition={{ duration: 0.6, ease: [0.65, 0, 0.35, 1] }}>
      {ending ? (
        <>
          <img className={`fg-home e-${ending}`} src={`/fogsea/bg/${ending}.webp`} alt="" draggable={false} />
          <i className="fg-res-shade" aria-hidden />
        </>
      ) : (
        <SeaBack act={cat.acts[r.act]?.look ?? 0} />
      )}
      <b className="fg-res-ghost" aria-hidden>{(({ home: "HOME", ship: "DAD'S BOAT", clear: "CLEAR", other: "THE OTHER" }) as Record<string, string>)[ending ?? ""] ?? (r.how === "lost" ? "FROZEN" : "ASHORE")}</b>
      <motion.img className="fg-res-ks" src={ending === "other" ? "/kanshan/pose/shy.webp" : won ? "/kanshan/pose/aha.webp" : r.how === "lost" ? "/kanshan/sleepy.webp" : "/kanshan/greet.webp"} alt="" draggable={false} initial={{ x: -100, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.35 }} />
      {won && ending !== "ship" && ending !== "other" && <motion.img className="fg-res-archie" src="/visitors/archie_quiz.webp" alt="" draggable={false} initial={{ x: 100, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.45 }} />}
      <motion.header className="fg-res-title" initial={{ y: -40, opacity: 0, rotate: -6 }} animate={{ y: 0, opacity: 1, rotate: -3 }} transition={{ ...spring.pop, delay: 0.3 }}>
        <Ransom text={E ? E.zh : r.how === "lost" ? "冻得受不了了" : "先上岸了"} />
        <em>{E ? `${E.en}${r.first ? " · 新结局" : ""}` : `第 ${r.act + 1} 层 · ${cat.acts[r.act]?.zh}`}</em>
      </motion.header>
      <div className="fg-res-side">
        {epi ? (
          <ol className="fg-res-epi">
            {epi.map((l, i) => (
              <motion.li key={i} className={`slant${l.en ? " en" : ""}`} initial={{ x: 90, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.5 + i * EPI_GAP }}>
                {l.en ? (
                  <button type="button" onClick={() => speak(l.en!, TTS)}>
                    <SpeakIcon size={16} />
                    <span>
                      <b>{l.en}</b>
                      <small>{l.t}</small>
                    </span>
                  </button>
                ) : (
                  l.t
                )}
              </motion.li>
            ))}
          </ol>
        ) : (
          <motion.p className="fg-res-lead slant" initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.45 }}>
            {r.how === "lost" ? "Archie 把他裹进格子围巾里，划回了北极。教会的词都还在。" : "浮冰靠岸了。教会的词都还在，下次再漂。"}
          </motion.p>
        )}
        <div className="fg-res-stats">
          {stats.map((x, i) => (
            <motion.span key={x.t} className={`slant ${x.c}`} initial={{ y: 40, opacity: 0, rotate: 8 }} animate={{ y: i % 2 ? 10 : 0, opacity: 1, rotate: [-3, 2, -2, 3][i] }} transition={{ ...spring.pop, delay: after + i * 0.07 }}>
              <b>{x.n}</b>
              {x.t}
            </motion.span>
          ))}
        </div>
        {(r.taught.length > 0 || r.half.length > 0) && (
          <motion.div className="fg-res-cards" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.swing, delay: after + 0.25 }}>
            {r.taught.map((w, i) => (
              <span key={w} style={{ rotate: `${[-5, 3, -2, 4, -3, 2][i % 6]}deg` }}>
                <FogCard c={{ w }} onClick={() => speak(w, TTS)} />
              </span>
            ))}
            {r.half.map((w) => (
              <span key={w} style={{ rotate: "4deg" }}>
                <FogCard c={{ w, half: true }} onClick={() => speak(w, TTS)} />
              </span>
            ))}
          </motion.div>
        )}
        {r.said.length > 0 && (
          <ul className="fg-res-said">
            {r.said.slice(-2).map((s) => (
              <li key={s}>
                <button type="button" onClick={() => speak(s, TTS)}>
                  <SpeakIcon size={14} /> {s}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="fg-res-acts">
          <button type="button" className="fg-go slant" onClick={onAgain} ref={(el) => el?.focus({ preventScroll: true })}>
            再漂一趟
            <small>SET SAIL AGAIN</small>
          </button>
          <button type="button" className="fg-link" onClick={onClose}>
            回主界面
          </button>
        </div>
      </div>
    </motion.section>
  );
}

function SentenceBook({ ov, onClose }: { ov: FogOverview; onClose: () => void }) {
  return (
    <motion.div className="fg-deck fg-book" initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} exit={{ clipPath: "inset(100% 0 0 0)", transition: { duration: 0.3 } }} transition={{ duration: 0.45, ease: ease.out }}>
      <header>
        <Ransom text="说过的句子" />
        <small>他和你在雾海里说出来的每一句完整的英语</small>
        <button type="button" className="fg-close slant" onClick={onClose}>
          收起
        </button>
      </header>
      <ul className="fg-book-list">
        {ov.sentences.map((s, i) => (
          <motion.li key={s.text} initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.03 }}>
            <button type="button" onClick={() => speak(s.text, TTS)}>
              <SpeakIcon size={15} /> {s.text}
            </button>
          </motion.li>
        ))}
      </ul>
    </motion.div>
  );
}

// ---------- 拿到三样东西之一 ----------
function KeyGot({ id, cat, have }: { id: string; cat: FogCatalog; have: number }) {
  const k = cat.keys?.[id];
  if (!k) return null;
  return (
    <motion.div className="fg-keygot" initial={{ scale: 0.4, rotate: -18, opacity: 0 }} animate={{ scale: 1, rotate: -3, opacity: 1 }} transition={{ ...spring.pop, delay: 0.35 }}>
      <i className="fg-keygot-ico"><RelicIcon id={id} size={72} /></i>
      <span>
        <small>拿到了 · {have} / 3</small>
        <b>{k.zh}</b>
        <em>{k.en}</em>
      </span>
    </motion.div>
  );
}

// ---------- 雾墙：一层的尽头（第一、二、四层） ----------
function Gate({ run, cat, busy, onGo, onClose }: { run: FogRun; cat: FogCatalog; busy: boolean; onGo: () => void; onClose: () => void }) {
  const room = run.room as Extract<FogRoom, { type: "gate" }>;
  const next = room.to;
  const nextAct = cat.acts[run.act + 1];
  return (
    <ChoiceStage
      look="dusk"
      hero="/visitors/archie_quiz.webp"
      title="雾墙"
      en="THE FOG WALL"
      ghost={`LAYER ${room.layer}`}
      count={<>第 <b>{room.layer}</b> / {cat.layers ?? 5} 层</>}
      sub={next ? `穿过去就是${next.zh}${nextAct?.end === "boss" ? "，那片海的尽头有大家伙" : ""}` : ""}
      bubble={{ who: "Archie", text: <>Hold on tight!<small className="fg-bub-zh">抓紧了！雾墙后面是{next?.zh ?? "下一片海"}。</small></> }}
      onFold={onClose}
      foldLabel="先等等"
      label="雾墙"
    >
      <motion.div className="fg-gate-art" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.5, ease: ease.out, delay: 0.2 }} aria-hidden>
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} style={{ ["--i" as string]: i }} />
        ))}
        <b>{next?.en}</b>
      </motion.div>
      <button type="button" className="fg-go slant" onClick={onGo} disabled={busy} autoFocus>
        {busy ? "……" : "穿过去"}
        <small>{room.heal ? `路上歇一歇，暖回 ${room.heal}` : "GO THROUGH"}</small>
      </button>
    </ChoiceStage>
  );
}

// ---------- 岔路：大家伙打完了往哪走 ----------
function Fork({ run, cat, busy, onPick }: { run: FogRun; cat: FogCatalog; busy: boolean; onPick: (c: string) => void }) {
  const opts = run.fork ?? [];
  const mid = run.act === 2;
  const sub = (o: NonNullable<FogRun["fork"]>[number]) => {
    if (o.id === "on") return "还有两层，后面的雾更厚";
    if (o.id === "ship") return "这一趟就到这儿，坐船回去";
    if (o.id === "home") return "Archie 家就在前面";
    if (o.open) return o.id === "heart" ? "三样东西都在" : "身上的雾痕在发烫";
    if (o.id === "heart") return `还差：${(o.need ?? []).map((k) => cat.keys?.[k]?.zh).join("、")}`;
    return `雾痕 ${o.have ?? 0}/${o.need_n ?? 3}`;
  };
  return (
    <ChoiceStage
      look={mid ? "sun" : "poster"}
      hero={mid ? "/visitors/archie_quiz.webp" : "/kanshan/pose/think.webp"}
      title="岔路"
      en="CROSSROADS"
      ghost={mid ? "DAD'S BOAT" : "WHICH WAY"}
      count={<>第 {run.act + 1} 层的尽头</>}
      sub={mid ? "灯塔那边亮起了船灯" : "大家伙散了，雾里露出好几条路"}
      bubble={
        mid
          ? { who: "Archie", text: <>That's Dad's boat! Shall we go home now?<small className="fg-bub-zh">是爸爸的船！现在就回去吗？</small></> }
          : { who: "看山", text: opts.some((o) => o.id !== "home" && o.open) ? "……那边还有一扇门。" : "雾里好像还有别的路，可是走不过去。" }
      }
      label="岔路"
    >
      <StageCards
        id="fork"
        items={opts.map((o) => ({ key: o.id, text: o.zh, sub: <>{o.en} · {sub(o)}</>, disabled: busy || !o.open, lock: !o.open, stamp: o.open && (o.id === "heart" || o.id === "other") ? "门开了" : undefined }))}
        onPick={(k) => onPick(k)}
        pickLabel="走这边"
      />
    </ChoiceStage>
  );
}

// ---------- 学什么：学段 + 课题 ----------
function StudyPick({ ov, onClose }: { ov: FogOverview; onClose: (p?: FogPrefs) => void }) {
  const st = ov.catalog.study;
  const [level, setLevel] = useState<number>(ov.prefs?.level ?? 3);
  const [topics, setTopics] = useState<Set<string>>(() => new Set(ov.prefs?.topics ?? []));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const vocab = ["words", "spelling", "phrase"];
  const grammar = Object.keys(st.study).filter((k) => !vocab.includes(k));
  function flip(k: string) {
    play("tap");
    setTopics((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  }
  const usable = [...topics].filter((t) => (st.topic_from[t] ?? 1) <= level);
  async function save() {
    setSaving(true);
    try {
      const pr = await api.fogPrefs({ level, topics: usable });
      play("select");
      onClose(pr);
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "没存上，再试一次。");
    } finally {
      setSaving(false);
    }
  }
  const chip = (k: string) => {
    const lock = (st.topic_from[k] ?? 1) > level;
    const on = topics.has(k) && !lock;
    const note = lock ? `${st.levels[String(st.topic_from[k])]}起` : st.grammar_count[k] ? `${st.grammar_count[k]} 道` : k === "words" ? "看词选义 · 配对" : k === "spelling" ? "拼写 · 听音选词" : "词组填空";
    return (
      <button key={k} type="button" className={`fg-topic slant${on ? " on" : ""}${lock ? " lock" : ""}`} disabled={lock} onClick={() => flip(k)} aria-pressed={on}>
        <b>{st.study[k]}</b>
        <small>{note}</small>
      </button>
    );
  };
  return (
    <motion.div className="fg-deck fg-pool fg-study" initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} exit={{ clipPath: "inset(100% 0 0 0)", transition: { duration: 0.3, ease: ease.in } }} transition={{ duration: 0.45, ease: ease.out }}>
      <header>
        <Ransom text="学什么" />
        <small>新词、大家伙考的题、冰碑上的题，都从这里出</small>
        <button type="button" className="fg-close slant" onClick={() => onClose()}>算了</button>
      </header>
      <div className="fg-pool-body">
        <section className="fg-pool-group">
          <h3>学段<small>LEVEL</small></h3>
          <div className="fg-levels" role="radiogroup">
            {Object.entries(st.levels).map(([k, v], i) => (
              <button key={k} type="button" role="radio" aria-checked={level === Number(k)} className={`slant${level === Number(k) ? " on" : ""}`} style={{ ["--i" as string]: i }} onClick={() => { play("select"); setLevel(Number(k)); }}>
                <b>{v}</b>
                <small>{st.levels_en[k]}</small>
                <em>{st.count[k]} 词</em>
              </button>
            ))}
          </div>
        </section>
        <section className="fg-pool-group">
          <h3>单词<small>WORDS</small></h3>
          <div className="fg-topics">{vocab.map(chip)}</div>
        </section>
        <section className="fg-pool-group">
          <h3>语法<small>GRAMMAR</small></h3>
          <div className="fg-topics">{grammar.map(chip)}</div>
        </section>
      </div>
      <footer className="fg-pool-foot">
        <span>
          {usable.length ? `练 ${usable.map((t) => st.study[t]).join("、")}` : "一个都不点就是什么都练"}
          {err && <em>{err}</em>}
        </span>
        <button type="button" className="fg-go slant" disabled={saving} onClick={save}>{saving ? "……" : "就这些"}</button>
      </footer>
    </motion.div>
  );
}

// ---------- 结局 ----------
// 四张竖着的大卡：拿到的是彩色立绘，没拿到的是一团黑影 + 一句怎么去
const END_ART: Record<string, { src: string; cover?: boolean; pos?: string }> = {
  ship: { src: "/fogsea/bg/ship.webp", cover: true, pos: "22% 60%" },
  home: { src: "/fogsea/bg/home.webp", cover: true },
  clear: { src: "/fogsea/bg/clear.webp", cover: true, pos: "62% 40%" },
  other: { src: "/fogsea/bg/other.webp", cover: true, pos: "62% 50%" },
};
function Endings({ ov, onClose }: { ov: FogOverview; onClose: () => void }) {
  const got = new Set(ov.stats.endings ?? []);
  const list = Object.entries(ov.catalog.endings ?? {});
  return (
    <motion.div className="fg-deck fg-endings" initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} exit={{ clipPath: "inset(100% 0 0 0)", transition: { duration: 0.3 } }} transition={{ duration: 0.45, ease: ease.out }}>
      <b className="fg-end-ghost" aria-hidden>ENDINGS</b>
      <header>
        <Ransom text="结局" />
        <small>
          <b>{got.size}</b> / {list.length}
        </small>
        <button type="button" className="fg-close slant" onClick={onClose}>收起</button>
      </header>
      <div className="fg-end-grid">
        {list.map(([k, e], i) => {
          const on = got.has(k);
          const art = END_ART[k];
          return (
            <motion.div
              key={k}
              className={`fg-end-card e-${k}${on ? " on" : ""}`}
              initial={{ y: 80, opacity: 0, rotate: 8 }}
              animate={{ y: i % 2 ? 26 : 0, opacity: 1, rotate: [-2.5, 1.5, -1.5, 2.5][i % 4] }}
              transition={{ ...spring.pop, delay: 0.15 + i * 0.08 }}
            >
              {art && (
                <span className={`fg-end-art${art.cover ? " cover" : ""}`} aria-hidden>
                  <img src={art.src} alt="" draggable={false} loading="lazy" decoding="async" style={art.pos ? { objectPosition: art.pos } : undefined} />
                </span>
              )}
              <i className="fg-end-no">{String(i + 1).padStart(2, "0")}</i>
              <span className="fg-end-txt">
                <b>{on ? e.zh : "？？？"}</b>
                <em>{on ? e.en : "LOCKED"}</em>
                <p>{e.hint}</p>
              </span>
            </motion.div>
          );
        })}
      </div>
    </motion.div>
  );
}
