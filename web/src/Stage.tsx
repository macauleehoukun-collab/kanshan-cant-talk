import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ease, spring } from "./motion";
import { play } from "./sfx";
import { Ransom } from "./WordMenu";
import "./teachstage.css";

/**
 * 整屏选择构图（MOTION 第十一节）。用户 2026-11-26 晚："太抠了、只是文字、没有视觉冲击力、角色图太少"。
 * 讲课的说法卡（Lesson.tsx）最早这样做；摸底题、营地选词、报纸纠正都用这一个组件。
 *
 * 父组件用 <AnimatePresence> 包着它（show 时挂上，选完卸下 → 斜板压扁、立绘滑走）。
 * 自己挂到 document.body 上（portal），盖住场景和 HUD。
 */
export function ChoiceStage({
  hero,
  heroKey,
  flipHero = false,
  heroClass = "",
  title,
  en,
  ghost,
  count,
  sub,
  bubble,
  ask,
  onFold,
  foldLabel = "收起",
  label,
  look,
  children,
}: {
  /** 立绘图片地址（看山的姿势 / 来客 / 北极熊） */
  hero: string;
  /** 换姿势时用：key 变了立绘滑走再滑进来 */
  heroKey?: string;
  /** 原图朝左的立绘翻过来，让他朝着右边的选项 */
  flipHero?: boolean;
  /** 立绘比例特别的（比如燕鸥小姐偏宽）加个类调高度 */
  heroClass?: string;
  /** 巨型拼贴标题（2–3 个字最好） */
  title: string;
  /** 标题下的英文注脚 */
  en: string;
  /** 背景里巨大的描边英文 */
  ghost: string;
  /** 白底计数气泡（"第 1/6 题"） */
  count?: ReactNode;
  /** 标题下一行小字（课名、来客名） */
  sub?: string;
  /** 角色说的话（漫画气泡）：who + 一句 */
  bubble?: { who: string; text: ReactNode } | null;
  /** 橙色问句条 */
  ask?: ReactNode;
  /** 右上"收起"；不给就不显示（必须选的画面） */
  onFold?: () => void;
  foldLabel?: string;
  /** 读屏用 */
  label: string;
  /** 换构图 / 换配色（teachstage.css 末尾）：相邻的画面挑不一样的，免得每个选项屏都一个样 */
  look?: "mirror" | "poster" | "paper" | "sun" | "dusk" | "ice" | "ember";
  /** 右列：选项卡、按钮 */
  children: ReactNode;
}) {
  const wide = useLandscape();
  const node = (
    <motion.div
      className={`tcs${wide ? "" : " narrow"}${look ? ` look-${look}` : ""}`}
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 1, transition: { duration: 0.28 } }}
      role="dialog"
      aria-label={label}
    >
      <motion.div className="tcs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.24, delay: 0.04 } }} />
      <motion.i className="tcs-slab" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} exit={{ scaleY: 0, transition: { duration: 0.22, ease: ease.in } }} transition={{ duration: 0.45, ease: ease.out }} />
      <motion.i className="tcs-stripe" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} exit={{ scaleX: 0, transition: { duration: 0.18 } }} transition={{ duration: 0.5, ease: ease.out, delay: 0.12 }} />
      <motion.b className="tcs-ghost" aria-hidden initial={{ x: 120, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 80, opacity: 0, transition: { duration: 0.16, ease: ease.in } }} transition={{ ...spring.swing, delay: 0.1 }}>
        {ghost}
      </motion.b>
      <AnimatePresence mode="popLayout">
        <motion.img
          key={heroKey ?? hero}
          className={`tcs-hero${flipHero ? " flip" : ""} ${heroClass}`}
          src={hero}
          alt=""
          draggable={false}
          initial={{ x: -160, opacity: 0, rotate: -6 }}
          animate={{ x: 0, opacity: 1, rotate: -2 }}
          exit={{ x: -120, opacity: 0, transition: { duration: 0.2, ease: ease.in } }}
          transition={{ ...spring.swing, delay: 0.08 }}
        />
      </AnimatePresence>
      <motion.header className="tcs-title" initial={{ x: -60, opacity: 0, rotate: -8 }} animate={{ x: 0, opacity: 1, rotate: -4 }} exit={{ x: -60, opacity: 0, transition: { duration: 0.16, ease: ease.in } }} transition={{ ...spring.pop, delay: 0.14 }}>
        <Ransom text={title} />
        <em>{en}</em>
        {count && <span className="tcs-count slant">{count}</span>}
        {sub && <small className="tcs-lesson">{sub}</small>}
      </motion.header>
      {onFold && (
        <button type="button" className="tcs-fold slant" onClick={onFold}>
          {foldLabel}
        </button>
      )}
      {/* 关的时候右列（气泡、选项）跟着一起滑走，不能整列停在那儿等整块消失 */}
      <motion.div className="tcs-side" exit={{ x: 70, opacity: 0, transition: { duration: 0.18, ease: ease.in } }}>
        {bubble && (
          <motion.div
            key={typeof bubble.text === "string" ? bubble.text : undefined}
            className="tcs-bubble"
            initial={{ scale: 0.4, opacity: 0, rotate: 8 }}
            animate={{ scale: 1, opacity: 1, rotate: -2 }}
            exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.15 } }}
            transition={{ ...spring.pop, delay: 0.22 }}
          >
            <small>{bubble.who}</small>
            <p>{bubble.text}</p>
          </motion.div>
        )}
        {ask && <div className="tcs-ask slant">{ask}</div>}
        {children}
      </motion.div>
    </motion.div>
  );
  return createPortal(node, document.body);
}

