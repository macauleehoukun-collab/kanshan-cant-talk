/**
 * 图片预加载：手机上一打开就把所有动图都拉下来会抢首屏的带宽和解码（11-27 用户说手机 / 平板很卡）。
 * 先只拉马上要用的，其余等浏览器空闲（或 delay 毫秒后）再一张张拉。
 */
const done = new Set<string>();
const idle: (cb: () => void) => void =
  typeof window !== "undefined" && "requestIdleCallback" in window
    ? (cb) => (window as Window & { requestIdleCallback: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback(cb, { timeout: 4000 })
    : (cb) => setTimeout(cb, 1200);

export function preloadNow(srcs: string[]) {
  for (const s of srcs) {
    if (done.has(s)) continue;
    done.add(s);
    new Image().src = s;
  }
}

export function preloadLater(srcs: string[], delay = 1500) {
  if (typeof window === "undefined") return;
  setTimeout(() => {
    const q = srcs.filter((s) => !done.has(s));
    const next = () => {
      const s = q.shift();
      if (!s) return;
      preloadNow([s]);
      idle(next);
    };
    idle(next);
  }, delay);
}
