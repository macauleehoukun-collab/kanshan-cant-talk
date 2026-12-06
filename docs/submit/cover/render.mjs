// 渲染封面 / 图标：node render.mjs（用本机 Chrome）
import { chromium } from "playwright-core";
import path from "node:path";
const here = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const b = await chromium.launch({ channel: "chrome", headless: true });
for (const [html, out, w, h, type] of [["cover.html", "cover.jpg", 1920, 1080, "jpeg"], ["icon.html", "icon.png", 1024, 1024, "png"]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  try {
    await p.goto("file:///" + path.join(here, html).replace(/\/g, "/"));
  } catch { continue; }
  await p.waitForTimeout(600);
  await p.screenshot({ path: path.join(here, out), type, ...(type === "jpeg" ? { quality: 92 } : {}) });
  console.log("ok", out);
}
await b.close();
