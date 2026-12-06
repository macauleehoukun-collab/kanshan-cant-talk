import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ease, spring } from "./motion";
import { play } from "./sfx";
import "./wordmenu.css";

/**
 * 选项很多的文字界面（用户 2026-11-26："多个文字选项的画面请全部以 01_UI动效短片 为参考"）。
 * 学的是参考短片的版式和手感，不是它的美术（红黑黄 → 知乎蓝 + 知乎橙 + 冰）：
 * - 「睡前做点什么？REST」：一句小问话 + 一个拼贴大字；选项是**斜着排、角度各不相同的大字**（中文大、英文注脚压在下面）。
 * - 主菜单：选中项被一条斜切的高光**扫过去**（这里是同一条白色斜块在选项之间滑动 = layoutId，整列跟着一起动）。
 * - 选卡界面：右边一块小卡写"这个选项会怎样"，跟着焦点换；左上角"01 / 03"计数标签。
 * - 进场：一条斜色带从左边扫进来，选项错开一点点从右边甩进来（快、带一点回弹）。
 * 键盘：↑↓（←→ 也行）换焦点，回车选；鼠标移上去就是焦点，点一下就选。
 */
export type WordItem = { key: string; zh: string; en: string; note?: ReactNode; badge?: string; disabled?: boolean };

const ROT = [-9, -3.5, -11, -5.5, -8];
const OFF = [0, 2.4, 0.7, 3.1, 1.4]; // em：之字形错开

