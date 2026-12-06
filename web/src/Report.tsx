import { AnimatePresence, motion, type PanInfo } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type GrowthReport } from "./api";
import { Flake } from "./Calendar";
import { ease, spring, coverR, irisClose } from "./motion";
import { play } from "./sfx";
import { shareReport } from "./shareCard";
import { useLandscape } from "./Stage";
import { Ransom } from "./WordMenu";
import "./report.css";

/**
 * 看山成长报告（计划书 5.3：每满 30 天一期）。墙上日历的橙色书签打开。
 *
 * 构图跟 P3R 的状态页走手法（被裁掉一半的巨型数字、横穿画面的黑白条、半屏全身立绘、斜切的数值行），
 * 美术换成看山自己的：中文巨字、知乎蓝、冰晶切面的页签、知乎橙点缀。
 * 四页是**一个镜头**：立绘、横条、巨字一直在场，只是挪位置、换姿势、换字；内容从右边甩进来、往左甩走。
 *   封面（来了几天、学会几课、身高）→ 学会的（你说过最好的那句）→ 他变了（性格从哪儿到哪儿 + 他的日记）→ 他写给你的信（分享）
 * 内容全是真记录，信是挑写好的句子拼的，不是模型现编的。
 */

const PAGES = [
  { key: "cover", zh: "封面", en: "COVER" },
  { key: "learn", zh: "学会", en: "LEARNED" },
  { key: "grow", zh: "变化", en: "GROWTH" },
  { key: "letter", zh: "信", en: "LETTER" },
] as const;

const SUBJ_HUE: Record<string, string> = { 物理: "#18afff", 化学: "#67c23a", 生物: "#46c7a8", 地理: "#f7b731", 数学: "#a17cff", 语文: "#f05159", 历史: "#c98a4b" };

function md(s: string) {
  const [, m, d] = s.split("-").map(Number);
  return `${m}.${d}`;
}

