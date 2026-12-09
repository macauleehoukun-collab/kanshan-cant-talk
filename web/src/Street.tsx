import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type StreetEnc, type StreetPost } from "./api";
import { Guide } from "./Guide";
import KinTalk, { KinSprite } from "./Kin";
import { spring } from "./motion";
import { play } from "./sfx";
import { speak } from "./speak";

/** Kon 说日语（假名）用日语的声音，别的用中文的 */
const voiceOf = (t: string) => (/[぀-ヿ]/.test(t) ? "ja-JP" : "zh-CN");
import "./street.css";
import { Mid, Road, rnd, segAt, weatherOfSeg, zoneAt, zoneOfSeg, ZONE_NAME } from "./streetArt";

/**
 * 知乎问题街（用户 2026-11-28）：跟冰钓一样的平面 2D 画，一条往右无限延长的雪路。
 * 看山一直往前走；路上随机碰到小动物，有的打个招呼就过去，有的停下来聊两句，
 * 有的举着知乎上的帖子——看山感兴趣就停下来想一想，冒一句自己的想法。点牌子能停下来细看、去知乎、放进口袋。
 *
 * 画面全用代码画（SVG 平面色块 + 深色描边，跟冰钓的看山一个画法）。四层视差：远山 / 雪丘和小屋 / 路边的灯和牌子 / 前景雪堆。
 * 每层按"第几块"用种子随机摆东西，所以路无限长、也不会一段一段重复。
 * 每帧只改四层的 transform（rAF + ref），换块、迈步、相遇时才重新渲染，手机也顺。
 */

const SPRITE: Record<string, { h: number; flip?: boolean }> = {
  hare: { h: 0.8 },
  owl: { h: 0.72 },
  lemming: { h: 0.46 },
  reindeer: { h: 1.08 },
  walrus: { h: 0.86 },
  seal: { h: 0.56 },
  puffin: { h: 0.62 },
  bear: { h: 1.3 },
  tern: { h: 0.7 },
  muskox: { h: 0.96 },
  wolf: { h: 0.98 },
  ptarmigan: { h: 0.5 },
  ermine: { h: 0.66 },
  archie: { h: 0.94 },
  kon: { h: 0.92 },
};
for (const k of [...Object.keys(SPRITE), "ks_walk_a", "ks_walk_p", "ks_wave", "ks_think"]) new Image().src = `/street/${k}.webp`;


type Meet = { i: number; step: "hi" | "ks" | "post" | "small" | "think" | "kin" | "bye" };
type Placed = StreetEnc & { x: number; mode: "stop" | "pass"; done?: boolean };

const STEP_S = 0.26; // 一步多久（正常速度）

/** 牌子举起来以后至少停多久（毫秒，不算前面打招呼的 2.4 秒） */
const POST_HOLD = 7600;

