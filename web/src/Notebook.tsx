import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { preloadLater } from "./preload";
import Loader from "./Loader";
import { shareCard } from "./shareCard";
import { FindBox, hits, mark } from "./Find";
import { useEffect, useRef, useState } from "react";
import { api, type Handout, type NotebookEntry, type ShelfBook, type Teachers } from "./api";
import Confirm from "./Confirm";
import "./notebook.css";
import { ease, lerp, spring } from "./motion";
import { play } from "./sfx";

/**
 * 冰屋墙上凿出来的小冰架 + 看山的本子（P0-2）。
 * - 学会一课，冰架上就多摆一样他带回来的东西（温度计、粗盐、围巾、羽毛、放大镜）
 * - 点冰架：镜头推进去 → 本子从冰架那儿飞出来摊开；一页一课：你是怎么教他的（原话）、他记住了什么
 * - 能翻页、能划掉一条（划掉 = 他忘了这一课，冰架上的东西也拿走；要再确认一次）
 */

/** 每一课带回来的东西 → 冰架上的黏土素材（顺序就是摆放顺序） */
export const ITEMS: { lesson: string; file: string; name: string }[] = [
  { lesson: "lake_fish", file: "thermo", name: "温度计" },
  { lesson: "salt_ice", file: "salt", name: "一袋粗盐" },
  { lesson: "white_breath", file: "scarf", name: "一条围巾" },
  { lesson: "fall_speed", file: "feather", name: "一根羽毛" },
  { lesson: "snow_white", file: "magnifier", name: "一块放大镜" },
  { lesson: "sea_ice", file: "seawater", name: "一小瓶海冰水" },
  { lesson: "tern_feet", file: "postcard", name: "燕鸥小姐的明信片" },
  { lesson: "iceberg_tip", file: "icecube", name: "一块方冰" },
  { lesson: "iceberg_fresh", file: "icecup", name: "一个冰杯" },
  { lesson: "iceberg_blue", file: "blueice", name: "一块蓝冰" },
  { lesson: "aurora_light", file: "compass", name: "一个指南针" },
  { lesson: "polar_night", file: "globe", name: "一个小地球仪" },
  { lesson: "lamp_fire", file: "lamp", name: "一盏小油灯" },
  { lesson: "bear_warm", file: "fur", name: "一撮白绒毛" },
  { lesson: "rust_nail", file: "nail", name: "一枚生锈的钉子" },
  { lesson: "seal_breath", file: "icering", name: "一圈冰洞的冰边" },
  { lesson: "cod_antifreeze", file: "codscale", name: "一片鳕鱼鳞" },
  { lesson: "sea_salt", file: "saltcrystal", name: "一块晒出来的盐晶" },
  { lesson: "permafrost", file: "frostsoil", name: "一块上软下硬的冻土" },
  { lesson: "tundra_plants", file: "willow", name: "一枝压平的北极柳" },
];
const itemOf = (lesson: string) => ITEMS.find((i) => i.lesson === lesson);
preloadLater(ITEMS.map((it) => `/scene/items/${it.file}.webp`), 2500);

/** 冰架上的位置（相对冰架图片：x 是物品中心，floor 是底边落在搁板上的高度）。
 *  按有几样来排：前排摆一半多一点（最多 6 个），其余放后排——后排在前排的空隙后面，高一点、小一点、被前排挡住一截。
 *  7 样以内和原来一样（前 4 后 3）；再多就整体缩小一点。 */
type Slot = { x: number; floor: number; s: number; z: number };
function shelfSlots(n: number): Slot[] {
  if (n <= 0) return [];
  const front = n <= 4 ? n : Math.min(n > 17 ? 10 : n > 14 ? 8 : n > 12 ? 7 : 6, Math.ceil(n * 0.55));
  const back = n - front;
  const shrink = n > 17 ? 0.6 : n > 14 ? 0.68 : n > 11 ? 0.74 : n > 7 ? 0.84 : 1;
  const line = (k: number, lo: number, hi: number) =>
    k === 1 ? [(lo + hi) / 2] : Array.from({ length: k }, (_, i) => lo + ((hi - lo) * i) / (k - 1));
  const fw = front <= 4 ? [0.2, 0.8] : front > 8 ? [0.09, 0.91] : front > 6 ? [0.12, 0.88] : [0.15, 0.85];
  const fx = n <= 4 ? line(4, 0.2, 0.8).slice(0, n) : line(front, fw[0], fw[1]);
  const step = front > 1 ? (fw[1] - fw[0]) / (front - 1) : 0.2;
  // 后排放在前排的空隙后面（居中取几个空隙）；空隙不够就在中间均匀排开
  const gaps = front - 1;
  const g0 = Math.floor((gaps - back) / 2);
  const bx = back <= gaps ? Array.from({ length: back }, (_, i) => fw[0] + step * (g0 + i + 0.5)) : line(back, 0.22, 0.78);
  return [
    ...fx.map((x) => ({ x, floor: 0.72, s: shrink, z: 2 })),
    ...bx.map((x) => ({ x, floor: 0.62, s: 0.86 * shrink, z: 1 })),
  ];
}

