import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ease, lerp, spring } from "./motion";

/**
 * 两个大色块的确认框（参考合集里的 NO / OK）：看山像贴纸一样从框顶上冒出来，
 * 两个色块从两边斜着滑进来，选中的那块变大。
 */
export default function Confirm({
  question,
  cancelText = "算了",
  okText,
  danger,
  onCancel,
  onOk,
}: {
  question: string;
  cancelText?: string;
  okText: string;
  danger?: boolean;
  onCancel: () => void;
  onOk: () => void;
}) {
  const [focus, setFocus] = useState<"cancel" | "ok">("cancel");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  // 左右键在两个色块之间切换（真正移动焦点，回车就按到看得见的那一块）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
      if (e.key === "ArrowLeft") cancelRef.current?.focus();
      if (e.key === "ArrowRight") okRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <>
      <motion.div
        className="confirm-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.2 } }}
        transition={lerp(0.3)}
        onClick={onCancel}
      />
      <div className="confirm-anchor">
        <motion.div
          className="confirm"
          role="alertdialog"
          aria-label={question}
          initial={{ opacity: 0, rotate: 8, y: 60, scale: 0.9 }}
          animate={{ opacity: 1, rotate: -2, y: 0, scale: 1 }}
          exit={{ opacity: 0, rotate: 6, y: 40, scale: 0.94, transition: { duration: 0.2, ease: ease.in } }}
          transition={spring.swing}
          style={{ originX: 0, originY: 1 }}
        >
          <motion.img
            className="confirm-sticker"
            src="/kanshan/idle.png"
            alt=""
            draggable={false}
            initial={{ scale: 0, rotate: -20, y: 20 }}
            animate={{ scale: 1, rotate: -6, y: 0 }}
            transition={{ ...spring.pop, delay: 0.12 }}
          />
          <motion.p
            className="confirm-q"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={lerp(0.4, 0.08)}
          >
            {question}
          </motion.p>
          <div className="confirm-actions">
            <motion.button
              ref={cancelRef}
              type="button"
              className={`blk blk-cancel${focus === "cancel" ? " on" : ""}`}
              initial={{ x: -80, opacity: 0 }}
              animate={{ x: 0, opacity: 1, scale: focus === "cancel" ? 1.06 : 0.96 }}
              transition={{ ...spring.morph, delay: 0.1 }}
              onHoverStart={() => setFocus("cancel")}
              onFocus={() => setFocus("cancel")}
              whileTap={{ scale: 0.92 }}
              onClick={onCancel}
              autoFocus
            >
              {cancelText}
            </motion.button>
            <motion.button
              ref={okRef}
              type="button"
              className={`blk blk-ok${danger ? " danger" : ""}${focus === "ok" ? " on" : ""}`}
              initial={{ x: 80, opacity: 0 }}
              animate={{ x: 0, opacity: 1, scale: focus === "ok" ? 1.06 : 0.96 }}
              transition={{ ...spring.morph, delay: 0.16 }}
              onHoverStart={() => setFocus("ok")}
              onFocus={() => setFocus("ok")}
              whileTap={{ scale: 0.92 }}
              onClick={onOk}
            >
              {okText}
            </motion.button>
          </div>
        </motion.div>
      </div>
    </>
  );
}
