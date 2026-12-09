import { AnimatePresence, LayoutGroup, motion, MotionConfig, useMotionValue, useSpring, useTransform } from "motion/react";
import { Guide } from "./Guide";
import Soup, { SoupProp } from "./Soup";
import Paper, { PaperProp } from "./Paper";
import Museum, { MuseumHatch } from "./Museum";
import Court, { CourtFlag } from "./Court";
import Meme, { MemePeek } from "./Meme";
import type { DayInfo, MemeVisit, OccasionEvent, Pastime, Wish } from "./api";
import { ITEMS } from "./Notebook";
import Hourglass, { HourglassProp } from "./Hourglass";
import Ledger, { LedgerProp } from "./Ledger";
import Mic from "./Mic";
import { FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { takeLoginFlag } from "./account";
/** 从知乎登录回来时地址栏带的结果（读一次就从地址栏擦掉） */
const LOGIN_FLAG = takeLoginFlag();
import { api, ChatMeta, Expedition, Finish, Health, KanshanState, CareView, LessonCards, LessonInfo, LessonRecall, LessonStep, LessonTurn, Mail, NotebookEntry, Quiz, Reply, Verdict, Visitor } from "./api";
import Confirm from "./Confirm";
import { Burst, HeightBar, Sticker } from "./Deco";
import { Banner, Rings } from "./Effects";
import Kanshan, { Act, CareFx, Clip, Phase } from "./Kanshan";
import ExpeditionMap, { MapExit, Pick } from "./Expedition";
import Lang, { CardBoxProp } from "./Lang";
import Camp, { VisitorFigure, type CampSay } from "./Camp";
import CalendarBook, { CalendarProp } from "./Calendar";
import { iglooLayout } from "./iglooLayout";
import { LessonCard, LessonProp, RetellConfirm, TeachCards, WallMapProp, NextBar } from "./Lesson";
import { MailboxProp, MailView } from "./Mailbox";
import Flight, { frameRect } from "./Flight";
import MainMenu, { Mode } from "./MainMenu";
import { NotebookView, ShelfProp } from "./Notebook";
import { Welcome, welcomeFor } from "./welcome";
import { Bear, LevelResult, QuizCard } from "./Quiz";
import { play, warmUp } from "./sfx";
import { setTrack, unlockMusic, type Track } from "./music";
import Scene, { GrowthNotches, GrowthRuler, Place } from "./Scene";
import Settings, { DEMO, DEV, JUDGE } from "./Settings";
import Thought from "./Thought";
import Tired from "./Tired";
import Care from "./Care";
import TypeLine from "./TypeLine";
import { ease, lerp, popIn, spring } from "./motion";
import { useWeather, windowLine } from "./weather";
import { lazyView, preloadViews } from "./lazyView";

// 不常开的整屏模块：单独打包，空闲时预取（lazyView.tsx）
const Occasion = lazyView(() => import("./Occasion"));
const DayTurn = lazyView(() => import("./DayTurn"));
const JudgeTour = lazyView(() => import("./JudgeTour"));
const Cave = lazyView(() => import("./Cave"));
const FogSea = lazyView(() => import("./FogSea"));
const StarMap = lazyView(() => import("./StarMap"));
const Fishing = lazyView(() => import("./Fishing"));
const Brain = lazyView(() => import("./Brain"));
const Street = lazyView(() => import("./Street"));
preloadViews([StarMap, Fishing, Cave, FogSea, Occasion, JudgeTour, Brain, Street]);

const ACTION_TEXT: Record<string, string> = {
  idle: "安静地看着你",
  nod: "点了点头",
  shake: "摇了摇头",
  tilt: "歪了歪头",
  point: "指了指",
  tug: "拽了拽你的袖子",
  turn_away: "转过身去",
  ears_down: "耳朵耷拉下来",
  ears_up: "耳朵竖起来",
  tail_curl: "尾巴卷起来",
  jump: "跳了一下",
  sit_window: "坐到窗边",
};

/** 闲着的时候偶尔自己动一下，像个活物 */
const IDLE_MOVES = ["tilt", "ears_up", "tail_curl"];
const INTRO_TITLE = "冰屋的门开了";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
const next = () => ++seq;

function introSeen(): boolean {
  try {
    return sessionStorage.getItem("ks-intro") === "1";
  } catch {
    return false;
  }
}
function markIntroSeen() {
  try {
    sessionStorage.setItem("ks-intro", "1");
  } catch {
    /* 隐私模式下存不了，下次再播一遍也没关系 */
  }
}

/** 数字滚动到新值（身高长高时） */
function AnimatedNumber({ value }: { value: number }) {
  const mv = useSpring(value, { stiffness: 40, damping: 14 });
  useEffect(() => mv.set(value), [value, mv]);
  const text = useTransform(mv, (v) => String(Math.round(v)));
  return <motion.span className="num">{text}</motion.span>;
}

function Gear() {
  return (
    <svg className="gear" viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <circle cx="10" cy="10" r="6.4" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="2.6 2.4" />
      <circle cx="10" cy="10" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="10" cy="10" r="1.6" fill="currentColor" />
    </svg>
  );
}

/** 真实用户看到的报错：不露技术细节（dev 模式才附上原文） */
function friendly(kind: "chat" | "load" | "save", raw: string): string {
  const base = {
    chat: "看山没听清。再说一次？",
    load: "冰屋的门被风雪堵住了，等一下再来。",
    save: "没存上，再试一次。",
  }[kind];
  return DEV ? `${base}（${raw}）` : base;
}

type Turn = { id: number; reply: Reply };

/** 模型慢或出错时，他不报错，只是"再想想"（报错原文只在 ?dev=1 显示） */
const LOST: Reply = {
  line: "……我再想想。你再说一次？",
  inner: "刚才走神了。",
  action: "tilt",
  emotion: "confused",
  words_used: [],
  want_to_say: "",
  recall: "",
  memory_hint: "",
};
type Msg = { id: number; text: string };

/** 写好的台词（北极熊考题时看山的回答和反应）包成一句 Reply */
const said = (line: string, action = "tilt", emotion = "calm", inner = ""): Reply => ({
  ...LOST,
  line,
  action,
  emotion,
  inner,
});

const PLACE_NAME: Record<string, string> = { lake: "冰湖", snowfield: "雪原", coast: "海边", iceberg: "冰山脚下", aurora: "极光坡", undersea: "冰下的海", tundra: "冻土苔原" };
type Level = { id: string; kind: "level" | "boss" | "camp"; place: string; scene: Place; title: string; item: string | null };

export default function App() {
  const [state, setState] = useState<KanshanState | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [turn, setTurn] = useState<Turn | null>(null);
  // 台词出到第几个字：用 MotionValue，不触发 App 重渲染（TypeLine 自己订阅）；全部出完才改一次状态
  const revealed = useMotionValue(0);
  const [typedAll, setTypedAll] = useState(true);
  const [meta, setMeta] = useState<ChatMeta | null>(null);
  const [act, setAct] = useState<Act>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [input, setInput] = useState("");
  const [flying, setFlying] = useState<Msg | null>(null);
  const [userMsg, setUserMsg] = useState<Msg | null>(null);
  const [panel, setPanel] = useState(false);
  const [panelTab, setPanelTab] = useState<string | undefined>(undefined);
  const [careOpen, setCareOpen] = useState(false);
  const [careFx, setCareFx] = useState<{ kind: CareFx; n: number } | null>(null);
  const [hearts, setHearts] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const [greeting, setGreeting] = useState(false);
  // 你进冰屋那一下他在忙自己的（pastime.py）：先演两秒半，他才发现你；发现以后说一句刚才在干什么
  const pastimeRef = useRef<Pastime | null>(null);
  const [caught, setCaught] = useState<Pastime | null>(null);
  const [aside, setAside] = useState<string | null>(null);
  const caughtDone = useRef(false);
  const [fastIntro] = useState(introSeen);
  // 打开先是主界面；第一次进冰屋才放"门开了"
  const [intro, setIntro] = useState<"title" | "opening" | "done">("title");
  const [menu, setMenu] = useState(true);
  // 回来的那一刻：按离开多久，主界面上的看山不一样（只在打开 App 的那一次）
  const [welcome, setWelcome] = useState<Welcome | null>(null);
  const [menuArrive, setMenuArrive] = useState(false);
  const [lastMode, setLastMode] = useState<Mode>("home");
  const [openInstant, setOpenInstant] = useState(false);
  const [homeEntry, setHomeEntry] = useState(0);
  const [flight, setFlight] = useState<{ id: number; from: DOMRect; to: string; pose: string; settle: number; tone?: "from" | "to" | "both" } | null>(null);
  const [timelapse, setTimelapse] = useState(0);
  const [levelUp, setLevelUp] = useState<{ id: number; title: string; sub: string } | null>(null);
  const [rings, setRings] = useState<{ id: number; x: number; y: number } | null>(null);
  const [bottomInset, setBottomInset] = useState(240);
  const [mail, setMail] = useState<Mail | null>(null);
  const [mailFocus, setMailFocus] = useState<{ x: number; y: number } | null>(null);
  // 冰架 + 看山的本子
  const [notebook, setNotebook] = useState<NotebookEntry[]>([]);
  const [nbOpen, setNbOpen] = useState(false);
  const [nbFrom, setNbFrom] = useState<DOMRect | null>(null);
  const [shelfFocus, setShelfFocus] = useState<{ x: number; y: number } | null>(null);
  const [freshItem, setFreshItem] = useState<string | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [, setLessons] = useState<LessonInfo[]>([]);
  const [lesson, setLesson] = useState<{ info: LessonInfo; step: LessonStep; cards: LessonCards | null; recall?: LessonRecall | null } | null>(null);
  // 讲课默认点说法卡；"用自己的话讲"是加分的另一条路
  const [ownWords, setOwnWords] = useState(false);
  const [cardFly, setCardFly] = useState<{ card: string; msg: number } | null>(null);
  const [lessonFocus] = useState<{ x: number; y: number } | null>(null);
  const [lessonBusy, setLessonBusy] = useState(false);
  // ---------- 闯关 ----------
  const [place, setPlace] = useState<Place>("igloo");
  const [xp, setXp] = useState<Expedition | null>(null);
  // 他自己想学的（wish.py）：纸条钉在墙上地图边，点地图直接翻到那条线
  const [wish, setWish] = useState<Wish | null>(null);
  // 冰墙上的身高刻痕：他每次长大是哪天
  const [grown, setGrown] = useState<{ stage: string; day: string }[]>([]);
  // 点他一下："你刚才在想什么"。一次说一件，点一次换下一件（pastime.thoughts）
  const thoughtsRef = useRef<{ list: { line: string; inner: string; action: string }[]; i: number } | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  // 冰窟（复习冒险）开着没有；主界面上"n 课快忘了"
  const [caveOpen, setCaveOpen] = useState(false);
  const [fogOpen, setFogOpen] = useState(false);
  const [streetOpen, setStreetOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  // 墙上的日历：今天第一次来，一片雪花落上去；点开是一整个月 + 这一周
  const [calOpen, setCalOpen] = useState<{ x: number; y: number } | null>(null);
  const [visitInfo, setVisitInfo] = useState<{ first: boolean; streak: number }>({ first: false, streak: 0 });
  // 成长报告（5.3）：满 30 天写好、还没看的期数 → 墙上日历挂一条橙色书签
  const [reportUnseen, setReportUnseen] = useState(0);
  // 夜间日记：昨晚 / 今晚那篇还没看 → 日历底下塞着一页纸，点日历直接翻开它
  const [nightUnread, setNightUnread] = useState<string | null>(null);
  const [nightTonight, setNightTonight] = useState(false);
  const [calNight, setCalNight] = useState<string | null>(null);
  // 左上"冰屋 · 冬天，白天很短"那一行：进冰屋时说一声，5 秒后收起（关卡里一直在，那是你在哪一关）
  const [placeQuiet, setPlaceQuiet] = useState(false);
  // 冰钓：冰屋里的冰钓桶通往一个平面的冰下世界
  const [fishFrom, setFishFrom] = useState<{ x: number; y: number } | null>(null);
  const [fishOpen, setFishOpen] = useState(false);
  // 北极熊的汤锅：海龟汤
  const [soupOpen, setSoupOpen] = useState(false);
  const [soupFrom, setSoupFrom] = useState<{ x: number; y: number } | null>(null);
  // 每日报纸：今天看过没（没看过，冰屋地上那份会轻轻跳一下）
  const [paperFrom, setPaperFrom] = useState<{ x: number; y: number } | null>(null);
  const [paperFresh, setPaperFresh] = useState(false);
  // 误会博物馆：地板活板门进去；有没看过的展品时门轻轻颠
  const [museumFrom, setMuseumFrom] = useState<{ x: number; y: number } | null>(null);
  const [museumFresh, setMuseumFresh] = useState(false);
  // 看山的大脑：从心里话泡泡那一块撑开
  const [brainFrom, setBrainFrom] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // 冰湖法庭：门边小旗进去；这周的案子还没判，旗子就飘
  const [courtFrom, setCourtFrom] = useState<{ x: number; y: number } | null>(null);
  const [court, setCourt] = useState<{ status: "open" | "judged"; weekend: boolean } | null>(null);
  // 一年里的几个日子（看山生日 / 燕鸥小姐来访 / 你的生日）：今天是的话，进冰屋时整屏出来；日历里能"提前看看"
  const [occasion, setOccasion] = useState<OccasionEvent | null>(null);
  // 每天第一次打开："第 N 天"（长了一格的那天也在这里长高）
  const [dayTurn, setDayTurn] = useState<DayInfo | null>(null);
  // 打开时的顺序：先等"来了"记好（知道今天要不要放"第 N 天"），放完那一屏，再让看山开口、再出引导。不然三样一起压上来
  const [visitDone, setVisitDone] = useState(false);
  const [dayPending, setDayPending] = useState(false);
  const [occasionShow, setOccasionShow] = useState(false);
  // 外国狐问热梗：Archie / Kon 在圆窗外探头
  const [meme, setMeme] = useState<MemeVisit | null>(null);
  const [memeOpen, setMemeOpen] = useState(false);
  // 冰沙漏：窗台上，点开是整屏"专注"
  const [hgFrom, setHgFrom] = useState<{ x: number; y: number } | null>(null);
  // 账本：墙角地上
  const [ldFrom, setLdFrom] = useState<{ x: number; y: number } | null>(null);
  // 星图：点冰屋的圆窗，窗里的天空长大铺满屏幕
  const [starOpen, setStarOpen] = useState(false);
  const [starFocus, setStarFocus] = useState<{ x: number; y: number } | null>(null);
  const [starFrom, setStarFrom] = useState<{ x: number; y: number; r: number } | null>(null);
  const [starLit, setStarLit] = useState(0);
  const [fading, setFading] = useState(0);
  const loadFading = () => api.cave().then((o) => setFading(o.fading)).catch(() => {});
  const [mapFocus, setMapFocus] = useState<{ x: number; y: number } | null>(null);
  // 地图从哪儿长出来 / 回到哪一关（一镜到底的转场，见 Expedition.tsx）
  const [mapFrom, setMapFrom] = useState<"wall" | null>(null);
  const [mapBack, setMapBack] = useState<string | null>(null);
  const mapExit = useRef<"wall" | null>(null) as MapExit;
  const [level, setLevel] = useState<Level | null>(null);
  // 路边的来客营地
  const [camp, setCamp] = useState<Visitor | null>(null);
  const [campSay, setCampSay] = useState<CampSay>(null);
  const [quiz, setQuiz] = useState<{ data: Quiz; i: number; verdict: Verdict | null; boss: boolean } | null>(null);
  const [result, setResult] = useState<Finish | null>(null);
  /** 刚过关回到地图：看山从 from 走到 to，to 解冻 */
  const [unlock, setUnlock] = useState<{ from: string; to: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // 主界面 / 远征 / 冰窟 / 雾海盖在冰屋上时，底下的输入框不能还占着焦点：
  // 不然按数字键选选项，字会打进看不见的聊天框里
  const away = menu || mapOpen || caveOpen || fogOpen || streetOpen;
  useEffect(() => {
    const d = dockRef.current;
    if (!d) return;
    if (away) {
      if (d.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      d.setAttribute("inert", "");
    } else d.removeAttribute("inert");
  }, [away]);
  // 背景音乐跟着板块走（music.ts）：主界面是冰层下的海，进了哪块放哪块的
  useEffect(() => {
    const T: Record<Mode, Track> = { home: "igloo", expedition: "expedition", rogue: "cave", fogsea: "fogsea", street: "street", settings: "sea" };
    setTrack(menu ? "sea" : T[lastMode]);
  }, [menu, lastMode]);
  const sceneGuard = useRef(0);
  useEffect(() => {
    const stop = (e: MouseEvent) => {
      if (performance.now() < sceneGuard.current && (e.target as HTMLElement | null)?.closest?.(".scene")) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    window.addEventListener("click", stop, true);
    return () => window.removeEventListener("click", stop, true);
  }, []);
  const pointer = useRef({ x: window.innerWidth - 40, y: 40 });
  const prevStage = useRef<string | null>(null);
  const prevMode = useRef<string | null>(null);

  useEffect(() => {
    api
      .state()
      .then(setState)
      .catch((e) => setError({ id: next(), text: friendly("load", e.message) }));
    api.health().then(setHealth).catch(() => {});
    const loadMail = () => api.mail().then(setMail).catch(() => {});
    loadMail();
    api.paperPeek().then((r) => setPaperFresh(r.status === "new" || r.status === "unread")).catch(() => {});
    api.museum().then((r) => setMuseumFresh(r.exhibits.some((e) => e.new && e.donor === "你"))).catch(() => {});
    api.courtPeek().then(setCourt).catch(() => {});
    {
      // 调试 / 评委：?event=ks_birthday 直接预演那一天
      const pv = DEMO ? new URLSearchParams(location.search).get("event") ?? undefined : undefined;
      api.occasion(pv).then((r) => setOccasion(r.event)).catch(() => {});
      // 调试 / 评委：?dev=1&day=1（或 ?demo=1）预览"第 N 天"，day=grow 假装今天长了一格
      const dp = DEV || DEMO ? new URLSearchParams(location.search).get("day") : null;
      if (dp) api.dayPreview(dp === "grow").then((d) => setTimeout(() => setDayTurn(d), 1500)).catch(() => {});
    }
    api.meme().then((r) => setMeme(r.visit)).catch(() => {});
    api.lessons().then(setLessons).catch(() => {});
    api.expedition().then(setXp).catch(() => {});
    api.notebook().then(setNotebook).catch(() => {});
    loadFading();
    api.starmap().then((d) => setStarLit(d.lit)).catch(() => {});
    // 先拿"离开了多久"，再告诉后端"我来了"
    Promise.all([api.state(), api.notebook().catch(() => [] as NotebookEntry[])])
      .then(([s, nb]) => {
        const last = [...nb].sort((a, b) => a.learned_at.localeCompare(b.learned_at)).pop();
        // 刚从知乎登录回来：他认出你了（名字是知乎上的那个）；没登上就照常打招呼，再补一句
        const lf = LOGIN_FLAG;
        setWelcome(
          lf === "ok"
            ? { tier: "short", pose: "greet", line: s.user_name && s.user_name !== "你" ? `${s.user_name}。……记住了，下次换个地方来，我也认得你。` : "记住你了。" }
            : lf === "fail"
              ? { tier: "short", pose: "idle", line: "刚才知乎那边没接上。等一下再试试？" }
              : welcomeFor(s.away_s, { name: s.user_name, lastLearned: last?.title ?? null, firstTime: false }),
        );
        api
          .visit()
          .then((v) => {
            setVisitInfo({ first: !!v.first_today, streak: v.streak ?? 0 });
            setNightUnread(v.night ?? null);
            setNightTonight(!!v.night_tonight);
            // 评委导览开着时不插这一屏（导览里有一站专门放它）
            if (v.day && !JUDGE) {
              setDayPending(true);
              setTimeout(() => {
                setDayTurn(v.day!);
                setDayPending(false);
              }, 1500);
            }
            setVisitDone(true);
            api.reports().then((r) => setReportUnseen(r.unseen)).catch(() => {});
            // 性格结算刚写下一句日记（5.3）：见面时他把这句接在问候后面说出来
            const g = v.grew?.[0];
            if (g) setWelcome((w) => (w ? { ...w, line: `${w.line}……${g}` } : { tier: "short", pose: "greet", line: g }));
            // 他这段时间在忙的事：主界面上离开一天以内那一档的问候换成真的（他学会的、你教的）
            api
              .pastime()
              .then((r) => {
                pastimeRef.current = r.pastime;
                const say = r.pastime?.say;
                if (say && !g) setWelcome((w) => (w && w.tier === "day" ? { ...w, line: say } : w));
              })
              .catch(() => {});
          })
          .catch(() => setVisitDone(true));
      })
      .catch(() => setVisitDone(true));
    const mailTimer = setInterval(loadMail, 90_000);
    // 记住最后一次点在哪：换模式时圆环从那里扩散
    const onDown = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      warmUp();
      unlockMusic();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      clearInterval(mailTimer);
    };
  }, []);

  // ---------- 信箱：镜头先推进信箱，信箱再打开（"放大局部进入新场景"） ----------
  // ---------- 冰架 → 看山的本子：镜头推进冰架，本子从架子那儿飞出来 ----------
  function openNotebook(rect: DOMRect) {
    play("open");
    setShelfFocus({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    setNbFrom(rect);
    setFreshItem(null);
    api.notebook().then(setNotebook).catch(() => {});
    setTimeout(() => setNbOpen(true), 360);
  }
  function closeNotebook() {
    play("close");
    setNbOpen(false);
    setTimeout(() => setShelfFocus(null), 200);
  }
  async function forgetLesson(id: string) {
    try {
      await api.forget(id);
      play("drop", { rate: 0.8 });
      setNotebook((n) => n.filter((e) => e.id !== id));
      api.lessons().then(setLessons).catch(() => {});
      api.state().then(setState).catch(() => {});
    } catch (err) {
      setError({ id: next(), text: friendly("save", (err as Error).message) });
    }
  }

  function openMail(rect: DOMRect) {
    play("open");
    setMailFocus({ x: rect.left + rect.width / 2, y: rect.top + rect.height * 0.35 });
    api.mail().then(setMail).catch(() => {});
    setTimeout(() => setMailOpen(true), 380);
  }
  function openStars(rect: DOMRect) {
    play("open");
    setStarFocus({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    // 镜头推近窗口以后再量一次窗口在哪：天空从那个圆里长出来
    setTimeout(() => {
      const r = document.querySelector(".window-prop")?.getBoundingClientRect() ?? rect;
      setStarFrom({ x: r.left + r.width / 2, y: r.top + r.height / 2, r: (r.width / 2) * 0.92 });
      setStarOpen(true);
    }, 420);
  }
  function closeStars() {
    play("close");
    setStarOpen(false);
    api.starmap().then((d) => setStarLit(d.lit)).catch(() => {});
    setTimeout(() => setStarFocus(null), 520);
  }
  function closeMail() {
    play("close");
    setMailOpen(false);
    setTimeout(() => setMailFocus(null), 180);
  }
  function readLetter(id: number) {
    api.readLetter(id).catch(() => {});
    setMail((m) =>
      m && {
        ...m,
        unread: Math.max(0, m.unread - 1),
        letters: m.letters.map((l) => (l.id === id ? { ...l, read_at: new Date().toISOString() } : l)),
      },
    );
  }
  async function sendQuestion(url: string, title: string): Promise<string | null> {
    try {
      setMail(await api.sendQuestion(url, title));
      return null;
    } catch (err) {
      return (err as Error & { detail?: string }).detail ?? "没寄出去，再试一次。";
    }
  }

  // ---------- 实验角：镜头推进冰钓桶 → 课卡钉在上方 → 镜头退回来，你讲给他听 ----------
  function showTurn(r: { reply: Reply }) {
    setTurn({ id: next(), reply: r.reply });
    setAct({ name: r.reply.action, n: next() });
  }
  function applyLesson(r: LessonTurn) {
    setLessons((ls) => ls.map((l) => (l.id === r.lesson.id ? r.lesson : l)));
    setLesson({ info: r.lesson, step: r.step, cards: r.cards ?? null, recall: r.recall ?? null });
  }
  /** 照顾他做完一样（菜单里点的、或者直接在他身上蹭的）：先做动作，他再开口；吃饱了、摸够了就不演了 */
  function careDone(r: CareView & { line: string; action: string; gain: number; up: string | null; act: "pet" | "feed" | "play" }, fx?: CareFx) {
    setAside(null);
    if (r.gain) setCareFx({ kind: fx ?? r.act, n: Date.now() });
    const move = r.gain ? (r.act === "pet" ? "pet" : r.act === "feed" ? "chomp" : "") : r.action;
    if (r.gain && r.act === "feed") setTimeout(() => setAct({ name: "chomp", n: next() }), 950);
    showTurn({ reply: said(r.line, r.act === "feed" && r.gain ? "" : move, r.gain ? "happy" : "calm") });
    if (r.gain) {
      setHearts((h) => h + 1);
      play(r.up ? "unlock" : "chime", { rate: 1 + Math.random() * 0.1 });
    } else play("tap");
  }
  /** 按住来回蹭他：算摸一次（和菜单里的"摸摸头"一个额度、一样攒亲密度），不用那只手，头上飘几撮毛 */
  const rubbing = useRef(false);
  async function rub() {
    if (rubbing.current) return;
    rubbing.current = true;
    setCareOpen(false);
    try {
      const r = await api.care("pet");
      careDone({ ...r, act: "pet" }, "rub");
    } catch {
      /* 没接上就算了 */
    } finally {
      setTimeout(() => (rubbing.current = false), 1500);
    }
  }
  /** 戳鼻子 / 碰尾巴：不花额度，台词写好的，随机一句 */
  const POKE: Record<"nose" | "tail", string[]> = {
    nose: ["阿——嚏！", "……鼻子不能按。会打喷嚏。", "我的鼻子是凉的，你的手是热的。", "嚏！……雪都被我吹跑了。", "你再按，我就再打一个。"],
    tail: ["尾巴！我的尾巴！", "别碰……我转一圈给你看。", "它自己会动，我管不住它。", "我追不上它，从来没追上过。", "它刚才是不是在跟你打招呼。"],
  };
  const lastPoke = useRef("");
  function poke(part: "nose" | "tail") {
    setCareOpen(false);
    setAside(null);
    const pool = POKE[part].filter((l) => l !== lastPoke.current);
    const line = pool[Math.floor(Math.random() * pool.length)];
    lastPoke.current = line;
    setCareFx({ kind: part === "nose" ? "sneeze" : "tail", n: Date.now() });
    play(part === "nose" ? "splash" : "tap", { rate: part === "nose" ? 1.4 : 1 });
    showTurn({ reply: said(line, part === "nose" ? "sneeze" : "chase", "happy") });
  }
  /** 开讲前想起前置那一点：挑的那张飞进对话框 → 他说对不对（错了翻本子）→ 停一下再开讲 */
  async function answerRecall(o: { id: string; text: string }) {
    if (!lesson || lessonBusy || phase === "thinking") return;
    const msg = { id: next(), text: o.text };
    setLessonBusy(true);
    setError(null);
    setTurn(null);
    setCardFly({ card: o.id, msg: msg.id });
    play("tap");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setPhase("thinking");
        setUserMsg(msg);
      }),
    );
    try {
      const [r] = await Promise.all([api.lessonRecall(lesson.info.id, o.id), sleep(700)]);
      setCardFly(null);
      if (r.recalled) {
        play(r.recalled.ok ? "chime" : "page");
        showTurn({ reply: r.recalled.reply });
        await sleep(Math.min(5200, 1600 + r.recalled.reply.line.length * 70));
      }
      applyLesson(r);
      showTurn(r);
    } catch (err) {
      setCardFly(null);
      showTurn({ reply: LOST });
      if (DEV) setError({ id: next(), text: friendly("chat", (err as Error).message) });
    } finally {
      setLessonBusy(false);
    }
  }
  /** 挑一张说法卡：那张卡的字飞成你说的话，然后他回应 */
  async function chooseCard(o: { id: string; text: string }) {
    if (!lesson || lessonBusy || phase === "thinking") return;
    const msg = { id: next(), text: o.text };
    setLessonBusy(true);
    setGreeting(false);
    setError(null);
    setTurn(null);
    setCardFly({ card: o.id, msg: msg.id });
    play("tap");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setPhase("thinking");
        setUserMsg(msg);
      }),
    );
    try {
      const [r] = await Promise.all([api.lessonChoose(lesson.info.id, o.id), sleep(700)]);
      setCardFly(null);
      applyLesson(r);
      if (r.miss) play("wrong");
      (r.newly ?? []).forEach((_, k) => play("freeze", { delay: 120 + k * 140, rate: 1 + k * 0.12 }));
      showTurn(r);
    } catch (err) {
      setCardFly(null);
      showTurn({ reply: LOST });
      if (DEV) setError({ id: next(), text: friendly("chat", (err as Error).message) });
    } finally {
      setLessonBusy(false);
    }
  }
  // 窗外的天：默认北极小雪；设置里能换成你那里的天（Open-Meteo）
  const weather = useWeather();
  // 按住说话说完了，要从代码里把输入框的表单提交出去
  const composerRef = useRef<HTMLFormElement>(null);
  // 看山的图书馆开不开（大人 / 长辈 + 接了知乎）；换模式后重新问
  const [libraryOpen, setLibraryOpen] = useState(false);
  useEffect(() => {
    api.library().then((r) => setLibraryOpen(r.open)).catch(() => setLibraryOpen(false));
  }, [state?.age_mode]);
  async function askHint() {
    if (!lesson || lessonBusy) return;
    setLessonBusy(true);
    try {
      const r = await api.lessonHint(lesson.info.id);
      play("select");
      setLesson((cur) => cur && { ...cur, info: r.lesson, cards: r.cards });
    } catch (err) {
      if (DEV) setError({ id: next(), text: friendly("load", (err as Error).message) });
    } finally {
      setLessonBusy(false);
    }
  }
  // ---------- 主界面 ⇄ 各个板块：看山飞过去 ----------
  function enterMode(m: Mode, ks: DOMRect | null, pose: string) {
    // 在主界面双击进来的话，第二下会落在冰屋里同一个位置（窗户 = 星图）：刚进来 0.7 秒内场景里不接点击
    sceneGuard.current = performance.now() + 700;
    if (m === "settings") {
      setPanel(true);
      return;
    }
    setLastMode(m);
    // 下一个画面马上在主界面底下摆好（冰屋直接是开着的，不放"门开了"），主界面的冰洞张开把它露出来
    if (m === "home") {
      setPlace("igloo");
      setOpenInstant(true);
      setIntro("done");
      if (ks) setFlight({ id: next(), from: ks, to: ".ks-frame", pose, settle: 380, tone: "from" });
      return;
    }
    if (m === "fogsea") {
      // 雾海在主界面底下先摆好；冰洞张开，看山飞到海图上的浮冰
      setIntro("done");
      setFogOpen(true);
      if (ks) setFlight({ id: next(), from: ks, to: ".fg-lobby-ks, .fg-me-ks", pose, settle: 520, tone: "from" });
      return;
    }
    if (m === "street") {
      // 问题街在主界面底下先摆好；冰洞张开，看山飞到路上开始走
      setIntro("done");
      // 不飞看山：主界面的看山是黏土的、街上是平面的，飞过去画风会跳；街上的看山自己从左边走进来
      setStreetOpen(true);
      return;
    }
    if (m === "rogue") {
      // 冰窟在主界面底下先摆好；冰洞张开，看山飞到入口
      setIntro("done");
      setCaveOpen(true);
      if (ks) setFlight({ id: next(), from: ks, to: ".cv-me", pose, settle: 520, tone: "both" });
      return;
    }
    if (m === "expedition") {
      // 冰屋在地图底下也直接是开着的（不然"门开了"的开场会盖到地图上）
      setOpenInstant(true);
      setIntro("done");
      if (ks) setFlight({ id: next(), from: ks, to: ".xp-me img", pose, settle: 620, tone: "from" });
      openMap();
    }
  }
  /** 回主界面：从冰屋或地图，看山飞回主界面 */
  function toMenu() {
    const from = streetOpen ? null : frameRect(caveOpen ? ".cv-me" : fogOpen ? ".fg-lobby-ks, .fg-me-ks, .fg-ks" : mapOpen ? ".xp-me img" : ".ks-frame");
    play("close");
    setPanel(false);
    setMailFocus(null);
    setMapFocus(null);
    setNbOpen(false);
    setShelfFocus(null);
    // 主界面从冰洞里合回来；底下的板块等冰洞合上（menuSettled）再收，免得洞里的画面突然一换
    setMenuArrive(true);
    setMenu(true);
    if (from) setFlight({ id: next(), from, to: ".mm-ks", pose: "sway", settle: 300, tone: caveOpen ? "both" : "to" });
    loadFading();
  }
  function menuSettled() {
    setCaveOpen(false);
    setFogOpen(false);
    setStreetOpen(false);
    setLangOpen(false);
    setMailOpen(false);
    setMapOpen(false);
    setUnlock(null);
    resetLevel();
    setPlace("igloo");
  }

  // ---------- 闯关：墙上的地图 → 远征地图 → 某一关的场景 ----------
  function openMap(rect?: DOMRect | null, back: string | null = null) {
    // 从墙上点的、墙上钉着他的纸条：翻到那一关所在的线
    api.expedition(rect && wish ? wish.track : undefined).then(setXp).catch(() => {});
    play("open");
    setMapBack(back);
    if (rect) {
      // 镜头推向墙上那张地图；推到一半，那张地图自己长大铺满屏幕（地图每一帧都跟着墙上那张的位置）
      setMapFrom("wall");
      setMapFocus({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
      setTimeout(() => setMapOpen(true), 180);
    } else {
      setMapFrom(null);
      setMapOpen(true);
    }
  }
  function resetLevel() {
    setCamp(null);
    setCampSay(null);
    setLesson(null);
    setQuiz(null);
    setResult(null);
    setLevel(null);
    setTurn(null);
    setUserMsg(null);
  }
  /** 从关卡回到地图：地图先盖住画面，背后悄悄换回冰屋 */
  function backToMap() {
    // 冰面上的洞在这一关的位置合上；洞合严了，背后再悄悄换回冰屋
    openMap(null, level?.id ?? null);
    setTimeout(() => {
      resetLevel();
      setPlace("igloo");
    }, 950);
  }
  /** 地图开着时点"回冰屋"：直接回家 */
  function backToHome() {
    play("close");
    setUnlock(null);
    setMapOpen(false);
    setMapFocus(null);
    if (place !== "igloo") {
      resetLevel();
      setPlace("igloo");
    }
  }
  async function enterLevel(p: Pick, at?: { x: number; y: number }) {
    const ch = p.chapter;
    const lv = ch.levels.find((l) => l.id === p.id);
    // 关卡发生在哪个地方：每一关自己带场景；营地在它扎营的地方；大考在这条线最后一关的地方
    const scene = (p.kind === "camp" ? p.camp?.chapter : lv?.scene ?? ch.scene ?? "lake") as Place;
    resetLevel();
    setError(null);
    setLevel({ id: p.id, kind: p.kind, place: PLACE_NAME[scene] ?? ch.title, scene, title: p.title, item: lv?.item ?? null });
    setMapOpen(false);
    setMapFocus(null);
    setUnlock(null);
    // 换场景：新场景直接在底下铺好，地图在那一关的位置裂开一个洞，洞越开越大（不再另外开一个圆）
    setOpenInstant(true);
    setPlace(scene);
    setTimeout(() => setOpenInstant(false), 1200);
    setRings({ id: next(), x: at?.x ?? window.innerWidth / 2, y: at?.y ?? window.innerHeight * 0.62 });
    if (p.kind === "camp") {
      // 营地：朋友从旁边走进来，练习卡从右边甩出来
      setCamp(p.camp ?? null);
      return;
    }
    await sleep(1000);
    if (p.kind === "boss" || p.status === "quiz") {
      startQuiz(p.id, p.kind === "boss");
      return;
    }
    setLessonBusy(true);
    try {
      setOwnWords(false);
      const r = await api.lessonStart(p.id);
      applyLesson(r);
      showTurn(r);
      inputRef.current?.focus();
    } catch (err) {
      showTurn({ reply: LOST });
      if (DEV) setError({ id: next(), text: friendly("load", (err as Error).message) });
    } finally {
      setLessonBusy(false);
    }
  }
  function leaveLesson() {
    backToMap(); // 进度在服务器上，下次从地图上点这一关接着讲
  }

  // ---------- 北极熊来考看山：北极熊出题 → 看山答 → 你判 ----------
  async function kanshanAnswers(q: Quiz, i: number) {
    setPhase("thinking");
    await sleep(1100);
    showTurn({ reply: said(q.questions[i].a, "ears_up", "calm") });
  }
  async function startQuiz(id: string, boss: boolean) {
    try {
      const q = await api.quiz(id);
      setTurn(null);
      setUserMsg(null);
      setQuiz({ data: q, i: 0, verdict: null, boss });
      play("bear", { delay: 350 });
      await sleep(900); // 北极熊走进来
      kanshanAnswers(q, 0);
    } catch (err) {
      setError({ id: next(), text: friendly("load", (err as Error).message) });
    }
  }
  async function judgeAnswer(verdict: boolean) {
    if (!quiz || quiz.verdict || lessonBusy) return;
    setLessonBusy(true);
    try {
      const v = await api.judge(quiz.data.level, quiz.i, verdict);
      setQuiz((cur) => cur && { ...cur, verdict: v });
      play(v.right ? "right" : "wrong");
      // 他的反应：答错了，他认；答对了却被你判错，他有点委屈
      if (!v.truth) showTurn({ reply: said("……哦。我说错了。记住了。", "ears_down", "shy") });
      else if (v.right) showTurn({ reply: said("嗯。", "nod", "happy") });
      else showTurn({ reply: said("……可我觉得我没说错。", "tilt", "confused") });
    } catch (err) {
      setError({ id: next(), text: friendly("save", (err as Error).message) });
    } finally {
      setLessonBusy(false);
    }
  }
  async function nextQuestion() {
    if (!quiz) return;
    const i = quiz.i + 1;
    if (i < quiz.data.total) {
      setQuiz({ ...quiz, i, verdict: null });
      setTurn(null);
      kanshanAnswers(quiz.data, i);
      return;
    }
    try {
      const r = await api.finish(quiz.data.level);
      setQuiz(null);
      setResult(r);
      if (r.passed) showTurn({ reply: said(r.stars === 3 ? "我们过关了！" : "过关了。", "jump", "happy") });
      api.expedition().then(setXp).catch(() => {});
    } catch (err) {
      setError({ id: next(), text: friendly("save", (err as Error).message) });
    }
  }

  async function answerRetell(ok: boolean, point?: string) {
    if (!lesson || lessonBusy) return;
    setLessonBusy(true);
    setPhase("thinking");
    try {
      const [r] = await Promise.all([api.lessonConfirm(lesson.info.id, ok, point), sleep(500)]);
      applyLesson(r);
      showTurn(r);
      if (r.step === "learned") {
        setLevelUp({ id: next(), title: "学会了", sub: `${r.lesson.title} · 写进了看山的本子` });
        play("chime");
        // 回到冰屋时，他带回来的东西会"啪"地落到冰架上
        setFreshItem(r.lesson.id);
        api.notebook().then(setNotebook).catch(() => {});
        const lv = level;
        setTimeout(() => {
          setLesson(null);
          // 学会了还不算过关：北极熊来考他
          if (lv) startQuiz(lv.id, false);
        }, 2600);
      }
    } catch (err) {
      setError({ id: next(), text: friendly("save", (err as Error).message) });
      setPhase("idle");
    } finally {
      setLessonBusy(false);
    }
  }

  // 他想学的：回到冰屋（或刚学完一课、地图进度变了）就重新看一眼，开始讲了那张纸条就收走
  useEffect(() => {
    if (place !== "igloo" || level) return;
    api
      .wish()
      .then((r) => setWish(r.wish))
      .catch(() => {});
    thoughtsRef.current = null; // 回到冰屋 / 学了新东西：他想的事也换了
  }, [place, level, xp?.current]);
  useEffect(() => {
    if (!state?.life_stage) return;
    api
      .growth()
      .then((r) => setGrown(r.history))
      .catch(() => {});
  }, [state?.life_stage]);

  async function askThought() {
    if (caught || phase !== "idle") return;
    play("chirp", { rate: 0.95 + Math.random() * 0.15 });
    try {
      if (!thoughtsRef.current) thoughtsRef.current = { list: (await api.thoughts()).thoughts, i: 0 };
    } catch {
      return;
    }
    const T = thoughtsRef.current;
    if (!T.list.length) return;
    const t = T.list[T.i % T.list.length];
    T.i += 1;
    setAside(null);
    showTurn({ reply: said(t.line, t.action, "calm", t.inner) });
  }

  // 今天是哪个日子：进了冰屋、站稳了（开场放完、没开着别的整屏）再出来
  useEffect(() => {
    if (!occasion || occasionShow || memeOpen || menu || place !== "igloo" || lesson || quiz || mailOpen || nbOpen || starOpen || mapOpen) return;
    if (caveOpen || fogOpen || streetOpen || langOpen || calOpen || fishOpen || soupOpen || paperFrom || museumFrom || courtFrom || hgFrom || ldFrom || brainFrom) return;
    const t = setTimeout(() => setOccasionShow(true), 1600);
    return () => clearTimeout(t);
  }, [occasion, occasionShow, memeOpen, menu, place, lesson, quiz, mailOpen, nbOpen, starOpen, mapOpen, caveOpen, fogOpen, langOpen, calOpen, fishOpen, soupOpen, paperFrom, museumFrom, courtFrom, hgFrom, ldFrom, brainFrom, streetOpen]);

  useEffect(() => {
    // 冰屋里开着的整屏（博物馆、报纸、法庭、汤锅……）自己处理 Esc；这里再退回主界面就成了一下退两层
    const overlay = caveOpen || fogOpen || streetOpen || langOpen || calOpen || fishFrom || fishOpen || soupOpen || soupFrom || paperFrom || museumFrom || courtFrom || hgFrom || ldFrom || camp || libraryOpen || occasionShow || memeOpen || brainFrom;
    if (menu || mapOpen || panel || mailOpen || nbOpen || starOpen || lesson || quiz || result || overlay || place !== "igloo") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? "")) toMenu();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // 只站在冰屋里、什么都没打开（新手引导、评委导览卡挪到墙角都看这个）
  const inIgloo = !menu && intro === "done" && place === "igloo" && !dayTurn && !occasion && !occasionShow && !flight && !mapOpen && !panel && !mailOpen && !nbOpen && !starOpen && !lesson && !quiz && !result && !caveOpen && !fogOpen && !streetOpen && !langOpen && !calOpen && !fishFrom && !fishOpen && !soupOpen && !soupFrom && !paperFrom && !museumFrom && !courtFrom && !hgFrom && !ldFrom && !camp && !memeOpen;

  // 底部对话区有多高，看山就站多高
  useLayoutEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const read = () => setBottomInset(Math.round(window.innerHeight - el.getBoundingClientRect().top));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    window.addEventListener("resize", read);
    read();
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", read);
    };
  }, []);

  // ---------- 开场：斜色带抽进来写"冰屋的门开了" → 抽走 → 圆环从看山站的地方扩散，冰屋打开 ----------
  useEffect(() => {
    if (intro !== "title" || menu) return;
    const t = setTimeout(() => setIntro("opening"), 2300); // 点一下可以跳过
    return () => clearTimeout(t);
  }, [intro, menu]);

  useEffect(() => {
    if (intro !== "opening") return;
    setRings({ id: next(), x: window.innerWidth / 2, y: window.innerHeight * 0.62 });
  }, [intro]);

  const onOpened = useCallback(() => setIntro((s) => (s === "done" ? s : "done")), []);

  useEffect(() => {
    if (intro !== "done") return;
    markIntroSeen();
    inputRef.current?.focus();
    const p = pastimeRef.current;
    // 主界面还在收的时候先不动：等它收完（menu 变 false）再演，不然底下先挥一次手
    if (p && !caughtDone.current && menu) return;
    // 这次打开第一次进冰屋：先看见他在忙自己的（落地那一下也是这个样子），过一会儿他才发现你、挥手
    if (p && !caughtDone.current) {
      caughtDone.current = true;
      setCaught(p);
      const t1 = setTimeout(() => {
        setCaught(null);
        setGreeting(true);
        setAside(p.say);
      }, 2600);
      const t2 = setTimeout(() => setGreeting(false), 2600 + 4000);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
    setGreeting(true);
    const t = setTimeout(() => setGreeting(false), 4000); // 打招呼动画一轮 4 秒
    return () => clearTimeout(t);
  }, [intro, menu]); // eslint-disable-line react-hooks/exhaustive-deps

  // 你一开口 / 他开口说别的，"刚才在干什么"那句就收起来；你在他发现你之前先点了他，就直接发现
  useEffect(() => {
    if (turn) setAside(null);
  }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 长大：时间加速 + "长大了！"横幅 ----------
  useEffect(() => {
    if (!state) return;
    const prev = prevStage.current;
    if (prev && prev !== state.life_stage) {
      setTimelapse((t) => t + 1);
      const order = state.stages.map((s) => s.key);
      const up = order.indexOf(state.life_stage) > order.indexOf(prev);
      const prevName = state.stages.find((s) => s.key === prev)?.name ?? "";
      setLevelUp({
        id: next(),
        title: up ? "长大了！" : "时光倒流",
        sub: `${prevName} → ${state.life_stage_name} · ${state.height_cm} cm`,
      });
    }
    prevStage.current = state.life_stage;
  }, [state?.life_stage]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!levelUp) return;
    const t = setTimeout(() => setLevelUp(null), 2700);
    return () => clearTimeout(t);
  }, [levelUp]);

  // ---------- 换"谁在玩"：整套配色、字号渐变过去，从你点的地方扩散一圈圆环 ----------
  useEffect(() => {
    if (!state) return;
    document.documentElement.dataset.mode = state.age_mode;
    if (prevMode.current && prevMode.current !== state.age_mode) setRings({ id: next(), ...pointer.current });
    prevMode.current = state.age_mode;
  }, [state?.age_mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 台词逐字出现；没有台词时只演动作 ----------
  useEffect(() => {
    if (!turn) return;
    const n = Array.from(turn.reply.line).length;
    revealed.set(0);
    setTypedAll(n === 0);
    if (n === 0) {
      setPhase("acting");
      const t = setTimeout(() => setPhase("idle"), 1400);
      return () => clearTimeout(t);
    }
    setPhase("speaking");
    let i = 0;
    let done: ReturnType<typeof setTimeout> | undefined;
    const iv = setInterval(
      () => {
        i += 1;
        revealed.set(i);
        if (i >= n) {
          clearInterval(iv);
          setTypedAll(true);
          done = setTimeout(() => setPhase("idle"), 700);
        }
      },
      turn.reply.break_character ? 28 : 80,
    );
    return () => {
      clearInterval(iv);
      if (done) clearTimeout(done);
    };
  }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps

  // 闲着 9–15 秒，自己动一下
  const typing = input.trim().length > 0;
  useEffect(() => {
    if (phase !== "idle" || intro !== "done" || panel || typing || mailFocus || lessonFocus || mapOpen || quiz || menu || shelfFocus || starFocus || caveOpen || fogOpen || streetOpen) return;
    // 有没拆的信：他偶尔会指一指信箱
    const moves = mail?.unread ? [...IDLE_MOVES, "point", "point"] : IDLE_MOVES;
    const t = setTimeout(
      () => setAct({ name: moves[Math.floor(Math.random() * moves.length)], n: next() }),
      9000 + Math.random() * 6000,
    );
    return () => clearTimeout(t);
  }, [phase, intro, panel, typing, act, mail?.unread, mailFocus, lessonFocus, mapOpen, quiz, menu, shelfFocus, starFocus, caveOpen, fogOpen, streetOpen]);

  // 想了 4 秒还没想好：换第二个思考动作（不让他僵在那儿）
  useEffect(() => {
    if (phase !== "thinking") return;
    const t = setTimeout(() => setAct({ name: Math.random() < 0.5 ? "tail_curl" : "ears_down", n: next() }), 4000);
    return () => clearTimeout(t);
  }, [phase]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || phase === "thinking" || flying) return;
    const msg = { id: next(), text };
    // 第 1 帧：字原地留在输入框里（输入框本身已清空）；第 2 帧：同一个元素飞到对话区
    setFlying(msg);
    setInput("");
    setGreeting(false);
    setError(null);
    setTurn(null);
    setPhase("thinking");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setFlying(null);
        setUserMsg(msg);
      }),
    );
    try {
      // 至少想 0.9 秒：回得太快，思考泡泡会一闪而过
      if (lesson && lesson.step === "explain") {
        const [r] = await Promise.all([api.lessonExplain(lesson.info.id, text), sleep(900)]);
        applyLesson(r);
        (r.newly ?? []).forEach((_, k) => play("freeze", { delay: 120 + k * 140, rate: 1 + k * 0.12 }));
        showTurn(r);
      } else {
        const [r] = await Promise.all([api.chat(text), sleep(900)]);
        setMeta(r.meta);
        showTurn(r);
      }
    } catch (err) {
      // 出错留在角色里：他说"再想想"，你说的话放回输入框，按一下就能重发
      showTurn({ reply: LOST });
      setInput(text);
      if (DEV) setError({ id: next(), text: friendly("chat", (err as Error).message) });
    } finally {
      inputRef.current?.focus();
    }
  }

  async function patch(p: Partial<{ life_stage: string; age_mode: string; user_name: string }>) {
    try {
      setState(await api.patch(p));
    } catch (err) {
      setError({ id: next(), text: friendly("save", (err as Error).message) });
    }
  }

  async function clear() {
    await api.clear().catch(() => {});
    setTurn(null);
    setUserMsg(null);
    setMeta(null);
    setPhase("idle");
  }

  const ready = intro !== "title";
  // 冰屋预热：第一次进冰屋前，主界面停 1.5 秒就把冰屋透明地画 0.9 秒（见 Scene 的 warm）
  const [warm, setWarm] = useState(false);
  const warmed = useRef(false);
  useEffect(() => {
    if (!menu || ready || warmed.current) return;
    const t = setTimeout(() => {
      warmed.current = true;
      setWarm(true);
      setTimeout(() => setWarm(false), 900);
    }, 1500);
    return () => clearTimeout(t);
  }, [menu, ready]);
  const done = intro === "done";
  useEffect(() => {
    setPlaceQuiet(false);
    if (level || menu || !done) return;
    const t = setTimeout(() => setPlaceQuiet(true), 5000);
    return () => clearTimeout(t);
  }, [level, menu, done]);
  const crisis = !!turn?.reply.break_character;
  const heightCm = state?.height_cm ?? 52;
  const kPhase: Phase = phase === "idle" && typing ? "listening" : phase;
  const lineDone = !!turn && typedAll && phase !== "speaking";
  const canSend = typing && phase !== "thinking" && !flying;

  return (
    <MotionConfig reducedMotion="user" transition={spring.soft}>
      <LayoutGroup>
        <div className="pattern" aria-hidden />
        {/* 手机横过来：冰屋只剩一条缝，东西全挤在一起。请他竖过来（只在触屏 + 很矮的横屏出现） */}
        <div className="rotate-ask" role="alert">
          <svg viewBox="0 0 64 64" aria-hidden>
            <rect x="20" y="8" width="24" height="44" rx="5" />
            <path d="M28 46h8" />
            <path d="M50 20a18 18 0 0 1 2 22" />
            <path d="M48 38l4 4 4-5" />
          </svg>
          <b>把手机竖过来</b>
          <span>看山的冰屋是竖着住的。</span>
        </div>
        <div className={`app${menu ? " on-menu" : ""}${camp ? " in-camp" : ""}`}>
          {/* ---------- 冰屋：整个屏幕就是看山的家 ---------- */}
          <Scene
            key={`${place}-${homeEntry}`}
            place={place}
            timelapse={timelapse}
            dim={crisis}
            phase={kPhase}
            act={act}
            opened={ready}
            fastOpen={fastIntro || place !== "igloo" || !!xp}
            openInstant={openInstant}
            warm={warm}
            onOpened={onOpened}
            bottomInset={bottomInset}
            focus={mailFocus ?? lessonFocus ?? mapFocus ?? shelfFocus ?? starFocus}
            weather={weather}
            onWindow={
              place === "igloo" && !lesson
                ? () => {
                    play("tap");
                    const w = windowLine(weather);
                    showTurn({ reply: { ...LOST, line: w.line, inner: w.inner, action: "sit_window", emotion: "calm" } });
                  }
                : undefined
            }
            props={(g) => {
              const phone = g.w < 700;
              if (place !== "igloo") {
                // 关卡场景：北极熊考看山的时候从右边走进来，站在看山右边（手机上半个身子在画外）
                const bh = Math.round(g.ksBase * (phone ? 0.62 : 0.82));
                return (
                  <AnimatePresence>
                    {camp && (
                      <VisitorFigure
                        key={`vf-${camp.id}`}
                        visitor={camp}
                        say={campSay}
                        height={Math.round(g.ksBase * (camp.id === "tern" ? 0.42 : phone ? 0.5 : 0.62))}
                        left={phone ? g.w * 0.2 : g.w / 2 - g.ksBase * 0.62}
                        bottom={g.stageBottom + g.ksBase * 0.04}
                      />
                    )}
                    {quiz && (
                      <Bear
                        key="bear"
                        height={bh}
                        left={g.w / 2 + g.ksBase * (phone ? 0.24 : 0.34)}
                        bottom={g.stageBottom + g.ksBase * 0.05}
                        mood={quiz.verdict ? { key: `${quiz.i}-${quiz.verdict.right}`, nod: quiz.verdict.right } : null}
                      />
                    )}
                  </AnimatePresence>
                );
              }
              // 身高雪柱塞在屏幕最左边，刻度数字朝里
              const rulerLeft = Math.max(12, g.w * 0.025);
              // 小物件统一摆放：互相让开，也不压看山、圆窗、名牌（iglooLayout.ts）
              const showCardbox = !!xp?.camps?.some((c) => c.met || c.decks.some((d) => d.status === "learned"));
              const L = iglooLayout(g, { heightCm, rulerLeft, cardbox: showCardbox });
              if (DEV) (window as unknown as { __igloo?: unknown }).__igloo = L;
              const nextCh = xp?.chapters.find((c) => c.levels.some((l) => l.id === xp?.current) || c.boss.id === xp?.current);
              // 同一时间只亮一个标签（用户："整个场景太乱了"）：最要紧的那件事亮，其他的悬停才出来。
              // 有新信 > 今天第一次来（日历落雪花）> 今天的报纸 > 下一站 > 冰钓。信箱的小旗、报纸轻跳、雪花这些画面里的信号照旧都在。
              const spot = (mail?.unread ?? 0) > 0 ? "mail" : visitInfo.first || reportUnseen > 0 || nightUnread ? "cal" : paperFresh ? "paper" : nextCh ? "map" : "fish";
              const sill = g.r > 0 && state?.age_mode !== "toddler";
              return (
                <>
                  <WallMapProp
                    tag={nextCh ? `下一站：${nextCh.title}` : "远征地图"}
                    hot={spot === "map"}
                    width={L.map.width}
                    left={L.map.left}
                    top={L.map.top}
                    note={place === "igloo" && !level ? wish?.note ?? null : null}
                    onOpen={openMap}
                  />
                  <CalendarProp
                    streak={visitInfo.streak}
                    fresh={visitInfo.first}
                    ribbon={reportUnseen > 0}
                    night={nightUnread ? { day: nightUnread, tonight: nightTonight } : null}
                    tag={spot === "cal"}
                    height={Math.round(L.calendar.height)}
                    left={L.calendar.left}
                    top={L.calendar.top}
                    onOpen={(r) => {
                      play("open");
                      setVisitInfo((v) => ({ ...v, first: false }));
                      setCalNight(reportUnseen > 0 ? null : nightUnread);
                      setCalOpen({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
                    }}
                  />
                  {state && (
                    <GrowthNotches
                      stages={state.stages}
                      current={state.life_stage}
                      history={grown}
                      ksBase={g.ksBase}
                      left={rulerLeft + 30}
                      floor={g.stageBottom}
                      heightCm={heightCm}
                    />
                  )}
                  <GrowthRuler heightCm={heightCm} ksBase={g.ksBase} left={rulerLeft} floor={g.stageBottom} onlyOnGrow />
                  {/* 圆窗：窗外是极夜的星空，点它看学科星图（每学会一课，亮一颗星） */}
                  {g.r > 0 && (
                    <button
                      type="button"
                      className="window-prop"
                      style={{ left: g.cx - g.r, top: g.cy - g.r, width: g.r * 2, height: g.r * 2 }}
                      onClick={(e) => openStars(e.currentTarget.getBoundingClientRect())}
                      aria-label={`星图：点亮了 ${starLit} 颗星`}
                    >
                      <span className="window-tag slant">{starLit ? `星图 · 亮了 ${starLit} 颗` : "星图"}</span>
                    </button>
                  )}
                  {/* 外国狐在圆窗外探头问热梗 */}
                  {g.r > 0 && meme && (meme.status === "asked" || meme.status === "retold") && !memeOpen && (
                    <MemePeek cx={g.cx} cy={g.cy} r={g.r} visit={meme} onOpen={() => setMemeOpen(true)} />
                  )}
                  {/* 墙上凿出来的小冰架：学会一课多摆一样东西；点它翻看山的本子 */}
                  <ShelfProp
                    entries={notebook}
                    fresh={freshItem}
                    width={Math.round(L.shelf.width)}
                    left={L.shelf.left}
                    top={L.shelf.top}
                    onOpen={openNotebook}
                  />
                  {/* 冰沙漏坐在圆窗的窗台上（跟着窗户走，不进碰撞布局） */}
                  {/* 幼幼模式（3–6 岁）不摆沙漏和账本：25 分钟专注、记账算钱都不是这个年纪的事 */}
                  {g.r > 0 && state?.age_mode !== "toddler" && (
                    <HourglassProp
                      height={Math.round(g.r * (phone ? 0.66 : 0.78))}
                      left={g.cx - g.r * (phone ? 0.92 : 0.95)}
                      bottom={g.h - (g.cy + g.r * 1.16)}
                      onOpen={(r) => {
                        play("open");
                        setHgFrom({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
                      }}
                    />
                  )}
                  {/* 账本和沙漏一起放在窗台上（窗台 = 生活小工具）；没有圆窗时退到汤锅旁边 */}
                  {state?.age_mode !== "toddler" && (
                    <LedgerProp
                      height={Math.round(sill ? g.r * (phone ? 0.42 : 0.38) : L.ledger.height)}
                      left={sill ? g.cx + g.r * (phone ? 0.3 : 0.36) : L.ledger.left}
                      bottom={sill ? g.h - (g.cy + g.r * 1.16) - g.r * 0.02 : L.ledger.bottom}
                      onOpen={(r) => {
                        play("open");
                        setLdFrom({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
                      }}
                    />
                  )}
                  {/* 门边的小旗：冰湖法庭（画在信箱前面一行 = 在信箱后面） */}
                  <CourtFlag
                    left={L.flag.left}
                    bottom={L.flag.bottom}
                    height={Math.round(L.flag.height)}
                    open={court?.status === "open"}
                    weekend={!!court?.weekend}
                    spot={false}
                    onOpen={(r) => setCourtFrom({ x: r.left + r.width / 2, y: r.top + r.height * 0.3 })}
                  />
                  <MailboxProp
                    unread={mail?.unread ?? 0}
                    spot={spot === "mail"}
                    height={Math.round(L.mailbox.height)}
                    left={L.mailbox.left}
                    bottom={L.mailbox.bottom}
                    onOpen={openMail}
                  />
                  {/* 词卡盒：见过远征路上的朋友以后，地上多了一个小木盒 */}
                  {showCardbox && (
                    <CardBoxProp
                      height={Math.round(L.cardbox.height)}
                      left={L.cardbox.left}
                      bottom={L.cardbox.bottom}
                      fresh={false}
                      onOpen={() => {
                        play("open");
                        setLangOpen(true);
                      }}
                    />
                  )}
                  {/* 地板上的活板门：误会博物馆（画在报纸前面，最贴地） */}
                  <MuseumHatch
                    left={L.hatch.left}
                    bottom={L.hatch.bottom}
                    width={Math.round(L.hatch.width)}
                    fresh={museumFresh}
                    spot={false}
                    onOpen={(r) => setMuseumFrom({ x: r.left + r.width / 2, y: r.top + r.height / 2 })}
                  />
                  {/* 报纸最后画：扔在信箱和词卡盒前面 */}
                  <PaperProp
                    fresh={paperFresh}
                    spot={spot === "paper"}
                    height={Math.round(L.paper.height)}
                    left={L.paper.left}
                    bottom={L.paper.bottom}
                    onOpen={(r) => {
                      play("open");
                      setPaperFrom({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
                    }}
                  />
                  <SoupProp
                    warm
                    height={Math.round(L.pot.height)}
                    left={L.pot.left}
                    bottom={L.pot.bottom}
                    onOpen={(r) => {
                      play("open");
                      setSoupFrom({ x: r.left + r.width / 2, y: r.top + r.height * 0.35 });
                      setSoupOpen(true);
                    }}
                  />
                  <LessonProp
                    waiting
                    spot={spot === "fish"}
                    tag="冰钓"
                    height={Math.round(L.bucket.height)}
                    left={L.bucket.left}
                    bottom={L.bucket.bottom}
                    onOpen={(r) => {
                      play("drop");
                      setFishFrom({ x: r.left + r.width / 2, y: r.top + r.height * 0.3 });
                      setFishOpen(true);
                    }}
                  />
                </>
              );
            }}
          >
            {(g) => (
              <div className="stage-inner">
                <Burst act={act} />
                <Thought
                  thinking={phase === "thinking"}
                  inner={crisis ? "" : caught ? caught.think : (turn?.reply.inner ?? "")}
                  onOpen={
                    place === "igloo" && !level && !lesson && !quiz && !crisis && !menu && phase !== "thinking"
                      ? (r) => {
                          play("open");
                          setBrainFrom({ x: r.left, y: r.top, w: r.width, h: r.height });
                        }
                      : undefined
                  }
                />
                <Kanshan
                  phase={kPhase}
                  act={act}
                  emotion={turn?.reply.emotion ?? null}
                  heightCm={heightCm}
                  base={g.ksBase}
                  greeting={greeting}
                  busy={caught ? (caught.clip as Clip) : null}
                  care={careFx}
                  onPoke={place === "igloo" && !level && !lesson && !quiz && !crisis && !menu && phase !== "thinking" ? poke : undefined}
                  onRub={place === "igloo" && !level && !lesson && !quiz && !crisis && !menu && phase !== "thinking" ? () => void rub() : undefined}
                  onTap={place === "igloo" && !level && !lesson && !quiz && !crisis && !menu && phase !== "thinking" ? () => {
                    play("tap");
                    setCareOpen((o) => !o);
                  } : undefined}
                />
                {/* 照顾他：点看山弹出摸摸头 / 喂鱼 / 陪他玩 / 他在想什么 */}
                <Care
                  open={careOpen && place === "igloo" && !lesson && !quiz && !menu}
                  onClose={() => setCareOpen(false)}
                  onThink={() => void askThought()}
                  onDone={(r) => careDone(r)}
                />
                <AnimatePresence>
                  {hearts > 0 && (
                    <motion.svg
                      key={hearts}
                      className="care-heart"
                      viewBox="0 0 24 24"
                      initial={{ opacity: 0, y: 0, scale: 0.6 }}
                      animate={{ opacity: [0, 1, 0], y: -70, scale: 1.1 }}
                      transition={{ duration: 1.2, ease: "easeOut" }}
                      aria-hidden
                    >
                      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
                    </motion.svg>
                  )}
                </AnimatePresence>
                {/* 他手边摆弄的那样东西（那一课留在冰架上的），发现你以后放回去 */}
                <AnimatePresence>
                  {caught?.lesson && caught.kind === "lesson" && ITEMS.find((i) => i.lesson === caught.lesson) && (
                    <motion.img
                      key="ks-prop"
                      className="ks-prop bob"
                      src={`/scene/items/${ITEMS.find((i) => i.lesson === caught.lesson)!.file}.webp`}
                      alt=""
                      draggable={false}
                      style={{ width: g.ksBase * 0.34 }}
                      initial={{ opacity: 0, y: 12, scale: 0.8 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -40, x: -60, scale: 0.6, rotate: 20, transition: { duration: 0.45, ease: ease.in } }}
                      transition={{ opacity: { duration: 0.3 }, scale: spring.pop, y: spring.pop }}
                    />
                  )}
                </AnimatePresence>
              </div>
            )}
          </Scene>
          <div className="scrim-bottom" aria-hidden />

          {/* ---------- 开场 ---------- */}
          <AnimatePresence>
            {intro === "title" && !menu && (
              <motion.div key="intro" className="intro-hit" onClick={() => setIntro("opening")}>
                <Banner title={INTRO_TITLE} sub="看山在里面等你" />
              </motion.div>
            )}
          </AnimatePresence>

          {/* ---------- 顶部 HUD：游戏式名牌（次） ---------- */}
          <motion.header
            className="hud"
            initial={{ opacity: 0, x: -40 }}
            animate={ready ? { opacity: 1, x: 0 } : { opacity: 0, x: -40 }}
            transition={{ ...spring.swing, delay: ready ? 0.5 : 0 }}
          >
            <div className="hud-left">
              {place === "igloo" && (
                <motion.button
                  className="to-menu slant"
                  onClick={toMenu}
                  whileTap={{ scale: 0.92 }}
                  aria-label="回主界面"
                  initial={{ x: -30, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  transition={{ ...spring.swing, delay: 0.6 }}
                >
                  <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
                    <path d="M8 1.5 3.5 6 8 10.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  主界面
                </motion.button>
              )}
              <div className="plate">
                <div className="plate-name slant">
                  <span>看山</span>
                </div>
                <div className="plate-info">
                  <div className="plate-row">
                    <span className="roll">
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                          key={state?.life_stage_name ?? "…"}
                          initial={{ y: "110%", opacity: 0 }}
                          animate={{ y: 0, opacity: 1 }}
                          exit={{ y: "-110%", opacity: 0 }}
                          transition={lerp(0.4)}
                        >
                          {state?.life_stage_name ?? "…"}
                        </motion.span>
                      </AnimatePresence>
                    </span>
                    <span className="height">
                      <AnimatedNumber value={heightCm} />
                      <small>cm</small>
                    </span>
                  </div>
                  <HeightBar cm={heightCm} />
                </div>
              </div>
              <AnimatePresence mode="popLayout" initial={false}>
                {!placeQuiet && <motion.div
                  key={level?.place ?? "冰屋"}
                  className="place slant"
                  initial={{ opacity: 0, x: -24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  transition={spring.swing}
                >
                  <b>{level?.place ?? "冰屋"}</b>
                  {level ? (
                    <span>{level.kind === "boss" ? "北极熊大考" : level.title}</span>
                  ) : state?.arctic_season ? (
                    <span>{state.arctic_season}</span>
                  ) : null}
                </motion.div>}
              </AnimatePresence>
              {/* 冰屋里不贴这枚雪花（太乱）；关卡里照旧 */}
              <Sticker kind="snow" className="st-hud" delay={0.5} show={done && !!level} poke={act?.n} />
            </div>
            <motion.button
              className={`icon-btn${panel ? " open" : ""}`}
              onClick={() => state && setPanel((p) => !p)}
              disabled={!state}
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.9 }}
              animate={{ rotate: panel ? 90 : 0 }}
              transition={spring.swing}
              aria-label="设置"
              aria-expanded={panel}
            >
              <Gear />
            </motion.button>
          </motion.header>

          <AnimatePresence>
            {lesson && ready && (
              <LessonCard key={lesson.info.id} lesson={lesson.info} step={lesson.step} place={level?.place ?? "冰湖"} onLeave={leaveLesson} />
            )}
            {camp && (
              <Camp
                key={`camp-${camp.id}`}
                visitor={camp}
                onLeave={leaveLesson}
                onVisitorSay={setCampSay}
                say={campSay}
                onKanshan={(a) => setAct({ name: a, n: next() })}
              />
            )}
            {quiz && (
              <QuizCard key={`quiz-${quiz.data.level}`} quiz={quiz.data} i={quiz.i} verdict={quiz.verdict} boss={quiz.boss} />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {levelUp && <Banner key={levelUp.id} className="in-scene" title={levelUp.title} sub={levelUp.sub} />}
          </AnimatePresence>

          {/* ---------- 底部：对话框（主）+ 输入（次） ---------- */}
          <div ref={dockRef} className="dock">
            <motion.section
              className="talk"
              aria-live="polite"
              initial={{ opacity: 0, y: 24 }}
              animate={ready ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
              transition={{ ...spring.swing, delay: ready ? 0.62 : 0 }}
            >
              <div className="talk-stack">
                <AnimatePresence mode="popLayout" initial={false}>
                  {userMsg && (
                    <motion.div
                      key={userMsg.id}
                      className="you-row"
                      layout="position"
                      exit={{ opacity: 0, x: 30, transition: { duration: 0.22, ease: ease.in } }}
                      transition={spring.morph}
                    >
                      <motion.span
                        className="you-tag slant"
                        initial={{ opacity: 0, scale: 0.4, rotate: -12 }}
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        transition={{ ...spring.pop, delay: 0.18 }}
                      >
                        {state?.user_name ?? "你"}
                      </motion.span>
                      <motion.span layoutId={`msg-${userMsg.id}`} className="you" transition={spring.morph}>
                        {userMsg.text}
                      </motion.span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <motion.div layout="position" className={`dlg${crisis ? " calm" : ""}${phase === "speaking" ? " live" : ""}`}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                      key={crisis ? "crisis" : "ks"}
                      className={`dlg-name slant${crisis ? " calm" : ""}`}
                      initial={{ opacity: 0, x: -16, skewX: -12 }}
                      animate={{ opacity: 1, x: 0, skewX: 0 }}
                      exit={{ opacity: 0, x: 16 }}
                      transition={spring.swing}
                    >
                      {crisis ? "看山先放下了角色，认真跟你说" : "看山"}
                    </motion.div>
                  </AnimatePresence>
                  <Sticker kind="q" className="st-dlg" delay={0.7} show={done && !crisis} poke={act?.n} />
                  <div className="dlg-edge cut">
                    <div className="dlg-box cut">
                      <AnimatePresence mode="popLayout" initial={false}>
                        {turn ? (
                          <motion.div
                            key={turn.id}
                            className="dlg-content"
                            exit={{ opacity: 0, x: -24, transition: { duration: 0.2, ease: ease.in } }}
                          >
                            {turn.reply.line ? (
                              <TypeLine className={`line${crisis ? " calm-line" : ""}`} text={turn.reply.line} revealed={revealed} />
                            ) : (
                              <motion.p className="line soft" initial={popIn.hidden} animate={popIn.shown} transition={lerp(0.4)}>
                                （看山{ACTION_TEXT[turn.reply.action] ?? "看着你"}）
                              </motion.p>
                            )}
                          </motion.div>
                        ) : (
                          <motion.div
                            key={phase === "thinking" ? "thinking" : aside ? "aside" : caught ? "caught" : "empty"}
                            className="dlg-content"
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -20, transition: { duration: 0.15 } }}
                            transition={lerp(0.35)}
                          >
                            {phase !== "thinking" && aside ? (
                              <motion.p className="line" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={lerp(0.35)}>{aside}</motion.p>
                            ) : (
                              <p className="line soft">{phase === "thinking" ? "（看山在想）" : caught ? `（看山${caught.doing}）` : "（看山安静地看着你）"}</p>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                      <AnimatePresence>
                        {lineDone && !crisis && (
                          <motion.i
                            key={`next-${turn?.id}`}
                            className="dlg-next"
                            initial={{ opacity: 0, scale: 0 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0 }}
                            transition={spring.pop}
                            aria-hidden
                          />
                        )}
                      </AnimatePresence>
                      <span className="ai-mark" title="看山说的话由 AI 生成">AI 生成</span>
                    </div>
                  </div>
                </motion.div>

                <AnimatePresence>
                  {turn?.reply.want_to_say && lineDone && !crisis && (
                    <motion.p
                      key={`want-${turn.id}`}
                      className="want"
                      initial={{ opacity: 0, y: 8, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, transition: { duration: 0.18 } }}
                      transition={spring.pop}
                    >
                      <span className="want-tag slant">他想说</span>
                      <b className="shine">{turn.reply.want_to_say}</b>
                      <span className="want-note">还不会说</span>
                    </motion.p>
                  )}
                </AnimatePresence>

                <AnimatePresence>
                  {error && (
                    <motion.p
                      key={error.id}
                      className="error"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0, x: [0, -5, 5, -3, 0] }}
                      exit={{ opacity: 0, y: -4, transition: { duration: 0.2 } }}
                      transition={lerp(0.5)}
                    >
                      {error.text}
                    </motion.p>
                  )}
                </AnimatePresence>
              </div>
            </motion.section>

            <AnimatePresence mode="popLayout" initial={false}>
            {quiz?.verdict ? (
              <NextBar key={`next-${quiz.i}`} label={quiz.i + 1 < quiz.data.total ? "下一题" : "看结果"} busy={phase !== "idle"} onNext={nextQuestion} />
            ) : quiz ? (
              <RetellConfirm
                key={`judge-${quiz.i}`}
                no="他答错了"
                yes="他答对了"
                busy={lessonBusy || !!quiz.verdict || phase !== "idle"}
                onAnswer={judgeAnswer}
              />
            ) : lesson?.step === "confirm" ? (
              <RetellConfirm key="retell" busy={lessonBusy || phase === "thinking"} onAnswer={answerRetell} points={lesson.info.points} />
            ) : lesson?.step === "recall" && lesson.recall ? (
              <TeachCards
                key={`recall-${lesson.recall.lid}`}
                recall={{ title: lesson.recall.title, level: lesson.recall.level }}
                line={turn?.reply.line}
                title={lesson.info.title}
                cards={{ point: `recall:${lesson.recall.lid}:${lesson.recall.pid}`, index: 0, options: lesson.recall.options.map((x) => ({ ...x, out: false })), hint: null, hints: 0 }}
                total={1}
                busy={lessonBusy || phase === "thinking"}
                flying={cardFly}
                readAloud={state?.age_mode === "toddler"}
                onChoose={answerRecall}
                onHint={() => {}}
                onOwn={() => {}}
              />
            ) : lesson?.step === "explain" && lesson.cards && !ownWords ? (
              <TeachCards
                key="teach"
                line={turn?.reply.line}
                title={lesson.info.title}
                terms={lesson.info.terms}
                cards={lesson.cards}
                total={lesson.info.points_total}
                busy={lessonBusy || phase === "thinking"}
                flying={cardFly}
                readAloud={state?.age_mode === "toddler"}
                onChoose={chooseCard}
                onHint={askHint}
                library={libraryOpen}
                onBorrow={() => api.libraryBorrow(lesson.info.id)}
                onBorrowed={(say) => showTurn({ reply: { ...LOST, line: say, inner: "图书馆的书好厚。", action: "tilt", emotion: "confused" } })}
                onOwn={() => {
                  setOwnWords(true);
                  requestAnimationFrame(() => inputRef.current?.focus());
                }}
              />
            ) : (
            <motion.form
              key="composer"
              ref={composerRef}
              className="composer"
              onSubmit={send}
              initial={{ opacity: 0, y: 30 }}
              animate={ready ? { opacity: 1, y: 0 } : { opacity: 0, y: 30 }}
              transition={{ ...spring.swing, delay: ready ? 0.72 : 0 }}
            >
              {lesson?.step === "explain" && lesson.cards && ownWords && (
                <motion.button
                  type="button"
                  className="tc-back slant"
                  onClick={() => setOwnWords(false)}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={spring.swing}
                  aria-label="换回点卡讲"
                >
                  <svg viewBox="0 0 20 20" aria-hidden>
                    <rect x="2.5" y="5" width="9" height="12" rx="1" transform="rotate(-8 7 11)" />
                    <rect x="8.5" y="3" width="9" height="12" rx="1" transform="rotate(8 13 9)" />
                  </svg>
                  点卡
                </motion.button>
              )}
              <div className={`field${flying ? " sending" : ""}`}>
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    lesson ? (lesson.cards ? "用你自己的话讲给他听，多一颗冰晶" : `讲给看山听：${lesson.info.title}`) : state ? `和看山说点什么，${state.user_name}` : "和看山说点什么"
                  }
                  maxLength={500}
                  enterKeyHint="send"
                />
                {/* 按住说话：说的话一边识别一边写进框里，松开就发 */}
                <Mic
                  value={input}
                  onChange={setInput}
                  disabled={!ready || phase === "thinking"}
                  onDone={(v) => {
                    setInput(v);
                    setTimeout(() => composerRef.current?.requestSubmit(), 60);
                  }}
                />
                {flying && (
                  <div className="fly" aria-hidden>
                    <motion.span layoutId={`msg-${flying.id}`} className="fly-ghost">
                      {flying.text}
                    </motion.span>
                  </div>
                )}
              </div>
              <div className="send-wrap">
                <motion.button
                  type="submit"
                  className="send slant"
                  disabled={!canSend}
                  animate={canSend ? { opacity: 1, scale: 1 } : { opacity: 0.4, scale: 0.94 }}
                  whileHover={canSend ? { scale: 1.06 } : undefined}
                  whileTap={canSend ? { scale: 0.9 } : undefined}
                  transition={spring.snappy}
                >
                  <AnimatePresence mode="popLayout" initial={false}>
                    {phase === "thinking" ? (
                      <motion.span
                        key="wait"
                        className="btn-dots"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -14 }}
                        transition={lerp(0.3)}
                      >
                        {[0, 1, 2].map((i) => (
                          <i key={i} style={{ animationDelay: `${i * 0.13}s` }} />
                        ))}
                      </motion.span>
                    ) : (
                      <motion.span
                        key="say"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -14 }}
                        transition={lerp(0.3)}
                      >
                        说
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>
              </div>
            </motion.form>
            )}
            </AnimatePresence>
          </div>

          {/* 今天免费的份用完了：一张小卡，点了直接到 设置 → 钥匙 */}
          <Tired
            onKeys={() => {
              setPanelTab("keys");
              setPanel(true);
            }}
          />

          {/* ---------- 设置 ---------- */}
          <AnimatePresence>
            {panel && state && (
              <Settings
                key="panel"
                startTab={panelTab}
                state={state}
                xp={xp}
                health={health}
                meta={meta}
                onPatch={patch}
                onClear={() => setConfirmClear(true)}
                onClose={() => {
                  if (confirmClear) return;
                  setPanel(false);
                  setPanelTab(undefined);
                }}
                onTimeSkip={async (days) => {
                  try {
                    const r = await api.memoryAdvance(days);
                    api.notebook().then(setNotebook).catch(() => {});
                    loadFading();
                    const n = r.memory.filter((m) => m.level !== "clear").length;
                    if (days === 0) return "回到今天了。";
                    return n ? `拨快了 ${Math.round(r.offset_days)} 天。有 ${n} 课他开始忘了——冰架上那几样蒙了霜。` : `拨快了 ${Math.round(r.offset_days)} 天。他都还记得。`;
                  } catch {
                    return "没拨动。再试一次。";
                  }
                }}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {confirmClear && (
              <Confirm
                key="confirm"
                question="把和看山的聊天记录都清掉吗？"
                okText="清空"
                danger
                onCancel={() => setConfirmClear(false)}
                onOk={() => {
                  setConfirmClear(false);
                  clear();
                }}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {mailOpen && mail && <MailView key="mail" mail={mail} onClose={closeMail} onRead={readLetter} onSend={sendQuestion} onMail={setMail} />}
          </AnimatePresence>
          <AnimatePresence>
            {nbOpen && (
              <NotebookView
                key="nb"
                entries={notebook}
                canShare={state?.age_mode !== "toddler" && state?.age_mode !== "kid"}
                from={nbFrom}
                onClose={closeNotebook}
                onForget={forgetLesson}
                onGo={() => {
                  setNbOpen(false);
                  setShelfFocus(null);
                  openMap(document.querySelector(".wallmap")?.getBoundingClientRect() ?? null);
                }}
                onBrain={(r) => {
                  play("open");
                  setNbOpen(false);
                  setShelfFocus(null);
                  setBrainFrom({ x: r.left, y: r.top, w: r.width, h: r.height });
                }}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {mapOpen && (
              <ExpeditionMap
                key="xp"
                data={xp}
                openFrom={mapFrom}
                backFrom={mapBack}
                exitTo={mapExit}
                unlock={unlock}
                onUnlockDone={() => setUnlock(null)}
                onClose={toMenu}
                onHome={() => {
                  // 地图上点冰屋：看山从地图飞回冰屋
                  const from = frameRect(".xp-me img");
                  setLastMode("home");
                  mapExit.current = "wall"; // 地图缩回墙上那一张
                  backToHome();
                  setHomeEntry((n) => n + 1);
                  setIntro((s) => (s === "title" ? "opening" : s));
                  if (from) setFlight({ id: next(), from, to: ".ks-frame", pose: "sway", settle: 120 });
                }}
                onEnter={enterLevel}
                onTrack={(t) => api.expedition(t).then(setXp).catch(() => {})}
                wish={wish?.lesson ?? null}
                wishSay={wish?.say ?? null}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {result && level && (
              <LevelResult
                key="result"
                result={result}
                title={level.kind === "boss" ? `${level.place} · 北极熊大考` : level.title}
                item={level.item}
                onMap={() => {
                  if (result.passed && result.unlocked) setUnlock({ from: level.id, to: result.unlocked });
                  backToMap();
                }}
                onRetry={() => {
                  setResult(null);
                  startQuiz(level.id, level.kind === "boss");
                }}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {starOpen && (
              <StarMap
                key="stars"
                from={starFrom}
                onClose={closeStars}
                onExpedition={() => {
                  setStarOpen(false);
                  setStarFocus(null);
                  openMap(document.querySelector(".wallmap")?.getBoundingClientRect() ?? null);
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {ldFrom && (
              <Ledger
                key="ledger"
                origin={ldFrom}
                onClose={() => {
                  play("close");
                  setLdFrom(null);
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {hgFrom && (
              <Hourglass
                key="hourglass"
                origin={hgFrom}
                onSay={(line) => showTurn({ reply: { ...LOST, line, inner: "", action: "nod", emotion: "happy" } })}
                onClose={() => {
                  play("close");
                  setHgFrom(null);
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {meme && memeOpen && (
              <Meme
                key={`meme-${meme.id}`}
                visit={meme}
                onClose={(v) => {
                  play("close");
                  setMemeOpen(false);
                  setMeme(v);
                }}
              />
            )}
            {occasion && occasionShow && (
              <Occasion
                key={`occasion-${occasion.kind}`}
                ev={occasion}
                onClose={(letters) => {
                  play("close");
                  setOccasionShow(false);
                  // 选过了（或者是预演）就不再出来；"等一下"收起的，下次进冰屋再出来
                  if (letters > 0 || occasion.preview) setOccasion(null);
                  else api.occasion().then((r) => setOccasion(r.event)).catch(() => setOccasion(null));
                  if (letters > 0) api.mail().then(setMail).catch(() => {});
                }}
              />
            )}
            {courtFrom && (
              <Court
                key="court"
                origin={courtFrom}
                onClose={() => {
                  setCourtFrom(null);
                  api.courtPeek().then(setCourt).catch(() => {});
                }}
              />
            )}
            {museumFrom && (
              <Museum
                key="museum"
                origin={museumFrom}
                onClose={() => {
                  setMuseumFrom(null);
                  setMuseumFresh(false);
                }}
              />
            )}
            {paperFrom && (
              <Paper
                key="paper"
                origin={paperFrom}
                readAloud={state?.age_mode === "toddler"}
                onRead={() => setPaperFresh(false)}
                onClose={() => {
                  play("close");
                  setPaperFrom(null);
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {soupOpen && (
              <Soup
                key="soup"
                origin={soupFrom}
                readAloud={state?.age_mode === "toddler"}
                onClose={() => {
                  play("close");
                  setSoupOpen(false);
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {fishOpen && (
              <Fishing
                key="fishing"
                origin={fishFrom}
                onClose={() => {
                  play("close");
                  setFishOpen(false);
                }}
                onAsk={(q) => {
                  setFishOpen(false);
                  setInput(q);
                  setTimeout(() => inputRef.current?.focus(), 700);
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {brainFrom && (
              <Brain
                key="brain"
                from={brainFrom}
                onClose={() => {
                  play("close");
                  setBrainFrom(null);
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {calOpen && (
              <CalendarBook
                key="calendar"
                origin={calOpen}
                openNight={calNight}
                onPreview={(ev) => {
                  setCalOpen(null);
                  setOccasion(ev);
                  setTimeout(() => setOccasionShow(true), 700);
                }}
                onClose={() => {
                  play("close");
                  setCalOpen(null);
                  setCalNight(null);
                  api.reports().then((r) => setReportUnseen(r.unseen)).catch(() => {});
                  api.diary().then((d) => setNightUnread(d.night_unread ?? null)).catch(() => {});
                  // 刚告诉他你的生日、而今天正好是：回冰屋就出来
                  if (!occasion) api.occasion().then((r) => setOccasion(r.event)).catch(() => {});
                }}
              />
            )}
          </AnimatePresence>
          <AnimatePresence>{langOpen && <Lang key="cardbox" onClose={() => { play("close"); setLangOpen(false); }} />}</AnimatePresence>
          {fogOpen && <FogSea onClose={toMenu} />}
          {streetOpen && (
            <Street
              onClose={toMenu}
              onLearn={(track) => {
                // 串门带回来一课：直接去远征地图上那条线，问题街随后收起
                setLastMode("expedition");
                openMap();
                if (track) api.expedition(track).then(setXp).catch(() => {});
                setTimeout(() => setStreetOpen(false), 700);
              }}
            />
          )}
          {caveOpen && (
            <Cave
              onClose={toMenu}
              onExpedition={() => {
                // 冰窟里还没有回声：直接去远征（地图从下面铺上来，冰窟随后收起）
                setLastMode("expedition");
                openMap();
                setTimeout(() => setCaveOpen(false), 700);
              }}
            />
          )}
          <AnimatePresence>
            {menu && (
              <MainMenu
                key="menu"
                quiet={!visitDone || dayPending || !!dayTurn}
                state={state}
                unread={mail?.unread ?? 0}
                xp={xp}
                fading={fading}
                onEnter={enterMode}
                arrive={menuArrive}
                start={lastMode}
                welcome={menuArrive ? null : welcome}
                onName={(v) => patch({ user_name: v })}
                onGone={() => {
                  setMenu(false);
                  setOpenInstant(false); // 只这一次不放圆形打开；以后换场景照常
                }}
                onSettled={menuSettled}
              />
            )}
          </AnimatePresence>
          {flight && (
            <Flight key={flight.id} from={flight.from} to={flight.to} pose={flight.pose} settle={flight.settle} tone={flight.tone} onDone={() => setFlight(null)} />
          )}

          {rings && <Rings key={rings.id} x={rings.x} y={rings.y} onDone={() => setRings(null)} />}
          {/* 冰屋第一次进来：看山指着屋里几样东西讲一遍（新手引导，看过就不再出） */}
          <Guide
            id="igloo"
            delay={1600}
            when={inIgloo}
          />
          <AnimatePresence>
            {dayTurn && (
              <DayTurn
                key="dayturn"
                day={dayTurn}
                onDone={() => {
                  const grew = dayTurn.grew && !dayTurn.preview;
                  setDayTurn(null);
                  play("close");
                  // 长高已经在这一屏里演过了：先把 prevStage 对上，免得再弹"长大了！"横幅
                  if (grew) {
                    prevStage.current = dayTurn.grew!.to;
                    api.state().then(setState).catch(() => {});
                  }
                }}
              />
            )}
          </AnimatePresence>
          {JUDGE && <JudgeTour corner={inIgloo} />}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}
