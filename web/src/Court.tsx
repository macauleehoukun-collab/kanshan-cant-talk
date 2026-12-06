import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type CourtCase, type CourtSide, type CourtSideId } from "./api";
import Loader from "./Loader";
import { ease, spring, coverR, irisClose } from "./motion";
import { play } from "./sfx";
import { ChoiceStage, StageCards, useLandscape } from "./Stage";
import { Ransom } from "./WordMenu";
import "./court.css";

/**
 * 冰湖法庭（计划书 8.3）：冰屋门外的冰湖，每周一庭。
 * 进来：从门边小旗的位置圆形打开，镜头往门外（右边）推出去，冰湖从右往左滑进来（MOTION 七：看山走出门、镜头跟着他）。
 * 三位站在冰台上：Archie（英语圈）· 看山 · Kon（日语圈）；脚下冰面上每人一列论据卡（每条都写出处）。
 * "我来判" → 整屏判决（ChoiceStage）：选一方 + 写一句理由 → 木槌落下 = 橙色横带压扁抹走 → 判决书 + 看山的反应。
 */

// 冰湖图（1536×1024）里三座冰台的中心 x、台面 y；中间法官台的中心
const IMG = { w: 1536, h: 1024, podX: [490, 962, 1362], podY: 440, mid: 926 };
// 画面上的站位：看山站中间（离法官台最近），Archie 左、Kon 右
const ORDER: CourtSideId[] = ["archie", "kanshan", "kon"];

