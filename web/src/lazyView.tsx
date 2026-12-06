import { lazy, Suspense, type ComponentType } from "react";

/**
 * 不常开的整屏模块（冰窟、星图、冰钓、节日、成长报告……）拆成单独的包，首屏少下载、少解析（11-27 手机卡）。
 * 包一层 Suspense：外面的 AnimatePresence 照样能管它的进出场；
 * 页面空闲时先把包拉下来（preload），点开时已经在了，不会等。
 */
export function lazyView<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  // lazy 的类型对泛型 props 推不出来，这里收窄成 ComponentType<P>
  const L = lazy(load) as unknown as ComponentType<P>;
  function View(p: P) {
    return (
      <Suspense fallback={null}>
        <L {...p} />
      </Suspense>
    );
  }
  View.preload = load;
  return View;
}

const idle = (cb: () => void) =>
  "requestIdleCallback" in window
    ? (window as Window & { requestIdleCallback: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback(cb, { timeout: 6000 })
    : setTimeout(cb, 2000);

/** 首屏稳了以后，一个一个在空闲时把这些包拉下来 */
export function preloadViews(views: { preload: () => Promise<unknown> }[], delay = 3000) {
  setTimeout(() => {
    const q = [...views];
    const next = () => {
      const v = q.shift();
      if (!v) return;
      v.preload().finally(() => idle(next));
    };
    idle(next);
  }, delay);
}
