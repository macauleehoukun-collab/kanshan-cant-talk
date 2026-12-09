import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { api, type CareView } from "./api";
import { spring } from "./motion";

/**
 * 照顾他（12-06）：点看山，身边弹出几张斜切的小牌——摸摸头 / 喂一条鱼 / 陪他玩 / 他在想什么。
 * 不是 HUD 按钮：跟着看山，点空白处收起。亲密度一条细条挂在牌子上面。
 */
type Act = "pet" | "feed" | "play";
const ITEMS: { id: Act | "think"; zh: string; icon: JSX.Element }[] = [
  {
    id: "pet",
    zh: "摸摸头",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5V4.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v6m0-3.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-5-2.7L4.3 14.6a1.6 1.6 0 0 1 2.6-1.9L7 13" />
      </svg>
    ),
  },
  {
    id: "feed",
    zh: "喂一条鱼",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12c3-4.5 8-6 12.5-3.5L21 5v14l-5.5-3.5C11 18 6 16.5 3 12Z" />
        <circle cx="8.5" cy="11" r="1" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: "play",
    zh: "陪他玩",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.5" />
        <path d="m12 7.5 3 2.2-1.1 3.6h-3.8L9 9.7Z M12 3.5v4 M15 9.7l3.8-1.2 M13.9 13.3l2.3 3.4 M10.1 13.3l-2.3 3.4 M9 9.7 5.2 8.5" />
      </svg>
    ),
  },
  {
    id: "think",
    zh: "他在想什么",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 14.5a5 5 0 0 1 2.2-9.4A6 6 0 0 1 18.5 7a4 4 0 0 1-.5 8H8" />
        <circle cx="6.5" cy="18.5" r="1.4" />
        <circle cx="3.8" cy="21.2" r=".8" />
      </svg>
    ),
  },
];

export default function Care({
  open,
  onClose,
  onThink,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onThink: () => void;
  onDone: (r: CareView & { line: string; action: string; gain: number; up: string | null; act: Act }) => void;
}) {
  const [v, setV] = useState<CareView | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) api.careView().then(setV).catch(() => {});
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(onClose, 9000); // 不点就自己收起来
    return () => clearTimeout(t);
  }, [open, onClose]);

  async function pick(id: Act | "think") {
    if (busy) return;
    if (id === "think") {
      onClose();
      onThink();
      return;
    }
    setBusy(true);
    try {
      const r = await api.care(id);
      setV(r);
      onDone({ ...r, act: id });
    } catch {
      /* 没接上就算了，他照常待着 */
    } finally {
      setBusy(false);
      onClose();
    }
  }

  const span = v?.next ?? null;
  const pct = v ? (v.next ? Math.min(100, Math.round((v.bond / v.next) * 100)) : 100) : 0;
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="care" initial="hide" animate="show" exit="hide" variants={{ show: { transition: { staggerChildren: 0.05 } } }}>
          {v && (
            <motion.div className="care-bond" variants={{ hide: { opacity: 0, x: -10 }, show: { opacity: 1, x: 0 } }} transition={spring.swing}>
              <b>{v.level}</b>
              <i>
                <span style={{ width: `${pct}%` }} />
              </i>
              <small>{span ? `${v.bond}/${v.next}` : "满了"}</small>
            </motion.div>
          )}
          {v?.bag && (
            // 口袋：闯关、冰钓、雾海、冰窟攒来的鱼和玩具；今天的份用完了就从这儿拿
            <motion.div className="care-bag" variants={{ hide: { opacity: 0, x: -10 }, show: { opacity: 1, x: 0 } }} transition={spring.swing}>
              {v.bag.fish || v.bag.toy ? (
                <>
                  口袋里 <b>鱼 {v.bag.fish}</b> <b>玩具 {v.bag.toy}</b>
                </>
              ) : (
                "闯关、雾海、冰钓都能攒鱼和玩具"
              )}
            </motion.div>
          )}
          {ITEMS.map((it, k) => {
            const left = it.id !== "think" && v ? v.left[it.id] : null;
            return (
              <motion.button
                key={it.id}
                type="button"
                className={`care-b${left === 0 ? " full" : ""}`}
                style={{ marginLeft: k % 2 ? 14 : 0 }}
                variants={{ hide: { opacity: 0, x: -16, rotate: -6 }, show: { opacity: 1, x: 0, rotate: k % 2 ? 2 : -2 } }}
                transition={spring.pop}
                whileTap={{ scale: 0.92 }}
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  void pick(it.id);
                }}
              >
                {it.icon}
                <span>{it.zh}</span>
                {left !== null && <em>{left === 0 ? (it.id === "pet" ? "明天" : "去攒") : `×${left}`}</em>}
              </motion.button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
