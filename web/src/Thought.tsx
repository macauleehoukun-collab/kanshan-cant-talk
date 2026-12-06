import { AnimatePresence, motion } from "motion/react";
import { ease, spring } from "./motion";

/**
 * 心里话泡泡。思考时的"···"和想好之后的心里话是同一个泡泡：
 * 泡泡不消失，只是里面的点化开变成字，泡泡的大小顺着字数长大。
 */
export default function Thought({ thinking, inner, onOpen }: { thinking: boolean; inner: string; onOpen?: (r: DOMRect) => void }) {
  // 刚进门还没聊过：泡泡也在（点进他脑子里的入口不能等聊完才出现），只是小一号，冒一句"嗯……"
  const idle = !thinking && !inner && !!onOpen;
  const show = thinking || !!inner || idle;
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="thought"
          className={`thought${onOpen ? " can-open" : ""}${idle ? " idle" : ""}`}
          layout
          onClick={onOpen ? (e) => { e.stopPropagation(); onOpen(e.currentTarget.getBoundingClientRect()); } : undefined}
          role={onOpen ? "button" : undefined}
          aria-label={onOpen ? "看看他脑子里" : undefined}
          initial={{ opacity: 0, scale: 0.3, y: 16, filter: "blur(6px)" }}
          animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, scale: 0.55, y: 10, filter: "blur(6px)", transition: { duration: 0.35, ease: ease.in } }}
          transition={spring.pop}
          style={{ originX: 0, originY: 1, borderRadius: 18 }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {thinking ? (
              <motion.span
                key="dots"
                layout
                className="dots"
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7, filter: "blur(4px)" }}
                transition={{ duration: 0.3, ease: ease.out }}
              >
                {[0, 1, 2].map((i) => (
                  <motion.i
                    key={i}
                    animate={{ y: [0, -4, 0], opacity: [0.35, 1, 0.35] }}
                    transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
                  />
                ))}
              </motion.span>
            ) : (
              <motion.span
                key={inner || "idle"}
                layout
                className="thought-text"
                initial={{ opacity: 0, y: 4, filter: "blur(6px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -4, filter: "blur(6px)" }}
                transition={{ duration: 0.5, ease: ease.out }}
              >
                {inner || "嗯……"}
              </motion.span>
            )}
          </AnimatePresence>
          <motion.i
            className="trail t1"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ ...spring.pop, delay: 0.04 }}
          />
          <motion.i
            className="trail t2"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ ...spring.pop, delay: 0.1 }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
