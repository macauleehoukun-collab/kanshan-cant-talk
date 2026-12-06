import type { GrowthReport, NotebookEntry } from "./api";

/**
 * 分享卡：把本子里学会的一课画成一张 1080×1350 的图（4:5，朋友圈 / 小红书都合适）。
 * 全部用 canvas 现画：极夜蓝底 + 一道斜光带 + 勒索信式标题"我教会了看山" + 课名 + 你的原话 + 他记住的要点 + 看山（官方素材）。
 * 手机上能直接调系统分享（navigator.share 带文件），电脑上存成 PNG。
 */

const W = 1080;
const H = 1350;
const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';

function img(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = no;
    i.src = src;
  });
}

/** 中文按字折行，最多 maxLines 行，超出加省略号 */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of text) {
    // 避头点：标点不放到行首，宁可这一行稍微超一点
    if (ctx.measureText(cur + ch).width > maxW && !(cur && "，。；：！？、）」』…".includes(ch))) {
      out.push(cur);
      cur = ch;
      if (out.length === maxLines) break;
    } else cur += ch;
  }
  if (out.length < maxLines && cur) out.push(cur);
  if (out.length === maxLines && out.join("").length < [...text].length) out[maxLines - 1] = out[maxLines - 1].slice(0, -1) + "……";
  return out;
}