export default function WordMenu({
  ask,
  title,
  items,
  onPick,
  busyKey,
  foot,
  active = true,
}: {
  ask: string;
  title: string;
  items: WordItem[];
  onPick: (key: string) => void;
  busyKey?: string | null;
  foot?: ReactNode;
  active?: boolean;
}) {
  const [at, setAt] = useState(() => Math.max(0, items.findIndex((x) => !x.disabled)));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const busy = !!busyKey;

  useEffect(() => {
    if (!active || busy) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
      if (step) {
        e.preventDefault();
        setAt((i) => {
          let j = i;
          for (let n = 0; n < items.length; n++) {
            j = (j + step + items.length) % items.length;
            if (!items[j].disabled) break;
          }
          if (j !== i) play("tap");
          refs.current[j]?.focus({ preventScroll: true });
          return j;
        });
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [active, busy, items]);

  const cur = items[at];
  return (
    <motion.section
      className={`wm${busy ? " busy" : ""}`}
      // 选完一项：整块往左甩出去，给接下来的东西（加载的环 / 汤面卡）让位，不硬切
      exit={{ opacity: 0, x: -80, skewX: -8, transition: { duration: 0.24, ease: ease.in } }}
    >
      <motion.div className="wm-band" aria-hidden initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.42, ease: ease.out }}>
        <i />
      </motion.div>

      <header className="wm-head">
        <motion.p className="wm-ask" initial={{ x: -40, opacity: 0, rotate: -6 }} animate={{ x: 0, opacity: 1, rotate: -3 }} transition={{ ...spring.pop, delay: 0.12 }}>
          {ask}
        </motion.p>
        <Ransom text={title} />
      </header>

      <div className="wm-body">
        <ol className="wm-list" role="listbox" aria-label={ask}>
          {items.map((x, i) => {
            const on = i === at;
            const picked = busyKey === x.key;
            return (
              <motion.li
                key={x.key}
                style={{ marginLeft: `${OFF[i % OFF.length]}em` }}
                initial={{ x: 120, opacity: 0, rotate: ROT[i % ROT.length] - 14 }}
                animate={{ x: 0, opacity: busy && !picked ? 0.35 : 1, rotate: ROT[i % ROT.length], scale: on ? 1.1 : 1 }}
                transition={{ ...spring.pop, delay: 0.18 + i * 0.06 }}
              >
                <button
                  ref={(el) => {
                    refs.current[i] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={`wm-it${on ? " on" : ""}${picked ? " picked" : ""}`}
                  disabled={x.disabled || busy}
                  onMouseEnter={() => {
                    if (!x.disabled && !busy && at !== i) {
                      setAt(i);
                      play("tap");
                    }
                  }}
                  onFocus={() => !x.disabled && setAt(i)}
                  onClick={() => {
                    // 触屏 / 直接点：没有 hover，先把"当前项"挪过来，右边的说明卡才跟得上
                    setAt(i);
                    play("select");
                    onPick(x.key);
                  }}
                >
                  {on && <motion.span layoutId="wm-hl" className="wm-hl" transition={{ type: "spring", stiffness: 520, damping: 34 }} aria-hidden />}
                  <span className="wm-zh">{x.zh}</span>
                  <span className="wm-en">{picked ? "……" : x.en}</span>
                  {x.badge && <small className="wm-badge">{x.badge}</small>}
                </button>
              </motion.li>
            );
          })}
        </ol>

        <AnimatePresence mode="wait">
          {cur?.note && (
            <motion.aside
              key={cur.key}
              className="wm-note"
              initial={{ x: 40, opacity: 0, rotate: 4 }}
              animate={{ x: 0, opacity: 1, rotate: 1.5 }}
              exit={{ x: -20, opacity: 0, transition: { duration: 0.12, ease: ease.in } }}
              transition={spring.pop}
            >
              <span className="wm-count">
                {String(at + 1).padStart(2, "0")}
                <small> / {String(items.length).padStart(2, "0")}</small>
              </span>
              <b>{cur.zh}</b>
              <div>{cur.note}</div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {foot && (
        <motion.div className="wm-foot" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.swing, delay: 0.5 }}>
          {foot}
        </motion.div>
      )}
    </motion.section>
  );
}

/** 拼贴大字（参考短片里的 REST / DATA）：每个字大小、角度、颜色都不一样，有的压在色块上 */
export function Ransom({ text }: { text: string }) {
  return (
    <h2 className="wm-ransom" aria-label={text}>
      {[...text].map((ch, i) => (
        <motion.span
          key={i}
          aria-hidden
          className={`r${i % 3}`}
          initial={{ y: -50, opacity: 0, rotate: i % 2 ? 30 : -30 }}
          animate={{ y: 0, opacity: 1, rotate: [-6, 5, -3, 8][i % 4] }}
          transition={{ ...spring.pop, delay: 0.08 + i * 0.05 }}
        >
          {ch}
        </motion.span>
      ))}
    </h2>
  );
}

/**
 * 导入剧本 / 导入一碗汤：贴文字或者传 .txt / .json。
 * 版式跟着参考短片的"存档条目卡"：斜切的大卡、左上角一个拼贴大字、下面一行双色块按钮（取消 / 确定）。
 */
export function ImportSheet({
  title,
  lead,
  sample,
  okText,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  title: string;
  lead: string;
  sample: string;
  okText: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [showSample, setShowSample] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setTimeout(() => taRef.current?.focus(), 350);
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onCancel]);

  function readFile(f: File | undefined) {
    setFileErr(null);
    if (!f) return;
    if (f.size > 200_000) {
      setFileErr("文件太大了。剧本贴文字就好，几千字以内。");
      return;
    }
    const r = new FileReader();
    r.onload = () => setText(String(r.result ?? "").slice(0, 8000));
    r.onerror = () => setFileErr("没读出来。换个文件，或者直接把文字贴进来。");
    r.readAsText(f, "utf-8");
  }

  return (
    <motion.div className="wm-sheet-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.2 } }}>
      <motion.form
        className="wm-sheet"
        initial={{ x: "-110%", rotate: -6 }}
        animate={{ x: 0, rotate: -1.5 }}
        exit={{ x: "110%", rotate: 4, transition: { duration: 0.24, ease: ease.in } }}
        transition={spring.swing}
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && !busy) onSubmit(text);
        }}
      >
        <Ransom text={title} />
        <p className="wm-lead">{lead}</p>
        <textarea
          ref={taRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={8000}
          rows={8}
          placeholder={sample}
          aria-label={title}
          disabled={busy}
        />
        <div className="wm-sheet-row">
          <label className="wm-file slant">
            <input type="file" accept=".txt,.json,.md,text/plain,application/json" onChange={(e) => readFile(e.target.files?.[0])} disabled={busy} />
            传一个文件
          </label>
          <button type="button" className="wm-link" onClick={() => setShowSample(!showSample)}>
            {showSample ? "收起写法" : "看看怎么写"}
          </button>
          <span className="wm-len">{text.length} 字</span>
        </div>
        <AnimatePresence>
          {showSample && (
            <motion.pre className="wm-sample" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
              {sample}
            </motion.pre>
          )}
        </AnimatePresence>
        {(error || fileErr) && <p className="wm-err">{fileErr ?? error}</p>}
        <div className="wm-two">
          <button type="button" className="no" onClick={onCancel} disabled={busy}>
            算了
          </button>
          <button type="submit" className="ok" disabled={busy || !text.trim()}>
            {busy ? "北极熊在读……" : okText}
          </button>
        </div>
      </motion.form>
    </motion.div>
  );
}

