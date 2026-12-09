import { AnimatePresence, motion } from "motion/react";
import { forwardRef, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Ransom } from "./WordMenu";
import type { LessonCards, LessonInfo, LessonStep, LibrarySlip } from "./api";
import { speak } from "./Camp";
import { CLIL_TTS, useClilLang, type ClilLang } from "./clilLang";
import { Guide } from "./Guide";
import "./teachstage.css";
import { ease, lerp, spring } from "./motion";

/**
 * 实验角的入口：冰屋地上的冰钓桶（世界里的东西，不是按钮）。
 * 有没教完的课：桶里的鱼一下一下探头，水面一圈圈波纹。
 */
export function LessonProp({
  waiting,
  spot = true,
  tag,
  height,
  left,
  bottom,
  onOpen,
}: {
  /** 冰湖那一章还有没过的关：桶里一圈圈波纹 */
  waiting: boolean;
  /** 冰屋里同一时间只亮一个标签 */
  spot?: boolean;
  tag: string;
  height: number;
  left: number;
  bottom: number;
  onOpen: (rect: DOMRect) => void;
}) {
  return (
    <motion.button
      type="button"
      className={`bucket${waiting ? " waiting" : ""}${waiting && spot ? " spot" : ""}`}
      style={{ height, left, bottom }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      // 它是屋里本来就有的东西：悬停只是被光照亮一点，不跳、不晃
      whileTap={{ scale: 0.97 }}
      aria-label={`冰钓桶：${tag}`}
    >
      <img src="/scene/fishbucket.webp" className="bk-body" alt="" draggable={false} />
      {waiting && (
        <span className="bk-ripples" aria-hidden>
          <i />
          <i />
        </span>
      )}
      <span className="bk-tag slant">{tag}</span>
    </motion.button>
  );
}

/** 冰屋墙上钉着的远征地图：闯关的入口（点它，镜头推进地图，地图铺满屏幕） */
export function WallMapProp({
  tag,
  hot,
  width,
  left,
  top,
  note,
  onOpen,
}: {
  tag: string;
  /** 他想学的那个问题：一张纸条钉在地图右下角 */
  note?: string | null;
  /** 有能走的下一关：标签常亮 */
  hot: boolean;
  width: number;
  left: number;
  top: number;
  onOpen: (rect: DOMRect) => void;
}) {
  return (
    <motion.button
      type="button"
      className={`wallmap${hot ? " hot" : ""}`}
      style={{ width, left, top }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      whileTap={{ scale: 0.97 }}
      aria-label={note ? `远征地图：${tag}。地图边钉着看山的纸条：${note}` : `远征地图：${tag}`}
    >
      <img src="/scene/wallmap.webp" className="wm-body" alt="" draggable={false} />
      <AnimatePresence>
        {note && (
          <motion.span
            key={note}
            className="wm-wish"
            style={{ fontSize: Math.max(10, Math.min(15, width * 0.062)) }}
            initial={{ opacity: 0, y: -18, rotate: 14, scale: 0.7 }}
            animate={{ opacity: 1, y: 0, rotate: 6, scale: 1 }}
            exit={{ opacity: 0, y: 10, rotate: -8, scale: 0.8, transition: { duration: 0.2 } }}
            transition={{ ...spring.pop, delay: 0.6 }}
          >
            <i aria-hidden />
            {note}
          </motion.span>
        )}
      </AnimatePresence>
      <span className="wm-tag slant">{tag}</span>
    </motion.button>
  );
}

/**
 * 课卡：钉在屏幕上方。每个要点是一块冰——没讲到时是一块磨砂的空冰（只有问号，不剧透），
 * 讲到了就"冻上"：变实、弹一下，露出这一点的短名字。
 */
export function LessonCard({
  lesson,
  step,
  place,
  onLeave,
}: {
  lesson: LessonInfo;
  step: LessonStep;
  /** 在哪一章打的这一关（冰湖 / 雪原……） */
  place: string;
  onLeave: () => void;
}) {
  const [lang] = useClilLang();
  const hint =
    step === "confirm" ? "他用自己的话讲了一遍。对吗？" : step === "learned" ? "学会了。" : "挑一张能让他听懂的说法。他哪里没懂，会接着问。";
  return (
    <motion.section
      className="lesson-card"
      initial={{ y: -40, opacity: 0, rotate: -3 }}
      animate={{ y: 0, opacity: 1, rotate: 0 }}
      exit={{ y: -60, opacity: 0, rotate: 2, transition: { duration: 0.28, ease: ease.in } }}
      transition={spring.swing}
      aria-label={`${place}：${lesson.title}`}
    >
      <div className="lc-edge cut">
        <div className="lc-box cut">
          <div className="lc-head">
            <span className="lc-band slant">
              <b>{place}</b>
              <span>{lesson.subject}</span>
            </span>
            <button type="button" className="lc-leave" onClick={onLeave}>
              回地图
            </button>
          </div>
          <h2 className="lc-title">{lesson.title}</h2>
          <ol className="lc-points" aria-label={`讲到了 ${lesson.points_done} / ${lesson.points_total} 个要点`}>
            {lesson.points.map((p, i) => (
              <li key={p.id} className={p.label ? "frozen" : ""}>
                <AnimatePresence mode="popLayout" initial={false}>
                  {p.label ? (
                    <motion.span
                      key="on"
                      className="ice cut"
                      initial={{ scale: 0.4, rotate: -14, opacity: 0 }}
                      animate={{ scale: 1, rotate: 0, opacity: 1 }}
                      transition={{ ...spring.pop, delay: 0.1 + i * 0.06 }}
                    >
                      {p.label}
                      {lang !== "zh" && p.tr?.[lang] && <small className="ice-tr" lang={lang}>{p.tr[lang]}</small>}
                    </motion.span>
                  ) : (
                    <motion.span key="off" className="ice empty cut" exit={{ opacity: 0, scale: 1.2, transition: { duration: 0.15 } }}>
                      ？
                    </motion.span>
                  )}
                </AnimatePresence>
              </li>
            ))}
          </ol>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.p
              key={step}
              className="lc-hint"
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16, transition: { duration: 0.15 } }}
              transition={lerp(0.35)}
            >
              {hint}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>
    </motion.section>
  );
}

