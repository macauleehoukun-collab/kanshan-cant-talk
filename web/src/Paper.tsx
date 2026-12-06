import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import Loader from "./Loader";
import { useEffect, useRef, useState } from "react";
import { api, type PaperIssue } from "./api";
import { spring, coverR, irisClose } from "./motion";
import { play } from "./sfx";
import { speak } from "./Camp";
import { Ransom } from "./WordMenu";
import { ChoiceStage, StageCards } from "./Stage";
import "./paper.css";

/**
 * 每日报纸：冰原日报（后端 server/app/paper.py；IDEAS 第四节 4）。
 * 冰屋地上、信箱旁边卷着一份报纸；点开 = 从报纸那儿圆形展开成一整张报纸。
 * 右边是今天的三条（知乎热榜的真问题 + @答主的回答节选，链到原文）；
 * 左边一块深色斜板：看山举着报纸，把第一条读歪了——你从三个说法里点出它真正在说什么（存档短片那种条目卡，按 1 / 2 / 3 也行）。
 */

export function PaperProp({ height, left, bottom, fresh, spot = true, onOpen }: { height: number; left: number; bottom: number; fresh: boolean; /** 冰屋里同一时间只亮一个标签 */ spot?: boolean; onOpen: (r: DOMRect) => void }) {
  return (
    <motion.button
      type="button"
      className={`paper-prop${fresh ? " fresh" : ""}${fresh && spot ? " spot" : ""}`}
      style={{ height, left, bottom }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      whileTap={{ scale: 0.97 }}
      aria-label={fresh ? "今天的报纸，还没看" : "今天的报纸"}
    >
      <img src="/scene/items/paper.webp" alt="" draggable={false} />
      <span className="bk-tag slant">{fresh ? "今天的报纸" : "报纸"}</span>
    </motion.button>
  );
}

const WEEK = "日一二三四五六";

export default function Paper({
  origin,
  onClose,
  onRead,
  readAloud = false,
}: {
  origin: { x: number; y: number } | null;
  onClose: () => void;
  onRead?: () => void;
  /** 幼幼模式：看山说的话读出来；选项点一下先读、再点一下才选（和讲课卡片一样） */
  readAloud?: boolean;
}) {
  const [p, setP] = useState<PaperIssue | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState<string | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  // 纠正他：点了才开整屏构图（报纸本身要先能读）；答对了停一下让他"啊！"再收
  const [fixing, setFixing] = useState(false);
  const [aha, setAha] = useState(false);
  const [reprint, setReprint] = useState(false);
  const o = origin ?? { x: window.innerWidth * 0.7, y: window.innerHeight * 0.85 };
  const at = `${((o.x / window.innerWidth) * 100).toFixed(2)}% ${((o.y / window.innerHeight) * 100).toFixed(2)}%`;

  useEffect(() => {
    api
      .paper()
      .then((r) => {
        setP(r);
        onRead?.();
      })
      .catch(() => setErr("今天的报纸还在路上。等一下再来。"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (fixingRef.current) setFixing(false);
      else onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const fixingRef = useRef(fixing);
  fixingRef.current = fixing;

  // 幼幼模式：看山这句话一换，就读出来
  const line = p ? (p.status === "fixed" ? p.fixed : say ?? p.misread) : null;
  useEffect(() => {
    if (readAloud && line) speak(line, "zh-CN");
  }, [readAloud, line]);

  function pick(k: string) {
    if (busy || !p) return;
    const i = Number(k);
    if (readAloud && armed !== i) {
      setArmed(i);
      speak(p.options[i]?.t ?? "", "zh-CN");
      return;
    }
    setArmed(null);
    setBusy(true);
    api
      .paperFix(Number(k))
      .then((r) => {
        setSay(r.right ? null : r.line ?? null);
        play(r.right ? "chime" : "wrong");
        if (r.right) {
          // 先在整屏里"啊！"一下、对的那张盖章，再收起来回到报纸
          setAha(true);
          setP({ ...r.paper, status: p.status, right: r.paper.right });
          setTimeout(() => {
            setFixing(false);
            setAha(false);
            setP(r.paper);
          }, 1500);
        } else setP(r.paper);
      })
      .catch(() => setSay("风太大，报纸翻页了。再点一次？"))
      .finally(() => setBusy(false));
  }

  /** 再印一份：报纸收走，看山去门口再拿一份（换一批；一天有上限） */
  function more() {
    if (!p || busy) return;
    const old = p;
    play("select");
    setFixing(false);
    setSay(null);
    setReprint(true);
    setP(null);
    api
      .paperMore()
      .then((r) => {
        setP(r);
        play("open");
      })
      .catch((e: Error & { detail?: string }) => {
        setP({ ...old, more_left: 0 });
        setSay(e.detail ?? "门口没有新的报纸了。");
      })
      .finally(() => setReprint(false));
  }

  const d = p ? new Date(`${p.day}T12:00:00`) : new Date();
  const date = `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${WEEK[d.getDay()]}`;
  const fixed = p?.status === "fixed";
  const top = p?.stories[0];

  return (
    <>
      <Guide id="paper" when={!!p} />
    <motion.div
      className="paper"
      initial={{ clipPath: `circle(0% at ${at})` }}
      animate={{ clipPath: `circle(150% at ${at})`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${at})`, `circle(0px at ${at})`], transition: irisClose }}
      transition={{ duration: 0.75, ease: [0.6, 0, 0.3, 1] }}
      role="dialog"
      aria-label="冰原日报"
    >
      <header className="pp-hud">
        <button type="button" className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </button>
      </header>

      <AnimatePresence>
        {fixing && p && top && (
          <ChoiceStage
            key="fix"
            look="paper"
            hero={`/kanshan/pose/${aha ? "aha" : busy ? "think" : p.options.some((x) => x.crossed) ? "shy" : "point"}.webp`}
            heroClass={`p-${aha ? "aha" : busy ? "think" : p.options.some((x) => x.crossed) ? "shy" : "point"}`}
            title="纠正"
            en="SET HIM STRAIGHT"
            ghost="READ"
            label="纠正看山读歪的那条"
            count={
              <>
                还剩 <b>{p.options.filter((x) => !x.crossed).length}</b>
                <small>/{p.options.length} 个说法</small>
              </>
            }
            sub={p.kind === "friends" ? "冰原小报 · 头条" : "冰原日报 · 知乎热榜头条"}
            onFold={() => setFixing(false)}
            foldLabel="回去看报纸"
            bubble={{ who: aha ? "看山" : say ? "看山又想了想" : "看山读成了", text: aha ? "啊！原来是这样！" : say ?? p.misread }}
            ask="其实在说什么？挑一个讲给他"
          >
            {/* 头条原文（证据）：不用回去翻报纸也能对着看 */}
            <motion.blockquote className="tcs-quote" initial={{ x: 80, opacity: 0, rotate: 2 }} animate={{ x: 0, opacity: 1, rotate: -1.5 }} transition={{ ...spring.pop, delay: 0.18 }}>
              <small>{top.author ? `@${top.author.name}` : top.by ? `${top.by} 写` : "头条"}</small>
              <b>{top.title}</b>
              {top.text && <p>{top.text.length > 90 ? top.text.slice(0, 90) + "……" : top.text}</p>}
            </motion.blockquote>
            <StageCards
              id={`fix:${p.day}`}
              pickLabel={readAloud ? (armed !== null ? "再点一下就选它" : "先听一听") : "就是这个"}
              items={p.options.map((x, i) => ({
                key: String(i),
                text: x.t,
                disabled: busy || aha,
                state: x.crossed ? "out" : aha && i === (p.right ?? -1) ? "right" : armed === i ? "sel" : undefined,
                stamp: x.crossed ? "不对" : aha && i === (p.right ?? -1) ? "对了" : undefined,
              }))}
              onPick={pick}
            />
          </ChoiceStage>
        )}
      </AnimatePresence>
      <div className="pp-wrap">
        {/* ---------- 左：看山读报（深色斜板） ---------- */}
        <section className="pp-read">
          <div className="pp-ks">
            <img src={`/kanshan/tone/${fixed ? "greet" : busy ? "sway" : "computer"}.webp`} alt="看山" draggable={false} />
            <AnimatePresence mode="wait">
              {p && (
                <motion.p
                  key={fixed ? "fixed" : say ?? "misread"}
                  className={`pp-bubble${fixed ? " ok" : ""}`}
                  initial={{ scale: 0.6, opacity: 0, y: 10 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  transition={spring.pop}
                >
                  {fixed ? p.fixed : say ?? p.misread}
                </motion.p>
              )}
              {!p && !err && (
                <motion.p key="wait" className="pp-bubble" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  {reprint ? "等我一下，门口还有一份……" : "我在拆报纸的绳子……"}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
          {p && top && !fixed && (
            <div className="pp-fix">
              <p className="pp-ask">
                <b className="slant">纠正他</b>
                「{top.title.length > 24 ? top.title.slice(0, 24) + "……" : top.title}」其实在说什么？
              </p>
              {/* 先读报纸，再点这个开整屏的"纠正他"（MOTION 十一） */}
              <motion.button
                type="button"
                className="pp-go slant"
                onClick={() => {
                  play("select");
                  setFixing(true);
                }}
                initial={{ x: 60, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                whileHover={{ x: 8 }}
                whileTap={{ scale: 0.95 }}
                transition={{ ...spring.pop, delay: 0.4 }}
              >
                <b>纠正他</b>
                <span>{p.options.some((x) => x.crossed) ? `还剩 ${p.options.filter((x) => !x.crossed).length} 个说法` : `${p.options.length} 个说法里挑一个`}</span>
              </motion.button>
            </div>
          )}
          {fixed && (
            <motion.div className="pp-stamp" initial={{ scale: 2.4, rotate: -30, opacity: 0 }} animate={{ scale: 1, rotate: -9, opacity: 1 }} transition={spring.pop}>
              读懂了
            </motion.div>
          )}
        </section>

        {/* ---------- 右：今天的报纸 ---------- */}
        <article className="pp-sheet">
          <div className="pp-mast">
            <Ransom text={p?.kind === "friends" ? "冰原小报" : "冰原日报"} />
            <p>
              <b>{date}</b>
              <span>{!p ? "看山收" : p.kind === "friends" ? "朋友们写的 · 看山收" : "今天知乎热榜上的三件事 · 看山收"}</span>
            </p>
            {p && (p.more_left ?? 0) > 0 && (
              <motion.button
                type="button"
                className="pp-reprint"
                onClick={more}
                disabled={busy}
                initial={{ scale: 0.6, opacity: 0, rotate: 8 }}
                animate={{ scale: 1, opacity: 1, rotate: 4 }}
                whileHover={{ rotate: 0, scale: 1.05 }}
                whileTap={{ scale: 0.94 }}
                transition={{ ...spring.pop, delay: 0.6 }}
              >
                <b>再印一份</b>
                <small>今天还能印 {p.more_left} 份</small>
              </motion.button>
            )}
          </div>
          <AnimatePresence>{!p && !err && <Loader key="ld" size="md" tone="light" className="pp-ldr" say={reprint ? "看山跑去门口再拿一份" : "看山在拆报纸的绳子"} sub={reprint ? "换三条今天还没登过的" : "今天的热榜，他要先挑三条读一读"} />}</AnimatePresence>
          {err && <p className="pp-wait">{err}</p>}
          {p && (
            <ol className="pp-stories">
              {p.stories.map((s, i) => (
                <motion.li
                  key={s.title}
                  className={i === 0 ? "lead" : ""}
                  initial={{ y: 30, opacity: 0, rotate: i % 2 ? 1 : -1 }}
                  animate={{ y: 0, opacity: 1, rotate: 0 }}
                  transition={{ ...spring.swing, delay: 0.35 + i * 0.08 }}
                >
                  {i === 0 && <span className="pp-tag slant">{fixed ? "看山读懂了这条" : "看山读歪了这条"}</span>}
                  <h3>{s.title}</h3>
                  {s.author ? (
                    <a className="pp-by" href={s.url ?? undefined} target="_blank" rel="noopener noreferrer">
                      {s.author.avatar ? <img src={s.author.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <i aria-hidden />}
                      <span>
                        <b>@{s.author.name}</b>
                        <small>
                          {s.author.badge || s.author.headline ? `${s.author.badge || s.author.headline} · ` : ""}
                          {s.author.votes} 赞同
                        </small>
                      </span>
                    </a>
                  ) : s.by ? (
                    <p className="pp-by friend">
                      <b>{s.by}</b> 写
                    </p>
                  ) : (
                    <p className="pp-by q">题目</p>
                  )}
                  {s.text && <p className="pp-text">{s.text}</p>}
                  {s.url && (
                    <a className="pp-more" href={s.url} target="_blank" rel="noopener noreferrer">
                      去知乎看{s.author ? "原文" : "这个问题"}
                    </a>
                  )}
                </motion.li>
              ))}
            </ol>
          )}
        </article>
      </div>
    </motion.div>
    </>
  );
}