export type StageItem = {
  key: string;
  text: ReactNode;
  /** 正文下的小字（罗马音） */
  sub?: ReactNode;
  /** sel 选了还没交；right / wrong 判完；out 划掉 */
  state?: "sel" | "right" | "wrong" | "out";
  disabled?: boolean;
  /** 盖在卡上的章（"说不通"、"对了"） */
  stamp?: string;
  /** 锁着的门：能看见，走不过去 */
  lock?: boolean;
};

/**
 * 大号选项卡：巨型斜体 No·N、一张比一张往右挪、角度各不相同；
 * 焦点卡变白、背后一块橙色斜板在卡间滑、挂"选这张"。键盘 1–9 直接选。
 */
export function StageCards({
  items,
  onPick,
  keys = true,
  pickLabel = "选这张",
  id,
  words = false,
}: {
  items: StageItem[];
  onPick: (key: string) => void;
  keys?: boolean;
  pickLabel?: string;
  id: string;
  /** 选项是单词（短）：卡矮一点、字大很多 */
  words?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [dealt, setDealt] = useState(false);
  useEffect(() => {
    setHover(null);
    setDealt(false);
    const t = setTimeout(() => setDealt(true), 700);
    return () => clearTimeout(t);
  }, [id]);
  const cb = useRef(onPick);
  cb.current = onPick;
  const list = useRef(items);
  list.current = items;
  useEffect(() => {
    if (!keys) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const n = Number(e.key);
      if (!n || n > list.current.length) return;
      const it = list.current[n - 1];
      if (it && !it.disabled && it.state !== "out") {
        play("tap");
        cb.current(it.key);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [keys]);
  const selIdx = items.findIndex((x) => x.state === "sel");
  return (
    <div className={`tcs-cards${words ? " words" : ""}`} onMouseLeave={() => setHover(null)}>
      {items.map((o, i) => {
        const focus = hover ?? selIdx;
        const isFocus = focus === i && o.state !== "out" && !o.disabled;
        const rot = [-4, -1.5, -5, -2.5, -3.5, -1][i % 6];
        const st = o.state ?? "";
        return (
          <motion.button
            key={`${id}-${o.key}`}
            type="button"
            className={`tcs-card ${st}${o.lock ? " lock" : ""}${isFocus || o.state === "sel" ? " focus" : ""}`}
            style={{ ["--i" as string]: i }}
            disabled={o.disabled || o.state === "out"}
            onClick={() => {
              play("tap");
              onPick(o.key);
            }}
            onMouseEnter={() => o.state !== "out" && !o.disabled && setHover(i)}
            onFocus={() => o.state !== "out" && setHover(i)}
            initial={{ x: 260, opacity: 0, rotate: rot - 10 }}
            animate={
              o.state === "out" || o.state === "wrong"
                ? { x: [0, -10, 10, -5, 0], opacity: 1, rotate: rot - 2, scale: 0.94 }
                : isFocus || o.state === "right"
                  ? { x: -14, opacity: 1, rotate: rot + 2, scale: 1.06 }
                  : { x: 0, opacity: 1, rotate: rot, scale: 1 }
            }
            whileTap={!o.disabled ? { scale: 0.96 } : undefined}
            transition={{ ...spring.pop, delay: dealt ? 0 : 0.28 + i * 0.08 }}
          >
            {(isFocus || o.state === "sel") && <motion.i className="tcs-hl" layoutId={`tcs-hl-${id.split(":")[0]}`} transition={spring.swing} aria-hidden />}
            {isFocus && !o.state && (
              <motion.span className="tcs-select slant" layoutId={`tcs-select-${id.split(":")[0]}`} transition={spring.swing}>
                {pickLabel}
              </motion.span>
            )}
            <i className="tcs-no">
              <small>No·</small>
              {i + 1}
            </i>
            <span className="tcs-text">
              {o.text}
              {o.sub && <small className="tcs-sub">{o.sub}</small>}
            </span>
            {o.lock && (
              <i className="tcs-lock" aria-label="锁着">
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                  <rect x="5" y="10.5" width="14" height="10" rx="1.5" fill="currentColor" />
                  <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.6" />
                </svg>
              </i>
            )}
            {o.stamp && (
              <motion.em className="tcs-stamp" initial={{ opacity: 0, scale: 2.2, rotate: -24 }} animate={{ opacity: 1, scale: 1, rotate: -10 }} transition={spring.pop}>
                {o.stamp}
              </motion.em>
            )}
          </motion.button>
        );
      })}
    </div>
  );
}

/** 横屏且够宽用左右构图；竖屏（手机、竖着拿的平板）用上下构图 */
export function useLandscape() {
  const q = "(min-width: 761px) and (min-aspect-ratio: 1/1)";
  const [w, setW] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setW(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return w;
}
