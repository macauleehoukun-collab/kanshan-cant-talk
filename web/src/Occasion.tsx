import { motion } from "motion/react";
import { useRef, useState } from "react";
import { api, type OccasionEvent, type OccasionReply } from "./api";
import { spring } from "./motion";
import { play } from "./sfx";
import { ChoiceStage, StageCards } from "./Stage";
import "./occasion.css";

/**
 * 一年里的几个日子（计划书 17）：看山的生日（4/1）、燕鸥小姐夏末来访、你的生日。
 * 进冰屋时如果今天是这样的日子，整屏构图（ChoiceStage）：大立绘 + 巨型标题 + 他说的话 + 你的选择。
 * 选完：立绘换成对应的姿势，他（和燕鸥小姐）说一句，信寄到信箱。
 * preview（评委 / 调试从日历点"提前看看"）：照样走一遍，但不记、不寄信。
 */
export default function Occasion({ ev, onClose }: { ev: OccasionEvent; onClose: (letters: number) => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<OccasionReply | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const tern = ev.kind === "tern_visit";
  const needWrite = !!ev.write && pick === ev.write;

  async function send(key: string) {
    if (busy || res) return;
    if (ev.write && key === ev.write && text.trim().length < 2) {
      setPick(key);
      setTimeout(() => {
        const el = ta.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        const side = el.closest(".tcs-side");
        if (side) side.scrollTo({ top: side.scrollHeight, behavior: "smooth" });
      }, 120);
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const r = await api.occasionAnswer(ev.kind, key, key === ev.write ? text.trim() : null, ev.preview);
      if (r.crisis) {
        setNote(r.crisis);
        return;
      }
      play("chime");
      setPick(key);
      setRes(r);
    } catch (e) {
      setNote((e as Error & { detail?: string }).detail || "风有点大，等一下再试。");
    } finally {
      setBusy(false);
    }
  }

  // 结果出来以后：看山的日子换他的姿势；燕鸥小姐来访时立绘还是她（他说完她回一句）
  const hero = res && !tern ? `/kanshan/pose/${res.pose}.webp` : ev.hero;
  const heroClass = res && !tern ? (res.pose === "aha" ? "p-aha" : "") : (ev.heroClass ?? "");
  // 气泡永远是看山说的；燕鸥小姐的回答跟在下面（读的顺序：他先说、她再回）
  const bubble = res ? { who: "看山", text: res.reply } : { who: "看山", text: <>{ev.lines.map((l, i) => <span key={i} className="oc-line">{l}</span>)}</> };

  return (
    <ChoiceStage
      hero={hero}
      heroKey={hero}
      heroClass={heroClass}
      title={ev.title}
      en={ev.en}
      ghost={ev.ghost}
      count={<>{ev.count}{ev.preview && " · 提前看看"}</>}
      bubble={bubble}
      ask={res ? undefined : ev.ask}
      onFold={res ? undefined : () => onClose(0)}
      foldLabel="等一下"
      label={ev.title}
    >
      {ev.card && !res && (
        <motion.div className="tcs-quote oc-card" initial={{ rotate: 6, y: 30, opacity: 0 }} animate={{ rotate: -2.5, y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.4 }}>
          <small>看山写的卡片</small>
          <b>{ev.card}</b>
        </motion.div>
      )}
      {!res && (
        <div className="oc-picks">
        <StageCards
          id={`oc-${ev.kind}`}
          items={ev.options.map((o) => ({ key: o.key, text: o.text, sub: o.sub, state: pick === o.key ? ("sel" as const) : undefined, disabled: busy }))}
          onPick={send}
          pickLabel={tern ? "先说这个" : "就这个"}
        />
        </div>
      )}
      {needWrite && !res && (
        <div className="oc-write">
          <textarea
            ref={ta}
            value={text}
            maxLength={60}
            rows={2}
            placeholder="写一句话给他（他会抄在本子第一页）"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(ev.write!);
              }
            }}
          />
          <button type="button" className="oc-send slant" disabled={text.trim().length < 2 || busy} onClick={() => send(ev.write!)}>
            送给他
          </button>
        </div>
      )}
      {note && <p className="oc-note">{note}</p>}
      {res && (
        <motion.div className="oc-after" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.3 }}>
          {tern && res.tern && (
            <p className="oc-said">
              <small>燕鸥小姐</small>
              {res.tern}
            </p>
          )}
          {res.quote && (
            <p className="oc-said">
              <small>你写给他的</small>「{res.quote}」
            </p>
          )}
          <p className="oc-mail">{res.letters > 0 ? `信箱里多了 ${res.letters} 封信。` : ev.preview ? "这是提前看看，没有记下来，也不会寄信。" : ""}</p>
          <button type="button" className="oc-done slant" onClick={() => onClose(res.letters)} autoFocus>
            收好
          </button>
        </motion.div>
      )}
    </ChoiceStage>
  );
}
