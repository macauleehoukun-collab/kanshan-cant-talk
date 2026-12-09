import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { spring } from "./motion";
import { play } from "./sfx";

/**
 * 今天服务器给的免费份用完了（12-06）：接口响应头带 x-ks-tired 时 api.ts 发 "ks-tired" 事件，这里弹一张斜切的小卡。
 * 一个浏览器一天只弹一次；点「填自己的钥匙」打开 设置 → 钥匙。
 * 放在顶栏下面、不压各个板块右上角的离开按钮；十几秒没人理就自己收走（鼠标停在上面不收）。
 */
const SEEN = "ks_tired_day";

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function Tired({ onKeys }: { onKeys: () => void }) {
  const [kind, setKind] = useState<string | null>(null);
  const over = useRef(false);

  useEffect(() => {
    if (!kind) return;
    let t = 0;
    const tick = () => {
      t = window.setTimeout(() => (over.current ? tick() : setKind(null)), over.current ? 2000 : 14000);
    };
    tick();
    return () => clearTimeout(t);
  }, [kind]);

  useEffect(() => {
    function on(e: Event) {
      let seen = "";
      try {
        seen = localStorage.getItem(SEEN) || "";
      } catch {
        /* 无痕模式拿不到也照样弹 */
      }
      if (seen === today()) return;
      try {
        localStorage.setItem(SEEN, today());
      } catch {
        /* 同上 */
      }
      setKind((e as CustomEvent<string>).detail || "llm");
      play("chirp");
    }
    window.addEventListener("ks-tired", on);
    return () => window.removeEventListener("ks-tired", on);
  }, []);

  const what = kind === "llm" ? "说话" : "读知乎";
  return (
    <AnimatePresence>
      {kind && (
        <motion.aside
          className="tired"
          role="status"
          onPointerEnter={() => (over.current = true)}
          onPointerLeave={() => (over.current = false)}
          initial={{ opacity: 0, y: -18, rotate: -4 }}
          animate={{ opacity: 1, y: 0, rotate: -2 }}
          exit={{ opacity: 0, y: -12, rotate: -4 }}
          transition={spring.swing}
        >
          <b className="tired-t">今天免费的{what}份用完了</b>
          <p>看山今天和好多人{kind === "llm" ? "聊过了，嗓子有点哑" : "一起翻过知乎了，书都借光了"}。明天再来就又有了；也可以填上你自己的钥匙，现在就接着来。</p>
          <div className="tired-acts">
            <button
              type="button"
              className="tired-go"
              onClick={() => {
                setKind(null);
                onKeys();
              }}
            >
              填自己的钥匙
            </button>
            <button type="button" className="tired-no" onClick={() => setKind(null)}>
              明天再来
            </button>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
