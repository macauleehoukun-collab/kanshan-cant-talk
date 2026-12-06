import { AnimatePresence, motion } from "motion/react";
import { resetGuides } from "./Guide";
import { preloadLater } from "./preload";
import { useEffect, useMemo, useState } from "react";
import { api, type ChatMeta, type Expedition, type FishOverview, type Health, type KanshanState } from "./api";
import { ease, spring } from "./motion";
import { isMuted, play, setMuted } from "./sfx";
import { refreshMusic } from "./music";
import Rows, { type RowSpec } from "./Rows";
import Keys from "./Keys";
import { askHere, getPref, setPref } from "./weather";
import "./settings.css";
import { login, logout, useMe } from "./account";

/** 地址栏带 ?demo=1 才出现"时间加速"（给评委的演示账号）；?dev=1 再加上模型信息 */
const params = new URLSearchParams(window.location.search);
export const DEV = params.has("dev");
/** ?judge=1：评委 3 分钟通道（导览卡 + 时间加速），见 JudgeTour.tsx */
export const JUDGE = params.has("judge");
export const DEMO = DEV || JUDGE || params.has("demo");

/**
 * 设置（用户 2026-11-26：太普通了，要像 P3R 参考那样"整个界面一起丝滑转动然后变化"、人物跟着动）。
 * 我们自己的版本：左边一个巨大的冰盘（像一个拨盘），几个分页沿着盘边排；换分页 = 整个盘转过去，
 * 盘边的大字"设置"跟着转，右边的内容沿着同一个方向甩进来，看山换一个位置、换一个动作站着。
 * 中文大字为主，英文只做注脚；没有黑屏、没有整屏淡入淡出。
 */
const MODES: Record<string, { who: string; note: string }> = {
  toddler: { who: "3–6 岁", note: "家长陪着玩。字大、话少，看山说得很慢。" },
  kid: { who: "小学生", note: "大按钮。看山爱问为什么。" },
  teen: { who: "中学生", note: "对着课本学。晚上十点以后，看山会犯困。" },
  adult: { who: "成年人", note: "完整的看山。" },
  elder: { who: "长辈", note: "字更大，慢慢聊。看山会请你讲以前的事。" },
};

type Tab = { id: string; zh: string; en: string; pose: string; at: { x: number; y: number; s: number; r: number } };
const TABS: Tab[] = [
  { id: "who", zh: "谁在玩", en: "PLAYER", pose: "greet", at: { x: 0.84, y: 0.5, s: 1, r: -4 } },
  { id: "sound", zh: "冰屋", en: "IGLOO", pose: "sway", at: { x: 0.86, y: 0.98, s: 0.9, r: 6 } },
  { id: "study", zh: "学习", en: "STUDY", pose: "computer", at: { x: 0.8, y: 0.46, s: 0.95, r: -2 } },
  { id: "data", zh: "记录", en: "DATA", pose: "sleepy", at: { x: 0.85, y: 0.99, s: 0.92, r: 3 } },
  { id: "keys", zh: "钥匙", en: "KEYS", pose: "dribble", at: { x: 0.84, y: 0.96, s: 0.9, r: -3 } },
  { id: "about", zh: "关于", en: "ABOUT", pose: "idle", at: { x: 0.82, y: 0.52, s: 0.9, r: -6 } },
];
preloadLater(TABS.map((t) => `/kanshan/tone/${t.pose}.webp`), 4000);
/** 每个分页在盘上相隔多少度：换一页，整个盘转这么多 */
const STEP = 15;

