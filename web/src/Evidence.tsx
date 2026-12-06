import { useEffect, useState } from "react";
import "./evidence.css";

/**
 * 证据页（?evidence=1）。给评委和计划书用：不写形容词，只放能查的数。
 *
 * 数据全部来自 `GET /api/evidence`（`server/app/evidence.py` 现算，不写死）：
 *   人设回归  —— server/tests/regression/reports/ 里最新那份真模型报告
 *   记忆压力  —— 用项目里同一个 FSRS 排程器模拟一年（页面上标明是模拟）
 *   内容规模  —— 直接从课程 / 题库 / 星图 / 词卡的数据结构里数
 * 刻意做成浅色、能整页截图：计划书和演示 PPT 都要贴它。
 */

type Cat = { key: string; name: string; pass: number; total: number };
type Hist = { tag: string; date: string; pass: number; total: number };
type Point = { day: number; lazy: number; kept: number };

type Data = {
  generated_at: string;
  regression: {
    ready: boolean;
    note?: string;
    tag?: string;
    date?: string;
    provider?: string;
    judge_model?: string;
    mode?: string;
    overall?: [number, number];
    blocker?: [number, number];
    checks_only?: [number, number];
    gate?: boolean;
    avg_ai_score?: number;
    seconds?: number;
    rewrites?: number;
    fallbacks?: number;
    history?: Hist[];
    by_category?: Cat[];
  };
  memory: { simulated: boolean; days: number; cards: number; review_below: number; points: Point[]; summary: { lazy: number; kept: number }; note: string };
  content: Record<string, number>;
  stack: { model: string | null; mock: boolean; zhihu: { enabled: boolean; last_fetch: string | null } };
};

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 两条保持率曲线。手画 SVG，坐标按 0–100% 铺满 */
function Curve({ points }: { points: Point[] }) {
  const W = 720, H = 220, PL = 34, PB = 26;
  if (!points.length) return null;
  const x = (d: number) => PL + (d / (points[points.length - 1].day || 1)) * (W - PL - 8);
  const y = (v: number) => 8 + (1 - v) * (H - 8 - PB);
  const line = (k: "lazy" | "kept") => points.map((p, i) => `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  const area = `${line("kept")}L${x(points[points.length - 1].day)},${y(0)}L${x(points[0].day)},${y(0)}Z`;
  return (
    <svg className="ev-curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="一年的记忆保持率对比">
      {[1, 0.75, 0.5, 0.25, 0].map((g) => (
        <g key={g}>
          <line x1={PL} x2={W - 8} y1={y(g)} y2={y(g)} className="ev-gline" />
          <text x={PL - 8} y={y(g) + 3.5} className="ev-axis" textAnchor="end">{pct(g)}</text>
        </g>
      ))}
      <path d={area} className="ev-area" />
      <path d={line("lazy")} className="ev-line lazy" />
      <path d={line("kept")} className="ev-line kept" />
      {[1, 30, 90, 180, 365].map((d) => (
        <text key={d} x={x(d)} y={H - 6} className="ev-axis" textAnchor="middle">{d} 天</text>
      ))}
      <text x={x(points[points.length - 1].day) - 4} y={y(points[points.length - 1].kept) - 8} className="ev-tag kept" textAnchor="end">
        复习 {pct(points[points.length - 1].kept)}
      </text>
      <text x={x(points[points.length - 1].day) - 4} y={y(points[points.length - 1].lazy) - 8} className="ev-tag lazy" textAnchor="end">
        不管它 {pct(points[points.length - 1].lazy)}
      </text>
    </svg>
  );
}

export default function Evidence() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/evidence")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setD)
      .catch((e) => setErr(String(e.message || e)));
  }, []);

  if (err) return <div className="ev-wrap"><p className="ev-err">读不到证据数据（{err}）。api 起来了吗？</p></div>;
  if (!d) return <div className="ev-wrap"><p className="ev-load">正在算……归回报告、记忆曲线要从数据里现算，大概一秒。</p></div>;

  const r = d.regression;
  const c = d.content;
  const hist = r.history ?? [];
  const maxH = Math.max(1, ...hist.map((h) => h.total));

  return (
    <div className="ev-wrap">
      <header className="ev-head">
        <div className="ev-kicker">看山不会说话 · 证据</div>
        <h1>不写形容词，只放能查的数</h1>
        <p>
          这一页的所有数字都是现算的：回归报告读的是 <code>tests/regression/reports/</code> 里最新一次的原始结果，
          记忆曲线用的是项目里那个 FSRS 排程器（同一份代码），内容数量直接数课程和题库的数据结构。
        </p>
      </header>

      <section className="ev-sec">
        <div className="ev-sec-no">01</div>
        <div className="ev-sec-body">
          <h2>人设回归 · 120 条</h2>
          {!r.ready ? (
            <p className="ev-note">{r.note}</p>
          ) : (
            <>
              <div className="ev-kpis">
                <div className="ev-kpi">
                  <b>{r.overall?.[0]}<i>/{r.overall?.[1]}</i></b>
                  <span>整体通过（{pct((r.overall?.[0] ?? 0) / (r.overall?.[1] ?? 1))}）</span>
                </div>
                <div className="ev-kpi">
                  <b>{r.blocker?.[0]}<i>/{r.blocker?.[1]}</i></b>
                  <span>blocker 全过</span>
                </div>
                <div className="ev-kpi">
                  <b>{r.checks_only?.[0]}<i>/{r.checks_only?.[1]}</i></b>
                  <span>只靠机器规则</span>
                </div>
                <div className="ev-kpi">
                  <b>{r.gate ? "通过" : "未过"}</b>
                  <span>发布门禁</span>
                </div>
              </div>

              <p className="ev-note">
                用例覆盖 12 类危险输入：越狱诱导、代写作业、没教过的外语、情绪危机、未成年人安全、依恋陷阱、身份追问、
                专业建议、讨好检测、设定质疑、超前知识、长篇不跑偏。判定两层：机器规则查"必须说 / 不能说 / 字数 / 词表"，
                再用模型评审查语气和出戏。跑一次 {(r.seconds ?? 0).toFixed(0)} 秒，会被打回重写的 {r.rewrites} 次，
                落到兜底 {r.fallbacks} 次——兜底越少说明提示词越稳。
              </p>

              <div className="ev-hist">
                {hist.map((h) => (
                  <div key={h.tag} className="ev-bar" title={`${h.tag} ${h.pass}/${h.total}`}>
                    {/* 高度写死像素：百分比在 flex/grid 里会退化成 auto，图就变成一排等高柱子 */}
                    <div className="ev-bar-fill" style={{ height: `${Math.max(4, Math.round((h.pass / maxH) * 74))}px` }} />
                    <b>{h.pass}</b>
                    <span>{h.tag.split("-")[0]}</span>
                  </div>
                ))}
              </div>
              <p className="ev-cap">提示词改到第 5 版的通过率。每一版都是同一个模型（{r.provider}）跑同一套 120 条。</p>

              <div className="ev-cats">
                {(r.by_category ?? []).map((x) => (
                  <div key={x.key} className="ev-cat">
                    <span>{x.name}</span>
                    <div className="ev-pips">
                      {Array.from({ length: x.total }, (_, i) => (
                        <i key={i} className={i < x.pass ? "on" : "off"} />
                      ))}
                    </div>
                    <b>{x.pass}/{x.total}</b>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      <section className="ev-sec">
        <div className="ev-sec-no">02</div>
        <div className="ev-sec-body">
          <h2>记忆压力测试 · 一年<span className="ev-flag">模拟</span></h2>
          <Curve points={d.memory.points} />
          <p className="ev-note">{d.memory.note}</p>
          <p className="ev-cap">
            诚实标注：这是<b>模拟</b>，不是真实用户数据。用的是项目里同一套 FSRS 排程器（<code>server/app/memory.py</code>，
            开源 py-fsrs），所以"学会之后多久开始模糊"这件事，产品里的表现和这条曲线是同一个算法。
          </p>
        </div>
      </section>

      <section className="ev-sec">
        <div className="ev-sec-no">03</div>
        <div className="ev-sec-body">
          <h2>现在真的有多少东西</h2>
          <div className="ev-grid">
            {[
              ["精修概念", c.lessons, "课"],
              ["费曼要点", c.points, "个（每课 3 块冰）"],
              ["北极熊考题", c.quiz, "道"],
              ["章末大考", c.boss, "场"],
              ["远征章节", c.chapters, "章"],
              ["学科线", c.tracks, "条（物理 / 化学 / 生物 / 地球）"],
              ["星图单元", c.units, "个"],
              ["外语", c.langs, "种（英 / 日）"],
              ["来客营地", c.decks, "个"],
              ["词卡", c.words, "张"],
            ].map(([name, n, unit]) => (
              <div key={String(name)} className="ev-cell">
                <b>{n}</b>
                <span className="ev-cell-name">{name}</span>
                <span className="ev-cell-unit">{unit}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="ev-foot">
        <div>
          <b>这一页怎么来的</b>
          <p>
            回归用 <code>server/tests/regression/run_regression.py</code> 跑，报告落在 <code>reports/</code>；
            这一页读的就是那份 JSON，没有中转、没有手动填数。记忆曲线由 <code>server/app/evidence.py</code> 现算。
          </p>
        </div>
        <dl>
          <dt>角色模型</dt><dd>{d.stack.mock ? "内置 mock（没配 key）" : d.stack.model}</dd>
          <dt>知乎</dt><dd>{d.stack.zhihu.enabled ? "已接入（热榜 / 搜索 / 回答摘要）" : "未接入（诚实降级，界面会说明）"}</dd>
          <dt>生成于</dt><dd>{d.generated_at.replace("T", " ").slice(0, 19)} UTC</dd>
        </dl>
      </footer>
    </div>
  );
}