/** 他复述完：两色块确认（和"清空记录"的确认框同一个手法，但贴在输入栏的位置）
 *  给了 points：点"不太对"不直接提交，按钮条换成这一课的几个要点，点哪个就只退回哪个（知乎评论 12-08：别整课重来） */
export const RetellConfirm = forwardRef<
  HTMLDivElement,
  {
    busy: boolean;
    onAnswer: (ok: boolean, point?: string) => void;
    no?: string;
    yes?: string;
    points?: { id: string; label: string | null }[];
  }
>(function RetellConfirm({ busy, onAnswer, no = "不太对", yes = "对，就是这样", points }, ref) {
  const pick = (points ?? []).filter((p): p is { id: string; label: string } => !!p.label);
  const [picking, setPicking] = useState(false);
  // AnimatePresence 的 popLayout 要量它的尺寸，所以要能接 ref
  return (
    <motion.div
      ref={ref}
      className={"retell" + (picking ? " picking" : "")}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24, transition: { duration: 0.2 } }}
      transition={spring.swing}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {picking ? (
          <motion.div key="pick" className="rt-pick" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.button
              type="button"
              className="rt-back"
              aria-label="返回"
              disabled={busy}
              onClick={() => setPicking(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
                <path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </motion.button>
            <motion.span className="rt-ask" initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.swing}>
              哪里不对
            </motion.span>
            {pick.map((p, i) => (
              <motion.button
                key={p.id}
                type="button"
                className="rt-pt slant"
                disabled={busy}
                onClick={() => onAnswer(false, p.id)}
                initial={{ y: 30, opacity: 0, rotate: i % 2 ? 3 : -3 }}
                animate={{ y: 0, opacity: 1, rotate: i % 2 ? 1.2 : -1.2 }}
                transition={{ ...spring.swing, delay: 0.04 + i * 0.06 }}
                whileHover={{ rotate: 0, scale: 1.04 }}
                whileTap={{ scale: 0.92 }}
              >
                {p.label}
              </motion.button>
            ))}
            <motion.button
              type="button"
              className="rt-all"
              disabled={busy}
              onClick={() => onAnswer(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.1 + pick.length * 0.06 } }}
            >
              全都不对
            </motion.button>
          </motion.div>
        ) : (
          <motion.div key="yn" className="rt-yn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.button
              type="button"
              className="rt-no slant"
              disabled={busy}
              onClick={() => (pick.length > 1 ? setPicking(true) : onAnswer(false))}
              initial={{ x: -40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ ...spring.swing, delay: 0.05 }}
              whileTap={{ scale: 0.92 }}
            >
              {no}
            </motion.button>
            <motion.button
              type="button"
              className="rt-ok slant"
              disabled={busy}
              onClick={() => onAnswer(true)}
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ ...spring.swing, delay: 0.12 }}
              whileTap={{ scale: 0.92 }}
            >
              {yes}
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
});