export function ShelfProp({
  entries,
  fresh,
  width,
  left,
  top,
  onOpen,
}: {
  entries: NotebookEntry[];
  /** 刚学会的那一课：它的东西"啪"地落到架子上 */
  fresh: string | null;
  width: number;
  left: number;
  top: number;
  onOpen: (r: DOMRect) => void;
}) {
  const have = new Set(entries.map((e) => e.id));
  const mem: Record<string, string | undefined> = Object.fromEntries(entries.map((e) => [e.id, e.memory]));
  const fadingN = entries.filter((e) => e.memory && e.memory !== "clear").length;
  const h = width / 1.834;
  const owned = ITEMS.filter((it) => have.has(it.lesson));
  const slots = shelfSlots(owned.length);
  return (
    <motion.button
      type="button"
      className="shelf"
      style={{ left, top, width, height: h }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.97 }}
      aria-label={`看山的本子，记了 ${entries.length} 样`}
    >
      <img src="/scene/shelf.webp" className="sh-body" alt="" draggable={false} />
      {owned.map((it, k) =>
        slots[k] ? (
          <motion.img
            key={it.lesson}
            src={`/scene/items/${it.file}.webp`}
            // 他开始忘了的那一课：东西上结一层霜（越忘越白）
            className={`sh-item${mem[it.lesson] && mem[it.lesson] !== "clear" ? ` frost ${mem[it.lesson]}` : ""}`}
            alt=""
            draggable={false}
            style={{ left: `${slots[k].x * 100}%`, bottom: `${(1 - slots[k].floor) * 100}%`, height: h * 0.36 * slots[k].s, zIndex: slots[k].z }}
            // 刚学会的那样东西从上面掉下来、压扁一下；其他的直接在
            initial={fresh === it.lesson ? { y: -h * 0.9, opacity: 0, scaleY: 1 } : false}
            animate={{ y: 0, opacity: 1, scaleY: [1, 0.82, 1.06, 1] }}
            transition={fresh === it.lesson ? { y: { type: "spring", stiffness: 420, damping: 18, delay: 0.5 }, opacity: { delay: 0.5, duration: 0.1 }, scaleY: { delay: 0.75, duration: 0.4 } } : { duration: 0 }}
          />
        ) : null,
      )}
      <span className={`sh-tag slant${entries.length ? "" : " empty"}`}>{entries.length ? `看山的本子 · ${entries.length}${fadingN ? ` · ${fadingN} 样蒙了霜` : ""}` : "看山的本子"}</span>
    </motion.button>
  );
}

function day(iso: string) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : `${d.getMonth() + 1} 月 ${d.getDate()} 日学会`;
}

