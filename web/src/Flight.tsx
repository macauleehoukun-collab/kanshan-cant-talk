import { animate } from "motion/react";
import { useEffect, useRef } from "react";

/**
 * 板块之间的转场："同一个看山换了个位置，整个布局换到另一边"（用户给的参考里最常见的手法，
 * 也是 丝滑转场教程 的"找联系"）。看山从上一个画面里他站的地方，沿一条小弧线飞到下一个画面里他该站的地方；
 * 飞的时候把两边真正的看山藏起来（html.ks-flying），落地再换回真的。
 *
 * 所有位置都换算成"官方 GIF 的方形画框"：冰屋里是 .ks-frame、主界面是 .mm-ks，本身就是画框；
 * 地图上是裁过的 idle.png（633×900，在画框里占 x 19%–81%、底边 96%），反算回画框。
 */
export function frameRect(selector: string): DOMRect | null {
  const el = document.querySelector(selector) as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 4) return null;
  if (selector.endsWith("img") && el.closest(".xp-me")) {
    const fw = r.width / 0.62;
    return new DOMRect(r.left - fw * 0.19, r.bottom - fw * 0.96, fw, fw);
  }
  return r;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Flight({
  from,
  to,
  pose,
  settle = 200,
  tone,
  onDone,
}: {
  from: DOMRect;
  /** 落点的选择器：.ks-frame / .mm-ks / .xp-me img / .cv-me */
  to: string;
  pose: string;
  /** 等新画面摆好再量落点（地图有个 0.5 秒的推镜头） */
  settle?: number;
  /** 主界面上的看山是色阶版：from = 从色阶版飞出去、路上变回原色；to = 反过来；both = 两头都是色阶版（冰窟） */
  tone?: "from" | "to" | "both";
  onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const toneRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("ks-flying");
    let alive = true;
    // 开发模式下 effect 会跑两遍：作废那一遍的动画要停掉，不然两段动画抢同一个元素（色阶层会闪回来）
    const running: { stop: () => void }[] = [];
    const run = <T extends { stop: () => void }>(a: T) => {
      running.push(a);
      return a;
    };
    (async () => {
      await sleep(settle);
      let r: DOMRect | null = null;
      // 落点最多等半秒：有的画面（比如结算页）根本没有那个看山，别让主界面的大看山一直盖在上面
      const t0 = performance.now();
      while (alive && performance.now() - t0 < 500 && !(r = frameRect(to))) await new Promise(requestAnimationFrame);
      const el = ref.current;
      if (alive && r && el) {
        // 小弧线：先往上一点再落下去；落地时压扁一下（可爱一点）
        const peak = Math.min(from.top, r.top) - Math.max(40, Math.abs(r.left - from.left) * 0.12);
        if (tone && tone !== "both" && toneRef.current)
          run(animate(toneRef.current, { opacity: tone === "from" ? 0 : 1 }, { duration: 0.46, delay: 0.18, ease: "easeInOut" }));
        await run(animate(
          el,
          {
            left: [from.left, (from.left + r.left) / 2, r.left],
            top: [from.top, peak, r.top],
            width: [from.width, (from.width + r.width) / 2, r.width],
            height: [from.height, (from.height + r.height) / 2, r.height],
            rotate: [0, r.left > from.left ? 8 : -8, 0],
          },
          { duration: 0.78, ease: [0.65, 0, 0.35, 1], times: [0, 0.5, 1] },
        ));
        if (alive) await run(animate(el, { scaleY: [1, 0.88, 1.04, 1], scaleX: [1, 1.08, 0.98, 1] }, { duration: 0.28 }));
      }
      // React 开发模式会把这个 effect 跑两遍，作废的那一遍不能把"飞行中"的标记删掉
      if (!alive) return;
      // 落地：真的看山先在底下出来，飞的这个淡掉（姿势不一样也不会"啪"地一换）
      root.classList.remove("ks-flying");
      if (el) await run(animate(el, { opacity: 0 }, { duration: 0.18, ease: "easeOut" }));
      if (!alive) return;
      onDone();
    })();
    return () => {
      alive = false;
      running.forEach((a) => a.stop());
      root.classList.remove("ks-flying");
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={ref} className="ks-flyer" aria-hidden style={{ left: from.left, top: from.top, width: from.width, height: from.height }}>
      <img src={`/kanshan/${pose}.webp`} alt="" draggable={false} />
      {tone && (
        <img ref={toneRef} className="tone" src={`/kanshan/tone/${pose}.webp`} alt="" draggable={false} style={{ opacity: tone === "to" ? 0 : 1 }} />
      )}
    </div>
  );
}
