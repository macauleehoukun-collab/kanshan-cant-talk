import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api, type MemeVisit } from "./api";
import { spring } from "./motion";
import { play } from "./sfx";
import { ChoiceStage, StageCards } from "./Stage";
import "./occasion.css";

/**
 * 外国狐问热梗（计划书 8.5）：Archie / Kon 在网上看到一个中文热梗，跑到冰屋圆窗外探头问你。
 * 你用自己的话讲 → 他用他那边的类比复述（带一处可爱的偏差）→ 你点出他哪里偏了 → 他用母语道谢，这次误会进误会博物馆。
 */
export default function Meme({ visit, onClose }: { visit: MemeVisit; onClose: (v: MemeVisit | null) => void }) {
  const [v, setV] = useState(visit);
  const [text, setText] = useState(visit.explain ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [later, setLater] = useState<string | null>(null);

  async function explain() {
    if (busy || text.trim().length < 4) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await api.memeExplain(v.id, text.trim());
      if (r.crisis) setNote(r.crisis);
      else if (r.later) setLater(r.line ?? "");
      else if (r.visit) {
        play("chime");
        setV(r.visit);
      }
    } catch (e) {
      setNote((e as Error & { detail?: string }).detail || "风太大，他没听清。再说一次？");
    } finally {
      setBusy(false);
    }
  }

  async function fix(i: number) {
    if (busy || v.status !== "retold") return;
    setBusy(true);
    try {
      const r = await api.memeFix(v.id, i);
      play(r.right ? "right" : "wrong");
      setV(r.visit);
    } catch {
      setNote("他没听清，再点一次。");
    } finally {
      setBusy(false);
    }
  }

  async function skip() {
    if (busy) return;
    try {
      const r = await api.memeSkip(v.id);
      setV(r.visit);
    } catch {
      onClose(null);
    }
  }

  const done = v.status === "fixed" || v.status === "skipped" || !!later;
  const said = (a: string, b: string) => (
    <>
      <span className="oc-line">{a}</span>
      <small className="mm-zh">{b}</small>
    </>
  );
  const bubble = later
    ? { who: v.name, text: later }
    : v.status === "asked"
      ? { who: v.name, text: busy ? "（他竖着耳朵认真听……）" : said(v.ask[0], v.ask[1]) }
      : v.status === "retold"
        ? { who: `${v.name} · 我是不是懂了？`, text: said(v.retell![0], v.retell![1]) }
        : { who: v.name, text: said(v.thanks![0], v.thanks![1]) };

  return (
    <ChoiceStage
      look="mirror"
      hero={v.img}
      title="热梗"
      en="WHAT DOES IT MEAN"
      ghost={v.meme}
      count={<>{v.name} 来问 · {v.lang_name}</>}
      sub={`「${v.meme}」`}
      bubble={bubble}
      ask={done ? undefined : v.status === "asked" ? `用你的话，给他讲讲「${v.meme}」` : "他哪里理解偏了？"}
      onFold={done ? undefined : () => onClose(v)}
      foldLabel="等一下"
      label={`${v.name} 来问热梗`}
    >
      {v.status === "asked" && !later && (
        <>
          {v.ref && (
            <motion.a
              className="tcs-quote mm-ref"
              href={v.ref.url}
              target="_blank"
              rel="noopener noreferrer"
              initial={{ rotate: 5, y: 20, opacity: 0 }}
              animate={{ rotate: -1.5, y: 0, opacity: 1 }}
              transition={{ ...spring.pop, delay: 0.4 }}
            >
              <small>{v.ref.by ? `知乎上 @${v.ref.by} 讲过` : "知乎上也有人问过"}</small>
              <b>{v.ref.title}</b>
            </motion.a>
          )}
          <div className="oc-write">
            <textarea
              value={text}
              maxLength={120}
              rows={3}
              placeholder="像跟朋友解释一样，随便讲"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  explain();
                }
              }}
            />
            <button type="button" className="oc-send slant" disabled={text.trim().length < 4 || busy} onClick={explain}>
              {busy ? "他在听" : "讲给他听"}
            </button>
          </div>
          <button type="button" className="mm-skip" onClick={skip} disabled={busy}>
            我也说不清
          </button>
        </>
      )}
      {v.status === "retold" && v.options && (
        <StageCards
          id={`meme-${v.id}`}
          items={v.options.map((o, i) => ({ key: String(i), text: o.t, state: o.crossed ? ("out" as const) : undefined, stamp: o.crossed ? "不是这里" : undefined, disabled: busy }))}
          onPick={(k) => fix(Number(k))}
          pickLabel="就是这里"
        />
      )}
      {note && <p className="oc-note">{note}</p>}
      {done && (
        <motion.div className="oc-after" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.3 }}>
          {v.status === "fixed" && v.explain && (
            <p className="oc-said">
              <small>你是这么讲的</small>「{v.explain}」
            </p>
          )}
          {v.status === "fixed" && <p className="oc-mail">这次误会进了误会博物馆（地板上的活板门）。</p>}
          <button type="button" className="oc-done slant" onClick={() => onClose(null)} autoFocus>
            {v.status === "fixed" ? (v.lang === "ja" ? "またね！" : "See you!") : "好"}
          </button>
        </motion.div>
      )}
    </ChoiceStage>
  );
}

/** 圆窗外探头的外国狐：只露在窗洞里（圆形裁切），轻轻晃；标签在窗外 */
export function MemePeek({ cx, cy, r, visit, onOpen }: { cx: number; cy: number; r: number; visit: MemeVisit; onOpen: () => void }) {
  // 手机竖屏上圆窗贴着屏幕右边，标签放右边会被裁掉：出了屏就挪到窗的左边
  const tag = useRef<HTMLSpanElement>(null);
  const hole = useRef<HTMLDivElement>(null);
  const [flip, setFlip] = useState(false);
  useEffect(() => {
    const chk = () => {
      if (!tag.current || !hole.current) return;
      const h = hole.current.getBoundingClientRect();
      // 没挪时标签从窗心往右 0.55r 开始（h.width = 2r，已含场景缩放）
      // 标签自己在弹出动画里（scale），用 offsetWidth 乘场景缩放
      const k = h.width / (2 * r);
      setFlip(h.left + h.width * 0.775 + tag.current.offsetWidth * k > innerWidth - 6);
    };
    const t = setTimeout(chk, 2200);
    window.addEventListener("resize", chk);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", chk);
    };
  }, [r]);
  return (
    <>
      <div ref={hole} className="mm-peek" style={{ left: cx - r, top: cy - r, width: r * 2, height: r * 2 }}>
        <motion.button
          type="button"
          className="mm-peek-fox"
          style={{ width: r * 0.95 }}
          onClick={() => {
            play("open");
            onOpen();
          }}
          aria-label={`${visit.name} 在窗外，想问你一个热梗`}
          initial={{ x: r * 0.7, rotate: 18 }}
          animate={{ x: 0, rotate: [-8, -3, -8] }}
          transition={{ x: { ...spring.swing, delay: 1.2 }, rotate: { duration: 2.6, repeat: Infinity, ease: "easeInOut" } }}
        >
          <img src={visit.peek} alt="" draggable={false} />
        </motion.button>
      </div>
      <motion.span
        ref={tag}
        className="mm-peek-tag slant"
        style={flip ? { right: `calc(100% - ${cx - r * 0.55}px)`, top: cy - r * 0.95 } : { left: cx + r * 0.55, top: cy - r * 0.95 }}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ ...spring.pop, delay: 1.8 }}
      >
        {visit.name} 在窗外
      </motion.span>
    </>
  );
}
