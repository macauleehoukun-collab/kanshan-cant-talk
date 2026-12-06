import { DEMO } from "./Settings";

/**
 * "回来的那一刻"（P0-4）：按你离开了多久，打开时看山的样子不一样。不弹窗，就是主界面上的一幅画 + 一句话。
 *
 * 规矩（docs/PRODUCT.md "明确不做"）：不写"你不来他就难过 / 生病"，不让人愧疚。
 * 只写他这段时间在过自己的日子；如果你教过他东西，就提一句他还记着——学会的东西看得见。
 */
export type Welcome = { pose: string; line: string; tier: string };

/** ?away=90m / 6h / 3d / new（只在 ?demo=1 / ?dev=1 下生效）：给评委直接看每一档；new = 第一次打开的引导 */
const AWAY = DEMO ? new URLSearchParams(location.search).get("away") : null;
function override(): number | null {
  const v = AWAY;
  const m = v?.match(/^(\d+(?:\.\d+)?)([smhd])$/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return n * { s: 1, m: 60, h: 3600, d: 86400 }[m[2] as "s" | "m" | "h" | "d"];
}

export function welcomeFor(awayS: number | null | undefined, opts: { name: string; lastLearned: string | null; firstTime: boolean }): Welcome | null {
  const away = override() ?? awayS;
  const { name, lastLearned } = opts;
  const hour = new Date().getHours();
  if (opts.firstTime || AWAY === "new" || away == null) {
    // 第一次：他先报名字，再问你叫什么（气泡里直接能打字）
    return { tier: "first", pose: "greet", line: "……你好。我叫看山。" };
  }
  if (away < 10 * 60) return null; // 刚走开一会儿：什么都不用说
  if (away < 6 * 3600) {
    return { tier: "short", pose: "greet", line: hour < 11 ? `${name}，早。` : hour >= 19 ? `${name}，晚上好。` : `${name}，你回来啦。` };
  }
  if (away < 2 * 86400) {
    const lines = lastLearned
      ? [`我刚去冰湖边转了一圈。`, `我把"${lastLearned}"又想了一遍。还记得。`]
      : [`我刚把冰钓的洞又凿开了一点。`, `外面下了一点雪。我扫干净了。`];
    return { tier: "day", pose: "sway", line: lines[Math.floor(Date.now() / 3.6e6) % lines.length] };
  }
  if (away < 7 * 86400) {
    return {
      tier: "days",
      pose: "sleepy",
      line: lastLearned ? `……嗯？你来了。我在想"${lastLearned}"，想着想着睡着了。` : "……嗯？你来了。我刚在窗边打了个盹。",
    };
  }
  return {
    tier: "long",
    pose: "sleepy",
    line: lastLearned ? `外面下了好几场雪。你教我的"${lastLearned}"，我写在本子第一页了。` : "外面下了好几场雪。冰屋我一直收拾着。",
  };
}
