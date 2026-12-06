import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { play } from "./sfx";

/**
 * 按住说话（STRATEGY 第三节第 5 条）：输入框右边一个麦克风。
 * 按住说，说的话一边识别一边写进输入框；松开就发出去（像发语音）。点一下也行：再点一下停。
 * 用的是浏览器自带的语音识别（Web Speech API，Chrome / Edge / Safari 有）；没有的浏览器不显示这个按钮。
 * 识别不到声音、没给麦克风权限：输入框保持原样，按钮上说一句人话。
 */

type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function makeRec(): Rec | null {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return C ? new C() : null;
}

export const canListen = typeof window !== "undefined" && !!((window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);

export default function Mic({
  value,
  onChange,
  onDone,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  /** 松开 / 说完了：有内容就发出去 */
  onDone: (v: string) => void;
  disabled?: boolean;
}) {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);
  const prefix = useRef("");
  const text = useRef("");
  const held = useRef(false);
  const startedAt = useRef(0);

  useEffect(() => () => rec.current?.abort(), []);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 2600);
    return () => clearTimeout(t);
  }, [note]);

  if (!canListen) return null;

  function start() {
    if (on || disabled) return;
    const r = makeRec();
    if (!r) return;
    r.lang = "zh-CN";
    r.interimResults = true;
    r.continuous = true;
    prefix.current = value ? value.replace(/\s+$/, "") + (value.trim() ? "，" : "") : "";
    text.current = value;
    r.onresult = (e) => {
      let s = "";
      for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript;
      text.current = prefix.current + s;
      onChange(text.current);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setNote("要先允许用麦克风");
      else if (e.error === "no-speech") setNote("没听见，再说一次？");
      else if (e.error !== "aborted") setNote("没听清，再说一次？");
    };
    r.onend = () => {
      setOn(false);
      rec.current = null;
      const v = text.current.trim();
      // 这一次真的说了话（不只是原来框里的字）才发
      if (v && v !== prefix.current.replace(/，$/, "").trim()) onDone(v);
    };
    rec.current = r;
    try {
      r.start();
      setOn(true);
      startedAt.current = Date.now();
      play("tap");
    } catch {
      setNote("麦克风这会儿用不了");
    }
  }
  function stop() {
    rec.current?.stop();
  }

  return (
    <span className="mic-wrap">
      <motion.button
        type="button"
        className={`mic${on ? " on" : ""}`}
        disabled={disabled}
        aria-label={on ? "说完了" : "按住说话"}
        aria-pressed={on}
        title="按住说话，松开就发（用浏览器自带的语音识别）"
        // 按住说：按下开始，松开结束；按得很短（< 0.35 秒）当成"点一下"，保持在听，再点一下停
        onPointerDown={(e) => {
          e.preventDefault();
          held.current = true;
          if (on) stop();
          else start();
        }}
        onPointerUp={() => {
          if (!held.current) return;
          held.current = false;
          if (on && Date.now() - startedAt.current > 350) stop();
        }}
        onPointerLeave={() => {
          if (held.current && on && Date.now() - startedAt.current > 350) stop();
          held.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (on) stop();
            else start();
          }
        }}
        whileTap={{ scale: 0.9 }}
      >
        <svg viewBox="0 0 20 20" aria-hidden>
          <rect x="7" y="2.5" width="6" height="10" rx="3" />
          <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" />
        </svg>
        {on && <i className="mic-pulse" aria-hidden />}
      </motion.button>
      <AnimatePresence>
        {(on || note) && (
          <motion.span key={on ? "on" : note} className="mic-tip slant" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {on ? "在听……松开就发" : note}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
