import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Exhibit, type MuseumData } from "./api";
import Loader from "./Loader";
import { ease, spring, coverR, irisClose } from "./motion";
import { ITEMS } from "./Notebook";
import { play } from "./sfx";
import { Ransom } from "./WordMenu";
import "./museum.css";

/**
 * 误会博物馆（计划书 8.2）：冰屋地板底下的展厅。
 * 进来：从活板门的位置圆形打开，整个展厅从上往下"沉"进来（镜头往下沉，地板变成展厅的天花板，MOTION 七）。
 * 一次看一件：中间冰台上浮着展品，右边一块斜贴的展签（我以为 → 其实），
 * 左下看山当讲解员（害羞立绘）——"当时误会的人是我"。底下一排编号条，左右键 / 滑动换展品。
 */
const FILTERS = [
  { id: "all", name: "全部" },
  { id: "mine", name: "你纠正的" },
  { id: "跨语言", name: "跨语言" },
  { id: "跨学科", name: "跨学科" },
] as const;

function imgOf(e: Exhibit) {
  if (e.img) return e.img;
  const it = e.lesson ? ITEMS.find((i) => i.lesson === e.lesson) : null;
  return it ? `/scene/items/${it.file}.webp` : "/scene/items/paper.webp";
}

export default function Museum({ origin, onClose }: { origin: { x: number; y: number } | null; onClose: () => void }) {
  const [data, setData] = useState<MuseumData | null>(null);
  const [err, setErr] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const seenSent = useRef(new Set<string>());

  useEffect(() => {
    api
      .museum()
      .then(setData)
      .catch(() => setErr(true));
  }, []);

  const list = useMemo(() => {
    const all = data?.exhibits ?? [];
    if (filter === "all") return all;
    if (filter === "mine") return all.filter((e) => e.donor === "你");
    return all.filter((e) => e.kind === filter);
  }, [data, filter]);
  const cur = list[Math.min(i, list.length - 1)];

  function go(d: number) {
    if (!list.length) return;
    setDir(d);
    setI((x) => (x + d + list.length) % list.length);
    play("tap");
  }

  // 看过的展品记下来（下次"新"字就不亮了）；停留 1.2 秒才算看过
  useEffect(() => {
    if (!cur || !cur.new || seenSent.current.has(cur.id)) return;
    const t = setTimeout(() => {
      seenSent.current.add(cur.id);
      api.museumSeen([cur.id]).catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [cur]);

  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") goRef.current(1);
      else if (e.key === "ArrowLeft") goRef.current(-1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const o = origin ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.8 };
  const at = `${o.x}px ${o.y}px`;
  const no = cur ? (data?.exhibits.indexOf(cur) ?? 0) + 1 : 0;

  return (
    <>
      <Guide id="museum" />
    <motion.div
      className="mu"
      role="dialog"
      aria-label="误会博物馆"
      initial={{ clipPath: `circle(0px at ${at})` }}
      animate={{ clipPath: `circle(150% at ${at})`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${at})`, `circle(0px at ${at})`], transition: irisClose }}
      transition={{ duration: 0.8, ease: ease.inOut }}
    >
      {/* 整个展厅从上面沉下来：天花板（冰屋的地板）+ 活板门漏下来的一束光 */}
      <motion.div className="mu-world" initial={{ y: "-38vh" }} animate={{ y: 0 }} transition={{ duration: 1.1, ease: ease.lerp }}>
        <div className="mu-ceiling" aria-hidden>
          <i className="mu-hole" />
        </div>
        <i className="mu-beam" aria-hidden />
        <b className="mu-ghost" aria-hidden>
          MUSEUM
        </b>
        <i className="mu-slab" aria-hidden />
        <i className="mu-stripe" aria-hidden />
      </motion.div>

      <header className="mu-hud">
        <button type="button" className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          回冰屋
        </button>
      </header>

      <motion.div className="mu-title" initial={{ x: -60, opacity: 0, rotate: -8 }} animate={{ x: 0, opacity: 1, rotate: -4 }} transition={{ ...spring.pop, delay: 0.5 }}>
        <Ransom text="误会博物馆" />
        <em>MUSEUM OF MIX-UPS</em>
        {data && (
          <span className="mu-count slant">
            展品 <b>{data.exhibits.length}</b> 件{data.new > 0 && <small> · 新 {data.new}</small>}
          </span>
        )}
      </motion.div>

      <nav className="mu-filters" aria-label="按类别看">
        {FILTERS.map((f, k) => (
          <motion.button
            key={f.id}
            type="button"
            className={`mu-filter slant${filter === f.id ? " on" : ""}`}
            onClick={() => {
              setFilter(f.id);
              setI(0);
              play("select");
            }}
            initial={{ y: -30, opacity: 0 }}
            animate={{ y: 0, opacity: 1, rotate: [-3, 2, -1.5, 3][k] }}
            transition={{ ...spring.pop, delay: 0.6 + k * 0.05 }}
          >
            {f.name}
          </motion.button>
        ))}
      </nav>

      {!data && !err && <Loader size="md" say="看山在掸展柜上的雪" className="mu-ldr" />}
      {err && <p className="mu-empty">展厅的门冻住了。等一下再来。</p>}
      {data && !list.length && <p className="mu-empty">这一类还没有展品。去教他几课、帮他纠正几回报纸，就会多起来。</p>}

      {cur && (
        <>
          {/* 冰台 + 展品（换展品时整块从一边滑走、另一边滑进来） */}
          <div className="mu-stage">
            <AnimatePresence mode="popLayout" custom={dir} initial={false}>
              <motion.div
                key={cur.id}
                className="mu-case"
                custom={dir}
                initial={{ x: dir * 260, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -dir * 260, opacity: 0, transition: { duration: 0.22, ease: ease.in } }}
                transition={spring.swing}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.4}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -60) go(1);
                  else if (info.offset.x > 60) go(-1);
                }}
              >
                <i className="mu-spot" aria-hidden />
                <motion.img
                  className="mu-obj"
                  src={imgOf(cur)}
                  alt=""
                  draggable={false}
                  animate={{ y: [0, -12, 0], rotate: [-2, 2, -2] }}
                  transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
                />
                <div className="mu-plinth" aria-hidden>
                  <span>No.{String(no).padStart(2, "0")}</span>
                </div>
                {cur.new && <em className="mu-new slant">新展品</em>}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* 展签：斜贴的白卡 */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.article
              key={cur.id}
              className="mu-plaque"
              initial={{ x: 120, opacity: 0, rotate: 4 }}
              animate={{ x: 0, opacity: 1, rotate: -1.5 }}
              exit={{ x: 60, opacity: 0, transition: { duration: 0.14 } }}
              transition={{ ...spring.pop, delay: 0.08 }}
            >
              <p className="mu-kind">
                <b className="slant">{cur.kind}</b>
                <span>{cur.tag}</span>
                <small>No.{String(no).padStart(2, "0")}</small>
              </p>
              <h2>{cur.word}</h2>
              <div className="mu-wrong">
                <small>他以前以为</small>
                <p>{cur.wrong}</p>
              </div>
              <div className="mu-truth">
                <small>其实</small>
                <p>{cur.truth}</p>
              </div>
              {cur.almost && cur.almost.length > 0 && (
                <div className="mu-almost">
                  <small>讲课时他还差点信了</small>
                  {cur.almost.slice(0, 3).map((a) => (
                    <p key={a}>{a}</p>
                  ))}
                </div>
              )}
              {cur.quote && <blockquote className="mu-quote">你当时这么讲：「{cur.quote}」</blockquote>}
              <footer>
                {cur.donor === "你" ? <span className="mu-donor you">你纠正的{cur.at ? ` · ${cur.at.slice(5).replace("-", " 月 ")} 日` : ""}</span> : <span className="mu-donor">{cur.donor} 捐赠</span>}
                {cur.url && (
                  <a href={cur.url} target="_blank" rel="noopener noreferrer" className="mu-src">
                    {cur.by ? `${cur.by} 在知乎` : "去知乎看原题"}
                  </a>
                )}
              </footer>
            </motion.article>
          </AnimatePresence>

          {/* 讲解员看山：害羞地挠头 */}
          <div className="mu-guide">
            <motion.img
              className="mu-ks"
              src="/kanshan/pose/shy.webp"
              alt=""
              draggable={false}
              initial={{ x: -120, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ ...spring.swing, delay: 0.6 }}
            />
            <AnimatePresence mode="wait">
              <motion.p
                key={cur.id}
                className="mu-bubble"
                initial={{ scale: 0.5, opacity: 0, rotate: 6 }}
                animate={{ scale: 1, opacity: 1, rotate: -2 }}
                exit={{ scale: 0.7, opacity: 0, transition: { duration: 0.12 } }}
                transition={{ ...spring.pop, delay: 0.25 }}
              >
                <small>讲解员 · 当时误会的就是我</small>
                {cur.ks}
              </motion.p>
            </AnimatePresence>
          </div>

          {/* 底下一排编号条 + 左右键 */}
          <div className="mu-rail">
            <button type="button" className="mu-arrow" onClick={() => go(-1)} aria-label="上一件">
              <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden>
                <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div className="mu-ticks">
              {list.map((e, k) => (
                <button
                  key={e.id}
                  type="button"
                  className={`mu-tick${e === cur ? " on" : ""}${e.donor === "你" ? " you" : ""}`}
                  onClick={() => {
                    setDir(k > i ? 1 : -1);
                    setI(k);
                    play("tap");
                  }}
                  aria-label={e.word}
                >
                  <img src={imgOf(e)} alt="" draggable={false} />
                  {e.new && <i />}
                </button>
              ))}
            </div>
            <button type="button" className="mu-arrow" onClick={() => go(1)} aria-label="下一件">
              <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden>
                <path d="M4 1.5 8.5 6 4 10.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </>
      )}
    </motion.div>
    </>
  );
}

/** 冰屋地板上的活板门：点它 = 往下沉进博物馆。有新展品时门缝的光亮一点、门轻轻颠一下 */
export function MuseumHatch({ left, bottom, width, fresh, spot, onOpen }: { left: number; bottom: number; width: number; fresh: boolean; spot: boolean; onOpen: (r: DOMRect) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <motion.button
      ref={ref}
      type="button"
      className={`mu-hatch${fresh ? " fresh" : ""}${spot ? " spot" : ""}`}
      style={{ left, bottom, width }}
      onClick={() => {
        play("open");
        if (ref.current) onOpen(ref.current.getBoundingClientRect());
      }}
      aria-label={fresh ? "地板上的活板门：误会博物馆有新展品" : "地板上的活板门：误会博物馆"}
      whileHover={{ y: -3, scale: 1.04 }}
      whileTap={{ scale: 0.94 }}
    >
      <img src="/museum/hatch.webp" alt="" draggable={false} />
      <span className="mu-hatch-tag slant">误会博物馆</span>
    </motion.button>
  );
}
