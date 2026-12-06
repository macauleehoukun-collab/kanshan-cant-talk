import { motion, useMotionValueEvent, type MotionValue } from "motion/react";
import { useMemo, useState } from "react";
import { lerp, popIn } from "./motion";

import { motionValue } from "motion/react";
const FALLBACK = motionValue(0);

// 不能放在行首 / 行尾的标点
const CLOSE = new Set(Array.from("。，、．！？；：…）」』”’》〉】,.!?;:)~～—"));
const OPEN = new Set(Array.from("（「『“‘《〈【("));

/**
 * 逐字出现的台词。整句话一开始就排好版（还没出现的字是透明的），
 * 所以出字的时候不会换行跳动、也不会因为居中而左右挪；每个字从下面利落地弹上来。
 */
export default function TypeLine({
  text,
  revealed,
  className,
}: {
  text: string;
  /** 出到第几个字。传 MotionValue 时只有这一行跟着重画，外面的大组件不用每出一个字就整个重渲染（手机上很卡） */
  revealed: number | MotionValue<number>;
  className?: string;
}) {
  const mv = typeof revealed === "number" ? null : revealed;
  const [live, setLive] = useState(() => (mv ? mv.get() : 0));
  useMotionValueEvent(mv ?? FALLBACK, "change", (v) => mv && setLive(v));
  const shown = mv ? live : (revealed as number);
  // 英文单词整体不断行；中文一字一块
  const tokens = useMemo(() => {
    const out: { word: boolean; chars: { c: string; i: number }[]; open: boolean }[] = [];
    let i = 0;
    for (const t of text.match(/[A-Za-z0-9'’\-]+|\s+|./gsu) ?? []) {
      const chars = Array.from(t).map((c) => ({ c, i: i++ }));
      const prev = out[out.length - 1];
      // 每个字是独立的 inline-block，浏览器的"标点不放行首"就失效了：
      // 句号逗号这类贴在前一个字后面，左括号左引号贴在后一个字前面，绑成一块一起换行
      const glueToPrev = CLOSE.has(t) && prev && !/^\s/.test(prev.chars[0].c);
      const glueToNext = prev && prev.open;
      if (glueToPrev || glueToNext) {
        prev.chars.push(...chars);
        prev.word = true;
        prev.open = OPEN.has(t);
      } else {
        out.push({ word: chars.length > 1, chars, open: OPEN.has(t) });
      }
    }
    return out;
  }, [text]);

  const ch = ({ c, i }: { c: string; i: number }) => (
    <motion.span
      key={i}
      className="ch"
      aria-hidden
      initial={popIn.hidden}
      animate={i < shown ? popIn.shown : popIn.hidden}
      transition={lerp(0.32)}
    >
      {c}
    </motion.span>
  );

  return (
    <p className={className} aria-label={text}>
      {tokens.map((t, k) =>
        t.word ? (
          <span key={k} className="word">
            {t.chars.map(ch)}
          </span>
        ) : (
          t.chars.map(ch)
        ),
      )}
    </p>
  );
}
