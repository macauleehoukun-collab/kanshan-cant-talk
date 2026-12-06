import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { spring } from "./motion";
import { play } from "./sfx";
import "./wordmenu.css";

/**
 * 设置这类"一行一个选项"的界面（用户 2026-11-26：选项多的界面参考 01_UI动效短片；设置短片是这一类的原型）。
 * 学设置短片的版式：一列斜切的行，每行"标签 ‹ 值 ›"；焦点所在的那行放大、描一圈橙边、值变成橙色块；
 * 整列跟着焦点一起滑一点（不是逐项动画）；左右切值时，值从切换的方向滑进来。
 * 下面一块小卡写"这一行是干什么的"，跟着焦点换（和 WordMenu 的说明卡同一种）。
 * 键盘：↑↓ 换行，←→ 改值，回车按下按钮 / 进输入框。鼠标：移上去就是焦点，点 ‹ › 改值。
 */
export type RowSpec =
  | { kind: "pick"; key: string; label: string; en?: string; value: string; options: { key: string; name: string }[]; onChange: (k: string) => void; note?: ReactNode; tone?: "demo" }
  | { kind: "text"; key: string; label: string; en?: string; value: string; max?: number; onCommit: (v: string) => void; note?: ReactNode }
  | { kind: "act"; key: string; label: string; en?: string; act: string; onAct: () => void; note?: ReactNode; tone?: "demo" | "danger" };

export default function Rows({ rows, active = true }: { rows: RowSpec[]; active?: boolean }) {
  const [at, setAt] = useState(0);
  const [dir, setDir] = useState(1);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const cur = rows[Math.min(at, rows.length - 1)];

  function shift(r: RowSpec, d: number) {
    if (r.kind !== "pick") return;
    const i = r.options.findIndex((o) => o.key === r.value);
    const n = r.options[(i + d + r.options.length) % r.options.length];
    setDir(d);
    play("tap");
    r.onChange(n.key);
  }

  useEffect(() => {
    if (!active) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) {
        if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") (t as HTMLInputElement).blur();
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setAt((i) => {
          const j = Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
          if (j !== i) play("tap");
          return j;
        });
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && cur) {
        e.preventDefault();
        shift(cur, e.key === "ArrowRight" ? 1 : -1);
      } else if (e.key === "Enter" && cur) {
        if (cur.kind === "act") {
          play("select");
          cur.onAct();
        } else if (cur.kind === "text") {
          e.preventDefault();
          inputs.current[cur.key]?.focus();
        }
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  return (
    <div className="rw">
      <motion.ol className="rw-list" animate={{ y: -at * 6 }} transition={spring.morph}>
        {rows.map((r, i) => {
          const on = i === at;
          return (
            <motion.li
              key={r.key}
              className={`rw-row${on ? " on" : ""}${"tone" in r && r.tone ? ` ${r.tone}` : ""}`}
              onMouseEnter={() => i !== at && setAt(i)}
              onFocus={() => setAt(i)}
              animate={{ scale: on ? 1.045 : 1, x: on ? 10 : 0 }}
              transition={spring.pop}
            >
              <span className="rw-label">
                <b>{r.label}</b>
                {r.en && <small>{r.en}</small>}
              </span>
              {r.kind === "pick" && (
                <span className="rw-pick">
                  <button type="button" className="rw-arrow" aria-label={`${r.label}：上一个`} onClick={() => shift(r, -1)}>
                    <svg viewBox="0 0 12 12" aria-hidden>
                      <path d="M8 1.5 3.5 6 8 10.5" />
                    </svg>
                  </button>
                  <span className="rw-val" aria-live="polite">
                    <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                      <motion.i
                        key={r.value}
                        custom={dir}
                        variants={{
                          in: (d: number) => ({ x: d * 26, opacity: 0 }),
                          on: { x: 0, opacity: 1 },
                          out: (d: number) => ({ x: -d * 26, opacity: 0, transition: { duration: 0.12 } }),
                        }}
                        initial="in"
                        animate="on"
                        exit="out"
                        transition={spring.pop}
                      >
                        {r.options.find((o) => o.key === r.value)?.name ?? r.value}
                      </motion.i>
                    </AnimatePresence>
                  </span>
                  <button type="button" className="rw-arrow" aria-label={`${r.label}：下一个`} onClick={() => shift(r, 1)}>
                    <svg viewBox="0 0 12 12" aria-hidden>
                      <path d="M4 1.5 8.5 6 4 10.5" />
                    </svg>
                  </button>
                  <span className="rw-dots" aria-hidden>
                    {r.options.map((o) => (
                      <i key={o.key} className={o.key === r.value ? "on" : ""} />
                    ))}
                  </span>
                </span>
              )}
              {r.kind === "text" && (
                <input
                  ref={(el) => {
                    inputs.current[r.key] = el;
                  }}
                  className="rw-input"
                  defaultValue={r.value}
                  maxLength={r.max ?? 12}
                  aria-label={r.label}
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v && v !== r.value) r.onCommit(v);
                  }}
                />
              )}
              {r.kind === "act" && (
                <button
                  type="button"
                  className="rw-act"
                  onClick={() => {
                    play("select");
                    r.onAct();
                  }}
                >
                  {r.act}
                </button>
              )}
            </motion.li>
          );
        })}
      </motion.ol>
      <AnimatePresence mode="wait">
        {cur?.note && (
          <motion.div
            key={cur.key}
            className="rw-note"
            initial={{ x: 30, opacity: 0, rotate: 2 }}
            animate={{ x: 0, opacity: 1, rotate: 0.6 }}
            exit={{ x: -16, opacity: 0, transition: { duration: 0.1 } }}
            transition={spring.pop}
          >
            {cur.note}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
