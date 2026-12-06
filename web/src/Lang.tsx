import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useState } from "react";
import { api, type LangCard, type LangOverview, type Visitor } from "./api";
import { SpeakIcon, speak } from "./Camp";
import { coverR, irisClose, spring } from "./motion";
import { play } from "./sfx";
import "./lang.css";

/**
 * 词卡盒：冰屋地上的一个小木盒（docs/PLAN.md 2026-11-26：外语进远征，词卡单独成一种东西）。
 * 远征路上的朋友教看山说话，教完一组就送他一组词卡——都收在这里。
 * 按"谁送的"排：Archie、Kon、燕鸥小姐；还没见过的朋友，只画一个影子和"在哪儿扎营"。
 * 点一张卡：翻过来，朋友的声音念一遍（浏览器自带的语音合成）。
 */
const MEM: Record<string, string> = { fading: "有点模糊", faint: "快忘了" };
const HOW: Record<string, string> = { hinted: "看了提示", missed: "错过一次", revealed: "翻过卡" };
const WHERE: Record<string, string> = { lake: "冰湖", snowfield: "雪原", coast: "海边" };

export default function Lang({ onClose }: { onClose: () => void }) {
  const [ov, setOv] = useState<LangOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [flip, setFlip] = useState<string | null>(null);

  useEffect(() => {
    api.lang().then(setOv).catch(() => setErr("盒子有点卡，打不开。等一下再来。"));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const total = ov ? ov.vocab.en.length + ov.vocab.ja.length : 0;

  return (
    <>
      <Guide id="lang" when={!!ov} />
    <motion.div
      className="lg"
      initial={{ clipPath: "circle(0% at 70% 80%)" }}
      animate={{ clipPath: "circle(150% at 70% 80%)", transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(window.innerWidth * 0.7, window.innerHeight * 0.8)}px at 70% 80%)`, "circle(0px at 70% 80%)"], transition: irisClose }}
      transition={{ duration: 0.7, ease: [0.6, 0, 0.3, 1] }}
    >
      <div className="lg-bg" aria-hidden>
        <i className="b1" />
        <i className="b2" />
        <i className="b3" />
      </div>

      <div className="lg-hud">
        <motion.button
          className="to-menu slant"
          onClick={onClose}
          whileTap={{ scale: 0.92 }}
          initial={{ x: -30, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.4 }}
        >
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </motion.button>
        <motion.div className="lg-plate" initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.5 }}>
          <b className="slant">词卡盒</b>
          <span>{ov ? (total ? `他会说 ${total} 个外国词` : "还空着") : "……"}</span>
        </motion.div>
      </div>

      {/* 宽屏右边：教他说外国话的朋友 + 看山，大立绘（窄屏不显示） */}
      <div className="lg-cast" aria-hidden>
        <i className="lg-cast-word">WORDS</i>
        <motion.img
          className="lg-cast-friend"
          src="/visitors/archie_quiz.webp"
          alt=""
          draggable={false}
          initial={{ x: 120, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.35 }}
        />
        <motion.img
          className="lg-cast-me"
          src="/kanshan/pose/raise.webp"
          alt=""
          draggable={false}
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.5 }}
        />
      </div>

      <section className="lg-wall">
        {ov?.visitors.map((v, i) => (
          <VisitorRow key={v.id} v={v} i={i} flip={flip} setFlip={setFlip} tts={ov.langs} />
        ))}
        {ov && !total && <p className="lg-empty">远征路上有朋友在扎营。过了一章的第一关，去路边的帐篷看看。</p>}
      </section>
      {err && <p className="lg-err">{err}</p>}
    </motion.div>
    </>
  );
}

function VisitorRow({
  v,
  i,
  flip,
  setFlip,
  tts,
}: {
  v: Visitor;
  i: number;
  flip: string | null;
  setFlip: (s: string | null) => void;
  tts: LangOverview["langs"];
}) {
  const learned = v.decks.filter((d) => d.status === "learned");
  return (
    <motion.div
      className={`lg-row${v.met || learned.length ? "" : " stranger"}`}
      initial={{ opacity: 0, x: -40 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ ...spring.swing, delay: 0.3 + i * 0.08 }}
    >
      <div className="lg-who">
        <img src={v.img} alt="" draggable={false} />
        <div>
          <b>{v.met || learned.length ? v.name : "？"}</b>
          <small>{v.met || learned.length ? v.who : `在${WHERE[v.chapter] ?? "路边"}扎营`}</small>
        </div>
      </div>
      <div className="lg-decks">
        {v.decks.map((d) =>
          d.status === "learned" ? (
            <div key={d.id} className="lg-deck">
              <div className="lg-deck-head">
                <span className="lg-lang">{d.lang_name}</span>
                <b>{d.title}</b>
                {d.memory && MEM[d.memory] && <em className={`lg-mem ${d.memory}`}>{MEM[d.memory]}</em>}
              </div>
              <div className="lg-cards">
                {d.words.map((c, k) => (
                  <WordCard
                    key={c.id}
                    c={c}
                    k={k}
                    flipped={flip === `${d.id}:${c.id}`}
                    onFlip={() => {
                      const id = `${d.id}:${c.id}`;
                      play("tap");
                      if (flip !== id && c.word) speak(c.word, tts[d.lang]?.tts ?? "en-GB");
                      setFlip(flip === id ? null : id);
                    }}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div key={d.id} className="lg-deck sealed">
              <span className="lg-lang">{d.lang_name}</span>
              <b>{d.title}</b>
              <small>{d.status === "learning" ? "学到一半" : `${d.n} 张，还没拿到`}</small>
            </div>
          ),
        )}
      </div>
    </motion.div>
  );
}

function WordCard({ c, k, flipped, onFlip }: { c: LangCard; k: number; flipped: boolean; onFlip: () => void }) {
  return (
    <motion.button
      className="lg-wc"
      onClick={onFlip}
      initial={{ y: 20, opacity: 0, rotate: k % 2 ? 3 : -3 }}
      animate={{ y: 0, opacity: 1, rotate: k % 2 ? 1.5 : -1.5 }}
      whileHover={{ y: -6, rotate: 0 }}
      transition={{ ...spring.pop, delay: 0.4 + k * 0.04 }}
      aria-label={`${c.zh}：${c.word}`}
    >
      <motion.span className="lg-wc-in" animate={{ rotateY: flipped ? 180 : 0 }} transition={spring.swing}>
        <span className="lg-wc-face">
          <img src={c.img} alt="" draggable={false} />
          <small>{c.zh}</small>
        </span>
        <span className="lg-wc-face back">
          <b>{c.word}</b>
          {c.romaji && <small>{c.romaji}</small>}
          <i className="lg-wc-say">
            <SpeakIcon size={14} />
          </i>
          {c.how && HOW[c.how] && <em>{HOW[c.how]}</em>}
        </span>
      </motion.span>
    </motion.button>
  );
}

/** 冰屋地上的词卡盒（屋里的东西，不是按钮栏） */
export function CardBoxProp({ left, bottom, height, fresh, onOpen }: { left: number; bottom: number; height: number; fresh: boolean; onOpen: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <motion.button
      className="cardbox-prop"
      style={{ left, bottom, height }}
      onClick={onOpen}
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => setHover(false)}
      initial={{ y: -60, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ ...spring.pop, delay: 0.6 }}
      whileTap={{ scale: 0.92 }}
      aria-label="词卡盒"
    >
      <motion.img src="/scene/items/cardbox.webp" alt="" draggable={false} animate={{ y: hover ? -6 : 0, rotate: hover ? -3 : 0 }} transition={spring.pop} />
      <AnimatePresence>
        {(hover || fresh) && (
          <motion.span
            className="cardbox-tag slant"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={spring.pop}
          >
            {fresh ? "新的词卡" : "词卡盒"}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