/** 把一桩案子 / 一碗汤复制成文字，发给朋友导入 */
export async function copyText(t: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = t;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** 复制成文字发给朋友：朋友在「带一碗来 / 导入剧本」里贴上就能玩 */
export function ShareBtn({ get, what }: { get: () => Promise<Record<string, unknown>>; what: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="soup-share">
      <button
        type="button"
        className="soup-other"
        onClick={async () => {
          try {
            const j = await get();
            const ok = await copyText(JSON.stringify(j, null, 1));
            setMsg(ok ? `复制好了。发给朋友，让 TA 贴进"导入"里，就能玩${what}。` : "没复制成功，浏览器不让。");
            play(ok ? "chime" : "wrong");
          } catch {
            setMsg("这会儿复制不了。");
          }
        }}
      >
        复制给朋友
      </button>
      {msg && <small>{msg}</small>}
    </span>
  );
}

/**
 * 一句话长的选项：存档短片那种一张张斜切条目卡（大号斜体 No·N + 一行字），
 * 焦点 / 悬停时整条变知乎橙、往右滑一下；之字形错开一点角度。键盘 1–9 直接选。
 * WordMenu 的大字只适合 2–5 个字的选项；一句话的选项一律用这个（MOTION 第九节）。
 * tone：light 放在白卡片上（远征、营地），dark 放在深色斜板上（报纸那种）。
 */
export type Entry = {
  key: string;
  text: ReactNode;
  /** 正文下面的小字（罗马音、注释） */
  sub?: ReactNode;
  /** sel 选中了还没提交；right / wrong 判完了；out 被划掉 */
  state?: "sel" | "right" | "wrong" | "out";
  disabled?: boolean;
  /** 条目右端的小字（"再点一下就选它"、"不对"） */
  tail?: ReactNode;
};

export function EntryCards({
  items,
  onPick,
  tone = "light",
  cols = 1,
  keys = true,
  className = "",
}: {
  items: Entry[];
  onPick: (key: string) => void;
  tone?: "light" | "dark";
  /** 两列：选项很短的时候（单词） */
  cols?: 1 | 2;
  /** 按 1–9 选（同一屏有两组时关掉一组） */
  keys?: boolean;
  className?: string;
}) {
  const cb = useRef(onPick);
  cb.current = onPick;
  const list = useRef(items);
  list.current = items;
  useEffect(() => {
    if (!keys) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const n = Number(e.key);
      if (!n || n > list.current.length) return;
      const it = list.current[n - 1];
      if (it && !it.disabled && it.state !== "out") cb.current(it.key);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [keys]);
  return (
    <ol className={`ec ec-${tone}${cols === 2 ? " ec-2" : ""} ${className}`}>
      {items.map((it, i) => (
        <motion.li
          key={it.key}
          initial={{ x: 50, opacity: 0, rotate: -3 }}
          animate={{ x: 0, opacity: it.state === "out" ? 0.55 : 1, rotate: i % 2 ? -0.8 : -1.8 }}
          transition={{ ...spring.pop, delay: 0.08 + i * 0.06 }}
        >
          <button
            type="button"
            className={it.state ?? ""}
            disabled={it.disabled || it.state === "out"}
            onClick={() => {
              play("tap");
              onPick(it.key);
            }}
          >
            <span className="ec-no">
              <small>No·</small>
              {i + 1}
            </span>
            <span className="ec-t">
              {it.text}
              {it.sub && <small>{it.sub}</small>}
            </span>
            {it.tail && <em>{it.tail}</em>}
          </button>
        </motion.li>
      ))}
    </ol>
  );
}