export default function ReportView({
  which,
  origin,
  onClose,
  onSeen,
}: {
  /** 第几期；"preview" = 还没满的这一期算到今天（演示） */
  which: number | "preview";
  origin: { x: number; y: number };
  onClose: () => void;
  onSeen?: () => void;
}) {
  const wide = useLandscape();
  const [d, setD] = useState<GrowthReport | null>(null);
  const [err, setErr] = useState(false);
  const [page, setPage] = useState(0);
  const [dir, setDir] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const seenOnce = useRef(false);

  useEffect(() => {
    api
      .report(which)
      .then((r) => {
        setD(r);
        if (!r.preview && !seenOnce.current) {
          seenOnce.current = true;
          api.reportSeen(r.n).then(() => onSeen?.()).catch(() => {});
        }
      })
      .catch(() => setErr(true));
  }, [which]); // eslint-disable-line react-hooks/exhaustive-deps

  function go(p: number) {
    if (p < 0 || p >= PAGES.length || p === page) return;
    play("select");
    setDir(p > page ? 1 : -1);
    setPage(p);
  }
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        onClose();
      }
      if (e.key === "ArrowRight") goRef.current(page + 1);
      if (e.key === "ArrowLeft") goRef.current(page - 1);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [page, onClose]);

  function say(t: string) {
    setToast(t);
    setTimeout(() => setToast(null), 2200);
  }

  const pose = useMemo(() => {
    if (!d) return "raise";
    const up = [...d.traits].sort((a, b) => b.to - b.from - (a.to - a.from))[0];
    const grow = up && up.to - up.from >= 0.03 ? ({ boldness: "raise", stubbornness: "point", humor: "aha", talkativeness: "aha" } as Record<string, string>)[up.id] : "think";
    return [d.pose === "book" ? "raise" : d.pose, d.learned.length ? "book" : "think", grow, "shy"][page];
  }, [d, page]);

  const giant = d ? [String(d.preview ? d.span : 30), "学", "变", "信"][page] : "";
  const ox = (origin.x / window.innerWidth) * 100;
  const oy = (origin.y / window.innerHeight) * 100;

  // 立绘在四页里的位置（一直在场，只挪）：宽屏 x 用 vw；窄屏都在右上角，大小变一变
  const HERO = wide
    ? [
        { x: "58vw", y: "0vh", height: "92vh", rotate: -2 },
        { x: "-3vw", y: "8vh", height: "70vh", rotate: 3 },
        { x: "62vw", y: "4vh", height: "84vh", rotate: -3 },
        { x: "2vw", y: "2vh", height: "86vh", rotate: 2 },
      ][page]
    : [
        { x: "52vw", y: "0vh", height: "40vh", rotate: -2 },
        { x: "60vw", y: "0vh", height: "30vh", rotate: 3 },
        { x: "56vw", y: "0vh", height: "34vh", rotate: -3 },
        { x: "58vw", y: "0vh", height: "32vh", rotate: 2 },
      ][page];
  // 横穿的三道条：每页挪一点、转一点（连续的，不切）
  const BANDS = [
    { y: "0vh", rotate: -8 },
    { y: "20vh", rotate: -5 },
    { y: "10vh", rotate: -11 },
    { y: "22vh", rotate: -6 },
  ][page];

  function onPan(_: unknown, info: PanInfo) {
    if (Math.abs(info.offset.x) < 70 || Math.abs(info.offset.x) < Math.abs(info.offset.y)) return;
    go(page + (info.offset.x < 0 ? 1 : -1));
  }

  const node = (
    <motion.div
      className={`rp${wide ? "" : " narrow"}`}
      role="dialog"
      aria-label={d ? `看山成长报告 第 ${d.n} 期` : "看山成长报告"}
      initial={{ clipPath: `circle(0% at ${ox}% ${oy}%)` }}
      animate={{ clipPath: `circle(150% at ${ox}% ${oy}%)`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(origin.x, origin.y)}px at ${ox}% ${oy}%)`, `circle(0px at ${ox}% ${oy}%)`], transition: irisClose }}
      transition={{ duration: 0.75, ease: [0.6, 0, 0.3, 1] }}
    >
      <div className="rp-bg" aria-hidden />
      {/* 被裁掉一半的巨字（P3R 状态页那个巨型等级数字的手法；我们用中文） */}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.b
          key={giant}
          className={`rp-giant${page === 0 ? " num" : ""}`}
          aria-hidden
          initial={{ x: dir * 200, opacity: 0, skewX: -12 }}
          animate={{ x: 0, opacity: 1, skewX: 0 }}
          exit={{ x: dir * -200, opacity: 0, skewX: 12 }}
          transition={spring.swing}
        >
          {giant}
        </motion.b>
      </AnimatePresence>
      <motion.div className="rp-bands" aria-hidden initial={{ x: "-110vw" }} animate={{ x: 0, ...BANDS }} transition={{ ...spring.soft, x: { duration: 0.7, ease: ease.out, delay: 0.15 } }}>
        <i className="b-white" />
        <i className="b-ink" />
        <i className="b-blue" />
        <i className="b-orange" />
      </motion.div>

      {/* 看山：一直在场，换页只挪位置、换姿势 */}
      {d && (
        <motion.div className="rp-hero" initial={{ ...HERO, x: "110vw" }} animate={HERO} transition={spring.swing}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.img
              key={pose}
              src={`/kanshan/pose/${pose}.webp`}
              alt=""
              draggable={false}
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 1.03, transition: { duration: 0.16 } }}
              transition={spring.pop}
            />
          </AnimatePresence>
          {page === 0 && <Height d={d} />}
        </motion.div>
      )}

      {/* 顶栏：收起 + 冰晶页签 */}
      <header className="rp-top">
        <motion.button type="button" className="rp-close slant" onClick={onClose} whileTap={{ scale: 0.92 }} initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.35 }}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          日历
        </motion.button>
        <nav className="rp-tabs" aria-label="翻页">
          {PAGES.map((p, i) => (
            <motion.button
              key={p.key}
              type="button"
              className={`rp-tab${i === page ? " on" : ""}`}
              onClick={() => go(i)}
              aria-current={i === page}
              initial={{ y: -30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ ...spring.pop, delay: 0.4 + i * 0.05 }}
            >
              {i === page && <motion.i className="rp-tab-hl" layoutId="rp-tab-hl" transition={spring.morph} />}
              <b>{p.zh}</b>
              <small>{p.en}</small>
            </motion.button>
          ))}
        </nav>
      </header>

      <motion.main className="rp-stage" onPanEnd={onPan}>
        {err && <p className="rp-err">报告一时翻不开。等一下再来。</p>}
        {d && (
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.section
              key={page}
              className={`rp-page p-${PAGES[page].key}`}
              custom={dir}
              variants={{
                enter: (k: number) => ({ x: k * 120, opacity: 0, skewX: k * -6 }),
                show: { x: 0, opacity: 1, skewX: 0 },
                leave: (k: number) => ({ x: k * -120, opacity: 0, skewX: k * 6, transition: { duration: 0.2, ease: ease.in } }),
              }}
              initial="enter"
              animate="show"
              exit="leave"
              transition={spring.swing}
            >
              {page === 0 && <Cover d={d} />}
              {page === 1 && <Learned d={d} />}
              {page === 2 && <Grow d={d} />}
              {page === 3 && <Letter d={d} onToast={say} />}
            </motion.section>
          </AnimatePresence>
        )}
      </motion.main>

      {d && (
        <motion.button
          type="button"
          className="rp-next slant"
          onClick={() => (page < PAGES.length - 1 ? go(page + 1) : onClose())}
          whileTap={{ scale: 0.94 }}
          initial={{ x: 120, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.6 }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={page === PAGES.length - 1 ? "done" : "next"} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }}>
              {page < PAGES.length - 1 ? `下一页 · ${PAGES[page + 1].zh}` : "收好了"}
            </motion.span>
          </AnimatePresence>
          <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden>
            <path d="M4 1.5 8.5 6 4 10.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </motion.button>
      )}

      <AnimatePresence>
        {toast && (
          <motion.p className="rp-toast slant" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }} transition={spring.pop}>
            {toast}
          </motion.p>
        )}
      </AnimatePresence>
    </motion.div>
  );
  return createPortal(node, document.body);
}

/** 立绘脚边的身高刻度：这一期从多高长到多高 */
function Height({ d }: { d: GrowthReport }) {
  const a = d.stage.from;
  const b = d.stage.to;
  return (
    <motion.div className="rp-height" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ ...spring.swing, delay: 0.7 }}>
      <i aria-hidden />
      <b>
        {b.cm}
        <small>cm</small>
      </b>
      <span>{b.cm > a.cm ? `从 ${a.cm} 长到 ${b.cm} · ${b.name}` : b.name}</span>
    </motion.div>
  );
}

function Cover({ d }: { d: GrowthReport }) {
  const rows: { k: string; label: string; n: number; unit: string }[] = [
    { k: "days", label: "来过", n: d.days, unit: "天" },
    { k: "learn", label: "教会了他", n: d.learned.length, unit: "课" },
    { k: "lang", label: "外语", n: d.langs.length, unit: "组" },
    { k: "review", label: "一起复习", n: d.reviews, unit: "次" },
  ];
  const extra: { k: string; label: string; n: number; unit: string }[] = [
    { k: "clear", label: "远征闯关", n: d.clears, unit: "关" },
    { k: "paper", label: "一起读报", n: d.papers, unit: "张" },
    { k: "kept", label: "留下的漂流瓶", n: d.kept, unit: "个" },
    { k: "fun", label: "喝汤 · 破案", n: d.fun, unit: "桩" },
    { k: "court", label: "当法官", n: d.court, unit: "次" },
    { k: "focus", label: "一起专注", n: d.focus, unit: "段" },
  ].filter((x) => x.n > 0);
  // 前两行（来过、教会）永远在；别的有数才列，一共最多 5 行
  const all = [...rows.slice(0, 2), ...[...rows.slice(2), ...extra].filter((x) => x.n > 0)].slice(0, 5);
  const span = d.preview ? Math.max(d.span, 1) : 30;
  const seen = new Set(d.visited);
  return (
    <>
      <div className="rp-title">
        <Ransom text="成长报告" />
        <em>GROWTH REPORT · No.{d.n}</em>
        <span className="rp-dates slant">
          {md(d.start)} — {md(d.preview ? d.upto : d.end)}
          <small>{d.preview ? "提前看 · 算到今天" : `第 ${d.n} 个三十天`}</small>
        </span>
        <div className="rp-strip" aria-label={`${span} 天里来了 ${d.days} 天`}>
          {Array.from({ length: span }, (_, i) => (
            <motion.i
              key={i}
              className={seen.has(i) ? "on" : ""}
              initial={{ scale: 0, rotate: -40 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ ...spring.pop, delay: 0.5 + i * 0.018 }}
            >
              {seen.has(i) && <Flake size={14} />}
            </motion.i>
          ))}
        </div>
      </div>
      <ol className="rp-rows">
        {all.map((r, i) => (
          <motion.li
            key={r.k}
            className={i < 2 ? "big" : ""}
            style={{ ["--i" as string]: i }}
            initial={{ x: 160, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ ...spring.pop, delay: 0.18 + i * 0.06 }}
          >
            <span>{r.label}</span>
            <b>{r.n}</b>
            <small>{r.unit}</small>
          </motion.li>
        ))}
      </ol>
    </>
  );
}

function Learned({ d }: { d: GrowthReport }) {
  const L = d.learned.slice(0, 6);
  return (
    <>
      <div className="rp-learn">
        <h3 className="rp-label slant">他学会了</h3>
        {L.length ? (
          <ol className="rp-lessons">
            {L.map((l, i) => (
              <motion.li key={l.id} style={{ ["--i" as string]: i, ["--hue" as string]: SUBJ_HUE[l.subject] ?? "#18afff" }} initial={{ x: -120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.12 + i * 0.07 }}>
                <i className="no">
                  <small>No·</small>
                  {i + 1}
                </i>
                <span>
                  <em>{l.subject}</em>
                  {l.title}
                </span>
                <small className="day">{md(l.day)}</small>
              </motion.li>
            ))}
            {d.learned.length > L.length && <li className="more">还有 {d.learned.length - L.length} 课，在本子里</li>}
          </ol>
        ) : (
          <p className="rp-none">这一段没学新课。他把以前学的又翻了翻。</p>
        )}
        {d.langs.length > 0 && (
          <div className="rp-chips">
            <small>跟远征路上的朋友学了</small>
            {d.langs.map((x) => (
              <span key={x} className="slant">
                {x}
              </span>
            ))}
          </div>
        )}
      </div>
      <motion.figure className="rp-quote" initial={{ scale: 0.6, rotate: 6, opacity: 0 }} animate={{ scale: 1, rotate: -2, opacity: 1 }} transition={{ ...spring.pop, delay: 0.25 }}>
        <figcaption className="slant">{d.best_quote ? "你是这么讲的" : "你的话"}</figcaption>
        {d.best_quote ? (
          <>
            <blockquote>「{d.best_quote.text}」</blockquote>
            <p>
              —— {d.user}，教「{d.best_quote.lesson}」那天
            </p>
            <motion.em className="rp-stamp" initial={{ scale: 2.4, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: -12 }} transition={{ ...spring.pop, delay: 0.9 }}>
              他抄在本子里了
            </motion.em>
          </>
        ) : (
          <blockquote className="soft">这一段还没给他讲过课。</blockquote>
        )}
      </motion.figure>
      {d.dodged && (
        <motion.aside className="rp-dodged" initial={{ y: 60, opacity: 0, rotate: 8 }} animate={{ y: 0, opacity: 1, rotate: 3 }} transition={{ ...spring.pop, delay: 0.55 }}>
          <small>他以前以为</small>
          <s>{d.dodged.belief}</s>
          <span>现在不这么想了。</span>
        </motion.aside>
      )}
    </>
  );
}

const BASE = ["内向", "诚实", "想法多但很少说出口", "温和", "不讨好"];

function Grow({ d }: { d: GrowthReport }) {
  return (
    <>
      <div className="rp-grow">
        <h3 className="rp-label slant">他变了</h3>
        <ul className="rp-traits">
          {d.traits.map((t, i) => {
            const a = Math.round(t.from * 100);
            const b = Math.round(t.to * 100);
            const dlt = b - a;
            return (
              <motion.li key={t.id} style={{ ["--i" as string]: i }} initial={{ x: -140, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.12 + i * 0.07 }}>
                <b className="name">{t.name}</b>
                <span className="num">
                  {a !== b && <small>{a} →</small>}
                  {b}
                </span>
                <span className="bar" aria-hidden>
                  <i className="cap" style={{ width: `${t.max * 100}%` }} />
                  <motion.i className="was" initial={{ width: 0 }} animate={{ width: `${Math.min(a, b)}%` }} transition={{ duration: 0.6, ease: ease.out, delay: 0.35 + i * 0.08 }} />
                  {dlt !== 0 && (
                    <motion.i
                      className={dlt > 0 ? "up" : "down"}
                      style={{ left: `${Math.min(a, b)}%` }}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.abs(dlt)}%` }}
                      transition={{ duration: 0.5, ease: ease.out, delay: 0.9 + i * 0.08 }}
                    />
                  )}
                </span>
                <em className={dlt > 0 ? "up" : dlt < 0 ? "down" : ""}>{dlt > 0 ? `+${dlt}` : dlt < 0 ? `${dlt}` : "没变"}</em>
              </motion.li>
            );
          })}
        </ul>
        <p className="rp-base">
          <small>底色不会变</small>
          {BASE.join(" · ")}
        </p>
        {(d.favorite || d.catchphrases.length > 0) && (
          <div className="rp-stickers">
            {d.favorite && (
              <motion.span className="fav" initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: -5 }} transition={{ ...spring.pop, delay: 0.8 }}>
                <small>最喜欢</small>
                {d.favorite}
              </motion.span>
            )}
            {d.catchphrases.map((c, i) => (
              <motion.span key={c} className="cp" initial={{ scale: 0, rotate: 20 }} animate={{ scale: 1, rotate: i % 2 ? 4 : -3 }} transition={{ ...spring.pop, delay: 0.9 + i * 0.08 }}>
                <small>学你说</small>「{c}」
              </motion.span>
            ))}
          </div>
        )}
      </div>
      <div className="rp-notes">
        <small className="rp-notes-h">他的日记里写了</small>
        {d.notes.length ? (
          d.notes.map((n, i) => (
            <motion.p key={`${n.day}${i}`} style={{ ["--r" as string]: `${[-3, 2, -1.5, 3][i % 4]}deg` }} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.4 + i * 0.1 }}>
              <small>{md(n.day)}</small>
              {n.line}
            </motion.p>
          ))
        ) : (
          <motion.p className="none" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.4 }}>
            这一段还没写什么。
          </motion.p>
        )}
      </div>
    </>
  );
}