export function NotebookView({
  entries,
  from,
  onClose,
  onForget,
  onGo,
  onBrain,
  canShare = true,
}: {
  /** 最后一页「教过我的人」底下那张条子：从那儿撑开成他脑子里 */
  onBrain?: (r: DOMRect) => void;
  /** 小朋友模式不往外发东西 */
  canShare?: boolean;
  entries: NotebookEntry[];
  /** 冰架在屏幕上的位置：本子从那儿飞出来 */
  from: DOMRect | null;
  onClose: () => void;
  onForget: (id: string) => void;
  /** 本子是空的：去远征 */
  onGo: () => void;
}) {
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const [asking, setAsking] = useState(false);
  const [draftFor, setDraftFor] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // 本子里的另一页：教过我的人（你 + 他学会以后去知乎读的答主）
  const [who, setWho] = useState(false);
  const found = q.trim()
    ? entries
        .map((x, k) => ({ x, k }))
        .filter(({ x }) => hits(q, x.title, x.subject, x.quote, ...(x.points ?? []), ...(x.dodged ?? [])))
    : [];
  const e = entries[Math.min(i, entries.length - 1)];
  const it = e ? itemOf(e.id) : undefined;

  useEffect(() => {
    if (i > entries.length - 1) setI(Math.max(0, entries.length - 1));
  }, [entries.length, i]);

  function go(n: number) {
    if (n < 0 || n >= entries.length || n === i) return;
    setDir(n > i ? 1 : -1);
    setI(n);
    play("page", { rate: 0.95 + n * 0.02 });
  }
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (asking) return;
      if (draftFor) {
        if (ev.key === "Escape") setDraftFor(null);
        return;
      }
      if (ev.key === "Escape") onClose();
      else if (ev.key === "ArrowRight") go(i + 1);
      else if (ev.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 从冰架飞出来：起点是冰架中心相对屏幕中心的位移
  const fx = from ? from.left + from.width / 2 - window.innerWidth / 2 : 0;
  const fy = from ? from.top + from.height / 2 - window.innerHeight / 2 : 120;

  return (
    <>
      <Guide id="notebook" />
    <motion.div className="nb" role="dialog" aria-label="看山的本子" initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
      <motion.div
        className="nb-scrim"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.25 } }}
        transition={lerp(0.35)}
      />
      <motion.div
        className="nb-book"
        initial={{ x: fx, y: fy, scale: 0.2, rotate: -14, opacity: 0 }}
        animate={{ x: 0, y: 0, scale: 1, rotate: -1.2, opacity: 1 }}
        exit={{ x: fx, y: fy, scale: 0.2, rotate: -10, opacity: 0, transition: { duration: 0.32, ease: ease.in } }}
        transition={spring.swing}
      >
        {/* 书脊上的线圈 */}
        <div className="nb-rings" aria-hidden>
          {Array.from({ length: 9 }, (_, k) => (
            <i key={k} />
          ))}
        </div>

        <header className="nb-head">
          <motion.b className="slant" initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.15 }}>
            看山的本子
          </motion.b>
          <span>{entries.length ? `记了 ${entries.length} 样` : "还是空的"}</span>
          {entries.length > 4 && !who && <FindBox className="nb-find" value={q} onChange={setQ} placeholder="找一课、一句话" label="在本子里找" />}
          {/* 本子空着也能翻到这一页：登录的人的书架（知乎收藏夹）在这页底下 */}
          {(
            <button type="button" className={`nb-who slant${who ? " on" : ""}`} onClick={() => setWho(!who)} aria-pressed={who}>
              {who ? "回到本子" : "教过我的人"}
            </button>
          )}
          <button type="button" className="nb-x" onClick={onClose} aria-label="合上本子">
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
              <path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <AnimatePresence>
          {q.trim() && (
            <motion.ul className="nb-results" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={spring.swing}>
              {found.length ? (
                found.map(({ x, k }) => {
                  const hit = [x.quote, ...(x.points ?? []), ...(x.dodged ?? [])].find((t) => hits(q, t) && t);
                  return (
                    <li key={x.id}>
                      <button
                        type="button"
                        onClick={() => {
                          go(k);
                          setQ("");
                        }}
                      >
                        <b>{mark(x.title, q)}</b>
                        {hit && <small>{mark(hit, q)}</small>}
                      </button>
                    </li>
                  );
                })
              ) : (
                <li className="none">没找到"{q.trim()}"。</li>
              )}
            </motion.ul>
          )}
        </AnimatePresence>
        <AnimatePresence>{who && <TeachersPage key="who" onClose={() => setWho(false)} onBrain={onBrain} />}</AnimatePresence>
        {who ? null : e ? (
          <div className="nb-body">
            {/* 右边伸出来的索引贴：每一课一张，贴着它带回来的东西 */}
            <nav className="nb-tabs" aria-label="翻到">
              {entries.map((x, k) => {
                const ix = itemOf(x.id);
                return (
                  <motion.button
                    key={x.id}
                    type="button"
                    className={`nb-tab${k === i ? " on" : ""}`}
                    onClick={() => go(k)}
                    initial={{ x: -30, opacity: 0 }}
                    animate={{ x: k === i ? 10 : 0, opacity: 1 }}
                    transition={{ ...spring.swing, delay: 0.2 + k * 0.05 }}
                    aria-current={k === i}
                    title={x.title}
                  >
                    {ix && <img src={`/scene/items/${ix.file}.webp`} alt="" draggable={false} />}
                  </motion.button>
                );
              })}
            </nav>

            <div className="nb-page-wrap">
              <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                <motion.article
                  key={e.id}
                  className="nb-page"
                  custom={dir}
                  variants={{
                    in: (d: number) => ({ rotateY: d > 0 ? 70 : -70, x: d > 0 ? 40 : -40, opacity: 0 }),
                    on: { rotateY: 0, x: 0, opacity: 1 },
                    out: (d: number) => ({ rotateY: d > 0 ? -70 : 70, x: d > 0 ? -40 : 40, opacity: 0, transition: { duration: 0.22, ease: ease.in } }),
                  }}
                  initial="in"
                  animate="on"
                  exit="out"
                  transition={spring.swing}
                >
                  <div className="nb-titlebar">
                    <div>
                      <p className="nb-meta">
                        <span className="nb-subj">{e.subject}</span>
                        <span>{day(e.learned_at)}</span>
                        {e.memory && <span className={`nb-mem ${e.memory}`}>{e.memory_name}</span>}
                      </p>
                      <h3>{e.title}</h3>
                    </div>
                    {it && (
                      <motion.figure
                        className="nb-item"
                        initial={{ scale: 0, rotate: -20 }}
                        animate={{ scale: 1, rotate: 6 }}
                        transition={{ ...spring.pop, delay: 0.25 }}
                      >
                        <img src={`/scene/items/${it.file}.webp`} alt="" draggable={false} />
                        <figcaption>带回冰屋：{it.name}</figcaption>
                      </motion.figure>
                    )}
                  </div>

                  {e.quote && (
                    <blockquote className="nb-quote">
                      <small>你是这么教他的</small>
                      <span>{e.quote}</span>
                    </blockquote>
                  )}

                  {e.source && (
                    <a className="nb-src" href={e.source.url} target="_blank" rel="noopener noreferrer">
                      {e.source.author.avatar ? <img src={e.source.author.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <i aria-hidden />}
                      <span>
                        <small>他学会以后，去知乎找了找</small>
                        <b>@{e.source.author.name}</b> 也是这么讲的
                        <em>
                          {e.source.author.badge || e.source.author.headline ? `${e.source.author.badge || e.source.author.headline} · ` : ""}
                          {e.source.author.votes} 赞同 · 去看原文
                        </em>
                      </span>
                    </a>
                  )}

                  <small className="nb-label">他记住了</small>
                  <ul className="nb-points">
                    {e.points.map((p, k) => (
                      <motion.li
                        key={k}
                        initial={{ opacity: 0, x: 16 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ ...spring.soft, delay: 0.18 + k * 0.07 }}
                      >
                        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
                          <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        {p}
                      </motion.li>
                    ))}
                  </ul>
                  <ShareCardBtn entry={e} />

                  {!!e.dodged?.length && (
                    <>
                      <small className="nb-label dodged">他差点信了</small>
                      <ul className="nb-points nb-dodged">
                        {e.dodged.map((p, k) => (
                          <motion.li
                            key={p}
                            initial={{ opacity: 0, x: 16 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ ...spring.soft, delay: 0.18 + (e.points.length + k) * 0.07 }}
                          >
                            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
                              <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                            </svg>
                            <s>{p}</s>
                          </motion.li>
                        ))}
                      </ul>
                    </>
                  )}

                  {canShare && !!e.own_words && (
                    <button type="button" className="nb-zhihu slant" onClick={() => setDraftFor(e.id)}>
                      <svg viewBox="0 0 20 20" aria-hidden>
                        <path d="M4 15.5V5a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 16 5v7a1.5 1.5 0 0 1-1.5 1.5H8L4 16.5Z" />
                        <path d="M7.5 7.5h5M7.5 10h3" />
                      </svg>
                      把你讲的整理成知乎回答
                    </button>
                  )}
                  <AnimatePresence>
                    {draftFor === e.id && <ZhihuDraft key={e.id} lid={e.id} onClose={() => setDraftFor(null)} />}
                  </AnimatePresence>

                  <button type="button" className="nb-forget" onClick={() => setAsking(true)}>
                    划掉这一条
                  </button>
                </motion.article>
              </AnimatePresence>
            </div>

            <div className="nb-turn">
              <button type="button" disabled={i === 0} onClick={() => go(i - 1)} aria-label="上一页">
                <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                  <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <span>
                {i + 1} / {entries.length}
              </span>
              <button type="button" disabled={i >= entries.length - 1} onClick={() => go(i + 1)} aria-label="下一页">
                <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                  <path d="M4 1.5 8.5 6 4 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          </div>
        ) : (
          <div className="nb-empty">
            <motion.img
              src="/kanshan/idle.png"
              alt=""
              draggable={false}
              initial={{ y: 30, opacity: 0, rotate: -8 }}
              animate={{ y: 0, opacity: 1, rotate: -4 }}
              transition={{ ...spring.pop, delay: 0.2 }}
            />
            <p>本子还是空的。</p>
            <small>去远征，教他第一样东西。学会了，这里就会记下你是怎么教他的。</small>
            <button type="button" className="nb-go slant" onClick={onGo}>
              去远征
            </button>
          </div>
        )}
      </motion.div>

      <AnimatePresence>
        {asking && e && (
          <Confirm
            key="forget"
            question={`把"${e.title}"从本子里划掉？他会忘了这一课，架子上的${it?.name ?? "东西"}也会拿走。`}
            okText="划掉"
            danger
            onCancel={() => setAsking(false)}
            onOk={() => {
              setAsking(false);
              onForget(e.id);
            }}
          />
        )}
      </AnimatePresence>
    </motion.div>
    </>
  );
}