function useBox() {
  const [b, setB] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const r = () => setB({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, []);
  return b;
}

type Props = {
  state: KanshanState;
  health: Health | null;
  meta: ChatMeta | null;
  xp?: Expedition | null;
  onPatch: (p: Partial<{ life_stage: string; age_mode: string; user_name: string }>) => void;
  onClear: () => void;
  onClose: () => void;
  /** 演示：把他的时钟往后拨几天（0 = 回到今天），看他开始忘 */
  onTimeSkip?: (days: number) => Promise<string>;
  /** 打开时先停在哪一页（例如 "keys"） */
  startTab?: string;
};

export default function Settings({ state, health, meta, xp, onPatch, onClear, onClose, onTimeSkip, startTab }: Props) {
  const { w, h } = useBox();
  const phone = w < 760;
  const [idx, setIdx] = useState(() => Math.max(0, TABS.findIndex((t) => t.id === startTab)));
  const [dir, setDir] = useState(1);
  const tab = TABS[idx];

  function go(i: number) {
    const n = (i + TABS.length) % TABS.length;
    if (n === idx) return;
    setDir(n > idx ? 1 : -1);
    setIdx(n);
    play("select");
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t?.tagName === "INPUT") return;
      // ↑↓←→ 留给页里的一行行选项（Rows）；换页用 Q / E 或 PageUp / PageDown，或者点盘边
      if (e.key === "Escape") onClose();
      else if (e.key === "e" || e.key === "E" || e.key === "PageDown") go(idx + 1);
      else if (e.key === "q" || e.key === "Q" || e.key === "PageUp") go(idx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 盘：电脑上在左边（分页沿右边缘排，转到正右边的是选中的）；手机上在上面（沿下边缘排）
  const R = phone ? Math.max(w * 0.95, h * 0.36) : Math.min(h * 0.62, w * 0.36);
  const C = phone ? { x: w * 0.5, y: -R + h * 0.3 } : { x: -R * 0.42, y: h * 0.5 };
  const base = phone ? 90 : 0;
  const rot = -idx * STEP;
  const ringText = "设置 · 谁在玩 · 冰屋 · 学习 · 记录 · 关于 · ";
  const pathR = R * 0.97;

  // 内容区：电脑在盘的右边；手机在盘下面
  const content = phone
    ? { left: 16, right: 16, top: C.y + R + 64, bottom: 16 }
    : { left: C.x + R + Math.max(56, w * 0.05), top: h * 0.5 - 34, width: Math.min(600, w - (C.x + R) - w * 0.22) };

  const ks = Math.round(phone ? Math.min(w * 0.26, 120) : Math.min(h * 0.46, 380));
  const pos = tab.at;

  return (
    <motion.div
      className="st"
      initial={{ clipPath: `circle(0px at 0px ${h}px)` }}
      animate={{ clipPath: `circle(${Math.hypot(w, h) * 1.05}px at 0px ${h}px)` }}
      exit={{ clipPath: `circle(0px at 0px ${h}px)`, transition: { duration: 0.45, ease: [0.6, 0, 0.4, 1] } }}
      transition={{ duration: 0.6, ease: [0.62, 0, 0.3, 1] }}
      role="dialog"
      aria-label="设置"
    >
      <div className="st-bg" aria-hidden />
      {/* 白色的冲击圆：先白、再露出盘（一镜到底，不黑屏） */}
      <motion.i
        className="st-flash"
        aria-hidden
        initial={{ scale: 0, opacity: 1 }}
        animate={{ scale: 1, opacity: 0 }}
        transition={{ duration: 0.7, ease: ease.out }}
        style={{ left: -h * 0.4, top: h * 0.6, width: h * 0.8, height: h * 0.8 }}
      />

      {/* ---------- 整个盘（连同盘边的大字、分页）一起转 ---------- */}
      <motion.div
        className="st-rig"
        style={{ left: C.x, top: C.y }}
        initial={{ rotate: rot - 50, scale: 0.6 }}
        animate={{ rotate: rot, scale: 1 }}
        transition={{ type: "spring", stiffness: 90, damping: 17, mass: 1 }}
      >
        <div className="st-disc" style={{ width: R * 2, height: R * 2, left: -R, top: -R }} />
        <div className="st-disc-in" style={{ width: R * 1.36, height: R * 1.36, left: -R * 0.68, top: -R * 0.68 }} />
        <svg className="st-ring" width={pathR * 2.4} height={pathR * 2.4} style={{ left: -pathR * 1.2, top: -pathR * 1.2 }} aria-hidden>
          <defs>
            <path id="st-ring-path" d={`M ${pathR * 1.2 - pathR},${pathR * 1.2} a ${pathR},${pathR} 0 1,1 ${pathR * 2},0 a ${pathR},${pathR} 0 1,1 ${-pathR * 2},0`} />
          </defs>
          <text className="st-ring-text" style={{ fontSize: Math.round(R * (phone ? 0.07 : 0.085)) }}>
            <textPath href="#st-ring-path">{ringText.repeat(3)}</textPath>
          </text>
        </svg>
        {TABS.map((t, i) => {
          const a = base + i * STEP;
          const rad = (a * Math.PI) / 180;
          const r = R * 0.86;
          const on = i === idx;
          return (
            <button
              key={t.id}
              className={`st-tab${on ? " on" : ""}`}
              style={{ left: Math.cos(rad) * r, top: Math.sin(rad) * r, rotate: `${a - base}deg` }}
              onClick={() => go(i)}
              aria-current={on}
            >
              <span className="st-tab-in slant">
                <b>{t.zh}</b>
                <small>{t.en}</small>
              </span>
            </button>
          );
        })}
      </motion.div>

      {/* ---------- 一道斜色带：从盘的正前方连到内容（选中的那一页"伸"出去） ---------- */}
      {!phone && (
        <motion.i
          key={`link-${tab.id}`}
          className="st-link"
          aria-hidden
          style={{ left: C.x + R - 18, top: h * 0.5 - 9, width: (content.left as number) - (C.x + R) + 40 }}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ ...spring.swing, delay: 0.12 }}
        />
      )}

      {/* ---------- 底下的巨大分页名：跟着盘转的方向甩 ---------- */}
      <div className="st-giant" aria-hidden>
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.b
            key={tab.id}
            custom={dir}
            variants={{
              in: (d: number) => ({ y: d * 120, rotate: d * 10, opacity: 0 }),
              on: { y: 0, rotate: -6, opacity: 1 },
              out: (d: number) => ({ y: -d * 120, rotate: -d * 14, opacity: 0, transition: { duration: 0.3, ease: ease.in } }),
            }}
            initial="in"
            animate="on"
            exit="out"
            transition={spring.swing}
          >
            {tab.zh}
          </motion.b>
        </AnimatePresence>
      </div>

      {/* ---------- 看山：每一页换个位置、换个动作 ---------- */}
      <motion.div
        className="st-me"
        style={{ width: ks, height: ks }}
        initial={{ x: w * 1.1, y: h - ks * 0.96, rotate: 20 }}
        animate={
          phone
            ? { x: w * (0.6 + idx * 0.07) - ks / 2, y: (content.top as number) - ks * 0.92, rotate: pos.r, scale: 1 }
            : { x: w * pos.x - ks / 2, y: h * pos.y - ks, rotate: pos.r, scale: pos.s }
        }
        transition={{ type: "spring", stiffness: 120, damping: 16 }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.img
            key={tab.pose}
            src={`/kanshan/tone/${tab.pose}.webp`}
            alt=""
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={spring.pop}
            draggable={false}
          />
        </AnimatePresence>
      </motion.div>

      {/* ---------- 内容：沿着盘转的方向，一行一行甩进来 ---------- */}
      <div className="st-content" style={content}>
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.section
            key={tab.id}
            className="st-page"
            style={phone ? undefined : { maxHeight: h - (content.top as number) - 28 }}
            custom={dir}
            variants={{
              in: (d: number) => ({ y: d * 90, rotate: d * 7, opacity: 0, originX: 0, originY: 0.5 }),
              on: { y: 0, rotate: 0, opacity: 1, transition: { ...spring.swing, staggerChildren: 0.04, delayChildren: 0.08 } },
              out: (d: number) => ({ y: -d * 90, rotate: -d * 9, opacity: 0, transition: { duration: 0.22, ease: ease.in } }),
            }}
            initial="in"
            animate="on"
            exit="out"
          >
            <Page tab={tab.id} state={state} health={health} meta={meta} xp={xp ?? null} onPatch={onPatch} onClear={onClear} onClose={onClose} onTimeSkip={onTimeSkip} />
          </motion.section>
        </AnimatePresence>
      </div>

      {/* 右上：收起 */}
      <motion.button
        className="st-close slant"
        onClick={onClose}
        initial={{ x: 60, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ ...spring.swing, delay: 0.35 }}
        aria-label="收起设置"
      >
        收起
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
          <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </motion.button>
      {!phone && <p className="st-keys">Q / E 换一页 · ↑ ↓ 选一行 · ← → 改 · Esc 收起</p>}
    </motion.div>
  );
}

// ---------- 每一页（2026-11-26：一行一个选项，学 01_UI动效短片里的设置短片，见 Rows.tsx） ----------
const row = {
  in: { opacity: 0, x: 40, skewX: -10 },
  on: { opacity: 1, x: 0, skewX: 0, transition: spring.swing },
};

function ttsOn() {
  try {
    return localStorage.getItem("ks-tts") !== "off";
  } catch {
    return true;
  }
}

const SKIPS = [
  { key: "0", name: "今天" },
  { key: "7", name: "过了一周" },
  { key: "21", name: "过了三周" },
];

function Page({
  tab,
  state,
  health,
  meta,
  xp,
  onPatch,
  onClear,
  onTimeSkip,
}: { tab: string; state: KanshanState; health: Health | null; meta: ChatMeta | null; xp: Expedition | null } & Omit<Props, "state" | "health" | "meta" | "xp">) {
  const [sound, setSound] = useState(isMuted() ? "off" : "on");
  const [tts, setTts] = useState(ttsOn() ? "on" : "off");
  const [win, setWin] = useState<string>(getPref().mode);
  const [winNote, setWinNote] = useState<string | null>(null);
  const [skip, setSkip] = useState("0");
  const [skipNote, setSkipNote] = useState<string | null>(null);
  const [fish, setFish] = useState<FishOverview | null>(null);
  const [age, setAge] = useState(state.age_mode);
  const [stage, setStage] = useState(state.life_stage);
  useEffect(() => setAge(state.age_mode), [state.age_mode]);
  useEffect(() => {
    if (tab === "study") api.fish().then(setFish).catch(() => {});
  }, [tab]);
  const tracks = useMemo(() => xp?.tracks ?? [], [xp]);
  const me = useMe();
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [kin, setKin] = useState<"on" | "off" | null>(null);
  useEffect(() => {
    if (tab === "who" && !DEMO) api.kinPref().then((r) => setKin(r.share ? "on" : "off")).catch(() => {});
  }, [tab]);
  const acct: RowSpec[] =
    !me || DEMO || !(me.account || me.login_ready)
      ? []
      : me.account
        ? [
            {
              kind: "act",
              key: "zhihu",
              label: `知乎 · ${me.account.name}`,
              en: "ZHIHU",
              act: me.account.live ? "刷新" : "再连一下",
              onAct: () => {
                if (!me.account?.live) return login();
                setSyncNote("在拉……");
                api
                  .zhihuSync()
                  .then((r) => setSyncNote(r.ok ? (r.new_letters ? `拉好了，信箱里多了 ${r.new_letters} 封。` : "拉好了。") : "知乎那边要你再点一次同意。"))
                  .catch(() => setSyncNote("没拉下来，等一下再试。"));
              },
              note: (
                <>
                  换手机、换电脑，用这个知乎账号登录，都是这一只看山。你在知乎问的问题、写的回答和想法会自己寄到信箱；冰钓、问题街、报纸按你收藏和关注的东西排。
                  {syncNote && <b className="rw-flash"> {syncNote}</b>}
                </>
              ),
            },
            { kind: "act", key: "logout", label: "退出登录", en: "LOG OUT", act: "退出", tone: "danger", onAct: () => void logout(), note: "看山留在账号里，下次登录还是他。这台设备上会换成一只新的。" },
          ]
        : [
            {
              kind: "act",
              key: "zhihu",
              label: "用知乎账号登录",
              en: "ZHIHU",
              act: "登录",
              onAct: login,
              note: "现在这只看山会跟着账号走：换手机、换电脑都是他。你在知乎问的、写的会自己寄到信箱，冰钓按你收藏的东西钓。",
            },
          ];

  if (tab === "who")
    return (
      <>
        <motion.h3 variants={row}>谁在和看山玩</motion.h3>
        <motion.div variants={row}>
          <Rows
            rows={[
              {
                kind: "pick",
                key: "age",
                label: "玩的人",
                en: "PLAYER",
                value: age,
                options: state.age_modes.map((m) => ({ key: m.key, name: MODES[m.key]?.who ?? m.name })),
                onChange: (k) => {
                  setAge(k);
                  onPatch({ age_mode: k });
                },
                note: (
                  <>
                    <em>{state.age_modes.find((m) => m.key === age)?.name}</em>：{MODES[age]?.note}
                    <br />
                    远征从哪一段学起、冰钓钓上来什么、海龟汤和推理案的尺度，都会跟着变。
                  </>
                ),
              },
              {
                kind: "text",
                key: "name",
                label: "看山叫你",
                en: "NAME",
                value: state.user_name,
                onCommit: (v) => onPatch({ user_name: v }),
                note: "回车或者点一下就能改，最多 12 个字。看山会这样叫你，信里也这样写。",
              },
              ...(kin && ["adult", "elder"].includes(age)
                ? [
                    {
                      kind: "pick" as const,
                      key: "kin",
                      label: "串门",
                      en: "VISIT",
                      value: kin,
                      options: [
                        { key: "on", name: "出门走走" },
                        { key: "off", name: "待在家里" },
                      ],
                      onChange: (k: string) => {
                        setKin(k as "on" | "off");
                        api.kinSetPref(k === "on").catch(() => {});
                      },
                      note: "在问题街上，他会碰到别人家的看山，聊几句、换样小东西，带回一课对方会、你还没教过的。出门只带他学会了哪些课和性格，你讲课的原话、名字和知乎昵称都不带。",
                    },
                  ]
                : []),
              ...acct,
            ]}
          />
        </motion.div>
      </>
    );

  if (tab === "sound")
    return (
      <>
        <motion.h3 variants={row}>冰屋里的声音和窗外</motion.h3>
        <motion.div variants={row}>
          <Rows
            rows={[
              {
                kind: "pick",
                key: "sfx",
                label: "按键和环境音",
                en: "SOUND",
                value: sound,
                options: [
                  { key: "on", name: "开" },
                  { key: "off", name: "关" },
                ],
                onChange: (k) => {
                  setSound(k);
                  setMuted(k === "off");
                  refreshMusic();
                },
                note: "背景音乐，还有点东西、翻本子、冰面裂开的声音。",
              },
              {
                kind: "pick",
                key: "tts",
                label: "远方朋友说话",
                en: "VOICE",
                value: tts,
                options: [
                  { key: "on", name: "读出来" },
                  { key: "off", name: "不读" },
                ],
                onChange: (k) => {
                  setTts(k);
                  try {
                    localStorage.setItem("ks-tts", k);
                  } catch {
                    /* 存不了就这一次有效 */
                  }
                },
                note: "Archie、Kon 的外语朗读，用的是你浏览器自带的声音。看山自己不配音——他还不会说话。",
              },
              {
                kind: "pick",
                key: "window",
                label: "窗外的天",
                en: "WINDOW",
                value: win,
                options: [
                  { key: "arctic", name: "北极" },
                  { key: "here", name: "跟我这里一样" },
                ],
                onChange: (k) => {
                  setWin(k);
                  setWinNote(null);
                  if (k === "arctic") {
                    setPref({ mode: "arctic" });
                    return;
                  }
                  setWinNote("在问你的浏览器要位置……");
                  askHere()
                    .then(() => setWinNote("好了。冰屋的窗外，现在是你那里的天。"))
                    .catch((e: Error) => {
                      setWin("arctic");
                      setPref({ mode: "arctic" });
                      setWinNote(e.message);
                    });
                },
                note: (
                  <>
                    冰屋那扇圆窗外面的天。选"跟我这里一样"，你那里下雨，窗外就下雨（天气来自开源的 Open-Meteo）。位置只留在你自己的浏览器里。
                    {winNote && <b className="rw-flash"> {winNote}</b>}
                  </>
                ),
              },
            ]}
          />
        </motion.div>
      </>
    );

  if (tab === "study")
    return (
      <>
        <motion.h3 variants={row}>四门课，各走各的</motion.h3>
        <motion.ul variants={row} className="st-tracks">
          {tracks.map((t) => (
            <li key={t.id} style={{ ["--track" as string]: t.color }}>
              <b>{t.title}</b>
              <span>{t.placement.how === "test" ? `测过 · 从${t.placement.stage_name}开始` : `按年龄 · 从${t.placement.stage_name}开始`}</span>
              <em>
                {t.cleared}/{t.total} 关
              </em>
            </li>
          ))}
        </motion.ul>
        <motion.p variants={row} className="st-note">
          想重新定起点：去远征地图，点科目旁边的"测一测"。
        </motion.p>
        {fish && (
          <motion.div variants={row} className="st-taste">
            <span>冰钓记得你爱钓什么</span>
            <div>
              {fish.profile.tags.slice(0, 5).map((t) => (
                <i key={t.tag} style={{ ["--w" as string]: `${Math.max(8, t.w * 100)}%` }}>
                  {t.name}
                </i>
              ))}
            </div>
          </motion.div>
        )}
        {fish && (
          <motion.div variants={row}>
            <Rows
              rows={[
                {
                  kind: "act",
                  key: "taste",
                  label: "冰钓的口味",
                  en: "TASTE",
                  act: "全部忘掉",
                  onAct: async () => {
                    setFish(await api.interestReset());
                    play("close");
                  },
                  note: "冰钓、海龟汤、推理案都会按你爱钓的东西出题。忘掉以后从头记。",
                },
              ]}
            />
          </motion.div>
        )}
      </>
    );

  if (tab === "data") {
    const rows: RowSpec[] = [
      {
        kind: "act",
        key: "clear",
        label: "聊天记录",
        en: "CHAT",
        act: "清空",
        onAct: onClear,
        note: "清空和看山的聊天记录。他学会的东西、本子、冰架上的东西都不会丢。",
      },
      {
        kind: "act",
        key: "guides",
        label: "新手引导",
        en: "GUIDE",
        act: "重看一遍",
        onAct: async () => {
          await resetGuides();
          play("chime");
        },
        note: "每个地方第一次打开时的那段介绍，再看一遍。",
      },
    ];
    if (DEMO)
      rows.push({
        kind: "pick",
        key: "stage",
        label: "演示 · 他长到",
        en: "GROW",
        tone: "demo",
        value: stage,
        options: state.stages.map((s) => ({ key: s.key, name: s.name })),
        onChange: (k) => {
          setStage(k);
          onPatch({ life_stage: k });
        },
        note: "给评委的时间加速：切过去以后收起设置，看他长大。",
      });
    if (DEMO && onTimeSkip)
      rows.push({
        kind: "pick",
        key: "skip",
        label: "演示 · 时间往后拨",
        en: "TIME",
        tone: "demo",
        value: skip,
        options: SKIPS,
        onChange: async (k) => {
          setSkip(k);
          setSkipNote(await onTimeSkip(Number(k)));
        },
        note: skipNote ?? "看他开始忘，再去冰窟帮他想起来。",
      });
    return (
      <>
        <motion.h3 variants={row}>记录</motion.h3>
        <motion.div variants={row}>
          <Rows rows={rows} />
        </motion.div>
      </>
    );
  }

  if (tab === "keys") return <Keys />;

  return (
    <>
      <motion.h3 variants={row}>关于看山</motion.h3>
      <motion.p variants={row} className="st-about">
        刘看山是知乎的北极狐。在这里，他从一只什么都不会的小狐狸开始，你教他一样，他会一样。
      </motion.p>
      <motion.p variants={row} className="st-note">
        看山说的话由 AI 生成。他会说错——那正是你教他的时候。
      </motion.p>
      <motion.p variants={row} className="st-note">
        知乎：信箱、冰钓、科学汤、本子里的出处都接着知乎开放平台。知乎上谁写的话，就 @ 谁、链到原文；认不出作者的内容不放。小朋友模式不接知乎。
      </motion.p>
      {DEV && (
        <motion.div variants={row} className="st-trace">
          <p>
            模型：{health?.mock ? "mock" : (health?.providers ?? []).join(" → ")} · 台词上限 {state.max_chars} 字
          </p>
          {health?.config_errors?.map((e) => (
            <p key={e} className="bad">
              {e}
            </p>
          ))}
          {meta && (
            <p>
              上一句：{meta.attempts} 次 · {meta.ms ?? 0} ms{meta.by ? ` · ${meta.by}` : ""}
              {meta.fallback ? " · 兜底" : ""}
              {meta.safety ? ` · 安全：${meta.safety}` : ""}
            </p>
          )}
        </motion.div>
      )}
    </>
  );
}