function Letter({ d, onToast }: { d: GrowthReport; onToast: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function card() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await shareReport(d);
      onToast(r === "shared" ? "分享了" : "存好了");
      play("chime");
    } catch {
      onToast("没画出来，再点一次");
    } finally {
      setBusy(false);
    }
  }
  async function idea() {
    const L = d.learned.map((x) => x.title);
    const lines = [
      `我家的刘看山满${d.preview ? ` ${d.span} 天` : "三十天"}了。`,
      L.length ? `这些天我教会了他：${L.slice(0, 4).join("、")}${L.length > 4 ? ` 等 ${L.length} 课` : ""}。` : "",
      d.best_quote ? `我说「${d.best_quote.text}」的时候，他一下就懂了。` : "",
      `他写给我：「${d.letter[d.letter.length - 1]}」`,
      "（来自「看山不会说话」：一只什么都不会的北极狐，你教他。）",
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      play("chime");
      onToast("复制好了");
      window.open("https://www.zhihu.com/", "_blank", "noopener");
    } catch {
      onToast("没复制上");
    }
  }
  return (
    <>
      <motion.article className="rp-paper" initial={{ y: 80, rotate: 6, opacity: 0 }} animate={{ y: 0, rotate: -1.5, opacity: 1 }} transition={{ ...spring.swing, delay: 0.1 }}>
        <i className="pin" aria-hidden />
        <h3>给{d.user}</h3>
        {d.letter.map((ln, i) => (
          <motion.p key={i} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease: ease.out, delay: 0.5 + i * 0.42 }}>
            {ln}
          </motion.p>
        ))}
        <motion.footer initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 + d.letter.length * 0.42 }}>
          —— 看山
          <small>{md(d.preview ? d.upto : d.end)}</small>
        </motion.footer>
      </motion.article>
      <div className="rp-side">
        {d.people.length > 0 && (
          <div className="rp-people">
            <small>他学会以后，去知乎读了</small>
            {d.people.map((p, i) => (
              <motion.a
                key={p.author.name}
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="slant"
                initial={{ x: 80, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ ...spring.pop, delay: 0.5 + i * 0.08 }}
              >
                {p.author.avatar && <img src={p.author.avatar} alt="" referrerPolicy="no-referrer" />}
                <b>@{p.author.name}</b>
                <span>讲「{p.lessons[0]}」</span>
              </motion.a>
            ))}
          </div>
        )}
        <div className="rp-actions">
          <motion.button type="button" className="rp-act hot" onClick={card} disabled={busy} whileTap={{ scale: 0.95 }} initial={{ x: 100, opacity: 0, rotate: -4 }} animate={{ x: 0, opacity: 1, rotate: -3 }} transition={{ ...spring.pop, delay: 0.7 }}>
            <b>{busy ? "正在画……" : "做成分享卡"}</b>
            <small>存成一张图</small>
          </motion.button>
          <motion.button type="button" className="rp-act" onClick={idea} whileTap={{ scale: 0.95 }} initial={{ x: 100, opacity: 0, rotate: 2 }} animate={{ x: 0, opacity: 1, rotate: 1 }} transition={{ ...spring.pop, delay: 0.78 }}>
            <b>写成知乎想法</b>
            <small>复制一段话，去知乎发</small>
          </motion.button>
        </div>
      </div>
    </>
  );
}