/**
 * 讲给看山，也讲给知乎（docs/ZHIHU.md 第 4 条）。
 * 知乎没有开放发布接口：我们只把你自己的话理顺成一篇回答草稿，你可以改，复制后自己去知乎发。
 */
/** 教过我的人：第一个永远是你；后面是他学会以后去知乎读过的答主（@作者，按答主合并） */
function TeachersPage({ onClose, onBrain }: { onClose: () => void; onBrain?: (r: DOMRect) => void }) {
  const [t, setT] = useState<Teachers | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    api.teachers().then(setT).catch(() => setErr(true));
  }, []);
  return (
    <motion.section
      className="nb-teachers"
      initial={{ rotateY: 60, x: 40, opacity: 0 }}
      animate={{ rotateY: 0, x: 0, opacity: 1 }}
      exit={{ rotateY: -60, x: -40, opacity: 0, transition: { duration: 0.2, ease: ease.in } }}
      transition={spring.swing}
    >
      <h3>教过我的人</h3>
      {!t && !err && <p className="nb-t-none">正在翻……</p>}
      {err && <p className="nb-t-none">这一页一时翻不开。</p>}
      {t && (
        <ol>
          <motion.li className="nb-t-you" initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.1 }}>
            <span className="nb-t-mark slant">你</span>
            <div>
              <b>你</b>
              <small>第一个教我的人。我学会的 {t.you} 样东西，都是你讲给我听的。</small>
            </div>
          </motion.li>
          {t.people.map((p, k) => (
            <motion.li key={p.author.name} initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.16 + k * 0.06 }}>
              {p.author.avatar ? <img src={p.author.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <span className="nb-t-mark">{p.author.name.slice(0, 1)}</span>}
              <div>
                <b>@{p.author.name}</b>
                {(p.author.badge || p.author.headline) && <small>{p.author.badge || p.author.headline}</small>}
                <p className="nb-t-lessons">
                  {p.lessons.map((l) => (
                    <span key={l.id} className="nb-t-lesson">
                      <a href={l.url} target="_blank" rel="noopener noreferrer" title={l.excerpt}>
                        {l.title}
                      </a>
                      <HandoutBtn url={l.url} />
                    </span>
                  ))}
                </p>
              </div>
            </motion.li>
          ))}
        </ol>
      )}
      {t && !t.zhihu && <p className="nb-t-none">这个模式下，他不去知乎找东西读。</p>}
      {t && t.zhihu && !t.people.length && <p className="nb-t-none">他还没去知乎读过。学会一课以后，他会去找找谁把这件事讲得最好。</p>}
      {t && t.people.length > 0 && <p className="nb-t-foot">这些是他学会以后，自己去知乎读的回答。点课名去看原文；"讲义"是知乎把那篇回答做成的 PPT。</p>}
      {t && t.library ? (
        <p className="nb-t-lib">
          <b className="slant">看山们的图书馆</b>
          <span>
            每只看山学会一课以后读到的好回答，都收进了一个知乎知识库，现在 <em>{t.library}</em> 篇。讲课卡住去图书馆，先在这里找。
          </span>
        </p>
      ) : null}
      {t && t.shelf && t.shelf.length > 0 && <Shelf books={t.shelf} />}
      {t && onBrain && (
        <motion.button
          type="button"
          className="nb-t-brain"
          onClick={(ev) => onBrain(ev.currentTarget.getBoundingClientRect())}
          initial={{ y: 14, rotate: 3, opacity: 0 }}
          animate={{ y: 0, rotate: -2, opacity: 1 }}
          transition={{ ...spring.pop, delay: 0.3 + t.people.length * 0.06 }}
        >
          <svg viewBox="0 0 40 30" width="40" height="30" aria-hidden>
            <circle cx="8" cy="20" r="4" />
            <circle cx="20" cy="8" r="4" />
            <circle cx="32" cy="18" r="4" />
            <circle cx="22" cy="25" r="2.6" />
            <path d="M11 18 17 10M23 9l6 7M29 20l-5 4M11 21l9 4" />
          </svg>
          <span>
            <b>你们教我的，都连在我脑子里</b>
            <small>翻开看看</small>
          </span>
        </motion.button>
      )}
      <button type="button" className="nb-t-back" onClick={onClose}>
        回到本子
      </button>
    </motion.section>
  );
}

