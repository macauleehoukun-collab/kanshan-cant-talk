import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api, type KinChat } from "./api";
import { spring } from "./motion";
import { play } from "./sfx";
import "./kin.css";

/** 别人家的看山：街上那张同样的看山，翻过来朝左，围一条知乎橙的围巾（自己家的没有围巾） */
export function KinSprite({ pose = "wave", className = "" }: { pose?: "wave" | "think" | "walk_a"; className?: string }) {
  return (
    <span className={`kin-sprite ${className}`}>
      <img src={`/street/ks_${pose}.webp`} alt="" draggable={false} />
      <svg viewBox="0 0 395 520" aria-hidden>
        {/* 围巾：脖子上一圈 + 垂下来的一截，平面色块 + 深色描边 */}
        <path d="M92 236 C150 262 250 262 318 228 L326 262 C252 300 150 300 86 270 Z" fill="#f77a31" stroke="#0b1254" strokeWidth="9" strokeLinejoin="round" />
        <path d="M118 270 L98 352 L134 358 L150 280 Z" fill="#f77a31" stroke="#0b1254" strokeWidth="9" strokeLinejoin="round" />
        <path d="M104 334 L130 338" stroke="#0b1254" strokeWidth="6" strokeLinecap="round" />
      </svg>
    </span>
  );
}

type Props = {
  host: { id: number; label: string; stage: string; height: number };
  onClose: () => void;
  onLearn: (track: string | null) => void;
};

/** 停下来聊一会儿：两只看山的一小段话 → 互送东西 → 他带回来一样你没教过的 → 托他带句话 */
export default function KinTalk({ host, onClose, onLearn }: Props) {
  const [chat, setChat] = useState<KinChat | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const [note, setNote] = useState("");
  const [noteErr, setNoteErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let live = true;
    api
      .kinChat(host.id)
      .then((c) => live && setChat(c))
      .catch((e: Error & { detail?: string }) => live && setErr(e.detail || "他好像有点害羞，先走了。"));
    return () => {
      live = false;
    };
  }, [host.id]);

  // 一句一句冒出来
  const total = chat?.lines.length ?? 0;
  useEffect(() => {
    if (!chat || shown >= total) return;
    const t = window.setTimeout(() => {
      setShown((n) => n + 1);
      play("tap");
    }, shown === 0 ? 500 : 1250);
    return () => clearTimeout(t);
  }, [chat, shown, total]);
  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [shown]);

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);

  const done = !!chat && shown >= total;
  const afterRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => afterRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 700);
    return () => clearTimeout(t);
  }, [done]);
  const talking = chat && !done ? chat.lines[Math.max(0, shown - 1)]?.who : null;

  async function sendNote() {
    if (!chat || busy || note.trim().length < 2) return;
    setBusy(true);
    setNoteErr(null);
    try {
      setChat(await api.kinNote(host.id, note));
      play("chime");
    } catch (e) {
      setNoteErr((e as Error & { detail?: string }).detail || "没带上，再试一次。");
    } finally {
      setBusy(false);
    }
  }
  async function learn() {
    if (!chat?.brought || busy) return;
    setBusy(true);
    try {
      const r = await api.kinLearn(chat.brought.id);
      play("open");
      onLearn(r.track);
    } catch {
      setBusy(false);
    }
  }

  return (
    <motion.div className="kin-stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }}>
      <motion.i className="kin-band a" initial={{ x: "-110%" }} animate={{ x: 0 }} transition={{ ...spring.swing, delay: 0.05 }} />
      <motion.i className="kin-band b" initial={{ x: "110%" }} animate={{ x: 0 }} transition={{ ...spring.swing, delay: 0.12 }} />
      <b className="kin-ghost" aria-hidden>
        串门
      </b>

      <header className="kin-head">
        <motion.span className="kin-tag" initial={{ y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.2 }}>
          串门 · 路上碰到的
        </motion.span>
        <motion.h2 initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.28 }}>
          {host.label}
        </motion.h2>
        <motion.small initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.45 }}>
          {host.stage} · {host.height} cm
        </motion.small>
        <button type="button" className="kin-close slant" onClick={onClose}>
          接着走
        </button>
      </header>

      {/* 两只看山：左边是你家的，右边是他（围巾） */}
      <motion.div className={`kin-me${talking === "me" ? " talk" : ""}`} initial={{ x: "-60%", opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.15 }}>
        <img src={`/street/ks_${chat ? "wave" : "think"}.webp`} alt="你家的看山" draggable={false} />
      </motion.div>
      <motion.div className={`kin-them${talking === "host" ? " talk" : ""}`} initial={{ x: "60%", opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.22 }}>
        <KinSprite pose={chat ? "wave" : "think"} />
      </motion.div>

      <section className="kin-talk">
        {!chat && !err && <p className="kin-wait">两只都有点害羞……</p>}
        {err && <p className="kin-wait">{err}</p>}
        <ol ref={listRef}>
          <AnimatePresence initial={false}>
            {chat?.lines.slice(0, shown).map((l, i) => (
              <motion.li
                key={i}
                className={l.who}
                initial={{ opacity: 0, y: 18, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={spring.pop}
              >
                {l.t}
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>

        <AnimatePresence>
          {done && chat && (
            <motion.div key="after" ref={afterRef} className="kin-after" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.swing, delay: 0.3 }}>
              <p className="kin-gifts">
                <span>
                  送出去 <b>{chat.gift_out}</b>
                </span>
                <span>
                  带回来 <b>{chat.gift_in}</b>
                </span>
              </p>
              {chat.brought && (
                <div className="kin-brought">
                  <small>
                    他学会的 · {chat.brought.subject}
                  </small>
                  <b>「{chat.brought.title}」</b>
                  <p className="kin-ask">{chat.ask || "……这个，你会吗。"}</p>
                  <div className="kin-act">
                    <button type="button" className="kin-go slant" onClick={learn} disabled={busy}>
                      去教他
                    </button>
                  </div>
                </div>
              )}
              {chat.note ? (
                <p className="kin-noted">
                  托他带的话：「{chat.note}」<span>他回家会写进信里。</span>
                </p>
              ) : (
                <form
                  className="kin-note"
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendNote();
                  }}
                >
                  <input value={note} maxLength={30} placeholder="托他带一句话给他家里人" onChange={(e) => setNote(e.target.value)} />
                  <button type="submit" className="slant" disabled={busy || note.trim().length < 2}>
                    托他带去
                  </button>
                  {noteErr && <em>{noteErr}</em>}
                </form>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </motion.div>
  );
}