function slab(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, slant: number, fill: string) {
  ctx.beginPath();
  ctx.moveTo(x + slant, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - slant, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export async function drawCard(e: NotebookEntry, who: string): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  // 底：极夜蓝渐变 + 斜光带
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#13208a");
  g.addColorStop(0.6, "#0b1254");
  g.addColorStop(1, "#060b36");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H * 0.8); // 光带和橙线压在看山身后、底栏上面，不穿过字
  ctx.rotate((-11 * Math.PI) / 180);
  const band = ctx.createLinearGradient(-W, 0, W, 0);
  band.addColorStop(0, "rgba(24,175,255,0)");
  band.addColorStop(0.45, "rgba(24,175,255,0.22)");
  band.addColorStop(1, "rgba(24,175,255,0)");
  ctx.fillStyle = band;
  ctx.fillRect(-W, -170, W * 2, 340);
  ctx.fillStyle = "#f77a31";
  ctx.fillRect(-W, 190, W * 2, 10);
  ctx.restore();

  // 标题：勒索信式"我教会了看山"（每个字一种样子）
  const title = [..."我教会了看山"];
  let x = 72;
  ctx.textBaseline = "alphabetic";
  title.forEach((ch, i) => {
    const size = i % 3 === 1 ? 92 : 80;
    ctx.font = `900 ${size}px ${FONT}`;
    const w = ctx.measureText(ch).width;
    const y = 190 + (i % 2 ? -6 : 6);
    if (i % 3 === 1) {
      slab(ctx, x - 8, y - size + 4, w + 16, size + 14, 0, "#f77a31");
      ctx.fillStyle = "#0b1254";
    } else if (i % 3 === 2) {
      ctx.fillStyle = "#bfe3ff";
    } else {
      ctx.fillStyle = "#050a2e";
      ctx.fillText(ch, x + 6, y + 6);
      ctx.fillStyle = "#ffffff";
    }
    ctx.fillText(ch, x, y);
    x += w + 10;
  });

  // 课名
  ctx.font = `900 64px ${FONT}`;
  const tl = wrap(ctx, e.title, W - 150, 2);
  slab(ctx, 60, 250, Math.min(W - 110, Math.max(...tl.map((l) => ctx.measureText(l).width)) + 80), 40 + tl.length * 80, 24, "#fffdf8");
  ctx.fillStyle = "#0b1254";
  tl.forEach((l, i) => ctx.fillText(l, 96, 330 + i * 80));
  let y = 290 + tl.length * 80 + 70;
  ctx.font = `800 28px ${FONT}`;
  ctx.fillStyle = "#9fb6e8";
  ctx.fillText(`${e.subject} · ${e.learned_at.slice(0, 10).replace(/-/g, ".")} 学会`, 72, y);
  y += 60;

  // 你是这么教他的
  if (e.quote) {
    slab(ctx, 72, y - 34, 250, 46, 12, "#f77a31");
    ctx.font = `900 26px ${FONT}`;
    ctx.fillStyle = "#0b1254";
    ctx.fillText(`${who}是这么教他的`.slice(0, 9), 92, y - 2);
    y += 60;
    ctx.font = `800 40px ${FONT}`;
    ctx.fillStyle = "#ffffff";
    const ql = wrap(ctx, `「${e.quote}」`, W - 190, 4);
    ctx.fillStyle = "#18afff";
    ctx.fillRect(72, y - 38, 8, ql.length * 58);
    ctx.fillStyle = "#ffffff";
    ql.forEach((l, i) => ctx.fillText(l, 102, y + i * 58));
    y += ql.length * 58 + 40;
  }

  // 他记住了
  ctx.font = `900 26px ${FONT}`;
  ctx.fillStyle = "#bfe3ff";
  ctx.fillText("他记住了", 72, y);
  y += 50;
  ctx.font = `700 32px ${FONT}`;
  for (const p of e.points.slice(0, 4)) {
    const pl = wrap(ctx, p, W - 420, 2);
    ctx.fillStyle = "#f77a31";
    ctx.save();
    ctx.translate(86, y - 12);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();
    ctx.fillStyle = "#dff7ff";
    pl.forEach((l, i) => ctx.fillText(l, 112, y + i * 44));
    y += pl.length * 44 + 18;
    if (y > H - 260) break;
  }

  // 看山（官方素材），右下角
  try {
    const ks = await img("/kanshan/idle.png");
    const kh = 380;
    const kw = (ks.width / ks.height) * kh;
    ctx.save();
    ctx.shadowColor = "rgba(5,10,46,0.6)";
    ctx.shadowOffsetX = 12;
    ctx.shadowOffsetY = 12;
    ctx.drawImage(ks, W - kw - 50, H - kh - 120, kw, kh);
    ctx.restore();
  } catch {
    /* 画不出看山也照样出卡 */
  }

  // 底栏
  slab(ctx, 0, H - 96, W, 96, 0, "#050a2e");
  ctx.font = `900 34px ${FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("看山不会说话", 72, H - 36);
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = "#9fb6e8";
  ctx.fillText("一只北极狐，从零开始，你教他。", 330, H - 38);

  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("toBlob"))), "image/png"));
}

/** 能用系统分享就分享（手机），不能就存成 PNG */
export async function shareCard(e: NotebookEntry, who: string): Promise<"shared" | "saved"> {
  const blob = await drawCard(e, who);
  const file = new File([blob], `看山学会了-${e.title}.png`, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && window.innerWidth < 900) {
    try {
      await nav.share({ files: [file], title: `我教会了看山：${e.title}` });
      return "shared";
    } catch {
      /* 用户取消了分享：退回存图 */
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "saved";
}

/**
 * 成长报告的分享卡（Report.tsx 最后一页）：主角还是"你"——最大的数字是你来过几天、教会他几课，
 * 中间是你说过最好的那句，底下是他写给你的最后一句。看山用官方素材 + 生成的姿势图。
 */
export async function drawReport(d: GrowthReport): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#13208a");
  g.addColorStop(0.6, "#0b1254");
  g.addColorStop(1, "#060b36");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 横穿的黑白条（和报告页同一套）
  ctx.save();
  ctx.translate(W / 2, 560);
  ctx.rotate((-8 * Math.PI) / 180);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillRect(-W, -40, W * 2, 54);
  ctx.fillStyle = "#050a2e";
  ctx.fillRect(-W, 22, W * 2, 90);
  ctx.fillStyle = "#1772f6";
  ctx.fillRect(-W, 120, W * 2, 26);
  ctx.fillStyle = "#f77a31";
  ctx.fillRect(-W, 156, W * 2, 10);
  ctx.restore();

  // 被裁掉一半的巨字"30"
  ctx.save();
  ctx.font = `italic 900 560px ${FONT}`;
  ctx.fillStyle = "rgba(232,246,255,0.1)";
  ctx.fillText(String(d.preview ? d.span : 30), -120, 640);
  ctx.restore();

  // 看山（右侧半身大立绘）
  try {
    const ks = await img(`/kanshan/pose/${d.pose === "book" ? "book" : d.pose}.webp`);
    const kh = 560;
    const kw = (ks.width / ks.height) * kh;
    ctx.save();
    ctx.shadowColor = "#f77a31";
    ctx.shadowOffsetX = 16;
    ctx.shadowOffsetY = 16;
    ctx.drawImage(ks, W - kw - 20, 140, kw, kh);
    ctx.restore();
  } catch {
    /* 画不出也照样出卡 */
  }

  // 标题
  const title = [..."看山的三十天"];
  let x = 64;
  title.forEach((ch, i) => {
    const size = i % 3 === 1 ? 88 : 76;
    ctx.font = `900 ${size}px ${FONT}`;
    const w = ctx.measureText(ch).width;
    const y = 150 + (i % 2 ? -6 : 6);
    if (i % 3 === 1) {
      slab(ctx, x - 8, y - size + 4, w + 16, size + 14, 0, "#f77a31");
      ctx.fillStyle = "#0b1254";
    } else if (i % 3 === 2) ctx.fillStyle = "#bfe3ff";
    else {
      ctx.fillStyle = "#050a2e";
      ctx.fillText(ch, x + 6, y + 6);
      ctx.fillStyle = "#ffffff";
    }
    ctx.fillText(ch, x, y);
    x += w + 8;
  });
  ctx.font = `italic 900 26px ${FONT}`;
  ctx.fillStyle = "#18afff";
  const range = `${d.start.slice(5).replace("-", ".")} — ${(d.preview ? d.upto : d.end).slice(5).replace("-", ".")}`;
  ctx.fillText(`GROWTH REPORT · No.${d.n}   ${range}`, 70, 210);

  // 大数字：来过 / 教会他
  const more: [string, number, string][] = ([
    ["一起复习", d.reviews, "次"],
    ["外语", d.langs.length, "组"],
    ["远征闯关", d.clears, "关"],
    ["一起读报", d.papers, "张"],
    ["漂流瓶", d.kept, "个"],
  ] as [string, number, string][]).filter((x) => x[1] > 0);
  const nums: [string, number, string][] = [["来过", d.days, "天"], ["教会他", d.learned.length, "课"], ...more.slice(0, 1)];
  let ny = 300;
  nums.forEach(([lab, n, unit], i) => {
    slab(ctx, 50 + i * 26, ny, 470, 104, 26, i === 0 ? "#fffdf8" : "#0b1254");
    ctx.font = `900 30px ${FONT}`;
    ctx.fillStyle = i === 0 ? "#0b1254" : "#bfe3ff";
    ctx.fillText(lab, 92 + i * 26, ny + 64);
    ctx.font = `italic 900 84px ${FONT}`;
    ctx.fillStyle = i === 0 ? "#1772f6" : "#ffffff";
    const nw = ctx.measureText(String(n)).width;
    ctx.fillText(String(n), 400 + i * 26 - nw, ny + 84);
    ctx.font = `900 28px ${FONT}`;
    ctx.fillStyle = i === 0 ? "#0b1254" : "#9fb6e8";
    ctx.fillText(unit, 412 + i * 26, ny + 84);
    ny += 122;
  });

  // 你说过最好的那句
  let y = 760;
  if (d.best_quote) {
    slab(ctx, 64, y - 36, 260, 48, 12, "#f77a31");
    ctx.font = `900 26px ${FONT}`;
    ctx.fillStyle = "#0b1254";
    ctx.fillText("你是这么讲的", 88, y - 2);
    y += 66;
    ctx.font = `800 44px ${FONT}`;
    const ql = wrap(ctx, `「${d.best_quote.text}」`, W - 170, 3);
    ctx.fillStyle = "#18afff";
    ctx.fillRect(64, y - 42, 8, ql.length * 62);
    ctx.fillStyle = "#ffffff";
    ql.forEach((l, i) => ctx.fillText(l, 94, y + i * 62));
    y += ql.length * 62 + 14;
    ctx.font = `700 26px ${FONT}`;
    ctx.fillStyle = "#9fb6e8";
    ctx.fillText(`—— 教「${d.best_quote.lesson}」那天`, 94, y);
    y += 70;
  } else if (d.learned.length) {
    ctx.font = `800 40px ${FONT}`;
    ctx.fillStyle = "#ffffff";
    wrap(ctx, `教会了他：${d.learned.map((l) => l.title).join("、")}`, W - 150, 3).forEach((l, i) => ctx.fillText(l, 64, y + i * 58));
    y += 220;
  }

  // 他写给你的最后一句（手写纸条）
  const last = d.letter[d.letter.length - 1];
  // 倒数第二句：不挑引你原话的那句（上面已经印了）、也不挑开头"三十天。"
  const prev = [...d.letter.slice(1, -1)].reverse().find((l) => !l.startsWith("你说「") && !l.startsWith("你讲的话")) ?? "";
  const ny2 = Math.max(y, 1010);
  ctx.save();
  ctx.translate(64, ny2);
  ctx.rotate((-1.5 * Math.PI) / 180);
  ctx.fillStyle = "#eef6ff";
  ctx.fillRect(0, 0, W - 128, 170);
  ctx.fillStyle = "#f77a31";
  ctx.fillRect(0, 0, 10, 170);
  ctx.font = `900 24px ${FONT}`;
  ctx.fillStyle = "#1772f6";
  ctx.fillText("他写给你", 36, 44);
  ctx.font = `800 34px ${FONT}`;
  ctx.fillStyle = "#0b1254";
  const pl = prev ? wrap(ctx, prev, W - 220, 1) : [];
  pl.forEach((l) => ctx.fillText(l, 36, 96));
  ctx.fillText(wrap(ctx, last, W - 220, 1)[0], 36, pl.length ? 146 : 110);
  ctx.restore();

  slab(ctx, 0, H - 96, W, 96, 0, "#050a2e");
  ctx.font = `900 34px ${FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("看山不会说话", 72, H - 36);
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = "#9fb6e8";
  ctx.fillText("一只北极狐，从零开始，你教他。", 330, H - 38);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("toBlob"))), "image/png"));
}

export async function shareReport(d: GrowthReport): Promise<"shared" | "saved"> {
  const blob = await drawReport(d);
  const file = new File([blob], `看山成长报告-第${d.n}期.png`, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (x: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && window.innerWidth < 900) {
    try {
      await nav.share({ files: [file], title: "看山的三十天" });
      return "shared";
    } catch {
      /* 取消了：退回存图 */
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "saved";
}