function useViewport() {
  const [v, setV] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const f = () => setV({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return v;
}

function md(day: string) {
  const [, m, d] = day.split("-").map(Number);
  return `${m} 月 ${d} 日`;
}

/** 判完以后中间的看山换什么姿势：赢了恍然大悟、各有道理在想、输了不好意思（嘴硬的时候指着人） */
function ksPose(c: CourtCase | null) {
  const v = c?.verdict;
  if (!v) return "/kanshan/pose/raise.webp";
  if (v.side === "kanshan") return "/kanshan/pose/aha.webp";
  if (v.side === "tie") return "/kanshan/pose/think.webp";
  return v.reply.includes("下周") ? "/kanshan/pose/point.webp" : "/kanshan/pose/shy.webp";
}

export default function Court({ origin, onClose }: { origin: { x: number; y: number } | null; onClose: () => void }) {
  const [data, setData] = useState<CourtCase | null>(null);
  const [err, setErr] = useState(false);
  const [phase, setPhase] = useState<"hear" | "judge" | "slam" | "done">("hear");
  const [pick, setPick] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [hot, setHot] = useState<CourtSideId | null>(null);
  const [past, setPast] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const vp = useViewport();
  // 左右构图要横屏、够宽、也够高（手机横过来太矮，三列论据卡放不下 → 用上下构图）
  const land = useLandscape();
  const wide = land && vp.h >= 520;
  // 手机横屏：冰湖占满一屏（三位站在下半截），标题和辩题并排放在上面，往下滚是论据
  const short = land && !wide;

  useEffect(() => {
    api
      .court()
      .then((d) => {
        setData(d);
        if (d.status === "judged") setPhase("done");
      })
      .catch(() => setErr(true));
  }, []);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (phase === "judge") setPhase("hear");
      else if (phase !== "slam") closeRef.current();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [phase]);

  // 冰湖铺满屏幕，三座冰台居中；台面放在 58% 高度（上面留给标题，下面冰面留给论据卡）
  const geo = useMemo(() => {
    const { w: W, h: H } = vp;
    // 竖屏：上面一段冰湖（三位站在冰面上），下面往下滚着看论据
    const deckY = wide ? 0.58 : 0.92;
    const anchor = wide ? IMG.podY : 600; // 横屏站在冰台上；竖屏冰台出画了，站在前面的冰面上
    const bandH = wide || short ? H : Math.min(H * 0.5, W * 1.1);
    const s = Math.max(W / 1220, (deckY * bandH) / anchor, bandH / IMG.h);
    const ox = W / 2 - IMG.mid * s;
    const oy = deckY * bandH - anchor * s;
    const charH = wide ? Math.min(s * 290, H * 0.33) : Math.min(s * 250, bandH * 0.4);
    const colW = Math.min(W * 0.3, 380);
    const pod = (i: number) => ox + IMG.podX[i] * s;
    const clampX = (x: number, half: number) => Math.min(W - half - 8, Math.max(half + 8, x));
    return { W, H, s, ox, oy, bandH, deckY: deckY * bandH, charH, colW, pod, clampX };
  }, [vp, wide, short]);

  const o = origin ?? { x: window.innerWidth * 0.85, y: window.innerHeight * 0.7 };
  const at = `${o.x}px ${o.y}px`;
  const sides = data ? ORDER.map((id) => data.sides.find((s) => s.id === id)!).filter(Boolean) : [];
  const v = data?.verdict;
  const winner = v && v.side !== "tie" ? v.side : null;
  const whoWon = v ? (v.side === "tie" ? "各有道理" : `${sides.find((s) => s.id === v.side)?.name ?? ""} 胜`) : "";

  async function submit() {
    if (!pick || reason.trim().length < 6 || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await api.courtJudge(pick, reason.trim());
      if (r.crisis) {
        setNote(r.crisis);
        return;
      }
      play("select");
      setData(r);
      setPhase("slam");
      setTimeout(() => play("drop"), 480);
      setTimeout(() => play("clear"), 900);
      setTimeout(() => setPhase("done"), 1900);
    } catch (e) {
      const d = (e as Error & { detail?: string }).detail;
      setNote(d || "木槌没敲响。等一下再试。");
    } finally {
      setBusy(false);
    }
  }

  const ready = !!pick && reason.trim().length >= 6;

  return (
    <>
      <Guide id="court" when={!!data} />
    <motion.div
      className={`ct${wide ? "" : " narrow"}${short ? " short" : ""}`}
      role="dialog"
      aria-label="冰湖法庭"
      // 半径用固定的大像素值：百分比半径在开着的时候换窗口大小（手机转横竖屏）会露出没盖住的角
      initial={{ clipPath: `circle(0px at ${at})` }}
      animate={{ clipPath: `circle(3200px at ${at})` }}
      exit={{ clipPath: [`circle(${coverR(o.x, o.y)}px at ${at})`, `circle(0px at ${at})`], transition: irisClose }}
      transition={{ duration: 0.9, ease: ease.inOut }}
    >
      {/* 冰湖：镜头从门口推出去，冰湖从右边滑进来 */}
      <motion.div
        className="ct-world"
        style={{ height: geo.bandH }}
        initial={{ x: "22vw", scale: 1.12 }}
        animate={{ x: 0, scale: 1 }}
        transition={{ duration: 1.1, ease: ease.lerp }}
      >
        <img
          className="ct-lake"
          src="/court/lake.webp"
          alt=""
          draggable={false}
          style={{ left: geo.ox, top: geo.oy, width: IMG.w * geo.s, height: IMG.h * geo.s }}
        />
        <i className="ct-dusk" aria-hidden />
        {sides.map((sd, i) => {
          const isWin = winner === sd.id;
          const dim = !!winner && !isWin;
          const w = geo.charH * 0.72;
          const x = wide ? geo.clampX(geo.pod([0, 1, 2][i]), w / 2) : geo.W * (0.18 + i * 0.32);
          const src = sd.id === "kanshan" ? ksPose(data) : sd.img;
          return (
            <motion.div
              key={sd.id}
              className={`ct-who ${sd.id}${hot === sd.id ? " hot" : ""}${isWin ? " win" : ""}${dim ? " dim" : ""}`}
              style={{ left: x, top: geo.deckY + geo.s * 8, height: geo.charH, width: w }}
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ ...spring.swing, delay: 0.55 + i * 0.12 }}
              onMouseEnter={() => setHot(sd.id)}
              onMouseLeave={() => setHot(null)}
            >
              <AnimatePresence mode="popLayout">
                <motion.img
                  key={src}
                  src={src}
                  alt=""
                  draggable={false}
                  className={sd.id === "kanshan" && src.includes("point") ? "flip" : ""}
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.15 } }}
                  transition={spring.pop}
                />
              </AnimatePresence>
              <motion.span
                className="ct-stance slant"
                initial={{ scale: 0.3, opacity: 0, rotate: 10 }}
                animate={{ scale: 1, opacity: 1, rotate: [-4, 3, -2][i] }}
                transition={{ ...spring.pop, delay: 0.9 + i * 0.12 }}
              >
                <small>{sd.name}</small>
                {sd.stance}
              </motion.span>
              {isWin && (
                <motion.em className="ct-win" initial={{ scale: 2.4, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: -12 }} transition={{ ...spring.pop, delay: 0.2 }}>
                  胜
                </motion.em>
              )}
            </motion.div>
          );
        })}
      </motion.div>
      <b className="ct-ghost" aria-hidden>
        COURT
      </b>

      <header className="ct-hud">
        <button type="button" className="to-menu slant" onClick={onClose}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          回冰屋
        </button>
      </header>

      <div className="ct-scroll">
        <div className="ct-top" style={!wide ? { minHeight: geo.bandH } : undefined}>
        <motion.div className="ct-title" initial={{ x: -60, opacity: 0, rotate: -8 }} animate={{ x: 0, opacity: 1, rotate: -4 }} transition={{ ...spring.pop, delay: 0.45 }}>
          <Ransom text={data?.title ?? "冰湖法庭"} />
          <em>{data?.kind === "friends" && data.title !== "冰湖法庭" ? "LITTLE FOX VOTE" : "ICE LAKE COURT"}</em>
          {data && (
            <span className="ct-week slant">
              这一庭 <b>{md(data.week)}</b> 开庭
              {data.status === "open" && data.weekend && <small> · 开庭中</small>}
            </span>
          )}
        </motion.div>

        {data && !(phase === "done" && v) && (
          <motion.h2 className="ct-q" initial={{ y: -20, opacity: 0, rotate: 2 }} animate={{ y: 0, opacity: 1, rotate: -1.5 }} transition={{ ...spring.pop, delay: 0.6 }}>
            <small>今天辩</small>
            {data.q}
            {data.url && (
              <a href={data.url} target="_blank" rel="noopener noreferrer">
                知乎原题{data.orig ? `：${data.orig}` : ""}
              </a>
            )}
          </motion.h2>
        )}

        </div>

        {!data && !err && <Loader size="md" say="燕鸥小姐在冰面上画线" className="ct-ldr" />}
        {err && <p className="ct-empty">冰面上起了大风，今天开不了庭。等一下再来。</p>}

        <AnimatePresence>
          {data && v && phase === "done" && (
            <motion.aside
              key="verdict"
              className="ct-verdict"
              initial={{ x: 140, opacity: 0, rotate: 6 }}
              animate={{ x: 0, opacity: 1, rotate: -1.5 }}
              exit={{ x: 80, opacity: 0 }}
              transition={{ ...spring.pop, delay: 0.15 }}
            >
              <p className="ct-v-head">
                <b className="slant">判决书</b>
                <span>{whoWon}</span>
              </p>
              <blockquote>「{v.reason}」</blockquote>
              <div className="ct-v-ks">
                <small>看山</small>
                <p>{v.reply}</p>
              </div>
              <p className="ct-next slant">下次开庭：周六 · {md(data.next)}</p>
              {data.history.length > 0 && (
                <div className="ct-past">
                  <button type="button" onClick={() => setPast((x) => !x)} aria-expanded={past}>
                    以前的案子 {data.history.length} 桩 {past ? "▴" : "▾"}
                  </button>
                  <AnimatePresence initial={false}>
                    {past && (
                      <motion.ol initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                        {data.history.map((h) => (
                          <li key={h.week}>
                            <small>{md(h.week)}</small>
                            <b>{h.q}</b>
                            <span>
                              判 {h.who}：「{h.reason}」
                            </span>
                          </li>
                        ))}
                      </motion.ol>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </motion.aside>
          )}
        </AnimatePresence>

        {/* 冰面上：每人一列论据卡 */}
        {data && (
          <div className="ct-cols" style={wide ? { top: geo.deckY + geo.s * 14 } : undefined}>
            {sides.map((sd, i) => (
              <Column
                key={sd.id}
                sd={sd}
                i={i}
                left={wide ? geo.clampX(geo.pod(i), geo.colW / 2) : undefined}
                width={wide ? geo.colW : undefined}
                hot={hot === sd.id}
                dim={!!winner && winner !== sd.id}
                onHot={setHot}
                source={data.source}
              />
            ))}
          </div>
        )}

        {data && data.kind === "friends" && <p className="ct-src-note">论据来自{data.source}，不是网上搜来的。</p>}
      </div>

      {/* 右上：我来判 / 判决书 */}
      {data && phase === "hear" && data.status === "open" && (
        <motion.button
          type="button"
          className="ct-judge slant"
          onClick={() => {
            play("open");
            setPhase("judge");
          }}
          initial={{ x: 120, opacity: 0, rotate: 8 }}
          animate={{ x: 0, opacity: 1, rotate: -3 }}
          whileHover={{ scale: 1.05, rotate: -1 }}
          whileTap={{ scale: 0.95 }}
          transition={{ ...spring.pop, delay: 1.1 }}
        >
          <img src="/court/gavel.webp" alt="" draggable={false} />
          <span>
            <b>我来判</b>
            <small>你是法官 · JUDGE</small>
          </span>
        </motion.button>
      )}

      {/* 判决：整屏构图 */}
      <AnimatePresence>
        {data && phase === "judge" && (
          <ChoiceStage
            key="verdict-stage"
            look="poster"
            hero="/kanshan/pose/think.webp"
            title="判决"
            en="VERDICT"
            ghost="ORDER"
            count={<>{data.title}</>}
            sub={data.q}
            bubble={{ who: "看山", text: pick === "kanshan" ? "……真的吗？你先写理由，我再高兴。" : "你要判谁赢？……我有点紧张。" }}
            ask="你支持哪一方？"
            onFold={() => setPhase("hear")}
            foldLabel="再听一遍"
            label="冰湖法庭判决"
          >
            <div className="ct-picks">
            <StageCards
              id="court"
              items={[
                ...sides.map((sd) => ({ key: sd.id, text: `${sd.name}：${sd.stance}`, sub: sd.args[0]?.t, state: pick === sd.id ? ("sel" as const) : undefined })),
                { key: "tie", text: "各有道理", sub: "三方说的都站得住", state: pick === "tie" ? ("sel" as const) : undefined },
              ]}
              onPick={(k) => {
                setPick(k);
                setNote(null);
                // 选完直接落到理由框（手机上也是用户自己点的，弹键盘不突兀）
                setTimeout(() => {
                  const el = reasonRef.current;
                  if (!el) return;
                  el.focus({ preventScroll: true });
                  // 矮屏（手机横屏）理由框在下面看不见：只滚右列自己（scrollIntoView 会把别的祖先也滚走）
                  const side = el.closest(".tcs-side");
                  if (side) side.scrollTo({ top: side.scrollHeight, behavior: "smooth" });
                }, 120);
              }}
              pickLabel="判这边"
            />
            </div>
            {note && <p className="ct-note">{note}</p>}
            <div className="ct-reason-row">
            <label className="ct-reason">
              <span>判决理由 · 法官要说清楚为什么</span>
              <textarea
                ref={reasonRef}
                value={reason}
                maxLength={80}
                rows={2}
                placeholder={pick ? "一句话：你为什么这么判" : "先选一方"}
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit();
                  }
                }}
              />
              <small>{reason.trim().length}/80{reason.trim().length > 0 && reason.trim().length < 6 ? " · 再多写几个字" : ""}</small>
            </label>
            <motion.button type="button" className="ct-slam-btn slant" disabled={!ready || busy} onClick={submit} whileTap={ready ? { scale: 0.94 } : undefined}>
              <img src="/court/gavel.webp" alt="" draggable={false} />
              {busy ? "落槌中……" : "落槌"}
            </motion.button>
            </div>
          </ChoiceStage>
        )}
      </AnimatePresence>

      {/* 木槌落下：横带压进来写判决，再压扁抹走 */}
      <AnimatePresence>
        {phase === "slam" && (
          <motion.div key="slam" className="ct-slam" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.2 } }} aria-live="polite">
            <motion.img
              className="ct-slam-gavel"
              src="/court/gavel.webp"
              alt=""
              initial={{ y: "-70vh", rotate: -60 }}
              animate={{ y: 0, rotate: [-60, 10, 0] }}
              transition={{ duration: 0.5, ease: ease.in, times: [0, 0.85, 1] }}
            />
            <motion.div
              className="ct-slam-band"
              initial={{ scaleY: 0 }}
              animate={{ scaleY: [0, 1.15, 1, 1, 0.04, 0.04], scaleX: [1, 1, 1, 1, 1, 0] }}
              transition={{ duration: 1.85, times: [0.27, 0.33, 0.38, 0.75, 0.86, 1], ease: "easeInOut" }}
            >
              <b>判决</b>
              <span>{whoWon}</span>
            </motion.div>
            <motion.i className="ct-shake" animate={{ x: [0, -14, 12, -6, 0] }} transition={{ duration: 0.3, delay: 0.5 }} aria-hidden />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
    </>
  );
}