/** 判完一题以后：底部两个判定按钮收成一个"下一题"（手就在这儿，不用再去点题卡） */
export const NextBar = forwardRef<HTMLDivElement, { label: string; busy?: boolean; onNext: () => void }>(function NextBar(
  { label, busy = false, onNext },
  ref,
) {
  // 按钮刚出来时他往往还在说话（disabled，autoFocus 会落空）：能点了再把焦点给它，回车 / 空格就能下一题
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!busy) btn.current?.focus({ preventScroll: true });
  }, [busy]);
  return (
    <motion.div
      ref={ref}
      className="retell"
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24, transition: { duration: 0.2 } }}
      transition={spring.swing}
    >
      <motion.button
        type="button"
        className="rt-ok rt-next slant"
        disabled={busy}
        onClick={onNext}
        initial={{ scaleX: 0.6, opacity: 0 }}
        animate={{ scaleX: 1, opacity: 1 }}
        transition={spring.swing}
        whileTap={{ scale: 0.94 }}
        ref={btn}
      >
        {label}
      </motion.button>
    </motion.div>
  );
});


/**
 * 多邻国式讲课：看山问一句，你从三张说法卡里挑能让他听懂的那张。
 * 错的那几张是真实的迷思概念——选了，他会用自己的话说哪里说不通，那张卡被划掉。
 * 挑中的那张卡直接变成你说的话（layoutId 接到对话区），不切画面。
 */
export const TeachCards = forwardRef<
  HTMLDivElement,
  {
    cards: LessonCards;
    total: number;
    busy: boolean;
    /** 正在飞向对话区的那张：卡 id + 对话气泡的 id */
    flying: { card: string; msg: number } | null;
    onChoose: (o: LessonCards["options"][number]) => void;
    onHint: () => void;
    onOwn: () => void;
    /** 幼幼模式（还不识字）：点一下先读出来，再点一下才说 */
    readAloud?: boolean;
    /** 看山的图书馆：要过一次提示以后能去借书（大人 / 长辈 + 接了知乎才有） */
    library?: boolean;
    onBorrow?: () => Promise<LibrarySlip>;
    onBorrowed?: (say: string) => void;
    /** 看山刚说的那句（放进整屏构图的大气泡里） */
    line?: string;
    /** 这一课的题目 */
    title?: string;
    /** 用英语 / 日语上这节课：这一课的术语 */
    terms?: LessonInfo["terms"];
    /** 开讲前先帮他想起前置课的那一点：同一个整屏，没有提示 / 借书 / 用自己的话 */
    recall?: { title: string; level: string } | null;
  }