/** 讲义：把一篇知乎回答交给知乎做成 PPT（异步，一两分钟），做好了就能下载 */
function HandoutBtn({ url }: { url: string }) {
  const [h, setH] = useState<Handout | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let off = false;
    api.handout(url).then((r) => !off && setH(r)).catch(() => {});
    return () => {
      off = true;
    };
  }, [url]);
  // 在做：每 6 秒问一次
  useEffect(() => {
    if (h?.status !== "working") return;
    const t = window.setTimeout(() => {
      api.handout(url).then(setH).catch(() => {});
    }, 6000);
    return () => window.clearTimeout(t);
  }, [h, url]);
  if (!h) return null;
  if (h.status === "done" && h.file)
    return (
      <a className="nb-ho done" href={h.file} target="_blank" rel="noopener noreferrer" title="知乎做的 PPT">
        下载讲义
      </a>
    );
  if (h.status === "working")
    return (
      <span className="nb-ho working" aria-live="polite">
        知乎在做讲义<i aria-hidden>…</i>
      </span>
    );
  return (
    <button
      type="button"
      className="nb-ho"
      title={msg || "让知乎把这篇回答做成一份 PPT 讲义"}
      onClick={() => {
        setMsg("");
        api
          .handoutMake(url)
          .then((r) => {
            setH(r);
            play("select");
          })
          .catch((e: unknown) => setMsg(e instanceof Error ? e.message : "等一下再试。"));
      }}
    >
      {msg ? msg : h.status === "failed" ? "再做一次讲义" : "做成讲义"}
    </button>
  );
}

