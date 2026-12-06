import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { currentMe } from "./account";
import { api } from "./api";
import { GUIDES, type GuideDef, type GuideId, type GuideStep } from "./guides";
import { ease, spring } from "./motion";
import { play } from "./sfx";
import { speak } from "./speak";
import "./guide.css";

/**
 * 新手引导（用户 2026-11-27 深夜："像玩游戏一样的引导系统，每点进一个新功能都要介绍一下"）。
 *
 * 每个板块第一次打开时，在它的根上放一个 <Guide id="..." />：
 * 画面压暗，要讲的那块东西亮出来（斜切的亮框 + 一圈呼吸的橙边），旁边角色立绘滑进来，一句一句讲；
 * 点哪儿都是下一步，回车也行，Esc 跳过。看过的记在后端（guides.py），设置里能重看。
 * 做法参考 driver.js / react-joyride 的"压暗 + 挖洞 + 跟着目标量位置"，但画面是自己画的：
 * 要半身立绘、斜切条、大字，和项目别处的整屏构图一样，开源库的气泡改不成这样。
 *
 * 同一时间只放一段：两个板块同时挂着（比如冰屋 + 刚点开的信箱），先来的先讲，讲完下一段再出来。
 */

// ---------- 看过哪些：模块级小仓库 ----------
let seen: Set<string> | null = null;
let active: string | null = null;
let loading = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
let ver = 0;
const bump = () => {
  ver++;
  emit();
};

function load() {
  if (seen || loading) return;
  loading = true;
  api
    .guides()
    .then((r) => (seen = new Set(r.seen)))
    .catch(() => (seen = new Set())) // 后端没应声：照样能讲，只是记不住
    .finally(() => {
      loading = false;
      bump();
    });
}

function subscribe(f: () => void) {
  subs.add(f);
  return () => subs.delete(f);
}

/** 评委通道（?judge=1）有自己的导览，不叠两层 */
const OFF = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("judge");

function isKids() {
  const m = document.documentElement.dataset.mode;
  return m === "toddler" || m === "kid";
}

export function markGuide(id: string) {
  seen?.add(id);
  if (active === id) active = null;
  bump();
  api.guideSeen(id).catch(() => {});
}

/** 设置里的"重看新手引导" */
export async function resetGuides() {
  await api.guidesReset();
  seen = new Set();
  active = null;
  bump();
}

export function guideSeen(id: string): boolean {
  return !!seen?.has(id);
}

// ---------- 量目标的位置 ----------
type Box = { x: number; y: number; w: number; h: number };

function measure(sel?: string): Box | null {
  if (!sel) return null;
  for (const s of sel.split("|")) {
    // 一个选择器能对上好几个（比如一手信封）：框住它们合起来的那一块
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    document.querySelectorAll(s.trim()).forEach((el) => {
      const q = el.getBoundingClientRect();
      if (q.width < 2 || q.height < 2) return;
      l = Math.min(l, q.left);
      t = Math.min(t, q.top);
      r = Math.max(r, q.right);
      b = Math.max(b, q.bottom);
    });
    if (l === Infinity) continue;
    const W = window.innerWidth, H = window.innerHeight;
    l = Math.max(0, l);
    t = Math.max(0, t);
    r = Math.min(W, r);
    b = Math.min(H, b);
    // 太大的（几乎整屏）就不挖洞了，直接讲
    if ((r - l) * (b - t) > W * H * 0.8 || r - l < 2 || b - t < 2) return null;
    const pad = Math.max(8, Math.min(18, (r - l) * 0.06));
    const x = Math.max(4, l - pad);
    const y = Math.max(4, t - pad);
    return { x, y, w: Math.min(W - 4, r + pad) - x, h: Math.min(H - 4, b + pad) - y };
  }
  return null;
}