function Column({
  sd,
  i,
  left,
  width,
  hot,
  dim,
  onHot,
  source,
}: {
  sd: CourtSide;
  i: number;
  left?: number;
  width?: number;
  hot: boolean;
  dim: boolean;
  onHot: (id: CourtSideId | null) => void;
  source: string;
}) {
  return (
    <motion.section
      className={`ct-col ${sd.id}${hot ? " hot" : ""}${dim ? " dim" : ""}`}
      style={left !== undefined ? { left, width } : undefined}
      onMouseEnter={() => onHot(sd.id)}
      onMouseLeave={() => onHot(null)}
      initial={{ y: 80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ ...spring.swing, delay: 0.85 + i * 0.1 }}
    >
      <header>
        <img src={sd.id === "kanshan" ? "/kanshan/idle.png" : sd.img} alt="" draggable={false} />
        <b>{sd.name}</b>
        <small>{sd.from}</small>
      </header>
      {sd.args.map((a, k) => (
        <motion.article
          key={k}
          className="ct-arg"
          style={{ rotate: `${[-2, 1.5, -1, 2, -1.5, 1][(i * 2 + k) % 6]}deg` }}
          whileHover={{ scale: 1.03, rotate: 0 }}
        >
          <i className="ct-no">{k + 1}</i>
          <p>{a.t}</p>
          {a.src ? (
            <a href={a.src.url} target="_blank" rel="noopener noreferrer" className="ct-src">
              @{a.src.name}
              {a.src.votes > 0 && <small> · 赞同 {a.src.votes}</small>}
            </a>
          ) : (
            <span className="ct-src friends">{source}</span>
          )}
        </motion.article>
      ))}
    </motion.section>
  );
}

/** 冰屋门边的小旗（冰湖法庭的告示）：这周还没判，旗子就飘起来、标签写"开庭" */
export function CourtFlag({
  left,
  bottom,
  height,
  open,
  weekend,
  spot,
  onOpen,
}: {
  left: number;
  bottom: number;
  height: number;
  open: boolean;
  weekend: boolean;
  spot: boolean;
  onOpen: (r: DOMRect) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const tag = open ? (weekend ? "冰湖法庭 · 开庭中" : "冰湖法庭 · 有一桩案子") : "冰湖法庭";
  return (
    <motion.button
      ref={ref}
      type="button"
      className={`ct-flag${open ? " open" : ""}${spot ? " spot" : ""}`}
      style={{ left, bottom, height, width: height * (492 / 900) }}
      onClick={() => {
        play("open");
        if (ref.current) onOpen(ref.current.getBoundingClientRect());
      }}
      aria-label={`门边的小旗：${tag}`}
      whileHover={{ y: -3, scale: 1.04 }}
      whileTap={{ scale: 0.94 }}
    >
      <img src="/court/flag.webp" alt="" draggable={false} />
      <span className="ct-flag-tag slant">{tag}</span>
    </motion.button>
  );
}