/** 书架：你的公开知乎收藏夹，一个收藏夹一根书脊；抽出来是里面的回答 / 文章（@作者，链回原文） */
function Shelf({ books }: { books: ShelfBook[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const b = open === null ? null : books[open];
  return (
    <section className="nb-shelf" aria-label="你的书架">
      <h4>
        <b className="slant">你的书架</b>
        <small>你在知乎的收藏夹。他也偷偷翻了翻，冰钓的时候会钓到里面的东西。</small>
      </h4>
      <div className="nb-spines" role="tablist">
        {books.map((x, k) => (
          <motion.button
            key={x.url || x.title}
            type="button"
            role="tab"
            aria-selected={open === k}
            className={`nb-spine s${k % 5}${open === k ? " on" : ""}`}
            onClick={() => {
              setOpen(open === k ? null : k);
              play("select", { rate: 1 + k * 0.06 });
            }}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: open === k ? -10 : 0, opacity: 1 }}
            transition={{ ...spring.pop, delay: open === null ? 0.1 + k * 0.05 : 0 }}
          >
            <span>{x.title}</span>
            <small>{x.items.length}</small>
          </motion.button>
        ))}
      </div>
      <AnimatePresence mode="wait">
        {b && (
          <motion.ul
            key={open}
            className="nb-shelf-items"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0, transition: { duration: 0.16 } }}
            transition={{ duration: 0.28, ease: [0.3, 0, 0.2, 1] }}
          >
            {b.items.map((it) => (
              <li key={it.url}>
                <a href={it.url} target="_blank" rel="noopener noreferrer">
                  <b>{it.title}</b>
                  <small>
                    {it.author ? `@${it.author} · ` : ""}
                    {it.kind === "article" ? "文章" : it.kind === "question" ? "问题" : it.kind === "pin" ? "想法" : "回答"}
                  </small>
                </a>
                {(it.kind === "answer" || it.kind === "article") && <HandoutBtn url={it.url} />}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </section>
  );
}

function ZhihuDraft({ lid, onClose }: { lid: string; onClose: () => void }) {
  const [d, setD] = useState<{ title: string; body: string; note: string; search_url: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // 打开就滚到眼前（本子一页放不下）
  useEffect(() => {
    const t = setTimeout(() => box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [d, err]);
  useEffect(() => {
    api
      .zhihuDraft(lid)
      .then((r) => {
        setD(r);
        setBody(`${r.body}\n\n${r.note}`);
      })
      .catch((x: Error & { detail?: string }) => setErr(x.detail ?? "这会儿整理不了，等一下再试。"));
  }, [lid]);
  async function copy() {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(`${d.title}\n\n${body}`);
      setCopied(true);
      play("chime");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr("没能复制。可以手动选中文字复制。");
    }
  }
  return (
    <motion.div
      ref={box}
      className="zd"
      initial={{ opacity: 0, y: 30, rotate: -2 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      exit={{ opacity: 0, y: 20, transition: { duration: 0.18 } }}
      transition={spring.swing}
    >
      <header className="zd-head">
        <b className="slant">知乎回答 · 草稿</b>
        <button type="button" className="zd-x" onClick={onClose} aria-label="收起">
          <svg viewBox="0 0 12 12" aria-hidden>
            <path d="M2 2l8 8M10 2l-8 8" />
          </svg>
        </button>
      </header>
      {err && <p className="zd-err">{err}</p>}
      {!d && !err && <Loader size="sm" tone="light" className="zd-ldr" say="正在把你讲过的话理一理……" />}
      {d && (
        <>
          <h4>{d.title}</h4>
          <textarea value={body} onChange={(ev) => setBody(ev.target.value)} rows={7} aria-label="回答草稿，可以改" />
          <p className="zd-why">只用了你自己说过的话，没加新观点。知乎没有开放发布接口，发不发、怎么改都由你。</p>
          <div className="zd-acts">
            <motion.button type="button" className="zd-copy slant" onClick={copy} whileTap={{ scale: 0.94 }}>
              {copied ? "复制好了" : "复制全文"}
            </motion.button>
            <a className="zd-go slant" href={d.search_url} target="_blank" rel="noopener noreferrer">
              去知乎找这个问题
              <svg viewBox="0 0 12 12" aria-hidden>
                <path d="M4 2h6v6M10 2 3 9" />
              </svg>
            </a>
          </div>
        </>
      )}
    </motion.div>
  );
}

/** 做成分享卡：这一课画成一张图，手机上调系统分享，电脑上存成 PNG（shareCard.ts） */
function ShareCardBtn({ entry }: { entry: NotebookEntry }) {
  const [st, setSt] = useState<"idle" | "busy" | "saved" | "shared" | "fail">("idle");
  useEffect(() => {
    if (st === "saved" || st === "shared" || st === "fail") {
      const t = setTimeout(() => setSt("idle"), 2400);
      return () => clearTimeout(t);
    }
  }, [st]);
  return (
    <button
      type="button"
      className={`nb-share slant${st !== "idle" ? " " + st : ""}`}
      disabled={st === "busy"}
      onClick={() => {
        setSt("busy");
        shareCard(entry, "你")
          .then((r) => setSt(r))
          .catch(() => setSt("fail"));
      }}
    >
      <svg viewBox="0 0 20 20" aria-hidden>
        <rect x="3" y="3" width="14" height="14" rx="2" />
        <path d="m3 13 4-4 4 4 2-2 4 4" />
        <circle cx="13" cy="7" r="1.4" />
      </svg>
      {st === "busy" ? "在画……" : st === "saved" ? "存好了" : st === "shared" ? "分享出去了" : st === "fail" ? "没画出来，再试一次？" : "做成分享卡"}
    </button>
  );
}