export function Guide({ id, when = true, delay = 900 }: { id: GuideId; when?: boolean; delay?: number }) {
  useSyncExternalStore(subscribe, () => ver);
  const g: GuideDef | undefined = GUIDES[id];
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [vw, setVw] = useState(() => [window.innerWidth, window.innerHeight]);

  useEffect(() => load(), []);
  // 板块自己的入场动画先放完再讲
  useEffect(() => {
    if (!when) return setReady(false);
    const t = setTimeout(() => setReady(true), delay);
    return () => clearTimeout(t);
  }, [when, delay]);

  const want = !OFF && ready && !!g && !!seen && !seen.has(id);
  if (want && active === null) active = id;
  const on = want && active === id;
  // 卸载了还没讲完：把位置让出来（下次再打开这块，从头讲）
  useEffect(
    () => () => {
      if (active === id) {
        active = null;
        bump();
      }
    },
    [id],
  );

  // 可有可无的那几步：讲之前看一眼东西在不在（开讲那一刻定下来，讲的中途不变）
  const [steps, setSteps] = useState<GuideStep[]>([]);
  useEffect(() => {
    if (!on || !g) return;
    const kids = isKids();
    setSteps(
      g.steps
        .filter((x) => !(kids && x.kid === false))
        .filter((x) => !x.opt || (!!x.at && x.at.split("|").some((q) => document.querySelector(q.trim())))),
    );
    setStep(0);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = steps[step];
  // 小朋友模式换成短的那句；幼幼模式（家长陪着、还不太认字）每一步自动读出来
  const say = s ? (isKids() && typeof s.kid === "string" ? s.kid : s.linked && currentMe()?.account ? s.linked : s.text) : "";
  useEffect(() => {
    if (on && say && document.documentElement.dataset.mode === "toddler") speak(say.split("\n").join("，"), "zh-CN");
  }, [on, say]);
  useLayoutEffect(() => {
    if (!on || !s) return;
    const upd = () => {
      setBox(measure(s.at));
      setVw([window.innerWidth, window.innerHeight]);
    };
    upd();
    // 目标可能还在动（入场动画、镜头推进），讲的这几秒里一直跟着量
    const t = setInterval(upd, 300);
    window.addEventListener("resize", upd);
    return () => {
      clearInterval(t);
      window.removeEventListener("resize", upd);
    };
  }, [on, s]);

  function next() {
    if (!g) return;
    if (step + 1 < steps.length) {
      setStep(step + 1);
      play("tap");
    } else finish();
  }
  function finish() {
    play("select");
    if (document.documentElement.dataset.mode === "toddler") window.speechSynthesis?.cancel();
    markGuide(id);
    setStep(0);
  }

  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") {
        e.preventDefault();
        e.stopImmediatePropagation();
        next();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  if (!g || !s) return null;
  const [W, H] = vw;
  const narrow = W < 700 || W / H < 0.9;
  // 立绘和讲话的板子放在目标的另一边；目标在下半屏，板子就挪到上面
  const cx = box ? box.x + box.w / 2 : W / 2;
  const cy = box ? box.y + box.h / 2 : H / 2;
  const side = cx < W * 0.45 ? "right" : "left";
  // 上下哪边空地多，板子就放哪边（宽屏板子在立绘旁边，目标在下半屏才挪上去）
  const top = !!box && (narrow ? box.y > H - (box.y + box.h) : cy > H * 0.58);
  const img = s.img ?? g.img;
  const total = steps.length;
  // 立绘站在下角；要讲的东西正好在那一块（比如底下一整条按钮）就让立绘让开，板子上本来写着谁在说
  const heroH = narrow ? Math.min(H * 0.26, W * 0.46) : Math.min(H * 0.56, W * 0.62);
  const heroW = Math.min(narrow ? W * 0.46 : W * 0.4, heroH * 0.8);
  const heroX = side === "left" ? W * 0.01 : W * 0.99 - heroW;
  const hideHero =
    !!box &&
    Math.min(box.x + box.w, heroX + heroW) - Math.max(box.x, heroX) > 24 &&
    Math.min(box.y + box.h, H) - Math.max(box.y, H - heroH) > 24;

  return createPortal(
    <AnimatePresence>
      {on && (
        <motion.div
          key={id}
          className={`gd ${side}${top ? " top" : ""}${narrow ? " narrow" : ""}${hideHero ? " nohero" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label={`${g.title}：${s.title}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25 } }}
          onClick={next}
        >
          {/* 压暗 + 挖一个斜切的洞（SVG 遮罩，洞跟着目标滑） */}
          <svg className="gd-dim" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
            <defs>
              <mask id="gd-hole">
                <rect width={W} height={H} fill="#fff" />
                {box && (
                  <motion.path
                    initial={false}
                    animate={{ d: hole(box) }}
                    transition={{ duration: 0.45, ease: ease.out }}
                    fill="#000"
                  />
                )}
              </mask>
            </defs>
            <rect width={W} height={H} fill="rgba(5, 10, 46, 0.74)" mask="url(#gd-hole)" />
            {box && (
              <motion.path className="gd-ring" initial={false} animate={{ d: hole(box) }} transition={{ duration: 0.45, ease: ease.out }} />
            )}
          </svg>

          {/* 巨大的描边字，和别的整屏构图一样压在背景里 */}
          <motion.b className="gd-ghost" aria-hidden initial={{ x: side === "left" ? -80 : 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.1 }}>
            {g.en}
          </motion.b>

          <AnimatePresence mode="popLayout">
            <motion.img
              key={img}
              className="gd-hero"
              src={img}
              alt=""
              draggable={false}
              initial={{ x: side === "left" ? -140 : 140, opacity: 0, rotate: side === "left" ? -6 : 6 }}
              animate={{ x: 0, opacity: 1, rotate: side === "left" ? -2 : 2 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ ...spring.swing, delay: 0.05 }}
            />
          </AnimatePresence>

          <motion.div
            className="gd-panel"
            key={`p-${step}`}
            initial={{ y: top ? -24 : 24, opacity: 0, rotate: side === "left" ? 2 : -2 }}
            animate={{ y: 0, opacity: 1, rotate: side === "left" ? -1 : 1 }}
            transition={spring.pop}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <span className="gd-who slant">{s.who ?? g.who}</span>
              <span className="gd-count">
                <b>{String(step + 1).padStart(2, "0")}</b>/{String(total).padStart(2, "0")}
              </span>
            </header>
            <h3>{isKids() && s.kidTitle ? s.kidTitle : s.title}</h3>
            <p>{say}</p>
            <div className="gd-acts">
              <button type="button" className="gd-skip" onClick={finish}>
                跳过
              </button>
              <motion.button type="button" className="gd-next slant" onClick={next} whileTap={{ scale: 0.94 }} autoFocus>
                {step + 1 < total ? "下一步" : "知道了"}
              </motion.button>
            </div>
            <i className="gd-dots" aria-hidden>
              {steps.map((_, i) => (
                <em key={i} className={i === step ? "on" : i < step ? "done" : ""} />
              ))}
            </i>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** 斜切的亮框：左上、右下各切一个角（和项目里的冰晶切面一个路数） */
function hole(b: Box): string {
  const c = Math.min(16, b.w * 0.18, b.h * 0.18);
  const { x, y, w, h } = b;
  return `M${x + c} ${y} L${x + w} ${y} L${x + w} ${y + h - c} L${x + w - c} ${y + h} L${x} ${y + h} L${x} ${y + c} Z`;
}

/** 给还没挂上 store 的地方用：等 guides 读回来以后才知道某段看没看过 */
export function useGuidesLoaded(): boolean {
  useSyncExternalStore(subscribe, () => ver);
  useEffect(() => load(), []);
  return !!seen;
}

