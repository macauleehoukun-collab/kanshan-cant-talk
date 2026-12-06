import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useRef, useState } from "react";
import { api, type MysteryCase, type MysterySuspect } from "./api";
import { FindBox, hits, mark } from "./Find";
import { coverR, ease, irisClose, spring } from "./motion";
import { play } from "./sfx";
import Loader from "./Loader";
import WordMenu, { ImportSheet, ShareBtn } from "./WordMenu";
import "./mystery.css";

/**
 * 极夜推理：自动生成的冰屋小案子（用户 2026-11-26："海龟汤、剧本杀……全自动生成剧本"；后端 server/app/mystery.py）。
 * 北极熊长桌上的第二道菜：从汤锅那一屏的"第二道菜"按钮放大展开。
 * 北极熊丢了东西，三位嫌疑人各说一段证词——拿走的人那段里有一句违反科学常识。
 * 你可以追问每个人；看山会先推一个（推错的）；你点出不对劲的那句话 = 指认说这句话的人。
 */

const HUE = ["#1772f6", "#ff8a3d", "#18afff"];
/** 冰原上的朋友们（和后端 mystery.CAST 一致）：开案前在卡片上排一排，等案子写好时轮流跳 */
const CAST = [
  ["鸥", "燕鸥小姐"],
  ["象", "海象大叔"],
  ["鸮", "雪鸮婆婆"],
  ["鼠", "旅鼠小弟"],
  ["狐", "白狐阿姨"],
  ["豹", "环斑海豹"],
] as const;

