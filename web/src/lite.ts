/**
 * 省电模式（12-06，用户：手机用着好卡，在知乎 App 里打开）。
 * 在 <html> 上加 class="lite"：雪、泡泡、极光、星星闪、蒸汽这些纯装饰的循环停掉或减量，主界面的海降分辨率、降帧。
 * 什么时候开：
 *   - App 里的内置浏览器（知乎、微信、QQ、微博、安卓 WebView）——它们比系统浏览器慢一截；
 *   - 弱机（CPU 核数 ≤ 4 或内存 ≤ 3GB）；
 *   - 其它设备：打开后量几秒帧率，中位帧间隔超过 24ms（不到 42 帧）就开。
 *   - 地址栏 ?lite=1 / ?lite=0 强制开关（测试用）。
 */
const KEY = "ks_lite";

export function isLite(): boolean {
  return document.documentElement.classList.contains("lite");
}

function setLite(why: string) {
  if (isLite()) return;
  document.documentElement.classList.add("lite");
  try {
    sessionStorage.setItem(KEY, why);
  } catch {
    /* 拿不到就算了 */
  }
  window.dispatchEvent(new CustomEvent("ks-lite", { detail: why }));
}

function measure(ms: number): Promise<number> {
  return new Promise((done) => {
    const gaps: number[] = [];
    let last = performance.now();
    const end = last + ms;
    const f = (t: number) => {
      gaps.push(t - last);
      last = t;
      if (t < end) requestAnimationFrame(f);
      else {
        gaps.sort((a, b) => a - b);
        done(gaps[Math.floor(gaps.length / 2)] ?? 16);
      }
    };
    requestAnimationFrame(f);
  });
}

export function initLite() {
  const q = new URLSearchParams(location.search).get("lite");
  if (q === "0") return;
  if (q === "1") return setLite("url");
  let prev = "";
  try {
    prev = sessionStorage.getItem(KEY) || "";
  } catch {
    /* 同上 */
  }
  if (prev) return setLite(prev);
  const ua = navigator.userAgent;
  if (/ZhihuHybrid|osee2unified|MicroMessenger|QQ\/|Weibo|DingTalk|; wv\)/i.test(ua)) return setLite("app");
  // iPhone / iPad 上 App 里的内置浏览器：UA 里没有 "Safari/"（系统 Safari、Chrome 都有）
  if (/iPhone|iPad/.test(ua) && !/Safari\//.test(ua)) return setLite("app");
  const nav = navigator as Navigator & { deviceMemory?: number };
  const touch = matchMedia("(pointer: coarse)").matches;
  if (touch && ((navigator.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory || 8) <= 3)) return setLite("weak");
  // 12-07 用户：手机上还是"什么地方都有点卡"——所有手机默认开（平板、电脑照旧量帧率再定）
  if (touch && Math.min(screen.width, screen.height) < 820) return setLite("phone");
  // 其它：开场动画过了以后量两次（页面在前台时），慢就开
  let tries = 0;
  const check = async () => {
    if (isLite() || tries >= 3) return;
    if (document.visibilityState !== "visible") return void setTimeout(check, 4000);
    tries++;
    const med = await measure(2500);
    if (med > 24) setLite("fps");
    else if (tries < 2) setTimeout(check, 12000);
  };
  setTimeout(check, 5000);
}