export default function Street({ onClose, onLearn }: { onClose: () => void; onLearn?: (track: string | null) => void }) {
  const [vw, setVw] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const r = () => setVw({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, []);
  const { w, h } = vw;
  const u = Math.max(0.55, Math.min(1.25, h / 720)); // 整体比例
  const narrow = w < h;
  const groundY = h * (narrow ? 0.7 : 0.76);
  const ksH = Math.min(h * (narrow ? 0.2 : 0.27), w * 0.42);
  const ksX = w * (narrow ? 0.2 : 0.27);
  const speed0 = 150 * u;

  // ---- 相遇 ----
  const [encs, setEncs] = useState<Placed[]>([]);
  const encsRef = useRef<Placed[]>([]);
  encsRef.current = encs;
  const [pocket, setPocket] = useState<StreetPost[]>([]);
  const [zhihuOn, setZhihuOn] = useState<boolean | null>(null);
  const loading = useRef(false);
  const kinSeen = useRef(false);
  const rng = useRef(Math.random);

  const lastTry = useRef(0);
  const more = useCallback(async () => {
    if (loading.current || performance.now() - lastTry.current < 4000) return;
    loading.current = true;
    lastTry.current = performance.now();
    try {
      const r = await api.street(encsRef.current.length ? 5 : 4);
      setZhihuOn(r.zhihu);
      setPocket(r.pocket);
      // 别人家的看山一趟只碰一次（没停下来聊的话，服务器下一批还会给，这里不要）
      const list = r.encounters.filter((e) => !e.kin || !kinSeen.current);
      if (list.some((e) => e.kin)) kinSeen.current = true;
      setEncs((cur) => {
        let x = cur.length ? cur[cur.length - 1].x : distRef.current + w * 0.9;
        const add = list.map((e) => {
          x += e.gap * u;
          // 带帖子的、或者随机一半：停下来；其余的打个招呼就走过去
          const mode: Placed["mode"] = e.kin || e.post || e.small || rng.current() < 0.4 ? "stop" : "pass";
          return { ...e, x, mode };
        });
        return [...cur, ...add];
      });
    } catch {
      /* 没拉到就接着走，过一会儿再拉 */
    } finally {
      loading.current = false;
    }
  }, [w, u]);
  useEffect(() => {
    lastTry.current = -1e9;
    more();
  }, [more]);

  // ---- 走路：每帧只改 transform ----
  // ?seg=3（调试 / 演示）：从第几段路开始走，用来看各个区
  const distRef = useRef(useMemo(() => {
    const q = new URLSearchParams(location.search);
    const n = +(q.get("seg") ?? 0);
    return (q.has("dev") || q.has("demo")) && n > 0 ? n * 3000 * u : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []));
  const speedRef = useRef(speed0);
  const targetRef = useRef(speed0);
  const layers = useRef<(HTMLDivElement | SVGGElement | null)[]>([]);
  const worldRef = useRef<HTMLDivElement>(null);
  const [tiles, setTiles] = useState([0, 0, 0, 0]);
  const tilesRef = useRef(tiles);
  const [frame, setFrame] = useState(0);
  const [steps, setSteps] = useState<number[]>([]);
  const [meet, setMeet] = useState<Meet | null>(null);
  const meetRef = useRef<Meet | null>(null);
  meetRef.current = meet;
  const [passing, setPassing] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [showPocket, setShowPocket] = useState(false);
  const [kinOpen, setKinOpen] = useState<number | null>(null);
  const [km, setKm] = useState(0);
  const paused = open !== null || showPocket || kinOpen !== null;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const segRef = useRef(0);
  const timers = useRef<number[]>([]);
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  // 牌子上的帖子：鼠标停在上面 / 手指按着时不走（知乎评论 12-08："牌子一晃而过"）
  const holdRef = useRef<number | null>(null);
  const [hold, setHold] = useState<number | null>(null);
  const leave = (i: number, ms: number) =>
    later(ms, function go() {
      if (holdRef.current === i || pausedRef.current) return later(900, go);
      setMeet((m) => (m?.i === i ? { i, step: "bye" } : m));
      targetRef.current = speed0;
      later(2200, () => setMeet((m) => (m?.i === i && m.step === "bye" ? null : m)));
    });

  const K = [0.08, 0.32, 1, 1.45];
  const TW = [1400 * u, 640 * u, 760 * u, 900 * u];
  const [seg, setSeg] = useState(0);

  // 开始一次相遇：一步一步来
  const startMeet = useCallback(
    (i: number) => {
      const e = encsRef.current[i];
      if (!e) return;
      targetRef.current = 0;
      setMeet({ i, step: "hi" });
      play("tap");
      // 幼幼模式：小动物说的话读出来（还不太认字）
      const read = document.documentElement.dataset.mode === "toddler";
      if (read) speak(e.hi, voiceOf(e.hi));
      later(1300, () => setMeet({ i, step: "ks" }));
      if (e.kin) {
        // 别人家的看山：打完招呼，问你要不要停下来聊一会儿；不理他就各走各的
        later(2500, () => {
          setMeet({ i, step: "kin" });
          play("select");
        });
        later(16000, () => {
          setMeet((m) => (m?.i === i && m.step === "kin" ? { i, step: "bye" } : m));
          if (!pausedRef.current) targetRef.current = speed0;
        });
        later(19000, () => setMeet((m) => (m?.i === i && m.step === "bye" ? null : m)));
        setEncs((cur) => cur.map((x, k) => (k === i ? { ...x, done: true } : x)));
        return;
      }
      if (e.post) {
        later(2400, () => {
          setMeet({ i, step: "post" });
          play("select");
        });
        if (e.post.interested) later(3500, () => setMeet({ i, step: "think" }));
        leave(i, e.post.interested ? POST_HOLD + 3600 : POST_HOLD + 2400);
        setEncs((cur) => cur.map((x, k) => (k === i ? { ...x, done: true } : x)));
        return;
      } else {
        if (e.small)
          later(2400, () => {
            setMeet({ i, step: "small" });
            if (read && e.small) speak(e.small, voiceOf(e.small));
          });
        later(e.small ? 4300 : 2700, () => {
          setMeet({ i, step: "bye" });
          if (!pausedRef.current) targetRef.current = speed0;
        });
      }
      later(7000, () => setMeet((m) => (m?.i === i ? null : m)));
      setEncs((cur) => cur.map((x, k) => (k === i ? { ...x, done: true } : x)));
    },
    [speed0],
  );

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let stepT = 0;
    let fr = 0;
    let kmShown = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let target = pausedRef.current ? 0 : targetRef.current;
      // 前面一大段没人：小跑过去，少等一会儿（相遇前一个身位就慢回来）
      if (target === speed0 && !meetRef.current) {
        const nx = encsRef.current.find((e) => !e.done);
        const gap = nx ? nx.x - distRef.current - ksX : 0;
        if (gap > ksH * 3.2) target = speed0 * 1.9;
      }
      speedRef.current += (target - speedRef.current) * Math.min(1, dt * 4);
      if (Math.abs(speedRef.current) < 2 && target === 0) speedRef.current = 0;
      const d = (distRef.current += speedRef.current * dt);
      // 视差层
      for (let k = 0; k < 4; k++) {
        const el = layers.current[k];
        // 不取模：块按世界坐标摆，整层只平移。取模会在换块那一帧先归零、新块还没画上，画面闪一下
        if (el) (el as HTMLElement).style.transform = `translate3d(${-d * K[k]}px,0,0)`;
      }
      if (worldRef.current) worldRef.current.style.transform = `translate3d(${-d}px,0,0)`;
      const nt = K.map((k, i) => Math.floor((d * k) / TW[i]));
      if (nt.some((t, i) => t !== tilesRef.current[i])) {
        tilesRef.current = nt;
        setTiles(nt);
      }
      // 迈步
      if (speedRef.current > 12) {
        stepT += dt * (speedRef.current / speed0);
        if (stepT > STEP_S) {
          stepT = 0;
          fr = 1 - fr;
          setFrame(fr);
          if (fr === 0) setSteps((s) => [...s.slice(-14), d + ksX + ksH * 0.1]);
        }
      }
      const sg = segAt(d + ksX, u);
      if (sg !== segRef.current) {
        segRef.current = sg;
        setSeg(sg);
      }
      const kmNow = Math.floor(d / (u * 1000)) / 10;
      if (kmNow !== kmShown) {
        kmShown = kmNow;
        setKm(kmNow);
      }
      // 前面有没有谁
      const es = encsRef.current;
      for (let i = 0; i < es.length; i++) {
        const e = es[i];
        if (e.done) continue;
        const sx = e.x - d;
        const free = !meetRef.current || meetRef.current.step === "bye";
        if (sx < ksX - ksH * 0.2) {
          // 已经走过头了（比如刚才在看牌子）：算它过去了
          es[i] = { ...e, done: true };
        } else if (e.mode === "stop" && sx <= ksX + ksH * 1.25 && free) {
          startMeet(i);
        } else if (e.mode === "pass" && sx <= ksX + ksH * 2.2) {
          es[i] = { ...e, done: true };
          setPassing(i);
          window.setTimeout(() => setPassing((p) => (p === i ? null : p)), 2600);
        }
        break;
      }
      // 剩的不多了：再往前拉一批
      const left = es.filter((e) => !e.done).length;
      if (left < 2) more();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h, more, startMeet]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // 打开牌子 / 口袋时停下；关了接着走（相遇没完就等相遇）
  useEffect(() => {
    if (!paused && !meetRef.current) targetRef.current = speed0;
  }, [paused, speed0]);

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || kinOpen !== null) return;
      ev.stopImmediatePropagation();
      if (open !== null) setOpen(null);
      else if (showPocket) setShowPocket(false);
      else onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [open, showPocket, kinOpen, onClose]);

  const zone = zoneOfSeg(seg);
  // 中景一块对应路上哪一段：这块走到屏幕中间时，路正走到哪
  const midZone = (t: number) => zoneAt(Math.max(0, ((t + 0.5) * TW[1] - w / 2) / K[1] + w / 2), u);
  const weather = weatherOfSeg(seg);
  const meetE = meet ? encs[meet.i] : null;
  const stopped = !!meet && meet.step !== "bye";
  const pose = !stopped
    ? frame
      ? "walk_p"
      : "walk_a"
    : meet!.step === "think"
      ? "think"
      : meet!.step === "ks" || meet!.step === "hi" || meet!.step === "kin"
        ? "wave"
        : "walk_p";
  const openE = open !== null ? encs[open] : null;
  const kept = new Set(pocket.map((p) => p.id));

  async function toggleKeep(p: StreetPost) {
    play(kept.has(p.id) ? "close" : "chime");
    try {
      const r = await api.streetKeep(p.id, !kept.has(p.id));
      setPocket(r.pocket);
    } catch {
      /* 存不了就算了 */
    }
  }

  // ---- 画面 ----
  const hour = useDayHour();
  const pal = useMemo(() => palAt(hour), [hour]);
  const sky = useMemo(() => <Sky w={w} h={h} groundY={groundY} hour={hour} pal={pal} />, [w, h, groundY, hour, pal]);

  return (
    <motion.div
      className={`st${narrow ? " narrow" : ""}`}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.3 } }}
      style={{ ["--u" as string]: u, ["--far" as string]: pal.far, ["--mid" as string]: pal.mid, ["--snow" as string]: pal.snow, ["--road" as string]: pal.road, ["--lamp" as string]: pal.lamp }}
    >
      {sky}
      {/* 远山 */}
      <svg className="st-layer" width={w} height={h} aria-hidden>
        <g ref={(el) => (layers.current[0] = el)}>
          {[0, 1, 2, 3].map((j) => (
            <Far key={tiles[0] + j - 1} i={tiles[0] + j - 1} x={(tiles[0] + j - 1) * TW[0]} tw={TW[0]} y={groundY - h * 0.2} hh={h * 0.26} />
          ))}
        </g>
      </svg>
      {/* 雪丘、小屋 */}
      <svg className="st-layer" width={w} height={h} aria-hidden>
        <g ref={(el) => (layers.current[1] = el)}>
          {[0, 1, 2, 3, 4].map((j) => (
            <Mid key={tiles[1] + j - 1} i={tiles[1] + j - 1} x={(tiles[1] + j - 1) * TW[1]} tw={TW[1]} y={groundY - h * 0.06} u={u} zone={midZone(tiles[1] + j - 1)} prev={midZone(tiles[1] + j - 2)} next={midZone(tiles[1] + j)} />
          ))}
        </g>
      </svg>
      {/* 路：雪地 + 路边的灯和牌子 */}
      <svg className="st-layer" width={w} height={h} aria-hidden>
        <rect x={0} y={groundY - 4 * u} width={w} height={h - groundY + 4 * u} style={{ fill: "var(--snow)" }} />
        {/* 踩出来的路：一条略深的雪道 + 两道雪橇印 */}
        <rect x={0} y={groundY + 6 * u} width={w} height={34 * u} style={{ fill: "var(--road)" }} />
        <path d={`M0,${groundY + 6 * u} H${w} M0,${groundY + 40 * u} H${w}`} stroke="#c3d0f2" strokeWidth={2 * u} />
        <path d={`M0,${groundY - 4 * u} H${w}`} stroke="#0b1254" strokeWidth={3 * u} />
        <g ref={(el) => (layers.current[2] = el)}>
          {[0, 1, 2, 3, 4, 5].map((j) => (
            <Road key={tiles[2] + j - 1} i={tiles[2] + j - 1} x={(tiles[2] + j - 1) * TW[2]} tw={TW[2]} y={groundY} u={u} />
          ))}
        </g>
      </svg>

      {/* 路上的东西：脚印、小动物、牌子（跟着路一起走） */}
      <div className="st-world" ref={worldRef}>
        {steps.map((x, k) => (
          <i key={x} className="st-step" style={{ left: x, top: groundY + 10 * u + (k % 2) * 7 * u, opacity: 0.25 + (k / steps.length) * 0.5 }} />
        ))}
        {encs.map((e, i) => {
          const s = e.kin ? { h: 1 } : SPRITE[e.animal] ?? { h: 0.8 };
          const ah = ksH * s.h;
          const talking = meet?.i === i || passing === i;
          const showPost = !!e.post && meet?.i === i && ["post", "think", "bye"].includes(meet.step);
          return (
            <div key={i} className={`st-animal ${e.animal}`} style={{ left: e.x, top: groundY - ah + 4 * u, height: ah }}>
              {e.kin ? (
                <motion.div style={{ height: "100%" }} animate={talking ? { y: [0, -6 * u, 0] } : { y: 0 }} transition={talking ? { duration: 0.5, repeat: 2 } : { duration: 0.2 }}>
                  <KinSprite pose={meet?.i === i && meet.step !== "bye" ? "wave" : "walk_a"} />
                </motion.div>
              ) : (
                <motion.img
                  src={`/street/${e.animal}.webp`}
                  alt={e.name}
                  draggable={false}
                  animate={talking ? { y: [0, -6 * u, 0] } : { y: 0 }}
                  transition={talking ? { duration: 0.5, repeat: 2 } : { duration: 0.2 }}
                />
              )}
              <i className="st-shadow" />
              {/* 结伴的那只：站在后面一点，看山回完招呼它也补一句 */}
              {e.pair && (
                <div className={`st-pal ${e.pair.animal}`} style={{ height: ksH * (SPRITE[e.pair.animal]?.h ?? 0.8), left: `calc(100% + ${-10 * u}px)` }}>
                  <motion.img
                    src={`/street/${e.pair.animal}.webp`}
                    alt={e.pair.name}
                    draggable={false}
                    animate={talking ? { y: [0, -5 * u, 0] } : { y: 0 }}
                    transition={talking ? { duration: 0.45, repeat: 2, delay: 0.25 } : { duration: 0.2 }}
                  />
                  <i className="st-shadow" />
                  <AnimatePresence>
                    {((meet?.i === i && meet.step === "ks") || passing === i) && (
                      <motion.p
                        key="pal"
                        className="st-say"
                        initial={{ opacity: 0, scale: 0.5, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0, transition: { ...spring.pop, delay: meet?.i === i ? 0.55 : 1.1 } }}
                        exit={{ opacity: 0, scale: 0.7, transition: { duration: 0.18 } }}
                      >
                        {e.pair.hi}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              )}
              <AnimatePresence>
                {((meet?.i === i && (meet.step === "hi" || meet.step === "small")) || passing === i) && (
                  <motion.p
                    key={meet?.i === i ? meet.step : "pass"}
                    className="st-say"
                    initial={{ opacity: 0, scale: 0.5, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.7, transition: { duration: 0.18 } }}
                    transition={spring.pop}
                  >
                    {meet?.i === i && meet.step === "small" ? e.small : e.hi}
                  </motion.p>
                )}
              </AnimatePresence>
              {/* 别人家的看山：停下来聊一会儿？ */}
              <AnimatePresence>
                {e.kin && meet?.i === i && meet.step === "kin" && kinOpen !== i && (
                  <motion.button
                    type="button"
                    className="st-kin-call"
                    onClick={() => {
                      play("open");
                      setKinOpen(i);
                    }}
                    initial={{ opacity: 0, y: 30, rotate: -8, scale: 0.6 }}
                    animate={{ opacity: 1, y: 0, rotate: -3, scale: 1 }}
                    exit={{ opacity: 0, y: 20, scale: 0.7, transition: { duration: 0.2 } }}
                    transition={spring.swing}
                  >
                    <small>{e.kin.label} · {e.kin.stage}</small>
                    停下来聊一会儿
                  </motion.button>
                )}
              </AnimatePresence>
              {/* 举着的牌子 */}
              <AnimatePresence>
                {showPost && e.post && open !== i && (
                  <motion.button
                    type="button"
                    layoutId={`st-post-${i}`}
                    className={"st-sign" + (meet?.step === "bye" ? "" : " holding") + (hold === i ? " held" : "")}
                    style={{
                      bottom: `calc(100% + ${Math.max(26 * u, ksH * 1.18 - ah)}px)`,
                      ["--stick" as string]: `${Math.max(26 * u, ksH * 1.18 - ah) + 4}px`,
                      ["--hold" as string]: `${(e.post.interested ? POST_HOLD + 3600 : POST_HOLD + 2400) - 2400}ms`,
                    }}
                    onPointerEnter={() => {
                      holdRef.current = i;
                      setHold(i);
                    }}
                    onPointerLeave={() => {
                      holdRef.current = null;
                      setHold(null);
                    }}
                    onClick={() => {
                      play("open");
                      setOpen(i);
                      api.streetOpen(e.post!.id).catch(() => {});
                    }}
                    initial={{ opacity: 0, y: 40, rotate: -14, scale: 0.6 }}
                    animate={{ opacity: 1, y: 0, rotate: -3, scale: 1 }}
                    exit={{ opacity: 0, y: 30, rotate: 8, scale: 0.7, transition: { duration: 0.25 } }}
                    transition={spring.swing}
                  >
                    <span className="st-sign-tag">知乎{e.post.author ? ` · @${e.post.author.name}` : ""}</span>
                    <b>{e.post.q}</b>
                    <i className="st-sign-clock" />
                    <i className="st-sign-stick" />
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* 看山（屏幕上不动，路在他脚下走） */}
      <motion.div
        className="st-me"
        style={{ left: ksX - ksH * 0.38, top: groundY - ksH + 6 * u, height: ksH, width: ksH * 0.76 }}
        initial={{ x: -(ksX + ksH) }}
        animate={{ x: 0 }}
        transition={{ duration: 2.2, ease: [0.25, 0.6, 0.35, 1], delay: 0.35 }}
      >
        {/* 四帧叠在一起只切显示：换 src 每一步都会重新取图、解码，手机上会顿 */}
        {(["walk_a", "walk_p", "wave", "think"] as const).map((p) => (
          <img
            key={p}
            src={`/street/ks_${p}.webp`}
            alt={p === pose ? "看山" : ""}
            draggable={false}
            className={p === pose ? "on" : ""}
            style={{ transform: p === "walk_p" && !stopped ? `translateY(${-4 * u}px)` : undefined }}
          />
        ))}
        <i className="st-shadow" />
        <AnimatePresence>
          {meet && meetE && meet.step === "ks" && (
            <motion.p key="ks" className="st-say me" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={spring.pop}>
              {meetE.ks_hi}
            </motion.p>
          )}
          {passing !== null && encs[passing] && (
            <motion.p key="pass" className="st-say me" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1, transition: { ...spring.pop, delay: 0.5 } }} exit={{ opacity: 0, scale: 0.7 }}>
              {encs[passing].ks_hi}
            </motion.p>
          )}
          {meet && meetE?.post && meet.step === "think" && (
            <motion.div
              key="think"
              className="st-thought"
              initial={{ opacity: 0, scale: 0.3, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.25 } }}
              transition={spring.pop}
            >
              {meetE.post.thought}
              <i className="t1" />
              <i className="t2" />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* 前景雪堆 */}
      <svg className="st-layer front" width={w} height={h} aria-hidden>
        <g ref={(el) => (layers.current[3] = el)}>
          {[0, 1, 2, 3].map((j) => (
            <Front key={tiles[3] + j - 1} i={tiles[3] + j - 1} x={(tiles[3] + j - 1) * TW[3]} tw={TW[3]} y={h} u={u} />
          ))}
        </g>
      </svg>
      {/* 天气：每一段随机（小雪 / 大雪 / 晴 / 起雾），换的时候慢慢变 */}
      <div className={`st-snow w-${weather}`} aria-hidden>
        {Array.from({ length: 34 }, (_, k) => (
          <i key={k} className={k < 16 ? "a" : "b"} style={{ left: `${(k * 61 + (k > 15 ? 17 : 0)) % 100}%`, animationDelay: `${-(k * 0.7) % 6}s`, animationDuration: `${(k > 15 ? 3.4 : 6) + (k % 5) * (k > 15 ? 0.5 : 1)}s` }} />
        ))}
      </div>
      <div className={`st-fog${weather === "fog" ? " on" : ""}`} aria-hidden />

      {/* 顶上 */}
      <header className="st-hud">
        <motion.button type="button" className="st-back slant" onClick={onClose} whileTap={{ scale: 0.92 }} initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.3 }}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
            <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          主界面
        </motion.button>
        <motion.div className="st-plate" initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.pop, delay: 0.4 }}>
          <b>问题街</b>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.em key={zone} initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -18, opacity: 0 }} transition={spring.pop}>
              {ZONE_NAME[zone]}
            </motion.em>
          </AnimatePresence>
          <span>{km.toFixed(1)} km</span>
        </motion.div>
        {zhihuOn && (
          <motion.button
            type="button"
            className="st-pocket-btn slant"
            onClick={() => {
              play("open");
              setShowPocket(true);
            }}
            initial={{ x: 30, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ ...spring.swing, delay: 0.5 }}
          >
            口袋 <b>{pocket.length}</b>
          </motion.button>
        )}
      </header>

      {/* 细看一条：牌子从小动物手里飞过来、放大 */}
      <AnimatePresence>
        {openE?.post && open !== null && (
          <motion.div key="scrim" className="st-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(null)} />
        )}
        {openE?.post && open !== null && (
          <motion.article key="read" layoutId={`st-post-${open}`} className="st-read" transition={spring.morph}>
            <span className="st-sign-tag">
              知乎
              {openE.post.author ? ` · @${openE.post.author.name}` : ""}
              {openE.post.author?.votes ? ` · ${openE.post.author.votes} 赞同` : ""}
            </span>
            <h3>{openE.post.q}</h3>
            {openE.post.a && <p>{openE.post.a}</p>}
            <div className="st-ks-line">
              <img src="/street/ks_think.webp" alt="" />
              <span>{openE.post.thought}</span>
            </div>
            <div className="st-read-act">
              <a className="st-go slant" href={openE.post.url} target="_blank" rel="noreferrer" onClick={() => play("tap")}>
                去知乎看
              </a>
              <button type="button" className={`st-keep slant${kept.has(openE.post.id) ? " on" : ""}`} onClick={() => toggleKeep(openE.post!)}>
                {kept.has(openE.post.id) ? "在口袋里了" : "放进口袋"}
              </button>
              <button type="button" className="st-on" onClick={() => setOpen(null)}>
                接着走
              </button>
            </div>
          </motion.article>
        )}
      </AnimatePresence>

      {/* 口袋 */}
      <AnimatePresence>
        {showPocket && (
          <motion.aside
            key="pocket"
            className="st-pocket"
            initial={{ x: "105%", rotate: 4 }}
            animate={{ x: 0, rotate: -1 }}
            exit={{ x: "105%", transition: { duration: 0.25 } }}
            transition={spring.swing}
          >
            <header>
              <b className="slant">口袋</b>
              <button type="button" onClick={() => setShowPocket(false)}>
                收起
              </button>
            </header>
            {pocket.length === 0 && <p className="st-empty">还空着。</p>}
            <ul>
              {pocket.map((p) => (
                <li key={p.id}>
                  <a href={p.url} target="_blank" rel="noreferrer">
                    <b>{p.q}</b>
                    {p.author && <span>@{p.author.name}</span>}
                  </a>
                  <button type="button" onClick={() => toggleKeep(p)} aria-label="拿出来">
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {kinOpen !== null && encs[kinOpen]?.kin && (
          <KinTalk
            key="kin"
            host={{ id: encs[kinOpen].kin!.id, label: encs[kinOpen].kin!.label, stage: encs[kinOpen].kin!.stage, height: encs[kinOpen].kin!.height }}
            onClose={() => {
              play("close");
              const i = kinOpen;
              setKinOpen(null);
              setMeet((m) => (m?.i === i ? { i, step: "bye" } : m));
              window.setTimeout(() => setMeet((m) => (m?.i === i && m.step === "bye" ? null : m)), 2600);
              targetRef.current = speed0;
            }}
            onLearn={(track) => onLearn?.(track)}
          />
        )}
      </AnimatePresence>

      <Guide id="street" when={encs.length > 0} />
    </motion.div>
  );
}

// ================= 画面（平面色块 + 深色描边） =================
const INK = "#0b1254";

// ---------- 昼夜：按本机时间连续变（用户 11-28） ----------
type Pal = { s: string[]; sun: string; far: string; mid: string; snow: string; road: string; stars: number; aurora: number; lamp: number };
const P = (s: string[], far: string, mid: string, snow: string, road: string, sun: string, stars: number, aurora: number, lamp: number): Pal => ({ s, far, mid, snow, road, sun, stars, aurora, lamp });
const NIGHT = P(["#060a2a", "#0e1650", "#1c2a78", "#2a3a8c", "#34479a"], "#2c3478", "#5d6bb0", "#b9c6ea", "#a9b7e2", "#f4f1ff", 1, 0.36, 1);
/** 一天里的关键帧（小时 → 配色），相邻两帧之间按分钟插值，没有硬切 */
const KEYS: [number, Pal][] = [
  [0, NIGHT],
  [5, P(["#121a55", "#28368e", "#5a5fb0", "#a68ac0", "#e7a9a8"], "#4a55a6", "#98a6dc", "#d5ddf5", "#c6d1f0", "#ffd2b0", 0.5, 0.14, 0.7)],
  [6.5, P(["#3a5ec4", "#6f8fe0", "#b9b4e6", "#ffc4a8", "#ffe1b8"], "#7a86d2", "#c4cff4", "#eef2ff", "#dde5fb", "#ffd9a0", 0, 0, 0.1)],
  [8.5, P(["#1f6fe0", "#4a92f0", "#86b9f7", "#bfdcfb", "#e4f1ff"], "#86a6e8", "#d4e2fb", "#f5f8ff", "#e3ebfb", "#fff3c8", 0, 0, 0)],
  [15.5, P(["#2a6ad8", "#5592ec", "#94bdf4", "#d6dcf0", "#ffe6c4"], "#8199e0", "#cfdbf9", "#f3f6ff", "#e1e9fb", "#ffe9b0", 0, 0, 0)],
  [17.2, P(["#18205e", "#3546a8", "#8e86d6", "#f6a98a", "#ffd9a8"], "#6a73c9", "#c3cff6", "#eef3ff", "#dde6fb", "#ffe2b0", 0.4, 0.2, 0.6)],
  [18.6, P(["#0d1448", "#22308a", "#4c4fa8", "#a07ab8", "#d99aa0"], "#3e4796", "#8592cf", "#ccd6f2", "#bccaee", "#f4f1ff", 0.8, 0.3, 1)],
  [20.5, P(["#080d34", "#121c5e", "#243284", "#344496", "#4a54a2"], "#323b84", "#6774b8", "#c0cbec", "#afbde6", "#f4f1ff", 1, 0.36, 1)],
  [24, NIGHT],
];
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
export function palAt(hour: number): Pal {
  let k = 0;
  while (k < KEYS.length - 2 && KEYS[k + 1][0] <= hour) k++;
  const [h0, a] = KEYS[k], [h1, b] = KEYS[k + 1];
  const t0 = Math.min(1, Math.max(0, (hour - h0) / (h1 - h0)));
  const t = t0 * t0 * (3 - 2 * t0); // 两头慢中间快，过渡更软
  const n = (x: number, y: number) => x + (y - x) * t;
  return {
    s: a.s.map((c, i) => mix(c, b.s[i], t)), far: mix(a.far, b.far, t), mid: mix(a.mid, b.mid, t), snow: mix(a.snow, b.snow, t),
    road: mix(a.road, b.road, t), sun: mix(a.sun, b.sun, t), stars: n(a.stars, b.stars), aurora: n(a.aurora, b.aurora), lamp: n(a.lamp, b.lamp),
  };
}
/** 现在几点（小数）。?hour=13.5 在调试 / 演示模式下能指定 */
function nowHour() {
  const q = new URLSearchParams(location.search);
  const f = q.get("hour");
  if (f && (q.has("dev") || q.has("demo") || q.has("judge")) && !Number.isNaN(+f)) return ((+f % 24) + 24) % 24;
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}
export function useDayHour() {
  const [hr, setHr] = useState(nowHour);
  useEffect(() => {
    const id = setInterval(() => setHr(nowHour()), 5000);
    return () => clearInterval(id);
  }, []);
  return hr;
}

function Sky({ w, h, groundY, hour, pal }: { w: number; h: number; groundY: number; hour: number; pal: Pal }) {
  // 太阳 6–18 点沿一条低低的弧走（北极的太阳不会升很高），月亮 18–6 点
  const day = hour >= 6 && hour < 18;
  const p = day ? (hour - 6) / 12 : ((hour + 6) % 24) / 12;
  const bx = w * (0.08 + 0.84 * p);
  const by = groundY + h * 0.06 - Math.sin(Math.PI * p) * h * (day ? 0.5 : 0.42);
  const r = h * (day ? 0.08 : 0.06);
  return (
    <svg className="st-sky" width={w} height={h} aria-hidden>
      <defs>
        <linearGradient id="st-sky" x1="0" y1="0" x2="0" y2="1">
          {[0, 0.38, 0.72, 0.9, 1].map((o, i) => (
            <stop key={i} offset={o} stopColor={pal.s[i]} />
          ))}
        </linearGradient>
      </defs>
      <rect width={w} height={groundY} fill="url(#st-sky)" />
      <g opacity={pal.stars}>
        {Array.from({ length: 26 }, (_, k) => (
          <rect key={k} className="st-star" style={{ animationDelay: `${(k * 0.41) % 3}s` }} x={(k * 151.3) % w} y={((k * 67) % (groundY * 0.5)) + 10} width={k % 3 ? 2 : 3} height={k % 3 ? 2 : 3} fill="#fff" />
        ))}
      </g>
      {/* 极光带（夜里才有） */}
      <path
        className="st-aurora"
        d={`M${-w * 0.1},${h * 0.2} C${w * 0.2},${h * 0.06} ${w * 0.5},${h * 0.28} ${w * 0.8},${h * 0.1} S${w * 1.1},${h * 0.12} ${w * 1.1},${h * 0.08} L${w * 1.1},${h * 0.16} C${w * 0.8},${h * 0.22} ${w * 0.5},${h * 0.34} ${w * 0.2},${h * 0.18} S${-w * 0.1},${h * 0.28} ${-w * 0.1},${h * 0.3}Z`}
        fill="#5ff0c8"
        opacity={pal.aurora}
      />
      {/* 太阳 / 月亮：落到地平线下就被雪地盖住 */}
      <circle cx={bx} cy={by} r={r * 1.5} fill={pal.sun} opacity="0.22" />
      <circle cx={bx} cy={by} r={r} fill={pal.sun} />
      {!day && <circle cx={bx + r * 0.42} cy={by - r * 0.2} r={r * 0.9} fill={pal.s[1]} />}
    </svg>
  );
}

/** 远山：一排平面的冰山 */
function Far({ i, x, tw, y, hh }: { i: number; x: number; tw: number; y: number; hh: number }) {
  const r = rnd(i * 7 + 3);
  const peaks = 4 + Math.floor(r() * 3);
  let d = `M0,${y + hh}`;
  for (let k = 0; k <= peaks; k++) {
    const px = (tw / peaks) * k;
    const py = y + hh * (0.15 + r() * 0.55);
    d += ` L${px - tw / peaks / 2},${y + hh * (0.55 + r() * 0.25)} L${px},${py}`;
  }
  d += ` L${tw},${y + hh} Z`;
  return (
    <g transform={`translate(${x},0)`}>
      <path d={d} style={{ fill: "var(--far)" }} />
      <path d={d} fill="none" stroke={INK} strokeOpacity="0.25" strokeWidth="2" />
    </g>
  );
}


/** 前景：大雪堆，比路走得快 */
function Front({ i, x, tw, y, u }: { i: number; x: number; tw: number; y: number; u: number }) {
  const r = rnd(i * 17 + 29);
  const out: JSX.Element[] = [];
  const n = 1 + Math.floor(r() * 2);
  for (let k = 0; k < n; k++) {
    const cx = tw * (0.15 + r() * 0.7);
    const rw = (90 + r() * 120) * u, rh = (26 + r() * 30) * u;
    out.push(
      <path
        key={k}
        d={`M${cx - rw},${y + 4} Q${cx - rw * 0.6},${y - rh * 1.4} ${cx},${y - rh} Q${cx + rw * 0.5},${y - rh * 1.6} ${cx + rw},${y + 4} Z`}
        style={{ fill: "color-mix(in srgb, var(--snow) 70%, #fff)" }}
        stroke={INK}
        strokeWidth={3 * u}
        strokeLinejoin="round"
      />,
    );
  }
  return <g transform={`translate(${x},0)`}>{out}</g>;
}