export default function Mystery({ origin, onClose }: { origin: { x: number; y: number } | null; onClose: () => void }) {
  const [c, setC] = useState<MysteryCase | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [accusing, setAccusing] = useState(false);
  const [pick, setPick] = useState<{ sid: string; quote: string } | null>(null);
  const [say, setSay] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hist, setHist] = useState(false);
  // 开案前选哪一种（冰原常识案 / 说漏嘴案 / 导入剧本）；导入面板
  const [picking, setPicking] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [lastKind, setLastKind] = useState<"science" | "logic">("science");
  const inRef = useRef<HTMLInputElement>(null);
  const o = origin ?? { x: window.innerWidth * 0.8, y: 40 };
  // 圆心按视口百分比记：打开以后窗口变窄，圆心也不会跑到屏幕外（用 px 的话盖不满）
  const at = `${((o.x / window.innerWidth) * 100).toFixed(2)}% ${((o.y / window.innerHeight) * 100).toFixed(2)}%`;

  useEffect(() => {
    api
      .mystery()
      .then((ov) => {
        if (ov.case) setC(ov.case);
        setLoading(false);
      })
      .catch(() => {
        setErr("北极熊还没把案子理清楚。等一下再来。");
        setLoading(false);
      });
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || importing) return;
      if (hist) setHist(false);
      else if (pick) setPick(null);
      else if (accusing) setAccusing(false);
      else onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [hist, pick, accusing, importing, onClose]);

  async function run<T>(fn: () => Promise<T>, then: (r: T) => void) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      then(await fn());
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "冰原上风太大，没听清。再来一次？");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setSay(null);
    setWho(null);
    setAccusing(false);
    setPick(null);
  }

  function start(kind: "science" | "logic" = lastKind) {
    setLoading(true);
    reset();
    setLastKind(kind);
    setPicking(kind);
    setC(null); // "再来一桩"也回到长桌等：现写最长要半分钟，等的时候放加载
    run(
      () => api.mysteryStart(kind),
      (r) => {
        setC(r);
        play("open");
      },
    ).finally(() => {
      setLoading(false);
      setPicking(null);
    });
  }

  /** 换一桩：这桩收起来，回长桌等下一桩（一般已经写好了） */
  function swap() {
    if (!c) return;
    const kind = c.kind === "logic" ? "logic" : "science";
    setLoading(true);
    reset();
    setLastKind(kind);
    setPicking(kind);
    setC(null);
    play("close");
    run(api.mysterySwap, (r) => {
      setC(r);
      play("open");
    }).finally(() => {
      setLoading(false);
      setPicking(null);
    });
  }

  function doImport(text: string) {
    setImportErr(null);
    setBusy(true);
    api
      .mysteryImport(text)
      .then((r) => {
        if (r.care) {
          setImportErr(r.care);
          return;
        }
        if (r.case) {
          reset();
          setC(r.case);
          setImporting(false);
          play("open");
        }
      })
      .catch((e) => setImportErr((e as Error & { detail?: string }).detail ?? "北极熊没读懂这个剧本。"))
      .finally(() => setBusy(false));
  }

  function ask() {
    const t = q.trim();
    if (!t || !who || !c || c.status !== "active") return;
    run(
      () => api.mysteryTalk(who, t),
      (r) => {
        if (r.care) {
          setSay(r.care);
          return;
        }
        if (r.case) setC(r.case);
        setQ("");
        play("tap");
        inRef.current?.focus();
      },
    );
  }

  function accuse() {
    if (!pick) return;
    const p = pick;
    run(
      () => api.mysteryAccuse(p.sid, p.quote),
      (r) => {
        setC(r.case);
        setPick(null);
        if (r.solved) {
          setAccusing(false);
          setSay(null);
          play("chime");
        } else {
          setSay(r.line ?? null);
          play("wrong");
        }
      },
    );
  }

  const over = !!c && c.status !== "active";
  const target = c?.suspects.find((s) => s.id === who);

  return (
    <>
      <Guide id="mystery" when={!!c} />
    <motion.div
      className={`mystery${accusing ? " accusing" : ""}`}
      initial={{ clipPath: `circle(0% at ${at})` }}
      animate={{ clipPath: `circle(150% at ${at})`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${at})`, `circle(0px at ${at})`], transition: irisClose }}
      transition={{ duration: 0.75, ease: [0.6, 0, 0.3, 1] }}
    >
      <div className="my-glow" aria-hidden />
      <svg className="my-sky" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <path className="my-aurora" d="M-10 14 C 18 4, 40 26, 66 10 S 104 10, 112 4 L 112 12 C 92 20, 76 22, 60 24 S 22 18, -10 26 Z" />
      </svg>
      <span className="my-big" aria-hidden>
        极夜推理
      </span>

      <header className="soup-hud my-hud">
        <button type="button" className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          汤锅
        </button>
        <div className="soup-plate my-plate">
          <b className="slant">极夜推理</b>
          <span>北极熊的长桌 · 第二道菜</span>
        </div>
        <button type="button" className="soup-hist-btn slant" onClick={() => setHist(true)}>
          破过的案子
        </button>
      </header>

      <main className="my-main">
        <AnimatePresence mode="wait">
        {!c && picking && (
          <Loader
            key="write"
            size="lg"
            className="ldr-in-main"
            say={picking === "logic" ? "北极熊在写说漏嘴案" : "北极熊在写冰原常识案"}
            sub="写完还要自己先破一遍，确认只有一个真凶。最多半分钟。"
          />
        )}
        {!c && !loading && (
          <WordMenu
            key="menu"
            ask="北极熊的东西又不见了。"
            title="开案"
            active={!hist && !importing}
            busyKey={picking}
            onPick={(k) => {
              if (k === "import") {
                setImportErr(null);
                setImporting(true);
              } else start(k as "science" | "logic");
            }}
            items={[
              {
                key: "science",
                zh: "冰原常识案",
                en: "SCIENCE",
                note: (
                  <>
                    三位朋友各说一段那会儿在干什么。拿走的人有一句话，在冰原上<em>根本不可能发生</em>——找到它，你就会多懂一条常识。
                  </>
                ),
              },
              {
                key: "logic",
                zh: "说漏嘴案",
                en: "LOGIC",
                note: (
                  <>
                    纯推理，不考知识。有人<em>说漏了嘴</em>、时间对不上、看见了根本看不见的东西。四位嫌疑人，人人都有点可疑。
                  </>
                ),
              },
              {
                key: "import",
                zh: "导入剧本",
                en: "IMPORT",
                note: (
                  <>
                    贴上你自己的推理剧本（人物、证词、真相），或者朋友复制给你的案子，传 .txt / .json 也行。<em>人物用剧本自己的</em>，北极熊照着它主持。
                  </>
                ),
              },
            ]}
            foot={
              picking ? (
                <ul className="my-cast busy" aria-label="北极熊在理线索">
                  {CAST.map(([m, n], i) => (
                    <li key={m} style={{ ["--hue" as string]: HUE[i % HUE.length], animationDelay: `${i * 0.12}s` }}>
                      <span className="my-mark">{m}</span>
                      <small>{n}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                  你可以挨个追问。找到那句不对劲的话，<em>点它</em>，就是指认说这句话的人。看山也会推理——他推得很快，但不一定对。
                </>
              )
            }
          />
        )}
        </AnimatePresence>

        {c && (
          <>
            <div className="my-left">
              <motion.section key={c.id} className="soup-card my-file" initial={{ y: -30, opacity: 0, rotate: -1.2 }} animate={{ y: 0, opacity: 1, rotate: -0.5 }} transition={spring.pop}>
                <span className="soup-k slant">
                  今晚的案子 · {c.title}
                  {c.prewritten && <small className="soup-pre" title="现写得太慢，先用一桩提前写好的；下一桩是现写的">提前写好的</small>}
                </span>
                {c.status === "active" && c.kind !== "import" && (
                  <button type="button" className="soup-swap" disabled={busy} onClick={swap}>
                    换一桩
                  </button>
                )}
                <p className="my-lost">
                  不见了：<b>{c.item}</b>
                </p>
                <p className="my-story">{c.story}</p>
                <ul className="my-clues" aria-label="线索">
                  {c.clues.map((x, i) => (
                    <motion.li key={x.title + i} initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.25 + i * 0.08 }}>
                      <b>{x.title}</b>
                      {x.text}
                    </motion.li>
                  ))}
                </ul>
              </motion.section>
              <div className="my-ks">
                <img src={`/kanshan/tone/${c.status === "solved" ? "greet" : busy ? "sway" : "idle"}.webp`} alt="看山" draggable={false} />
                <AnimatePresence>
                  {c.kanshan && !over && (
                    <motion.p key="ks" className="my-bubble" initial={{ scale: 0.6, opacity: 0, y: 10 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring.pop}>
                      <b>我知道了！是{c.kanshan.name}！</b>
                      {c.kanshan.reason}
                      <small>……他说得对吗？</small>
                    </motion.p>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <div className="my-sus" role="list">
              {c.suspects.map((s, i) => (
                <Suspect
                  key={s.id}
                  s={s}
                  i={i}
                  c={c}
                  over={over}
                  on={who === s.id}
                  accusing={accusing}
                  pick={pick}
                  onAsk={() => {
                    setWho(s.id);
                    setAccusing(false);
                    setPick(null);
                    play("select");
                    setTimeout(() => inRef.current?.focus(), 30);
                  }}
                  onPick={(quote) => {
                    setPick({ sid: s.id, quote });
                    play("select");
                  }}
                />
              ))}
            </div>

            {!over && (
              <div className="my-bar">
                <AnimatePresence mode="wait">
                  {accusing ? (
                    <motion.div key="acc" className="my-accuse" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0, transition: { duration: 0.14 } }}>
                      {pick ? (
                        <>
                          <p>
                            指认 <b>{c.suspects.find((s) => s.id === pick.sid)?.name}</b>：「{pick.quote.replace(/[，。！？；,!?;]$/, "")}」这句不可能。
                          </p>
                          <button type="button" className="my-yes slant" onClick={accuse} disabled={busy}>
                            就是这句
                          </button>
                          <button type="button" className="my-no" onClick={() => setPick(null)}>
                            再想想
                          </button>
                        </>
                      ) : (
                        <p>点出证词里不对劲的那一句——说这句话的人，就是你要指认的人。</p>
                      )}
                    </motion.div>
                  ) : (
                    <motion.form
                      key="ask"
                      className={`soup-in my-in${target ? "" : " idle"}`}
                      initial={{ y: 16, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      exit={{ y: -10, opacity: 0, transition: { duration: 0.14 } }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        ask();
                      }}
                    >
                      <input
                        ref={inRef}
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        maxLength={60}
                        disabled={!target || !c.asks_left}
                        placeholder={!c.asks_left ? "天快亮了，大家都回去睡了。该指认了。" : target ? `问${target.name}……` : "先点一位嫌疑人的「问 TA」"}
                        aria-label={target ? `追问${target.name}` : "追问"}
                      />
                      <button type="submit" className="slant" disabled={busy || !target || !q.trim() || !c.asks_left}>
                        问
                      </button>
                    </motion.form>
                  )}
                </AnimatePresence>
                <div className="soup-acts">
                  <span className="my-left-n">还能问 {c.asks_left} 句</span>
                  <button type="button" disabled={busy || !!c.kanshan} onClick={() => run(api.mysteryKanshan, (r) => (setC(r), play("tap")))}>
                    听听看山怎么想
                  </button>
                  <button
                    type="button"
                    className={accusing ? "on" : ""}
                    onClick={() => {
                      setAccusing(!accusing);
                      setPick(null);
                      setSay(null);
                      play(accusing ? "close" : "open");
                    }}
                  >
                    {accusing ? "先不指认" : "我知道是谁了"}
                  </button>
                  <button type="button" className="quiet" disabled={busy} onClick={() => run(api.mysteryReveal, (r) => (setC(r), play("close")))}>
                    不猜了，看真相
                  </button>
                </div>
                <AnimatePresence>
                  {(say || err) && (
                    <motion.p key={say ?? err} className="soup-say my-say" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                      {say ?? err}
                    </motion.p>
                  )}
                </AnimatePresence>
              </div>
            )}

            <AnimatePresence>
              {over && c.truth && (
                <Truth
                  key="truth"
                  c={c}
                  onAgain={() => (c.kind === "import" ? setC(null) : start(c.kind === "logic" ? "logic" : "science"))}
                  onMenu={() => setC(null)}
                  busy={busy || loading}
                />
              )}
            </AnimatePresence>
          </>
        )}
        {err && !c && <p className="soup-err">{err}</p>}
      </main>

      <AnimatePresence>{hist && <CaseHistory key="hist" onClose={() => setHist(false)} />}</AnimatePresence>
      <AnimatePresence>
        {importing && (
          <ImportSheet
            key="imp"
            title="导入剧本"
            lead="把一个推理小剧本贴进来：案情、每个人的证词、真凶是谁、他哪句话露了馅。没写露馅的那句也行，北极熊会照着真相补一句。别太长，几千字以内。"
            sample={"案情：周六晚上，社团活动室的奖杯不见了。\n老王：我七点就走了，走的时候门是锁着的。\n小李：我一直在隔壁复习，八点多听到活动室有人拖椅子。\n阿强：我八点来拿伞，灯是黑的，奖杯那时候就不在柜子里了。\n真相：是阿强拿的。灯是黑的，他看不见柜子里有没有奖杯——他说漏了嘴。"}
            okText="开案"
            busy={busy}
            error={importErr}
            onCancel={() => setImporting(false)}
            onSubmit={doImport}
          />
        )}
      </AnimatePresence>
    </motion.div>
    </>
  );
}

/** 一位嫌疑人：冰晶切面的名牌 + 证词（指认时一句一句能点）+ 追问记录 */
function Suspect({
  s,
  i,
  c,
  over,
  on,
  accusing,
  pick,
  onAsk,
  onPick,
}: {
  s: MysterySuspect;
  i: number;
  c: MysteryCase;
  over: boolean;
  on: boolean;
  accusing: boolean;
  pick: { sid: string; quote: string } | null;
  onAsk: () => void;
  onPick: (q: string) => void;
}) {
  const talks = c.talks.filter((t) => t.sid === s.id);
  const logRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [talks.length]);
  const culprit = over && c.culprit === s.id;
  const flaw = c.flaw?.quote ?? "";
  const isFlaw = (p: string) => {
    const a = p.replace(/[\W_]/g, "");
    const b = flaw.replace(/[\W_]/g, "");
    return !!a && !!b && (a === b || (a.length >= 5 && b.includes(a)) || (b.length >= 5 && a.includes(b)));
  };
  const missed = new Set(c.misses.filter((m) => m.sid === s.id).map((m) => m.quote));
  return (
    <motion.article
      role="listitem"
      className={`my-card${on ? " on" : ""}${culprit ? " culprit" : ""}`}
      style={{ ["--hue" as string]: HUE[i % HUE.length] }}
      initial={{ y: 50, opacity: 0, rotate: i % 2 ? 1.5 : -1.5 }}
      animate={{ y: 0, opacity: 1, rotate: on ? 0 : i % 2 ? 0.5 : -0.5 }}
      transition={{ ...spring.swing, delay: 0.15 + i * 0.09 }}
    >
      <header>
        <span className="my-mark" aria-hidden>
          {s.mark}
        </span>
        <b>{s.name}</b>
        {culprit && <em className="slant">是 TA</em>}
        {!over && (
          <button type="button" className="my-ask slant" onClick={onAsk} aria-pressed={on}>
            问 TA
          </button>
        )}
      </header>
      <p className="my-say-text">
        {s.parts.map((p, k) =>
          accusing && !over ? (
            <button
              key={k}
              type="button"
              className={`my-part${pick?.sid === s.id && pick.quote === p ? " picked" : ""}${missed.has(p) ? " missed" : ""}`}
              onClick={() => onPick(p)}
            >
              {p}
            </button>
          ) : (
            <span key={k} className={over && culprit && isFlaw(p) ? "my-flaw" : missed.has(p) ? "missed" : undefined}>
              {p}
            </span>
          ),
        )}
      </p>
      {talks.length > 0 && (
        <ol className="my-talk" ref={logRef}>
          {talks.map((t, k) => (
            <motion.li key={k} initial={{ x: 20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.swing}>
              <span className="q">{t.q}</span>
              <span className="a">{t.a}</span>
            </motion.li>
          ))}
        </ol>
      )}
    </motion.article>
  );
}

/** 真相：谁拿的、哪一句不可能、为什么（那条常识）、东西在哪；看山认错 */
function Truth({ c, onAgain, onMenu, busy }: { c: MysteryCase; onAgain: () => void; onMenu: () => void; busy: boolean }) {
  const [fold, setFold] = useState(false);
  const solved = c.status === "solved";
  if (fold)
    return (
      <motion.button type="button" className="soup-fold slant my-fold" onClick={() => setFold(false)} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
        {solved ? "破案了" : "真相"} · {c.title}
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
          <path d="M2 8l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </motion.button>
    );
  const ksWrong = c.kanshan && c.kanshan.accuse !== c.culprit;
  return (
    <motion.section
      className="soup-card my-truth"
      initial={{ y: 80, opacity: 0, rotate: 2 }}
      animate={{ y: 0, opacity: 1, rotate: 0 }}
      exit={{ y: 60, opacity: 0, transition: { duration: 0.18, ease: ease.in } }}
      transition={spring.pop}
    >
      <header>
        <span className={`soup-k slant ${solved ? "solved" : ""}`}>{solved ? "破案了" : "真相"}</span>
        <button type="button" className="soup-min" onClick={() => setFold(true)} aria-label="收起">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          收起
        </button>
      </header>
      <p className="my-who">
        是<b>{c.culprit_name}</b>拿的{c.why ? `——${c.why}` : "。"}
      </p>
      <blockquote className="my-quote">
        「{c.flaw?.quote}」
        <span>{c.flaw?.why}</span>
      </blockquote>
      {c.kind !== "import" && (
        <p className="my-fact">
          <b className="slant">{c.kind === "logic" ? `对不上的地方 · ${c.trick ?? ""}` : "冰原常识"}</b>
          {c.fact}
        </p>
      )}
      <p className="soup-bottom">{c.truth}</p>
      {c.review && (
        <p className="soup-review">
          <b className="slant">北极熊复盘</b>
          你追问了 {c.review.asks} 句{c.review.misses ? `，指错了 ${c.review.misses} 次` : solved ? "，一次就指对了" : ""}。
          {solved && ksWrong && (
            <>
              看山挠挠头：「我只盯着{c.kanshan?.name}了……
              {c.kind === "science" || !c.kind ? "原来要先想想，这件事在冰原上会不会发生。」" : "原来要把每个人的话和线索一句一句对上。」"}
            </>
          )}
        </p>
      )}
      <div className="soup-again">
        <button type="button" className="soup-go slant" onClick={onAgain} disabled={busy}>
          {busy ? "北极熊在理线索……" : c.kind === "import" ? "回到长桌" : c.kind === "logic" ? "再来一桩说漏嘴案" : "再来一桩"}
        </button>
        {c.kind !== "import" && (
          <button type="button" className="soup-other" onClick={onMenu} disabled={busy}>
            换一种案子
          </button>
        )}
        <ShareBtn get={() => api.mysteryExport(c.id)} what="这桩案子" />
      </div>
    </motion.section>
  );
}

/** 破过的每一桩（能搜） */
function CaseHistory({ onClose }: { onClose: () => void }) {
  const [cases, setCases] = useState<(MysteryCase & { at: string })[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    api.mysteryHistory().then((r) => setCases(r.cases)).catch(() => setCases([]));
  }, []);
  const shown = (cases ?? []).filter((x) => hits(q, x.title, x.item, x.story, x.truth, x.culprit_name, x.fact, ...x.suspects.map((s) => s.name)));
  return (
    <motion.aside className="soup-hist" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%", transition: { duration: 0.25, ease: ease.in } }} transition={spring.swing}>
      <header>
        <b className="slant">破过的案子</b>
        <button type="button" className="cl-x" onClick={onClose} aria-label="收起">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      {cases && cases.length > 2 && <FindBox value={q} onChange={setQ} placeholder="找一桩案子、一位朋友、一条常识" label="在破过的案子里找" />}
      <ol>
        {cases === null && <li className="none">正在翻……</li>}
        {cases?.length === 0 && <li className="none">还没破过一桩案子。</li>}
        {cases && cases.length > 0 && !shown.length && <li className="none">没找到"{q.trim()}"。</li>}
        {shown.map((x) => {
          const on = open === x.id || !!q.trim();
          return (
            <li key={x.id} className={x.status}>
              <button type="button" onClick={() => setOpen(open === x.id ? null : x.id)} aria-expanded={on}>
                <b>{mark(x.title, q)}</b>
                <small>
                  {x.kind === "logic" ? "说漏嘴案 · " : x.kind === "import" ? "导入的 · " : ""}
                  {x.status === "solved" ? "破了" : "看了真相"}
                </small>
              </button>
              {on && (
                <div className="sh-body">
                  <p className="sh-surface">
                    {mark(x.item, q)}不见了 · 是{mark(x.culprit_name, q)}
                  </p>
                  <p>「{x.flaw?.quote}」——{mark(x.fact, q)}</p>
                  <p>{mark(x.truth, q)}</p>
                  <ShareBtn get={() => api.mysteryExport(x.id)} what="这桩案子" />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </motion.aside>
  );
}
