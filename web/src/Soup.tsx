import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type SoupGame } from "./api";
import { FindBox, hits, mark } from "./Find";
import Mystery from "./Mystery";
import WordMenu, { ImportSheet, ShareBtn } from "./WordMenu";
import Loader from "./Loader";
import { ease, spring, coverR, irisClose } from "./motion";
import { play } from "./sfx";
import { speak } from "./Camp";
import "./soup.css";

/**
 * 北极熊的汤锅：科学海龟汤（用户 2026-11-26："海龟汤……全自动生成剧本"；后端 server/app/soup.py）。
 * 冰屋地上一口冒热气的汤锅，点开 = 镜头从锅口推进去（圆形展开），极夜里北极熊端上一碗汤：
 * 一个奇怪的小故事，你只能问"是 / 不是"。看山坐在旁边也会问（问得很笨）。
 * 汤底是真实的科学现象，来源是知乎上有署名的回答——揭晓时 @ 作者。
 */

/** 冰屋地上的汤锅 */
export function SoupProp({ height, left, bottom, warm, onOpen }: { height: number; left: number; bottom: number; warm: boolean; onOpen: (r: DOMRect) => void }) {
  return (
    <motion.button
      type="button"
      className={`soup-prop${warm ? " warm" : ""}`}
      style={{ height, left, bottom }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      whileTap={{ scale: 0.97 }}
      aria-label="北极熊的汤锅：海龟汤"
    >
      <img src="/scene/items/soup.webp" alt="" draggable={false} />
      <span className="sp-steam" aria-hidden>
        <i />
        <i />
      </span>
      <span className="bk-tag slant">海龟汤</span>
    </motion.button>
  );
}

const STAMP: Record<string, string> = { 是: "yes", 不是: "no", 无关: "na", 是也不是: "half" };

export default function Soup({ origin, onClose, readAloud = false }: { origin: { x: number; y: number } | null; onClose: () => void; readAloud?: boolean }) {
  const [g, setG] = useState<SoupGame | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"ask" | "guess">("ask");
  const [say, setSay] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hist, setHist] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);
  // 第二道菜：极夜推理（从 HUD 上那个按钮放大展开）
  const [mys, setMys] = useState<{ x: number; y: number } | null>(null);
  // 开锅前选哪一种（科学汤 / 推理汤 / 带一碗来）；导入面板
  const [picking, setPicking] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [lastKind, setLastKind] = useState<"science" | "puzzle">("science");
  const logRef = useRef<HTMLOListElement>(null);
  const inRef = useRef<HTMLInputElement>(null);
  const o = origin ?? { x: window.innerWidth * 0.3, y: window.innerHeight * 0.8 };
  // 圆心按视口百分比记：打开以后窗口变窄，圆心也不会跑到屏幕外（用 px 的话盖不满）
  const at = `${((o.x / window.innerWidth) * 100).toFixed(2)}% ${((o.y / window.innerHeight) * 100).toFixed(2)}%`;

  useEffect(() => {
    api
      .soup()
      .then((ov) => {
        if (ov.game) setG(ov.game);
        setLoading(false);
      })
      .catch(() => {
        setErr("锅还没热。等一下再来。");
        setLoading(false);
      });
  }, []);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [g?.asked.length, g?.kanshan.length, g?.guesses.length]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || mys || importing) return;
      if (hist) setHist(false);
      else onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [hist, mys, importing, onClose]);

  async function run<T>(fn: () => Promise<T>, then: (r: T) => void) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      then(await fn());
    } catch (e) {
      setErr((e as Error & { detail?: string }).detail ?? "北极熊没听清。再说一次？");
    } finally {
      setBusy(false);
    }
  }

  function start(kind: "science" | "puzzle" = lastKind) {
    setLoading(true);
    setSay(null);
    setFresh([]);
    setMode("ask");
    setLastKind(kind);
    setPicking(kind);
    setG(null); // "再来一碗"也回到锅边等：现熬最长要半分钟，等的时候放加载
    run(
      () => api.soupStart(kind),
      (r) => {
        setG(r);
        play("open");
      },
    ).finally(() => {
      setLoading(false);
      setPicking(null);
    });
  }

  /** 换一碗：这碗倒掉，回锅边等下一碗（一般已经熬好了） */
  function swap() {
    if (!g) return;
    const kind = g.kind === "puzzle" ? "puzzle" : "science";
    setLoading(true);
    setSay(null);
    setFresh([]);
    setMode("ask");
    setLastKind(kind);
    setPicking(kind);
    setG(null);
    play("close");
    run(api.soupSwap, (r) => {
      setG(r);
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
      .soupImport(text)
      .then((r) => {
        if (r.care) {
          setImportErr(r.care);
          return;
        }
        if (r.game) {
          setG(r.game);
          setSay(null);
          setFresh([]);
          setMode("ask");
          setImporting(false);
          play("open");
        }
      })
      .catch((e) => setImportErr((e as Error & { detail?: string }).detail ?? "北极熊没读懂。换个写法再试试？"))
      .finally(() => setBusy(false));
  }

  function send() {
    const t = q.trim();
    if (!t || !g || g.status !== "active") return;
    if (mode === "guess") {
      run(
        () => api.soupGuess(t),
        (r) => {
          setG(r.game);
          setQ("");
          setSay(r.solved ? "喝完了！" : r.line || "还差一点。接着问问看？");
          play(r.solved ? "chime" : "tap");
          if (!r.solved) setMode("ask");
        },
      );
      return;
    }
    run(
      () => api.soupAsk(t),
      (r) => {
        if (r.care) {
          setSay(r.care);
          return;
        }
        if (r.game) setG(r.game);
        setQ("");
        setFresh(r.new ?? []);
        play(r.a === "是" ? "right" : r.a === "不是" ? "close" : "tap");
        inRef.current?.focus();
      },
    );
  }

  const over = g && g.status !== "active";
  // 幼幼模式（家长陪着玩）：汤面、北极熊的"是 / 不是"、提示、汤底都读出来，小朋友不识字也能听
  const lastA = g?.asked.length ? `${g.asked[g.asked.length - 1].a}。` : "";
  const lastHint = g?.hints.length ? `北极熊小声说：${g.hints[g.hints.length - 1]}` : "";
  const toRead = !g ? "" : over && g.bottom ? `汤底是：${g.bottom}` : lastHint;
  useEffect(() => {
    if (readAloud && g?.surface) speak(g.surface, "zh-CN");
  }, [readAloud, g?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (readAloud && lastA) speak(lastA, "zh-CN");
  }, [readAloud, g?.asked.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (readAloud && toRead) speak(toRead, "zh-CN");
  }, [readAloud, toRead]);
  // 你问的和看山问的，按时间合在一起（看山那几句插在你问到第几句之后）
  const log = useMemo(() => {
    if (!g) return [];
    const rows: { who: "me" | "ks"; q: string; a: string; hits?: number }[] = g.asked.map((x) => ({ who: "me", q: x.q, a: x.a, hits: x.hits.length }));
    g.kanshan.forEach((k, i) => rows.splice(Math.min(rows.length, (i + 1) * 3 + i), 0, { who: "ks", q: k.q, a: k.a }));
    return rows;
  }, [g]);

  return (
    <>
      <Guide id="soup" when={!!g} />
    <motion.div
      className="soup"
      // 半径用百分比：之后窗口变大也盖得满（用 px 的话，打开后拉宽窗口右边会露出冰屋）
      initial={{ clipPath: `circle(0% at ${at})` }}
      animate={{ clipPath: `circle(150% at ${at})`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${at})`, `circle(0px at ${at})`], transition: irisClose }}
      transition={{ duration: 0.75, ease: [0.6, 0, 0.3, 1] }}
    >
      <svg className="soup-sky" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <path className="soup-aurora" d="M-10 22 C 20 8, 45 34, 70 16 S 105 14, 112 8 L 112 18 C 90 28, 75 30, 60 32 S 20 26, -10 36 Z" />
      </svg>
      <div className="soup-pot" aria-hidden>
        <img src="/scene/items/soup.webp" alt="" draggable={false} />
        <span className="sp-steam big">
          <i />
          <i />
          <i />
        </span>
      </div>
      <img className="soup-ks" src={`/kanshan/${over ? "greet" : busy ? "sway" : "idle"}.webp`} alt="看山" draggable={false} />
      {/* 宽屏：煮汤的北极熊站在锅后面，举着汤面那张牌；你问一句，他的回答从这儿冒出来 */}
      <div className="soup-bear" aria-hidden>
        <img src="/expedition/bear.webp" alt="" draggable={false} />
        <AnimatePresence mode="wait">
          {busy ? (
            <motion.b key="busy" className="soup-bear-say think" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={spring.pop}>
              ……
            </motion.b>
          ) : log.length > 0 ? (
            <motion.b
              key={`a${log.length}`}
              className={`soup-bear-say ${STAMP[log[log.length - 1].a] ?? "na"}`}
              initial={{ scale: 1.8, rotate: -16, opacity: 0 }}
              animate={{ scale: 1, rotate: -5, opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={spring.pop}
            >
              {log[log.length - 1].a}
            </motion.b>
          ) : null}
        </AnimatePresence>
      </div>

      <header className="soup-hud">
        <button type="button" className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </button>
        <div className="soup-plate">
          <b className="slant">海龟汤</b>
          <span>北极熊的汤锅</span>
        </div>
        <button
          type="button"
          className="soup-next slant"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            play("open");
            setMys({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
          }}
        >
          <small>第二道菜</small>
          极夜推理
        </button>
        <button type="button" className="soup-hist-btn slant" onClick={() => setHist(true)}>
          喝过的
        </button>
      </header>

      <main className="soup-main">
        <AnimatePresence mode="wait">
        {!g && picking && (
          <Loader
            key="brew"
            size="lg"
            className="ldr-in-main"
            say={picking === "puzzle" ? "北极熊在熬推理汤" : "北极熊在熬科学汤"}
            sub={picking === "puzzle" ? "想几个反转、挑最好的一个、再请人尝一口。最多半分钟。" : "先去知乎找一个真的现象当汤底。最多半分钟。"}
          />
        )}
        {!g && !loading && (
          <WordMenu
            key="menu"
            ask="极夜太长了，来喝碗汤？"
            title="开锅"
            active={!mys && !hist && !importing}
            busyKey={picking}
            onPick={(k) => {
              if (k === "import") {
                setImportErr(null);
                setImporting(true);
              } else start(k as "science" | "puzzle");
            }}
            items={[
              {
                key: "science",
                zh: "科学汤",
                en: "SCIENCE",
                note: (
                  <>
                    汤底是一个<em>真的科学现象</em>，出处是知乎上有署名的回答，揭晓时 @ 作者。喝完你会多懂一件事。
                  </>
                ),
              },
              {
                key: "puzzle",
                zh: "推理汤",
                en: "TWIST",
                note: (
                  <>
                    不学东西，<em>纯烧脑</em>。谜面里藏着一个你会不知不觉默认的前提——把它翻过来，这碗汤就喝完了。
                  </>
                ),
              },
              {
                key: "import",
                zh: "带一碗来",
                en: "IMPORT",
                note: (
                  <>
                    你自己想的、朋友那儿听来的汤：贴上<em>汤面和汤底</em>，或者传一个 .txt / .json。北极熊来主持，看山陪你猜。
                  </>
                ),
              },
            ]}
            foot={
              <>
                {picking ? "汤还在熬……新的一碗要多等一会儿。" : <>规则：北极熊讲一个奇怪的小故事，你只能问<em>是 / 不是</em>的问题，他只答<em>是、不是、无关、是也不是</em>。看山也会在旁边问，他问得很笨，你别笑他。</>}
              </>
            }
          />
        )}
        </AnimatePresence>

        {g && (
          <>
            <motion.section key={g.id} className="soup-card soup-face" initial={{ y: -30, opacity: 0, rotate: -1.5 }} animate={{ y: 0, opacity: 1, rotate: -0.6 }} transition={spring.pop}>
              <span className="soup-k slant">
                今晚这碗 · {g.title}
                {g.prewritten && <small className="soup-pre" title="北极熊现熬得太慢，先端上一碗提前熬好的；下一碗是现熬的">提前熬好的</small>}
              </span>
              {!over && g.kind !== "import" && (
                <button type="button" className="soup-swap" disabled={busy} onClick={swap}>
                  换一碗
                </button>
              )}
              <p className="soup-surface">{g.surface}</p>
              <div className="soup-prog" aria-label={`问出来 ${g.found} / ${g.total} 个要点`}>
                {Array.from({ length: g.total }, (_, i) => (
                  <i key={i} className={i < g.found ? "on" : ""} />
                ))}
                <span>
                  问出来 {g.found} / {g.total}
                </span>
              </div>
              {g.found_facts.length > 0 && !over && (
                <ul className="soup-facts">
                  {g.found_facts.map((f) => (
                    <motion.li key={f} className={fresh.includes(f) ? "new" : ""} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.pop}>
                      {f}
                    </motion.li>
                  ))}
                </ul>
              )}
              {g.hints.length > 0 && !over && (
                <p className="soup-hint">
                  <b>北极熊小声说：</b>
                  {g.hints[g.hints.length - 1]}
                </p>
              )}
            </motion.section>

            <ol className="soup-log" ref={logRef}>
              {log.map((r, i) => (
                <motion.li key={i} className={r.who} initial={{ x: r.who === "me" ? 30 : -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.swing}>
                  {r.who === "ks" && <b className="soup-who">看山问</b>}
                  <span className="soup-q">{r.q}</span>
                  <motion.span className={`soup-a ${STAMP[r.a] ?? "na"}`} initial={{ scale: 1.8, rotate: -18, opacity: 0 }} animate={{ scale: 1, rotate: -6, opacity: 1 }} transition={{ ...spring.pop, delay: 0.08 }}>
                    {r.a}
                  </motion.span>
                </motion.li>
              ))}
              {g.guesses.map((x, i) => (
                <li key={`g${i}`} className={`guess${x.solved ? " ok" : ""}`}>
                  <b className="soup-who">你猜</b>
                  <span className="soup-q">{x.text}</span>
                  {x.line && <small>{x.line}</small>}
                </li>
              ))}
              {busy && (
                <li className="thinking" aria-live="polite">
                  北极熊想了想……
                </li>
              )}
            </ol>

            <AnimatePresence>
              {say && !over && (
                <motion.p key={say} className="soup-say" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  {say}
                </motion.p>
              )}
            </AnimatePresence>

            {!over && (
              <div className="soup-bar">
                <form
                  className={`soup-in ${mode}`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    send();
                  }}
                >
                  <input
                    ref={inRef}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    maxLength={mode === "guess" ? 240 : 80}
                    placeholder={mode === "guess" ? "把你猜到的整件事说出来" : "问一个能用是 / 不是回答的问题"}
                    aria-label={mode === "guess" ? "说出你的猜测" : "问北极熊"}
                    autoFocus
                  />
                  <button type="submit" className="slant" disabled={busy || !q.trim()}>
                    {mode === "guess" ? "就是这样" : "问"}
                  </button>
                </form>
                <div className="soup-acts">
                  <button type="button" onClick={() => setMode(mode === "guess" ? "ask" : "guess")} className={mode === "guess" ? "on" : ""}>
                    {mode === "guess" ? "接着问" : "我猜到了"}
                  </button>
                  <button type="button" disabled={busy || !g.kanshan_left} onClick={() => run(api.soupKanshan, (r) => (setG(r), play("tap")))}>
                    让看山问一个
                  </button>
                  <button type="button" disabled={busy || !g.hints_left} onClick={() => run(api.soupHint, (r) => (setG(r), play("open")))}>
                    要个提示{g.hints_left ? `（${g.hints_left}）` : ""}
                  </button>
                  <button type="button" className="quiet" disabled={busy} onClick={() => run(api.soupReveal, (r) => (setG(r), play("close")))}>
                    不猜了，看汤底
                  </button>
                </div>
              </div>
            )}

            <AnimatePresence>
              {over && g.bottom && (
                <Reveal
                  key="rev"
                  g={g}
                  onAgain={() => (g.kind === "import" ? setG(null) : start(g.kind === "puzzle" ? "puzzle" : "science"))}
                  onMenu={() => setG(null)}
                  busy={busy || loading}
                />
              )}
            </AnimatePresence>
          </>
        )}
        {err && <p className="soup-err">{err}</p>}
      </main>

      <AnimatePresence>{hist && <SoupHistory key="hist" onClose={() => setHist(false)} />}</AnimatePresence>
      <AnimatePresence>
        {importing && (
          <ImportSheet
            key="imp"
            title="带一碗来"
            lead="贴上一碗海龟汤：汤面（谜面）和汤底（答案）都要有。北极熊会补上要点和提示，看山陪你一起猜。朋友复制给你的汤也直接贴这里。"
            sample={"标题：会走路的雪人\n汤面：每天早上，门口的雪人都往冰屋挪近一步。\n汤底：看山每天晚上偷偷把雪人往家门口推一点，想让它离自己近一点。"}
            okText="端上桌"
            busy={busy}
            error={importErr}
            onCancel={() => setImporting(false)}
            onSubmit={doImport}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {mys && (
          <Mystery
            key="mystery"
            origin={mys}
            onClose={() => {
              play("close");
              setMys(null);
            }}
          />
        )}
      </AnimatePresence>
    </motion.div>
    </>
  );
}

/** 揭晓：汤底 + 要点 + 知乎出处（@作者）+ 北极熊复盘 */
function Reveal({ g, onAgain, onMenu, busy }: { g: SoupGame; onAgain: () => void; onMenu: () => void; busy: boolean }) {
  const [fold, setFold] = useState(false);
  const rv = g.review;
  const src = g.source;
  if (fold)
    return (
      <motion.button type="button" className="soup-fold slant" onClick={() => setFold(false)} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
        {g.status === "solved" ? "喝完了" : "汤底"} · {g.title}
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
          <path d="M2 8l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </motion.button>
    );
  return (
    <motion.section
      className="soup-card soup-reveal"
      initial={{ y: 80, opacity: 0, rotate: 2 }}
      animate={{ y: 0, opacity: 1, rotate: 0 }}
      exit={{ y: 60, opacity: 0, transition: { duration: 0.18, ease: ease.in } }}
      transition={spring.pop}
    >
      <header>
        <span className={`soup-k slant ${g.status}`}>{g.status === "solved" ? "喝完了" : "汤底"}</span>
        <button type="button" className="soup-min" onClick={() => setFold(true)} aria-label="收起">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          收起
        </button>
      </header>
      <p className="soup-bottom">{g.bottom}</p>
      {src && (
        <a className="soup-src" href={src.url} target="_blank" rel="noopener noreferrer">
          {src.author.avatar ? <img src={src.author.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <i />}
          <span>
            汤底来自知乎 <b>@{src.author.name}</b> 的{src.kind === "article" ? "文章" : "回答"}
            <small>
              {src.author.badge || src.author.headline ? `${src.author.badge || src.author.headline} · ` : ""}
              {src.author.votes} 赞同 · 去看原文
            </small>
          </span>
        </a>
      )}
      {rv && (
        <p className="soup-review">
          <b className="slant">北极熊复盘</b>
          你问了 {rv.n} 句
          {rv.best ? (
            <>
              ，最值的一句是「{rv.best}」——一下问中了 {rv.best_hits} 个要点
            </>
          ) : null}
          {rv.wasted ? `；有 ${rv.wasted} 句跟这碗汤没关系。` : "，没有一句是白问的。"}
        </p>
      )}
      <div className="soup-again">
        <button type="button" className="soup-go slant" onClick={onAgain} disabled={busy}>
          {busy ? "汤还在熬……" : g.kind === "import" ? "回到锅边" : g.kind === "puzzle" ? "再来一碗推理汤" : "再来一碗"}
        </button>
        {g.kind !== "import" && (
          <button type="button" className="soup-other" onClick={onMenu} disabled={busy}>
            换一种汤
          </button>
        )}
        <ShareBtn get={() => api.soupExport(g.id)} what="这碗汤" />
      </div>
    </motion.section>
  );
}

/** 喝过的每一碗（能搜） */
function SoupHistory({ onClose }: { onClose: () => void }) {
  const [games, setGames] = useState<(SoupGame & { at: string })[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    api.soupHistory().then((r) => setGames(r.games)).catch(() => setGames([]));
  }, []);
  const shown = (games ?? []).filter((x) => hits(q, x.title, x.surface, x.bottom, x.source?.author.name, ...(x.facts ?? [])));
  return (
    <motion.aside className="soup-hist" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%", transition: { duration: 0.25, ease: ease.in } }} transition={spring.swing}>
      <header>
        <b className="slant">喝过的</b>
        <button type="button" className="cl-x" onClick={onClose} aria-label="收起">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      {games && games.length > 2 && <FindBox value={q} onChange={setQ} placeholder="找一碗汤、一个现象、一位答主" label="在喝过的汤里找" />}
      <ol>
        {games === null && <li className="none">正在翻……</li>}
        {games?.length === 0 && <li className="none">还没喝完过一碗。</li>}
        {games && games.length > 0 && !shown.length && <li className="none">没找到"{q.trim()}"。</li>}
        {shown.map((x) => {
          const on = open === x.id || !!q.trim();
          return (
            <li key={x.id} className={x.status}>
              <button type="button" onClick={() => setOpen(open === x.id ? null : x.id)} aria-expanded={on}>
                <b>{mark(x.title, q)}</b>
                <small>
                  {x.kind === "puzzle" ? "推理汤 · " : x.kind === "import" ? "带来的 · " : ""}
                  {x.status === "solved" ? "喝完了" : "看了汤底"}
                </small>
              </button>
              {on && (
                <div className="sh-body">
                  <p className="sh-surface">{mark(x.surface, q)}</p>
                  <p>{mark(x.bottom, q)}</p>
                  {x.source && (
                    <a href={x.source.url} target="_blank" rel="noopener noreferrer">
                      知乎 @{mark(x.source.author.name, q)}
                    </a>
                  )}
                  <ShareBtn get={() => api.soupExport(x.id)} what="这碗汤" />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </motion.aside>
  );
}