>(function TeachCards({ cards, total, busy, flying, onChoose, onHint, onOwn, readAloud = false, library = false, onBorrow, onBorrowed, line, title, terms, recall = null }, ref) {
  // 用英语 / 日语上这节课：说法卡、提示换成外语（中文缩成小字跟在下面），上面一排这一课的术语，点一下读出来
  const [lang, setLang] = useClilLang();
  const langs = (["en", "ja"] as const).filter((l) => terms?.[l]?.length);
  const fl = lang !== "zh" && langs.includes(lang) ? lang : null;
  const tts = fl ? CLIL_TTS[fl] : "zh-CN";
  const shown = (o: LessonCards["options"][number]) => (fl && o.tr?.[fl]) || o.text;
  // 借书条按要点记：换到下一点就是新的一张
  const [slips, setSlips] = useState<Record<string, LibrarySlip>>({});
  const [going, setGoing] = useState(false);
  const [libErr, setLibErr] = useState<string | null>(null);
  const [slipOpen, setSlipOpen] = useState(true);
  const slip = slips[cards.point];
  useEffect(() => {
    setLibErr(null);
    setSlipOpen(true);
  }, [cards.point]);
  async function borrow() {
    if (!onBorrow || going) return;
    setGoing(true);
    setLibErr(null);
    try {
      const r = await onBorrow();
      setSlips((m) => ({ ...m, [cards.point]: r }));
      setSlipOpen(true);
      onBorrowed?.(r.slip.say);
    } catch (e) {
      setLibErr((e as Error & { detail?: string }).detail || "路上风太大，没走到图书馆。等一下再去？");
    } finally {
      setGoing(false);
    }
  }
  const canBorrow = !recall && library && !!onBorrow && cards.hints > 0 && !slip;
  const left = cards.options.filter((o) => !o.out).length;
  const hintLabel = recall ? null : cards.hints === 0 ? "提示" : left > 2 ? "再划掉一张" : null;
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => setArmed(null), [cards.point, busy]);
  // 焦点卡（鼠标移上去 / 幼幼模式点了第一下）：休息短片选卡那样，焦点卡立正、放大、头顶挂"选这张"，别的顺着弧往两边倒
  const [hover, setHover] = useState<number | null>(null);
  // 发完牌以后，焦点切换不再带发牌的错开延迟（不然鼠标移过去卡要等一下才抬起来）
  const [dealt, setDealt] = useState(false);
  useEffect(() => {
    setHover(null);
    setDealt(false);
    const t = setTimeout(() => setDealt(true), 700);
    return () => clearTimeout(t);
  }, [cards.point]);
  const wide = useWide();
  // 提示出来了：读给不识字的小朋友听
  useEffect(() => {
    if (readAloud && cards.hint) speak((fl && cards.hint_tr?.[fl]) || cards.hint, tts);
  }, [readAloud, cards.hint]); // eslint-disable-line react-hooks/exhaustive-deps
  function tap(o: LessonCards["options"][number]) {
    if (o.out || busy) return;
    if (readAloud && armed !== o.id) {
      setArmed(o.id);
      speak(shown(o), tts);
      return;
    }
    setArmed(null);
    // 外语课：挑中的那句用外语说出口（飞进对话框的也是外语那句）
    if (fl && !readAloud) speak(shown(o), tts);
    onChoose({ ...o, text: shown(o) });
  }
  // 数字键 1-3 选卡，H 要提示（焦点在输入框里时不抢）
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (busy || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const k = Number(e.key);
      if (k >= 1 && k <= cards.options.length) {
        const o = cards.options[k - 1];
        if (!o.out) tap(o);
      } else if ((e.key === "h" || e.key === "H") && hintLabel) onHint();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, cards, hintLabel, onChoose, onHint, armed, readAloud]); // eslint-disable-line react-hooks/exhaustive-deps
  // ---- 整屏构图（2026-11-26 晚，用户："太抠了、只是文字、没有视觉冲击力、角色图太少"）----
  // 参考：存档短片（DATA 大字 + 半屏立绘）、休息短片（REST 拼贴标题 + 计数气泡）、主界面短片（斜贴大字）。
  // 点完一张：整屏让开，看卡飞进对话框、看山在场景里反应；他说完（busy 结束）停一下再回来。
  const [folded, setFolded] = useState(false);
  const [back, setBack] = useState(!busy);
  useEffect(() => {
    if (busy) {
      setBack(false);
      return;
    }
    const t = setTimeout(() => setBack(true), 650);
    return () => clearTimeout(t);
  }, [busy]);
  const show = back && !folded;
  const anyOut = cards.options.some((o) => o.out);
  // 立绘跟着情境换：第一次说错话时得意地指着前面；你给的说法他没听懂就挠头；要了提示在想；去图书馆抱着书；后面几点举手问
  const pose = recall ? "think" : going ? "book" : anyOut ? "shy" : cards.hint ? "think" : cards.index === 0 ? "point" : "raise";
  const stage = (
    <>
      <Guide id="teach" when={show && !busy && !recall} delay={1300} />
      <AnimatePresence>
        {show && (
          <motion.div
            key="stage"
            className={`tcs${wide ? "" : " narrow"}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 1, transition: { duration: 0.42 } }}
            role="dialog"
            aria-label={recall ? "帮看山想起上次教的" : "挑一张说法讲给看山听"}
          >
            {/* 背景：深蓝 + 横穿的大斜板 + 橙色细斜带 + 巨大的描边 TEACH */}
            <motion.div className="tcs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3, delay: 0.1 } }} />
            <motion.i className="tcs-slab" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} exit={{ scaleY: 0, transition: { duration: 0.22, ease: ease.in } }} transition={{ duration: 0.45, ease: ease.out }} />
            <motion.i className="tcs-stripe" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} exit={{ scaleX: 0, transition: { duration: 0.18 } }} transition={{ duration: 0.5, ease: ease.out, delay: 0.12 }} />
            <motion.b className="tcs-ghost" aria-hidden initial={{ x: 120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 80, opacity: 0 }} transition={{ ...spring.swing, delay: 0.1 }}>
              {recall ? "RECALL" : "TEACH"}
            </motion.b>

            {/* 半屏立绘：看山（官方没有的姿势是照官方图生成的） */}
            <AnimatePresence mode="popLayout">
              <motion.img
                key={pose}
                className={`tcs-hero p-${pose}`}
                src={`/kanshan/pose/${pose}.webp`}
                alt=""
                draggable={false}
                initial={{ x: -160, opacity: 0, rotate: -6 }}
                animate={{ x: 0, opacity: 1, rotate: -2 }}
                exit={{ x: -120, opacity: 0, transition: { duration: 0.2, ease: ease.in } }}
                transition={{ ...spring.swing, delay: 0.08 }}
              />
            </AnimatePresence>

            {/* 左上：巨型拼贴"教他" + 英文注脚 + 第几点 */}
            <motion.header className="tcs-title" initial={{ x: -60, opacity: 0, rotate: -8 }} animate={{ x: 0, opacity: 1, rotate: -4 }} exit={{ x: -60, opacity: 0 }} transition={{ ...spring.pop, delay: 0.14 }}>
              <Ransom text={recall ? "想起来" : "教他"} />
              <em>{recall ? "REMEMBER" : "TEACH HIM"}</em>
              {recall ? (
                <span className="tcs-count slant">
                  <b>{recall.level}</b>
                </span>
              ) : (
                <span className="tcs-count slant">
                  第 <b>{cards.index + 1}</b>
                  <small>/{total} 点</small>
                </span>
              )}
              {recall ? <small className="tcs-lesson">上次教的 · {recall.title}</small> : title && <small className="tcs-lesson">{title}</small>}
            </motion.header>

            <button type="button" className="tcs-fold slant" onClick={() => setFolded(true)}>
              收起
            </button>
            {langs.length > 0 && (
              <motion.div className="tcs-lang" role="radiogroup" aria-label="用什么话上这节课" initial={{ y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -30, opacity: 0 }} transition={{ ...spring.pop, delay: 0.2 }}>
                {(["zh", ...langs] as ClilLang[]).map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={(fl ?? "zh") === l} className={(fl ?? "zh") === l ? "on" : ""} onClick={() => setLang(l)}>
                    {l === "zh" ? "中" : l === "en" ? "EN" : "日"}
                  </button>
                ))}
              </motion.div>
            )}

            {/* 右边：提示 / 借书条 / 三张大说法卡 / 用自己的话讲 */}
            <div className="tcs-side">
              {/* 他刚说的那句：大号漫画气泡 */}
              {line && (
                <motion.div key={line} className="tcs-bubble" initial={{ scale: 0.4, opacity: 0, rotate: 8 }} animate={{ scale: 1, opacity: 1, rotate: -2 }} exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.15 } }} transition={{ ...spring.pop, delay: 0.22 }}>
                  <small>看山说</small>
                  <p>{line}</p>
                </motion.div>
              )}

              <div className="tc-head">
              {hintLabel && (
                <motion.button
                  type="button"
                  className="tc-hint-btn slant"
                  disabled={busy}
                  onClick={onHint}
                  whileTap={{ scale: 0.92 }}
                  layout="position"
                >
                  <svg viewBox="0 0 20 20" aria-hidden>
                    <path d="M10 2.5a5.5 5.5 0 0 0-3.2 10c.5.4.7.9.7 1.4v.6h5v-.6c0-.5.2-1 .7-1.4A5.5 5.5 0 0 0 10 2.5Z" />
                    <path d="M8 17.5h4" />
                  </svg>
                  {hintLabel}
                </motion.button>
              )}

              {canBorrow && (
                <motion.button
                  type="button"
                  className={`tc-lib-btn slant${going ? " going" : ""}`}
                  disabled={busy || going}
                  onClick={borrow}
                  whileTap={{ scale: 0.92 }}
                  layout="position"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={spring.pop}
                >
                  <svg viewBox="0 0 20 20" aria-hidden>
                    <path d="M3 4.5h5a2 2 0 0 1 2 2v10a1.6 1.6 0 0 0-1.6-1.6H3Z" />
                    <path d="M17 4.5h-5a2 2 0 0 0-2 2v10a1.6 1.6 0 0 1 1.6-1.6H17Z" />
                  </svg>
                  {going ? (
                    <>
                      他去图书馆了
                      <i className="tc-lib-dots" aria-hidden>
                        <b />
                        <b />
                        <b />
                      </i>
                    </>
                  ) : (
                    "去图书馆问问"
                  )}
                </motion.button>
              )}

              </div>
              <AnimatePresence initial={false}>
                {libErr && (
                  <motion.p key="liberr" className="tc-lib-err" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                    {libErr}
                  </motion.p>
                )}
                {slip && <BorrowSlip key={`slip-${cards.point}`} data={slip} open={slipOpen} onToggle={() => setSlipOpen((v) => !v)} />}
              </AnimatePresence>

              <AnimatePresence initial={false}>
                {cards.hint && (
                  <motion.p
                    key="hint"
                    className="tc-hint"
                    initial={{ opacity: 0, height: 0, x: -20 }}
                    animate={{ opacity: 1, height: "auto", x: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={spring.swing}
                  >
                    <span className="slant">想一想</span>
                    {fl && cards.hint_tr?.[fl] ? (
                      <>
                        <span lang={fl}>{cards.hint_tr[fl]}</span>
                        <small className="tc-hint-zh">{cards.hint}</small>
                      </>
                    ) : (
                      cards.hint
                    )}
                  </motion.p>
                )}
              </AnimatePresence>

              {fl && terms?.[fl] && (
                <div className="tcs-terms" lang={fl}>
                  {terms[fl]!.map((t, k) => (
                    <motion.button
                      key={`${fl}-${t.t}`}
                      type="button"
                      className="tcs-term"
                      onClick={() => speak(t.t, tts)}
                      initial={{ y: 14, opacity: 0, rotate: k % 2 ? 3 : -3 }}
                      animate={{ y: 0, opacity: 1, rotate: k % 2 ? 1.5 : -1.5 }}
                      transition={{ ...spring.pop, delay: 0.25 + k * 0.05 }}
                      whileTap={{ scale: 0.92 }}
                    >
                      <b>{t.t}</b>
                      <small>
                        {t.kana && /[一-鿿]/.test(t.t) ? `${t.kana} · ` : ""}
                        {t.zh}
                      </small>
                    </motion.button>
                  ))}
                </div>
              )}
              <div className="tcs-ask slant">{recall ? "上次你教他的，是哪一张？" : "他哪里没懂？挑一张讲给他听"}{readAloud ? "（点一下先听，再点一下就说）" : ""}</div>
              <div className="tcs-cards" onMouseLeave={() => setHover(null)}>
                {cards.options.map((o, i) => {
                  const fly = flying?.card === o.id;
                  const focus = hover ?? (armed ? cards.options.findIndex((x) => x.id === armed) : -1);
                  const isFocus = focus === i && !o.out;
                  // 错落：每张往右挪一截、角度不一样（存档短片的条目一张比一张往右下）
                  const rot = [-4, -1.5, -5, -2.5][i % 4];
                  return (
                    <motion.button
                      key={`${cards.point}-${o.id}`}
                      type="button"
                      className={`tcs-card${o.out ? " out" : ""}${fly ? " flying" : ""}${armed === o.id ? " armed" : ""}${isFocus ? " focus" : ""}`}
                      style={{ ["--i" as string]: i }}
                      disabled={busy || o.out}
                      onClick={() => tap(o)}
                      onMouseEnter={() => !o.out && setHover(i)}
                      onFocus={() => !o.out && setHover(i)}
                      initial={{ x: 260, opacity: 0, rotate: rot - 10 }}
                      animate={
                        o.out
                          ? { x: [0, -10, 10, -5, 0], opacity: 1, rotate: rot - 2, scale: 0.94 }
                          : isFocus
                            ? { x: -14, opacity: 1, rotate: rot + 2, scale: 1.06 }
                            : { x: 0, opacity: 1, rotate: rot, scale: 1 }
                      }
                      exit={{ x: 200, opacity: 0, transition: { duration: 0.16 } }}
                      whileTap={!busy && !o.out ? { scale: 0.96 } : undefined}
                      transition={{ ...spring.pop, delay: o.out || dealt ? 0 : 0.28 + i * 0.08 }}
                    >
                      {isFocus && !fly && <motion.i className="tcs-hl" layoutId="tcs-hl" transition={spring.swing} aria-hidden />}
                      {isFocus && !fly && (
                        <motion.span className="tcs-select slant" layoutId="tcs-select" transition={spring.swing}>
                          选这张
                        </motion.span>
                      )}
                      <i className="tcs-no">
                        <small>No·</small>
                        {i + 1}
                      </i>
                      {fly ? (
                        <motion.span layoutId={`msg-${flying!.msg}`} className="tcs-text">
                          {shown(o)}
                        </motion.span>
                      ) : (
                        <span className="tcs-text" lang={fl ?? undefined}>
                          {shown(o)}
                          {fl && o.tr?.[fl] && <small className="tcs-zh">{o.text}</small>}
                        </span>
                      )}
                      {armed === o.id && <em className="tc-armed slant">再点一下，就说这个</em>}
                      {o.out && (
                        <motion.em className="tcs-stamp" initial={{ opacity: 0, scale: 2.2, rotate: -24 }} animate={{ opacity: 1, scale: 1, rotate: -10 }} transition={spring.pop}>
                          说不通
                        </motion.em>
                      )}
                    </motion.button>
                  );
                })}
              </div>
              {!recall && <button type="button" className="tc-own" onClick={onOwn} disabled={busy}>
                <svg viewBox="0 0 20 20" aria-hidden>
                  <path d="M3.5 16.5 4.5 12l8-8 3.5 3.5-8 8-4.5 1Z" />
                  <path d="M11 5.5 14.5 9" />
                </svg>
                用自己的话讲
                <small>
                  <svg viewBox="0 0 12 12" aria-hidden>
                    <path d="M6 .8 10.5 4 9 10.6H3L1.5 4Z" />
                  </svg>
                  多一颗冰晶
                </small>
              </button>}

            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* 收起以后：右下一条小标签，点开再展开 */}
      <AnimatePresence>
        {folded && !busy && (
          <motion.button key="unfold" type="button" className="tcs-unfold slant" onClick={() => setFolded(false)} initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 80, opacity: 0 }} transition={spring.pop}>
            {recall ? <><b>想起来</b> 上次教的 · {recall.title}</> : <><b>教他</b> 挑一张说法 · 第 {cards.index + 1}/{total} 点</>}
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
  return (
    <>
      <div ref={ref} className="tc-spacer" aria-hidden />
      {createPortal(stage, document.body)}
    </>
  );
});

/**
 * 借书条：看山从图书馆抄回来的两三行（知乎直答），落款"@答主 也写过"。
 * 像一张图书馆的借书卡：左边竖着一枚"冰原图书馆"的章，横线纸，可以收成一条。
 */
function BorrowSlip({ data, open, onToggle }: { data: LibrarySlip; open: boolean; onToggle: () => void }) {
  const src = data.source;
  return (
    <motion.section
      className={`tc-slip${open ? "" : " folded"}`}
      initial={{ opacity: 0, y: -40, rotate: -6, scale: 0.9 }}
      animate={{ opacity: 1, y: 0, rotate: -0.8, scale: 1 }}
      exit={{ opacity: 0, y: -20, transition: { duration: 0.18 } }}
      transition={spring.pop}
      aria-label="借书条"
    >
      <div className="tc-slip-stamp" aria-hidden>
        冰原图书馆
      </div>
      <div className="tc-slip-main">
        <button type="button" className="tc-slip-head" onClick={onToggle} aria-expanded={open}>
          <b className="slant">借书条</b>
          <small>书：{data.slip.book}</small>
          <span className="tc-slip-fold">{open ? "收起" : "展开"}</span>
        </button>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              key="body"
              className="tc-slip-body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.3, 0, 0.2, 1] }}
            >
              <ol>
                {data.slip.lines.map((l, i) => (
                  <motion.li key={i} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring.swing, delay: 0.15 + i * 0.12 }}>
                    {l}
                  </motion.li>
                ))}
              </ol>
              {data.slip.ref && (
                <motion.a
                  className="tc-slip-ref"
                  href={data.slip.ref.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...spring.swing, delay: 0.2 + data.slip.lines.length * 0.12 }}
                >
                  <q>{data.slip.ref.quote}</q>
                  <small>书上的原话 · {data.slip.ref.title || "知乎回答"}</small>
                </motion.a>
              )}
              {src && (
                <a className="tc-slip-by" href={src.url} target="_blank" rel="noopener noreferrer">
                  {src.author.avatar ? <img src={src.author.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <i aria-hidden />}
                  <span>
                    <b>@{src.author.name}</b> 也写过
                    <small>{src.title}</small>
                  </span>
                </a>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

/** 横屏且够宽：说法卡用左右构图（立绘在左半屏）；竖屏（手机、竖着拿的平板）用上下构图 */
function useWide() {
  const q = "(min-width: 761px) and (min-aspect-ratio: 1/1)";
  const [w, setW] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setW(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return w;
}
