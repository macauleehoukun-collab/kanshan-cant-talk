import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useState } from "react";
import { api, type Diary, type OccasionEvent } from "./api";
import { lazyView } from "./lazyView";

const ReportView = lazyView(() => import("./Report"));
const NightView = lazyView(() => import("./NightDiary"));
import { DEMO } from "./Settings";
import { spring, coverR, irisClose } from "./motion";
import { play } from "./sfx";
import "./calendar.css";

/**
 * 冰屋墙上的日历（docs/PRODUCT.md 第七节 #3 #4）。
 * 来过的日子画一片雪花；翻开是一整个月 + "这一周"（给大人看：学了什么、卡在哪）。
 * 打开方式：从墙上那本日历的位置圆形展开，日历本身从那儿掉下来，雪花一片片盖上去。
 */

const MONTH = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"];
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

export function Flake({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className="flake">
      <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        {[0, 60, 120].map((r) => (
          <g key={r} transform={`rotate(${r} 12 12)`}>
            <path d="M12 2v20" />
            <path d="M12 6l-3-3M12 6l3-3M12 18l-3 3M12 18l3 3" />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** 墙上的日历：今天第一次来，一片雪花落到日历上 */
export function CalendarProp({
  left,
  top,
  height,
  streak,
  fresh,
  ribbon = false,
  night = null,
  tag = true,
  onOpen,
}: {
  left: number;
  top: number;
  height: number;
  streak: number;
  fresh: boolean;
  /** 成长报告写好了还没看：日历上夹一条橙色书签、标签说"他写了一份成长报告" */
  ribbon?: boolean;
  /** 夜间日记还没看的那天（昨晚 / 今晚）：日历底下塞着一页纸 */
  night?: { day: string; tonight: boolean } | null;
  /** 冰屋里同一时间只亮一个标签：轮不到它时，"今天也来了"只在悬停时出来（雪花照样落） */
  tag?: boolean;
  onOpen: (r: DOMRect) => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <motion.button
      type="button"
      className="cal-prop"
      style={{ left, top, height, width: height * 0.74 }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => setHover(false)}
      initial={{ opacity: 0, rotate: -8, y: -20 }}
      animate={{ opacity: 1, rotate: 0, y: 0 }}
      transition={{ ...spring.pop, delay: 0.5 }}
      whileTap={{ scale: 0.94 }}
      aria-label={ribbon ? "日历：夹着一份新的成长报告" : night ? "日历：夹着他的日记" : streak > 1 ? `日历：连续来了 ${streak} 天` : "日历"}
    >
      {/* 挂在钉子上，碰一下会晃 */}
      <motion.img
        src="/scene/items/calendar.webp"
        alt=""
        draggable={false}
        style={{ transformOrigin: "50% 4%" }}
        animate={hover ? { rotate: [0, 5, -4, 2, 0] } : { rotate: 0 }}
        transition={{ duration: 0.9, ease: "easeOut" }}
      />
      <AnimatePresence>
        {fresh && (
          <motion.span
            key="drop"
            className="cal-drop"
            initial={{ y: -90, rotate: -90, opacity: 0, scale: 0.6 }}
            animate={{ y: 0, rotate: 0, opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.4 }}
            transition={{ type: "spring", stiffness: 160, damping: 11, delay: 1.4 }}
          >
            <Flake size={Math.round(height * 0.16)} />
          </motion.span>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {night && !ribbon && (
          <motion.i
            key="night"
            className="cal-prop-page"
            aria-hidden
            initial={{ y: -16, rotate: 0, opacity: 0 }}
            animate={{ y: 0, rotate: [8, 4, 8], opacity: 1 }}
            exit={{ y: -16, opacity: 0 }}
            transition={{ y: { ...spring.pop, delay: 1 }, opacity: { delay: 1 }, rotate: { duration: 3, repeat: Infinity, ease: "easeInOut" } }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {ribbon && (
          <motion.i
            key="ribbon"
            className="cal-prop-ribbon"
            aria-hidden
            initial={{ scaleY: 0 }}
            animate={{ scaleY: 1, rotate: [0, -6, 5, -3, 0] }}
            exit={{ scaleY: 0 }}
            transition={{ scaleY: { ...spring.pop, delay: 1 }, rotate: { duration: 1, delay: 1.6, repeat: Infinity, repeatDelay: 4 } }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {(hover || ((fresh || ribbon || night) && tag)) && (
          <motion.span
            className="cal-tag slant"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ ...spring.pop, delay: fresh && tag && !hover ? 1.8 : 0 }}
          >
            {ribbon ? "他写了一份成长报告" : night ? (night.tonight ? "他今晚在写日记" : "昨晚他写了日记") : fresh ? (streak > 1 ? `连续第 ${streak} 天` : "今天也来了") : streak > 1 ? `日历 · 连续 ${streak} 天` : "日历"}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * 日历里夹着的橙色书签：成长报告（每满 30 天一期）。
 * 有没看过的：书签抖一下、挂"新"；还没满：写"还有 N 天"，点了只晃一下；演示模式能提前看看这一期。
 */
function ReportRibbon({ list, onOpen }: { list: NonNullable<Diary["reports"]>; onOpen: (which: number, r: DOMRect) => void }) {
  const latest = list.items[0];
  const fresh = list.unseen > 0;
  return (
    <div className="cal-ribbons">
      {list.items.slice(1, 3).reverse().map((it) => (
        <motion.button
          key={it.n}
          type="button"
          className="cal-ribbon old"
          onClick={(e) => onOpen(it.n, e.currentTarget.getBoundingClientRect())}
          aria-label={`成长报告 第 ${it.n} 期`}
          initial={{ x: -30, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          whileHover={{ y: -3 }}
          transition={{ ...spring.pop, delay: 0.7 }}
        >
          <small>No.{it.n}</small>
        </motion.button>
      ))}
      <motion.button
        type="button"
        className={`cal-ribbon${fresh ? " fresh" : ""}`}
        onClick={(e) => onOpen(latest.n, e.currentTarget.getBoundingClientRect())}
        initial={{ x: -40, opacity: 0 }}
        animate={fresh ? { x: 0, opacity: 1, rotate: [0, -4, 3, -1.5, 0] } : { x: 0, opacity: 1 }}
        whileHover={{ y: -3 }}
        transition={fresh ? { x: { ...spring.pop, delay: 0.6 }, opacity: { delay: 0.6 }, rotate: { duration: 0.9, delay: 1.3, repeat: Infinity, repeatDelay: 3 } } : { ...spring.pop, delay: 0.6 }}
        aria-label={`成长报告 第 ${latest.n} 期${fresh ? "（新）" : ""}`}
      >
        {fresh && <em>新</em>}
        <b>成长报告</b>
        <small>No.{latest.n}</small>
      </motion.button>
    </div>
  );
}

function shift(y: number, m: number, d: number): string {
  const t = new Date(y, m - 1 + d, 1);
  return `${t.getFullYear()}-${t.getMonth() + 1}`;
}

function md(s: string) {
  const [, m, d] = s.split("-").map(Number);
  return `${m}.${d}`;
}

export default function CalendarBook({
  origin,
  onClose,
  onPreview,
  openNight,
}: {
  origin: { x: number; y: number };
  onClose: () => void;
  /** 从墙上那页"昨晚的日记"点进来：日历落定后直接翻开那一篇 */
  openNight?: string | null;
  /** 评委 / 演示：提前看看那一天 */
  onPreview?: (ev: OccasionEvent) => void;
}) {
  const [data, setData] = useState<Diary | null>(null);
  const [bdayEdit, setBdayEdit] = useState(false);
  const [bm, setBm] = useState(1);
  const [bd, setBd] = useState(1);
  const [bdayErr, setBdayErr] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [dir, setDir] = useState(0);
  const [report, setReport] = useState<{ which: number | "preview"; at: { x: number; y: number } } | null>(null);
  const [night, setNight] = useState<{ day: string; at: { x: number; y: number } } | null>(null);
  function openDay(day: string, el: Element | null) {
    play("open");
    const r = el?.getBoundingClientRect();
    setNight({ day, at: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 } });
  }
  // 从"昨晚的日记"进来：雪花落完再从那一格翻开
  useEffect(() => {
    if (!openNight) return;
    const id = setTimeout(() => openDay(openNight, document.querySelector(`.cal-day[data-day="${openNight}"]`)), 1300);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function load(month?: string) {
    api
      .diary(month)
      .then((d) => {
        setData(d);
        setErr(false);
      })
      .catch(() => setErr(true));
  }
  useEffect(() => load(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (report || night) return; // 成长报告 / 日记开着：键盘归它
      if (e.key === "Escape") onClose();
      if (data && e.key === "ArrowLeft") turn(-1);
      if (data && e.key === "ArrowRight") turn(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const todayYm = data ? data.today.slice(0, 7).replace(/-0?/, "-") : "";
  const isThisMonth = data ? `${data.year}-${data.month}` === todayYm : true;
  const todayNum = data && isThisMonth ? Number(data.today.slice(8)) : -1;

  function turn(d: number) {
    if (!data) return;
    if (d > 0 && isThisMonth) return; // 还没到的月份不翻
    play("select");
    setDir(d);
    load(shift(data.year, data.month, d));
  }

  const cells = useMemo(() => {
    if (!data) return [];
    const out: (number | null)[] = Array(data.first_weekday).fill(null);
    for (let i = 1; i <= data.length; i++) out.push(i);
    while (out.length % 7) out.push(null);
    return out;
  }, [data]);

  const w = data?.week;
  // 这个月里有哪几天是"日子"（看山生日 / 燕鸥小姐 / 你的生日）
  const occDays = useMemo(() => {
    const m = new Map<number, string>();
    if (!data) return m;
    const mm = String(data.month).padStart(2, "0");
    if (data.month === 4) m.set(1, "他生日");
    if (data.user_bday && data.user_bday.startsWith(mm)) m.set(Number(data.user_bday.slice(3)), "你生日");
    return m;
  }, [data]);

  async function saveBday(clear = false) {
    try {
      const r = await api.setBday(clear ? null : `${String(bm).padStart(2, "0")}-${String(bd).padStart(2, "0")}`);
      play("select");
      setBdayEdit(false);
      setBdayErr(null);
      setData((d) => (d ? { ...d, user_bday: r.user_bday, occasions: r.occasions } : d));
    } catch (e) {
      setBdayErr((e as Error & { detail?: string }).detail || "没记上，再试一次。");
    }
  }
  const at = `circle(0% at ${(origin.x / window.innerWidth) * 100}% ${(origin.y / window.innerHeight) * 100}%)`;
  return (
    <>
      <Guide id="calendar" />
    <motion.div
      className="cal"
      initial={{ clipPath: at }}
      animate={{ clipPath: `circle(150% at ${(origin.x / window.innerWidth) * 100}% ${(origin.y / window.innerHeight) * 100}%)`, transitionEnd: { clipPath: "none" } }}
      exit={{ clipPath: [`circle(${coverR(origin.x, origin.y)}px at ${(origin.x / window.innerWidth) * 100}% ${(origin.y / window.innerHeight) * 100}%)`, at], transition: irisClose }}
      transition={{ duration: 0.7, ease: [0.6, 0, 0.3, 1] }}
    >
      <div className="cal-bg" aria-hidden>
        <i className="b1" />
        <i className="b2" />
      </div>
      {data && (
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.b
            key={`${data.year}-${data.month}`}
            className="cal-giant"
            aria-hidden
            initial={{ x: dir >= 0 ? 160 : -160, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: dir >= 0 ? -160 : 160, opacity: 0 }}
            transition={spring.swing}
          >
            {MONTH[data.month - 1]}
          </motion.b>
        </AnimatePresence>
      )}

      <div className="cal-hud">
        <motion.button
          className="to-menu slant"
          onClick={onClose}
          whileTap={{ scale: 0.92 }}
          initial={{ x: -30, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ ...spring.swing, delay: 0.4 }}
        >
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          冰屋
        </motion.button>
        <motion.div className="cal-plate" initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.5 }}>
          <b className="slant">日历</b>
          <span>{data ? `一共来了 ${data.total} 天` : "……"}</span>
        </motion.div>
        {data?.reports && data.reports.items.length > 0 && (
          <ReportRibbon
            list={data.reports}
            onOpen={(which, r) => {
              play("open");
              setReport({ which, at: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
            }}
          />
        )}
      </div>

      <div className="cal-body">
        {/* 一整个月：从墙上那本掉下来 */}
        <motion.div
          className="cal-paper-wrap"
          initial={{ y: -260, rotate: -14, scale: 0.4, opacity: 0 }}
          animate={{ y: 0, rotate: -1.5, scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 120, damping: 14, delay: 0.25 }}
        >
        <section className="cal-paper">
          <i className="cal-ring r1" aria-hidden />
          <i className="cal-ring r2" aria-hidden />
          <header className="cal-head">
            <button type="button" className="cal-turn" onClick={() => turn(-1)} aria-label="上一个月">
              <svg viewBox="0 0 12 12" aria-hidden>
                <path d="M8 1.5 3.5 6 8 10.5" />
              </svg>
            </button>
            <h3>
              {data ? (
                <>
                  <small>{data.year}</small>
                  {MONTH[data.month - 1]}
                </>
              ) : (
                "……"
              )}
            </h3>
            <button type="button" className="cal-turn" onClick={() => turn(1)} disabled={isThisMonth} aria-label="下一个月">
              <svg viewBox="0 0 12 12" aria-hidden>
                <path d="M4 1.5 8.5 6 4 10.5" />
              </svg>
            </button>
          </header>
          <div className="cal-grid">
            {WEEK.map((d) => (
              <span key={d} className="cal-wd">
                {d}
              </span>
            ))}
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={data ? `${data.year}-${data.month}` : "x"}
                className="cal-days"
                initial={{ x: dir >= 0 ? 60 : -60, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: dir >= 0 ? -60 : 60, opacity: 0, transition: { duration: 0.15 } }}
                transition={spring.swing}
              >
                {cells.map((n, i) => {
                  const seen = n !== null && data!.visited.includes(n);
                  const k = n ? data!.visited.indexOf(n) : -1;
                  const wrote = n !== null && (data!.nights ?? []).includes(n);
                  const iso = n !== null ? `${data!.year}-${String(data!.month).padStart(2, "0")}-${String(n).padStart(2, "0")}` : "";
                  return (
                    <span
                      key={i}
                      data-day={iso || undefined}
                      className={`cal-day${n === null ? " blank" : ""}${seen ? " seen" : ""}${n === todayNum ? " today" : ""}${
                        isThisMonth && n !== null && n > todayNum ? " later" : ""
                      }${wrote ? " wrote" : ""}${wrote && iso === data!.night_unread ? " fresh" : ""}`}
                      {...(wrote
                        ? {
                            role: "button",
                            tabIndex: 0,
                            "aria-label": `${data!.month} 月 ${n} 日的日记`,
                            onClick: (ev: { currentTarget: Element }) => openDay(iso, ev.currentTarget),
                            onKeyDown: (ev: { key: string; currentTarget: Element }) => ev.key === "Enter" && openDay(iso, ev.currentTarget),
                          }
                        : {})}
                    >
                      {wrote && <i className="cal-page" aria-hidden />}
                      {n !== null && <em>{n}</em>}
                      {seen && (
                        <motion.i
                          initial={{ scale: 2.4, rotate: -60, opacity: 0 }}
                          animate={{ scale: 1, rotate: (n! * 37) % 40 - 20, opacity: 1 }}
                          transition={{ ...spring.pop, delay: 0.75 + k * 0.08 }}
                        >
                          <Flake size={26} />
                        </motion.i>
                      )}
                      {n === todayNum && <b className="cal-today slant">今天</b>}
                      {n !== null && occDays.has(n) && <b className="cal-occ slant">{occDays.get(n)}</b>}
                    </span>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          </div>
          {data && (
            <motion.p
              className="cal-streak"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ ...spring.swing, delay: 1 }}
            >
              <Flake size={20} />
              {data.streak > 1 ? (
                <>
                  连续 <b>{data.streak}</b> 天
                </>
              ) : data.streak === 1 ? (
                "今天来了。明天再来，就是连续两天。"
              ) : (
                "今天还没来过。"
              )}
              {data.best > data.streak && data.best > 1 && <small>最长连续 {data.best} 天</small>}
            </motion.p>
          )}
          {data && (
            <motion.div className="cal-ahead" initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 1.1 }}>
              <small>接下来的日子</small>
              {(data.occasions ?? []).map((o) => (
                <p key={o.kind} className={o.now ? "now" : ""}>
                  <b>{o.name}</b>
                  <span>{o.kind === "tern_visit" ? "夏末" : md(o.date)}</span>
                  <em>{o.now ? "就是这几天" : `还有 ${o.days} 天`}</em>
                  {o.kind === "user_birthday" && !bdayEdit && (
                    <button type="button" className="cal-peek" onClick={() => setBdayEdit(true)}>
                      改
                    </button>
                  )}
                  {DEMO && onPreview && (
                    <button
                      type="button"
                      className="cal-peek"
                      onClick={() =>
                        api
                          .occasion(o.kind)
                          .then((r) => r.event && onPreview(r.event))
                          .catch(() => {})
                      }
                    >
                      提前看看
                    </button>
                  )}
                </p>
              ))}
              {data.reports && (
                <p className={data.reports.next.left <= 0 ? "now" : ""}>
                  <b>第 {data.reports.next.n} 份成长报告</b>
                  <span>{md(data.reports.next.date)}</span>
                  <em>{`还有 ${data.reports.next.left} 天`}</em>
                  {DEMO && (
                    <button
                      type="button"
                      className="cal-peek"
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        play("open");
                        setReport({ which: "preview", at: { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
                      }}
                    >
                      提前看看
                    </button>
                  )}
                </p>
              )}
              {!bdayEdit && !data.user_bday && (
                <p className="cal-bday">
                  <button type="button" className="cal-tell slant" onClick={() => setBdayEdit(true)}>
                    告诉他你的生日
                  </button>
                </p>
              )}
              {bdayEdit && (
                <div className="cal-bday-edit">
                  <select value={bm} onChange={(e) => setBm(Number(e.target.value))} aria-label="月">
                    {Array.from({ length: 12 }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1} 月
                      </option>
                    ))}
                  </select>
                  <select value={bd} onChange={(e) => setBd(Number(e.target.value))} aria-label="日">
                    {Array.from({ length: 31 }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1} 日
                      </option>
                    ))}
                  </select>
                  <button type="button" className="cal-tell slant" onClick={() => saveBday()}>
                    记下
                  </button>
                  {data.user_bday && (
                    <button type="button" className="cal-peek" onClick={() => saveBday(true)}>
                      忘掉
                    </button>
                  )}
                  <button type="button" className="cal-peek" onClick={() => setBdayEdit(false)}>
                    算了
                  </button>
                  {bdayErr && <em className="cal-bday-err">{bdayErr}</em>}
                </div>
              )}
            </motion.div>
          )}
        </section>
        </motion.div>

        {/* 这一周：给大人看 */}
        {w && (
          <motion.section
            className="cal-week"
            initial={{ x: 120, opacity: 0, rotate: 4 }}
            animate={{ x: 0, opacity: 1, rotate: 1 }}
            transition={{ ...spring.swing, delay: 0.55 }}
          >
            <header>
              <b className="slant">这一周</b>
              <span>
                {md(w.since)} – {md(w.today)}
              </span>
            </header>
            <ul className="cal-nums">
              <li>
                <b>{w.days}</b>
                <span>天来过</span>
              </li>
              <li>
                <b>{w.learned.length}</b>
                <span>课学会</span>
              </li>
              <li>
                <b>{w.reviews}</b>
                <span>次复习</span>
              </li>
              <li>
                <b>{w.kept}</b>
                <span>个漂流瓶</span>
              </li>
            </ul>
            {w.learned.length > 0 && (
              <div className="cal-list">
                <small>教会了看山</small>
                {w.learned.map((l) => (
                  <p key={l.id}>
                    <i>{l.subject}</i>
                    {l.title}
                  </p>
                ))}
              </div>
            )}
            {w.langs.length > 0 && (
              <div className="cal-list">
                <small>跟远征路上的朋友学了</small>
                {w.langs.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </div>
            )}
            {(w.court ?? []).length > 0 && (
              <div className="cal-list">
                <small>在冰湖法庭当了法官</small>
                {(w.court ?? []).map((q) => (
                  <p key={q}>{q}</p>
                ))}
              </div>
            )}
            {w.stuck && (
              <div className="cal-stuck">
                <small>卡得最久的一课</small>
                <p>
                  {w.stuck.title}
                  <em>卡住 {w.stuck.slips} 次</em>
                </p>
                {w.stuck.belief && (
                  <p className="cal-belief">
                    他差点信了：<s>{w.stuck.belief}</s>
                  </p>
                )}
                <span>可以陪孩子再聊聊这一课。</span>
              </div>
            )}
            {!w.learned.length && !w.langs.length && !w.reviews && <p className="cal-empty">这一周还没学新东西。去远征走一关吧。</p>}
            {/* 你把他养成了什么样：底色不变；胆量 / 主见 / 冷幽默 / 话量 跟着你的教法慢慢变（每天结算一次） */}
            {data?.traits && (
              <div className="cal-grow">
                <small>他被你养成了这样</small>
                <p className="cal-base">
                  {data.traits.base.map((b) => (
                    <i key={b}>{b}</i>
                  ))}
                  <em>底色，不会变</em>
                </p>
                <ul className="cal-bars">
                  {data.traits.traits.map((t, k) => (
                    <li key={t.id}>
                      <span>{t.name}</span>
                      <b>
                        <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: t.value }} transition={{ ...spring.swing, delay: 0.7 + k * 0.06 }} />
                        <u style={{ left: `${t.max * 100}%` }} title="最多到这里" />
                      </b>
                    </li>
                  ))}
                </ul>
                {(data.traits.favorite || data.traits.catchphrases.length > 0) && (
                  <p className="cal-likes">
                    {data.traits.favorite && (
                      <span>
                        最喜欢 <b>{data.traits.favorite}</b>
                      </span>
                    )}
                    {data.traits.catchphrases.length > 0 && (
                      <span>
                        口头禅 {data.traits.catchphrases.map((c) => <q key={c}>{c}</q>)}
                      </span>
                    )}
                  </p>
                )}
                {data.traits.diary.length > 0 ? (
                  <div className="cal-notes">
                    {data.traits.diary.slice(0, 3).map((d, k) => (
                      <p key={k}>
                        <time>{md(d.day)}</time>
                        {d.line}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="cal-empty">性格变得很慢。多让他先猜、让他用自己的话讲，过几天会看出来。</p>
                )}
              </div>
            )}
          </motion.section>
        )}
      </div>
      {err && <p className="cal-err">日历一时翻不开。等一下再来。</p>}
      <AnimatePresence>
        {night && (
          <NightView
            key="night"
            day={night.day}
            origin={night.at}
            onClose={() => {
              play("close");
              setNight(null);
              load(data ? `${data.year}-${data.month}` : undefined);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {report && (
          <ReportView
            key={`report-${report.which}`}
            which={report.which}
            origin={report.at}
            onClose={() => {
              play("close");
              setReport(null);
            }}
            onSeen={() =>
              api
                .reports()
                .then((r) => setData((d) => (d ? { ...d, reports: r } : d)))
                .catch(() => {})
            }
          />
        )}
      </AnimatePresence>
    </motion.div>
    </>
  );
}
