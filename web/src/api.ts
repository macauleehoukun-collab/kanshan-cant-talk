export type Reply = {
  inner: string;
  line: string;
  action: string;
  emotion: string;
  words_used: { lang: string; word: string }[];
  want_to_say: string;
  recall: string;
  memory_hint: string;
  break_character?: boolean;
};

export type Option = { key: string; name: string };

export type KanshanState = {
  id: number;
  life_stage: string;
  life_stage_name: string;
  height_cm: number;
  age_mode: string;
  age_mode_name: string;
  user_name: string;
  max_chars: number;
  arctic_season: string;
  stages: Option[];
  age_modes: Option[];
  /** 离开了多久（秒），第一次来是 null */
  away_s?: number | null;
};

export type ChatMeta = {
  attempts: number;
  ms?: number;
  mock: boolean;
  /** 实际回答的 "厂商/模型"，主力挂了会是备用那家 */
  by?: string | null;
  fallback?: boolean;
  safety?: string;
  trace?: { attempt: number; line?: string; errors?: string[]; error?: string; by?: string | null }[];
};

export type Health = {
  ok: boolean;
  mock: boolean;
  model: string | null;
  providers?: string[];
  config_errors?: string[];
};

export type HistoryItem =
  | { role: "user"; text: string; at: string }
  | { role: "kanshan"; reply: Reply; at: string };

export type Letter = {
  id: number;
  kind: "friend" | "zhihu";
  sender: string;
  sender_note: string | null;
  title: string | null;
  body: string;
  url: string | null;
  created_at: string;
  read_at: string | null;
};

export type Mail = {
  letters: Letter[];
  unread: number;
  zhihu: {
    enabled: boolean;
    questions: { url: string; title: string | null; created_at: string }[];
    /** 你在知乎发的回答 / 文章 / 想法：下面的评论寄回来 */
    posts?: { url: string; kind: string | null; title: string | null; created_at: string; comments?: number | null; likes?: number | null; favs?: number | null }[];
    /** 登录了知乎：问题、想法自己寄过来，不用贴链接 */
    account?: boolean;
  };
  /** 沙漏边上记下、还没拿去知乎问的问题（问题箱）。waiting = 拿去知乎问了，等着认出来 */
  asks?: { id: number; text: string; day: string; waiting?: boolean }[];
};

/** 问题箱：记下的问题理成的知乎提问草稿（题目 + 描述，可以改） */
export type AskDraft = { id: number; text: string; title: string; detail: string; by: "model" | "plain"; ask_url: string };

export type AskSimilar = {
  id: number;
  text: string;
  /** 真的去知乎搜过了（false：知乎没连上 / 这个模式不连知乎） */
  searched?: boolean;
  ask_url: string;
  questions: { url: string; title: string; top: { author: ZhihuAuthor; text: string; url: string } | null }[];
};

export type LessonInfo = {
  id: string;
  title: string;
  subject: string;
  item: string;
  place: string;
  status: "new" | "active" | "retell" | "learned";
  points_total: number;
  points_done: number;
  /** 没讲到的要点 label 为 null（不剧透） */
  points: { id: string; label: string | null; tr?: Tr | null }[];
  /** 用英语 / 日语上这节课：这一课的几个术语 */
  terms?: { en?: ClilTerm[]; ja?: ClilTerm[] };
  learned_at: string | null;
  /** 用自己的话讲到的要点数（加分：多一颗冰晶） */
  own_words?: number;
};

/** 现在该讲的那一个要点：三张说法卡（out = 被划掉了） */
export type LessonCards = {
  point: string;
  index: number;
  options: { id: string; text: string; out: boolean; tr?: Tr | null }[];
  hint: string | null;
  hint_tr?: Tr | null;
  hints: number;
};

/** 一段话的外语版 */
export type Tr = { en?: string; ja?: string };
export type ClilTerm = { zh: string; t: string; kana?: string };

export type LessonStep = "explain" | "confirm" | "learned" | "recall";
/** 开讲前要先想起来的前置那一点（lesson.recall_need） */
export type LessonRecall = { lid: string; pid: string; title: string; label: string; level: string; options: { id: string; text: string }[] };

export type LessonTurn = {
  lesson: LessonInfo;
  reply: Reply;
  step: LessonStep;
  newly?: string[];
  item?: { name: string; note: string };
  cards?: LessonCards | null;
  /** 挑了一张说不通的卡 */
  miss?: boolean;
  recall?: LessonRecall | null;
  /** 刚挑完前置那一点：对不对、他当时说的那句 */
  recalled?: { ok: boolean; reply: Reply };
};

/** 冰屋日历：一个月来过的日子 + 连续天数 + 这一周（给大人看） */
/** 成长报告（计划书 5.3：每满 30 天一期，内容全是真的记录） */
export type ReportList = {
  items: { n: number; start: string; end: string; learned: number; days: number; seen: boolean }[];
  unseen: number;
  next: { n: number; date: string; left: number };
};
export type GrowthReport = {
  n: number;
  start: string;
  end: string;
  upto: string;
  preview: boolean;
  span: number;
  visited: number[];
  days: number;
  learned: { id: string; title: string; subject: string; day: string }[];
  langs: string[];
  reviews: number;
  kept: number;
  clears: number;
  papers: number;
  court: number;
  fun: number;
  focus: number;
  best_quote: { text: string; lesson: string } | null;
  dodged: { belief: string; lesson: string } | null;
  traits: { id: string; name: string; from: number; to: number; max: number }[];
  favorite: string | null;
  catchphrases: string[];
  notes: { day: string; trait: string; line: string }[];
  stage: { from: { key: string; name: string; cm: number }; to: { key: string; name: string; cm: number } };
  people: { author: { name: string; avatar?: string; headline?: string; votes: number; url?: string }; lessons: string[]; url: string }[];
  user: string;
  letter: string[];
  pose: string;
};

export type Diary = {
  year: number;
  month: number;
  /** 1 号是星期几（0 = 星期日） */
  first_weekday: number;
  length: number;
  today: string;
  visited: number[];
  streak: number;
  best: number;
  total: number;
  week: {
    since: string;
    today: string;
    days: number;
    learned: { id: string; title: string; subject: string }[];
    reviews: number;
    langs: string[];
    kept: number;
    stuck: { title: string; slips: number; belief: string | null } | null;
    /** 这周在冰湖法庭判过的辩题 */
    court?: string[];
  };
  /** 你把他养成了什么样（计划书 5.3）：底色不变，四条会被养出来的性格 + 偏爱 + 口头禅 + 他写的日记 */
  traits?: {
    base: string[];
    traits: { id: string; name: string; value: number; max: number }[];
    favorite: string | null;
    catchphrases: string[];
    diary: { day: string; trait: string; line: string }[];
  };
  /** 接下来的日子（看山生日 / 燕鸥小姐 / 你的生日） */
  occasions?: OccasionDay[];
  user_bday?: string | null;
  reports?: ReportList;
  /** 夜间日记：这个月哪几天他写了日记 */
  nights?: number[];
  /** 最近一篇还没看的（昨晚 / 今晚），没有就是 null */
  night_unread?: string | null;
};

/** 夜间日记的一篇（nightdiary.py） */
export type NightEntry = {
  day: string;
  month: number;
  date: number;
  weekday: string;
  /** 今晚的：还在写 */
  tonight: boolean;
  stage: string;
  stage_name: string;
  lines: string[];
  doodles: string[];
  words: string[];
  prev: string | null;
  next: string | null;
  count: number;
  n: number;
};

/** 每天第一次打开的"第 N 天"（DayTurn.tsx） */
export type DayInfo = {
  n: number;
  streak: number;
  date: string;
  strip: { day: string; dom: number; dow: number; came: boolean; today: boolean }[];
  stage: string;
  stage_name: string;
  cm: number;
  grew: { from: string; from_name: string; from_cm: number; to: string; to_name: string; to_cm: number } | null;
  next: { stage: string; name: string; cm: number; need: { key: string; label: string; have: number; need: number }[] } | null;
  preview?: boolean;
};

export type MemeVisit = {
  id: number;
  fox: "archie" | "kon";
  name: string;
  img: string;
  peek: string;
  lang: string;
  lang_name: string;
  meme: string;
  ask: [string, string];
  status: "asked" | "retold" | "fixed" | "skipped";
  ref: { title: string; url: string; by: string | null; votes: number } | null;
  explain: string | null;
  retell?: [string, string];
  options?: { t: string; crossed: boolean }[];
  thanks?: [string, string];
  right?: number;
  wrong?: string;
};
export type OccasionKind = "ks_birthday" | "tern_visit" | "user_birthday";
export type OccasionDay = { kind: OccasionKind; name: string; date: string; days: number; now: boolean };
export type OccasionEvent = {
  kind: OccasionKind;
  title: string;
  en: string;
  ghost: string;
  hero: string;
  heroClass?: string;
  count: string;
  lines: string[];
  ask: string;
  options: { key: string; text: string; sub: string }[];
  /** 选这个要写一句话 */
  write?: string;
  /** 你的生日：他写的卡片 */
  card?: string;
  preview: boolean;
};
export type OccasionReply = { reply: string; tern?: string; pose: string; quote?: string | null; letters: number; crisis?: string };

export type NotebookEntry = {
  id: string;
  title: string;
  subject: string;
  item: string;
  learned_at: string;
  quote: string | null;
  points: string[];
  /** 他差点信了、被你排除掉的说法（选错过的说法卡） */
  dodged?: string[];
  /** 用自己的话讲到的要点数：> 0 才能整理成知乎回答草稿 */
  own_words?: number;
  /** 他现在记得多牢（FSRS，三档） */
  memory?: "clear" | "fading" | "faint";
  memory_name?: string;
  /** 他学会以后去知乎找来读的回答（@作者）；小朋友模式 / 还没找到 → null */
  source?: LessonSource | null;
};

// ---------- 闯关：北极远征路线 ----------
export type LevelStatus = "locked" | "open" | "active" | "quiz" | "cleared" | "unbuilt";
export type XpLevel = {
  id: string;
  title: string;
  subject: string;
  item: string;
  status: LevelStatus;
  stars: number;
  /** 这一关发生在哪（冰湖 / 雪原 / 海边） */
  scene: string;
  stage: string;
  stage_name: string;
};
export type Placement = { stage: string; stage_name: string; how: "age" | "test"; right: number | null };
/** 一条科目线（以前叫"章"，所以类型名没改） */
export type XpChapter = {
  id: string;
  title: string;
  color: string;
  blurb: string;
  scene: string | null;
  status: "open" | "locked" | "unbuilt";
  levels: XpLevel[];
  boss: { id: string; title: string; status: LevelStatus; stars: number };
  /** 后面还在修的单元（课标里的单元名） */
  previews: { id: string; title: string; stage_name: string }[];
  placement: Placement;
  cleared: number;
  total: number;
  current: string | null;
};
export type XpTrack = { id: string; title: string; color: string; blurb: string; cleared: number; total: number; placement: Placement; current: string | null };
export type Expedition = {
  track: string;
  tracks: XpTrack[];
  chapters: XpChapter[];
  current: string | null;
  /** 路边的来客营地 */
  camps: (Visitor & { spot: string })[];
};
export type PlacementQ = { i: number; band: string; q: string; options: string[] };
export type PlacementResult = { stage: string; stage_name: string; right: number; total: number; results: { i: number; ok: boolean; answer: string }[] };
export type Quiz = { level: string; total: number; questions: { q: string; a: string }[] };
export type Verdict = { i: number; right: boolean; truth: boolean; why: string };
export type Finish = {
  track?: string;
  level: string;
  passed: boolean;
  stars: number;
  best: number;
  right: number;
  total: number;
  reasons: string[];
  /** 有地方是用自己的话讲的：多一颗冰晶 */
  bonus?: boolean;
  next: string | null;
  unlocked: string | null;
};

// ---------- 冰窟：复习冒险 + 他记得多牢 ----------
export type MemLevel = "clear" | "fading" | "faint";
export type Mem = { id: string; title: string; item: string | null; level: MemLevel; level_name: string; reviews: number; lapses: number };
export type CaveRoomType = "echo" | "quiz" | "rest" | "treasure" | "boss" | "quiet";
export type CaveNode = { id: string; f: number; c: number; type: CaveRoomType };
export type Relic = { id: string; name: string; note: string };
export type EchoRoom = {
  type: "echo";
  lid: string;
  title: string;
  subject: string;
  item: string;
  memory: MemLevel;
  memory_name: string;
  point_id: string;
  label: string;
  reply: Reply;
  tries: number;
  hint: string | null;
  done: boolean;
  outcome: "good" | "hard" | "again" | null;
  answer: string | null;
  show_label: boolean;
  gained?: number;
  saved?: boolean;
  reveal?: string;
  safety?: boolean;
};
export type QuizRoom = {
  type: "quiz";
  lid: string;
  title: string;
  q: string;
  a: string;
  why?: string;
  verdict: boolean | null;
  right: boolean | null;
  done: boolean;
  gained?: number;
  saved?: boolean;
};
export type CaveRoom =
  | EchoRoom
  | QuizRoom
  | { type: "rest"; gain: number; line: string; done: true }
  | { type: "treasure"; relic: Relic | null; crystals?: number; done: true }
  | { type: "quiet"; line: string; crystals: number; done: true }
  | { type: "boss"; stages: (EchoRoom | QuizRoom)[]; i: number; done: boolean };
export type CaveResult = { how: "won" | "cold" | "left"; depth: number; crystals: number; echoed: { id: string; title: string; how: string; times: number; recalled: number }[] };
export type CaveRun = {
  map: { nodes: CaveNode[]; links: [string, string][] };
  pos: string;
  visited: string[];
  warmth: number;
  max_warmth: number;
  relics: string[];
  relic_info: Relic[];
  crystals: number;
  room: CaveRoom | null;
  status: "active" | "won" | "cold" | "left";
  floor: number;
  echoed: Record<string, string[]>;
  next: string[];
  result?: CaveResult;
  /** 走过的格子里发生了什么（回看） */
  past?: Record<string, CavePast>;
};
export type CavePast =
  | { type: "echo"; title: string; ask?: string; answer?: string | null; outcome?: string | null; point?: string }
  | { type: "quiz"; title: string; q: string; a: string; verdict: boolean | null; right: boolean | null; truth?: boolean; why?: string }
  | { type: "boss"; stages: CavePast[] }
  | { type: "rest" | "treasure" | "quiet"; line?: string };
export type CaveHistoryRun = { id: number; at: string; result: CaveResult; rooms: (CavePast & { node?: string })[] };
export type CaveOverview = {
  locked: boolean;
  memory: Mem[];
  fading: number;
  stats: { runs: number; wins: number; best_floor: number; crystals: number; last_result: CaveResult | null };
  run: CaveRun | null;
};

// ---------- 雾海：学英语的肉鸽牌战 ----------
import type { CardDef, DeckCard } from "./fogrules";
/** 你进冰屋那一下他在忙的事（server/app/pastime.py） */
/** 他自己想学的：远征地图上开放、还没开始的一关（wish.py） */
export type Wish = { lesson: string; track: string; title: string; note: string; say: string };
export type Pastime = { kind: "lesson" | "word" | "sentence" | "sleep"; clip: string; think: string; say: string; doing: string; lesson?: string | null; word?: string; lang?: string };
export type FogNodeType = "fight" | "elite" | "event" | "rest" | "shop" | "chest" | "boss" | "gate" | "quiz" | "spell" | "listen" | "wreck" | "mystery" | "bottle" | "shells" | "aurora" | "whale";
export type FogNode = { id: string; f: number; c: number; type: FogNodeType; revealed?: FogNodeType; glow?: boolean };
/** 雾海的一道题（server/app/fogquiz.py）：答案跟着题一起来，前端当场判 */
export type FogQ = {
  id: string; kind: "en2zh" | "zh2en" | "listen" | "spell" | "match" | "phrase" | "choice" | "order" | "error"; kind_zh: string; topic: string; topic_zh: string; lv: number;
  prompt?: string; sub?: string; say?: string; options?: string[]; answer: number | string | string[] | number[]; explain?: string; full?: string;
  letters?: string[]; tokens?: string[]; end?: string; pairs?: [string, string][]; right?: string[]; wrong?: string;
};
export type FogStudy = {
  levels: Record<string, string>; levels_en: Record<string, string>; study: Record<string, string>; topic_from: Record<string, number>;
  kinds: Record<string, string>; count: Record<string, number>; grammar_count: Record<string, number>;
};
export type FogDiff = { zh: string; en: string; note: string; hp: number; dmg: number; gold: number; max_hp: number };
export type FogPrefs = { diff: string; word_mode: "all" | "only"; off: string[]; only: string[]; length?: string; level: number; topics: string[] };
export type FogLength = { zh: string; en: string; note: string; acts: number; floors: number | null };
export type FogRelic = { zh: string; en: string; note: string; pool: string };
export type FogEnemyDef = { zh: string; en: string; hp: [number, number]; act: number; elite?: boolean; boss?: boolean };
export type FogAct = { id: string; zh: string; en: string; boss: string; bosses?: string[]; look: number; end: "gate" | "boss"; mini?: boolean; hidden?: string };
export type FogCatalog = { cards: Record<string, CardDef>; relics: Record<string, FogRelic>; enemies: Record<string, FogEnemyDef>; acts: FogAct[];
  layouts: Record<string, { zh: string; en: string; note: string }>; diffs: Record<string, FogDiff>;
  lengths?: Record<string, FogLength>; seas?: Record<string, { zh: string; en: string; note: string }>;
  keys: Record<string, { zh: string; en: string; where: string }>; endings: Record<string, { zh: string; en: string; hint: string }>;
  marks_need: number; layers: number; study: FogStudy };
export type FogTeach = { word: string; zh?: string; q?: FogQ; from: string; index?: number; answer?: unknown; ok?: boolean; new?: boolean };
export type FogFork = { id: string; zh: string; en: string; open: boolean; need?: string[]; have?: number; need_n?: number };
export type FogRoom =
  | { type: "fight" | "elite" | "boss"; enemies: { kind: string; hp: number; max: number }[]; done: boolean; won: boolean | null; seed: number; line: string[] | null;
      said?: string[]; reward?: { gold: number; words: string[]; picked: string | null; relic?: string; boss_relics?: string[]; boss_done?: boolean };
      qs?: FogQ[]; ask?: "boss" | "elite"; glow?: boolean; dmg_mul?: number; key?: string; quiz?: { asked: number; right: number } }
  | { type: "rest"; heal: number; choice: string | null; done: boolean; card?: string; stars?: boolean; key?: string }
  | { type: "gate"; to: { zh: string; en: string } | null; layer: number; heal: number; done: boolean }
  | { type: "quiz"; qs: FogQ[]; results: boolean[] | null; gold?: number; upgraded?: string; relic?: string; done: boolean; mystery?: boolean }
  | { type: "chest"; relic: string | null; gold: number; done: true }
  | { type: "shop"; cards: { w: string; price: number; sold: boolean }[]; relics: { id: string; price: number; sold: boolean }[]; remove: number; removed: string | false; done: true; clean?: number; cleaned?: string | null }
  | { type: "spell"; words: string[]; letters: string[][]; results: { w: string; ok: boolean; up: boolean }[] | null; bonus?: number; done: boolean; mystery?: boolean }
  | { type: "listen"; qs: { say: string; options: string[] }[]; results: { ok: boolean; say: string }[] | null; gold?: number; upgraded?: string; done: boolean; mystery?: boolean }
  | { type: "event"; kind?: "road" | "wreck"; mystery?: boolean; id: string; title: [string, string]; text: string[]; zh: string; choices: { en: string; zh: string; off: boolean }[]; picked: number | null; outcome: string[] | null; done: boolean;
      quiz?: { q: string; zh: string; a: string[] }; spell?: string; relic?: string; upgraded?: string[]; removed?: string; copied?: string; quiz_ok?: boolean; spell_ok?: boolean; mark?: string }
  | { type: "bottle"; text: string; full: string; options: string[]; pos: string[]; need: string; pick: number | null; ok: boolean | null; answer?: number; gold?: number;
      reward?: FogReward; done: boolean; mystery?: boolean }
  | { type: "shells"; hint: string; pick: number | null; pearl?: number; crab?: number; zh?: string; got?: "pearl" | "crab" | "empty"; relic?: string; gold?: number; hurt?: number; done: boolean; mystery?: boolean }
  | { type: "aurora"; heal: number; choice: "turn" | "rest" | null; lost?: string; reward?: FogReward; done: boolean; mystery?: boolean }
  | { type: "whale"; to: string[]; heal: number; choice: "ride" | "sing" | null; done: boolean; mystery?: boolean };
export type FogReward = { gold: number; words: string[]; picked: string | null; relic?: string; boss_relics?: string[]; boss_done?: boolean };
export type FogResult = { how: "won" | "lost" | "left"; ending?: "ship" | "home" | "clear" | "other" | null; first?: boolean; keys?: string[]; marks?: string[]; qstats?: { asked: number; right: number }; level?: number; act: number; floor: number; taught: string[]; half: string[]; said: string[]; deck: number; relics: string[]; gold: number; bosses: number; elites: number; fights: number; length?: string; acts_total?: number; rode?: number };
export type FogRun = {
  act: number; map: { nodes: FogNode[]; links: [string, string][]; layout?: string; cols?: number; floors?: number; sea?: string };
  length?: string; acts_total?: number; rode?: number;
  diff?: string; dmg_mul?: number; words?: { mode: "all" | "only"; off: string[]; only: string[] }; pos: string; visited: string[]; floor: number;
  hp: number; max_hp: number; gold: number; relics: string[]; deck: DeckCard[]; room: FogRoom | null;
  pending: null | "reward" | "teach" | "fix" | "taught" | "boss_relic" | "fork"; teach?: FogTeach | null; fork?: FogFork[] | null;
  level?: number; topics?: string[]; qlv?: number; keys?: string[]; defs?: Record<string, CardDef>; path?: string; qstats?: { asked: number; right: number };
  status: "active" | "won" | "lost" | "left"; taught: string[]; half_taught: string[]; said: string[]; kids: boolean;
  next: string[]; result?: FogResult; act_start?: boolean; boss?: string; marks?: string[];
};
export type FogOverview = {
  run: FogRun | null; stats: { runs: number; wins: number; best: { act: number; floor: number; won: boolean } | null; intro_done: number; endings: string[] };
  known: string[]; intro: CardDef[]; history: { id: number; at: string; result: FogResult }[]; sentences: { text: string; at: string }[];
  catalog: FogCatalog; kids: boolean; prefs: FogPrefs; qbook?: { fav: number; wrong: number };
};
export type FogBook = { fav: { q: FogQ; at: string; times: number }[]; wrong: { q: FogQ; at: string; times: number }[] };

// ---------- 学科星图 ----------
export type StarUnit = {
  id: string;
  subject: string;
  stage: string;
  title: string;
  status: "lit" | "ready" | "dark";
  lesson?: string;
  lesson_title?: string;
  learned_at?: string;
  quote?: string | null;
  memory?: "clear" | "fading" | "faint";
};
export type ZhihuPick = {
  title: string;
  text: string;
  url: string;
  kind: string;
  author: { name: string; headline: string; badge: string; avatar: string; votes: number };
};
export type StarHot = Record<string, { title: string; url: string; why: string }>;
export type StarMapData = {
  subjects: { id: string; name: string; color: string }[];
  stages: { id: string; name: string }[];
  units: StarUnit[];
  prereq: [string, string][];
  threads: { id: string; name: string; color: string; units: string[] }[];
  lit: number;
  ready: number;
  total: number;
};

// ---------- 外语：远征路上的来客 ----------
export type LangCard = { id: string; zh: string; img: string; word?: string; romaji?: string; how?: "taught" | "hinted" | "missed" | "revealed" | null };
export type LangDeck = {
  id: string;
  lang: "en" | "ja";
  lang_name: string;
  title: string;
  n: number;
  status: "locked" | "new" | "learning" | "learned";
  cover: string;
  words: LangCard[];
  memory: "clear" | "fading" | "faint" | null;
  memory_name: string | null;
  /** 锁着的原因（CLIL 那组：先在冰屋里教会看山一课） */
  need?: string;
};
export type Visitor = {
  id: string;
  name: string;
  /** 他 / 她 */
  ta?: string;
  who: string;
  chapter: string;
  img: string;
  /** 整屏选词画面用的大立绘（举着空白卡出题的姿势） */
  quiz?: string | null;
  camp: string;
  first: [string, string];
  intro: string;
  open: boolean;
  met: boolean;
  done: boolean;
  decks: LangDeck[];
};
export type LangOverview = {
  visitors: Visitor[];
  vocab: Record<string, (LangCard & { word: string; deck: string })[]>;
  langs: Record<string, { name: string; tts: string }>;
};
export type LangOption = { id: string; word: string; romaji: string };
export type LangStep =
  | { kind: "intro"; card: LangCard; say: string; gesture: string; line: string; hinted: number; again: boolean }
  | { kind: "pick"; card: LangCard; options: LangOption[]; line: string; hinted: number; again: boolean }
  | { kind: "match"; left: { id: string; zh: string; img: string }[]; right: LangOption[]; line: string; hinted: number; again: boolean }
  | { kind: "judge"; s: string; line: string; hinted: number; again: boolean }
  | { kind: "build"; zh: string; tiles: string[]; line: string; hinted: number; again: boolean }
  | { kind: "type"; card: LangCard; optional: true; line: string; hinted: number; again: boolean };
export type LangHint = { line: string; remove?: string[]; prefix?: string[]; text?: string };
export type LangResult = {
  ok: boolean;
  correct?: string;
  word?: string;
  romaji?: string;
  truth?: boolean;
  why?: string;
  show?: string;
  tokens?: string[];
  reply?: { name: string; say: string; zh: string };
  got?: "right" | "close" | "wrong" | "skip";
};
export type LangState = {
  deck: string;
  lang: "en" | "ja";
  lang_name: string;
  tts: string;
  title: string;
  visitor: { id: string; name: string; who: string; img: string };
  i?: number;
  total?: number;
  hints?: number;
  mistakes?: number;
  step?: LangStep | null;
  hint?: LangHint | null;
  result?: LangResult;
  finished?: { first: boolean; hints: number; mistakes: number; bonus: boolean; cards: LangCard[]; line: string };
};

// ---------- 冰钓 + 兴趣画像 ----------
export type FishCatch = {
  id: string;
  source: "friends" | "zhihu";
  from?: string;
  q: string;
  a: string;
  tags: string[];
  why: "interest" | "explore";
  tag: string;
  tag_name: string;
  url?: string;
  /** 知乎内容的作者：谁写的就 @ 谁 */
  author?: ZhihuAuthor;
  kind?: "answer" | "article";
  /** 按你的知乎账号钓上来的：为什么是它（"你收藏过「…」"） */
  note?: string;
};
// ---------- 北极熊的汤锅：科学海龟汤 ----------
export type SoupKind = "science" | "puzzle" | "import";
export type SoupGame = {
  id: number;
  /** 现熬太慢 / 模型没出好：端的是写好的一碗，界面上如实标 */
  prewritten?: boolean;
  status: "active" | "solved" | "revealed";
  kind?: SoupKind;
  title: string;
  surface: string;
  asked: { q: string; a: string; hits: number[] }[];
  found: number;
  total: number;
  found_facts: string[];
  hints: string[];
  hints_left: number;
  kanshan: { q: string; a: string }[];
  kanshan_left: number;
  guesses: { text: string; covered: number[]; solved: boolean; line: string }[];
  bottom?: string;
  facts?: string[];
  source?: { author: ZhihuAuthor; url: string; title: string; kind: string } | null;
  review?: { n: number; wasted: number; best: string | null; best_hits: number };
};
// ---------- 极夜推理：自动生成的冰屋小案子 ----------
export type MysterySuspect = { id: string; name: string; mark: string; say: string; parts: string[] };
export type MysteryKind = "science" | "logic" | "import";
export type MysteryCase = {
  id: number;
  prewritten?: boolean;
  status: "active" | "solved" | "revealed";
  kind?: MysteryKind;
  trick?: string | null;
  title: string;
  item: string;
  story: string;
  suspects: MysterySuspect[];
  clues: { title: string; text: string }[];
  talks: { sid: string; name: string; q: string; a: string }[];
  asks_left: number;
  kanshan: { accuse: string; name: string; reason: string } | null;
  misses: { sid: string; name: string; quote: string; close: boolean }[];
  culprit?: string;
  culprit_name?: string;
  flaw?: { quote: string; why: string };
  fact?: string;
  why?: string;
  truth?: string;
  review?: { asks: number; misses: number };
};
export type LessonSource = { author: ZhihuAuthor; url: string; title: string; excerpt: string; kind: string };
export type Teachers = {
  you: number;
  zhihu: boolean;
  people: { author: ZhihuAuthor; lessons: { id: string; title: string; url: string; excerpt: string; kind: string }[] }[];
  /** 书架：登录的人的公开知乎收藏夹 */
  shelf?: ShelfBook[];
  /** 看山们的图书馆（项目的知乎知识库）收了多少篇 */
  library?: number | null;
};
export type ShelfBook = { title: string; url: string; items: { kind: string; url: string; title: string; summary: string; author: string }[] };
export type Handout = { status: "none" | "working" | "done" | "failed"; file?: string };
export type CareView = { bond: number; level: string; next: number | null; levels: string[]; left: Record<"pet" | "feed" | "play", number>; free?: Record<"pet" | "feed" | "play", number>; bag?: { fish: number; toy: number } };
export type KeysView = {
  llm: { provider: string | null; model: string | null; base: string | null; key: string } | null;
  zhihu: { key: string } | null;
  presets: { name: string; base: string; model: string }[];
  checked?: { llm?: string; zhihu?: { apis: number; hot_left: number | null } };
  /** 今天服务器给的免费份还剩多少（每人 / 全站）；带通行码的是 null（不限） */
  today?: null | Record<"llm" | "zhihu" | "zhida", { person: number; site: number }>;
};
// ---------- 账本 = 算术课 ----------
export type LedgerEntry = { id: number; day: string; item: string; cents: number; kind: "out" | "in"; at: string; cat: string; text: string };
export type LedgerView = {
  month: string;
  today: string;
  entries: LedgerEntry[];
  today_out: string;
  month_out: string;
  month_in: string;
  cats: { name: string; cents: number; pct: number }[];
  summary: string;
  caught: number;
};
export type LedgerClaim = { id: number; total: number; text: string };
// ---------- 冰沙漏：陪你专注 ----------
export type FocusSummary = {
  today: { sessions: number; minutes: number };
  all: { sessions: number; minutes: number };
  notes: { text: string; minutes: number; day: string }[];
};
// ---------- 看山的图书馆：借书条（知乎直答 + @答主） ----------
export type LibrarySlip = {
  slip: { lines: string[]; say: string; book: string; ref?: { quote: string; title: string; url: string } }; source: LessonSource | null; left: number };
// ---------- 每日报纸：冰原日报 ----------
export type PaperIssue = {
  day: string;
  status: "unread" | "read" | "fixed";
  kind: "zhihu" | "friends";
  stories: { title: string; url: string | null; author: ZhihuAuthor | null; text: string; by?: string }[];
  misread: string;
  options: { t: string; crossed: boolean }[];
  fixed?: string;
  right?: number;
  /** 今天还能再印几份 */
  more_left?: number;
};
export type CourtSideId = "archie" | "kon" | "kanshan";
export type CourtSide = {
  id: CourtSideId;
  name: string;
  from: string;
  img: string;
  /** 这一方的立场（≤6 字） */
  stance: string;
  /** 两条论据；src 是知乎上的署名答主（没接知乎时为 null，来源写"朋友们自己的看法"） */
  args: { t: string; src: { name: string; url: string; votes: number } | null }[];
};
export type CourtCase = {
  week: string;
  next: string;
  weekend: boolean;
  status: "open" | "judged";
  kind: "zhihu" | "friends";
  /** 冰湖法庭 / 小狐狸投票会 */
  title: string;
  q: string;
  /** 知乎原题（辩题是改写过的，原题照登） */
  orig?: string;
  url: string | null;
  source: string;
  sides: CourtSide[];
  verdict?: { side: CourtSideId | "tie"; reason: string; reply: string; at: string };
  history: { week: string; q: string; side: string; who: string; reason: string }[];
  crisis?: string;
};
export type Exhibit = {
  id: string;
  /** 跨语言 / 跨学科 / 课上 / 报纸 */
  kind: string;
  tag: string;
  img?: string;
  lesson?: string;
  donor: string;
  word: string;
  wrong: string;
  truth: string;
  ks: string;
  almost?: string[];
  quote?: string | null;
  by?: string | null;
  url?: string | null;
  at?: string;
  new: boolean;
};
export type MuseumData = { exhibits: Exhibit[]; mine: number; new: number };
export type ZhihuAuthor = { name: string; headline: string; badge: string; avatar: string; votes: number };
export type FishOverview = {
  zhihu: boolean;
  /** 知乎连上了，但小朋友模式不钓热榜 */
  kids_off?: boolean;
  /** 鱼饵：想钓什么 */
  baits: { tag: string; name: string }[];
  /** 能不能自己写一个词去知乎搜 */
  can_type: boolean;
  basket: (FishCatch & { at: string })[];
  caught: number;
  profile: { tags: { tag: string; name: string; w: number }[]; focus: number; explore: number };
  /** 登录了知乎：会按账号钓 */
  account?: boolean;
};

function lastTrack(): string | null {
  try {
    return localStorage.getItem("ks-track");
  } catch {
    return null;
  }
}
function rememberTrack(t: string) {
  try {
    localStorage.setItem("ks-track", t);
  } catch {
    /* 存不了也没关系 */
  }
}


export type BrainNode = {
  id: string;
  kind: "self" | "memory" | "lesson" | "word" | "person" | "you";
  label: string;
  sub?: string | null;
  day: string;
  fresh?: boolean;
  deletable?: boolean;
  group?: string;
  r?: number;
  level?: string;
  level_name?: string;
  lesson?: string;
  quote?: string;
  lang?: string;
  img?: string | null;
  url?: string | null;
  you?: boolean;
};
export type BrainData = {
  first: string;
  today: string;
  days: number;
  kids: boolean;
  nodes: BrainNode[];
  edges: { a: string; b: string; kind: string }[];
  count: { lessons: number; words: number; people: number };
};


export type StreetPost = {
  id: string;
  kind?: string;
  q: string;
  a?: string;
  url: string;
  author?: ZhihuAuthor;
  tags?: string[];
  thought: string;
  interested: boolean;
};
export type StreetEnc = {
  animal: string;
  name: string;
  gap: number;
  hi: string;
  ks_hi: string;
  post: StreetPost | null;
  small?: string | null;
  /** 结伴的那一只 */
  pair?: { animal: string; name: string; hi: string };
  /** 别人家的看山（串门，animal = "kin"） */
  kin?: { id: number; label: string; stage: string; height: number; learned: number };
};
export type KinChat = {
  lines: { who: "me" | "host"; t: string }[];
  ask: string;
  gift_out: string;
  gift_in: string;
  brought: { id: string; title: string; item: string; subject: string } | null;
  host: { id: number; label: string; stage: string; height: number };
  note: string | null;
};
export type StreetWalk = { zhihu: boolean; kids_off: boolean; encounters: StreetEnc[]; pocket: StreetPost[] };

// 每个人有自己的看山：一律请求 /kanshan/me/…，后端按会话 Cookie 换成你那只（server/app/auth.py）。
// 评委 / 演示通道（?judge=1、?demo=1）看的是那只养好了的演示看山（id=1）。
const _q = new URLSearchParams(location.search);
const KID: number | "me" = _q.has("judge") || _q.has("demo") ? 1 : "me";

export type Me = {
  kid: number;
  /** 知乎登录能不能用（赛事凭证配好了没有） */
  login_ready: boolean;
  account: null | { name: string; avatar: string; headline: string; /** token 还活着（约 1 小时） */ live: boolean; synced_at: string | null };
};

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const go = () =>
    fetch(`/api${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    });
  let r = await go();
  // 线上沙箱睡着时，网关先回 502 / 503（请求没进程序），等它醒一下再发；504 是程序在跑但超时了，不重发免得做两遍
  for (const wait of [1500, 3500]) {
    if (r.status !== 502 && r.status !== 503) break;
    await new Promise((ok) => setTimeout(ok, wait));
    r = await go();
  }
  // 今天服务器给的免费份用完了（服务端在这次请求里碰到了）：让 Tired 弹一张卡
  const tired = r.headers.get("x-ks-tired");
  if (tired) window.dispatchEvent(new CustomEvent("ks-tired", { detail: tired }));
  if (!r.ok) {
    const body = await r.text();
    let detail = "";
    try {
      detail = JSON.parse(body).detail;
    } catch {
      /* 不是 JSON */
    }
    const err = new Error(`${r.status} ${body.slice(0, 200)}`) as Error & { detail?: string };
    err.detail = typeof detail === "string" ? detail : undefined;
    throw err;
  }
  return r.json() as Promise<T>;
}

export const api = {
  me: () => req<Me>("/auth/me"),
  logout: () => req<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  zhihuSync: () => req<{ ok: boolean; new_letters?: number }>(`/kanshan/${KID}/zhihu/sync`, { method: "POST" }),
  askWait: (id: number, title: string) => req<Mail>(`/kanshan/${KID}/askbox/${id}/wait`, { method: "POST", body: JSON.stringify({ title }) }),
  health: () => req<Health>("/health"),
  state: () => req<KanshanState>(`/kanshan/${KID}`),
  patch: (p: Partial<{ life_stage: string; age_mode: string; user_name: string }>) =>
    req<KanshanState>(`/kanshan/${KID}`, { method: "PATCH", body: JSON.stringify(p) }),
  chat: (text: string) =>
    req<{ reply: Reply; meta: ChatMeta }>(`/kanshan/${KID}/chat`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  history: () => req<HistoryItem[]>(`/kanshan/${KID}/messages?limit=30`),
  clear: () => req<{ ok: boolean }>(`/kanshan/${KID}/messages`, { method: "DELETE" }),
  mail: () => req<Mail>(`/kanshan/${KID}/mail`),
  readLetter: (id: number) => req<{ ok: boolean }>(`/kanshan/${KID}/mail/${id}/read`, { method: "POST" }),
  lessons: () => req<LessonInfo[]>(`/kanshan/${KID}/lessons`),
  lessonStart: (id: string) => req<LessonTurn>(`/kanshan/${KID}/lessons/${id}/start`, { method: "POST" }),
  lessonRecall: (id: string, card: string) =>
    req<LessonTurn>(`/kanshan/${KID}/lessons/${id}/recall`, { method: "POST", body: JSON.stringify({ card }) }),
  lessonExplain: (id: string, text: string) =>
    req<LessonTurn>(`/kanshan/${KID}/lessons/${id}/explain`, { method: "POST", body: JSON.stringify({ text }) }),
  lessonChoose: (id: string, card: string) =>
    req<LessonTurn>(`/kanshan/${KID}/lessons/${id}/choose`, { method: "POST", body: JSON.stringify({ card }) }),
  ledger: () => req<LedgerView>(`/kanshan/${KID}/ledger`),
  ledgerAdd: (item: string, amount: number, kind: "out" | "in") =>
    req<LedgerView & { say: string; claim: LedgerClaim | null }>(`/kanshan/${KID}/ledger`, { method: "POST", body: JSON.stringify({ item, amount, kind }) }),
  ledgerCheck: (claim: number, ok: boolean) =>
    req<LedgerView & { right: boolean; say: string }>(`/kanshan/${KID}/ledger/check`, { method: "POST", body: JSON.stringify({ claim, ok }) }),
  focus: () => req<FocusSummary>(`/kanshan/${KID}/focus`),
  focusDone: (minutes: number, note: string) =>
    req<FocusSummary & { line: string }>(`/kanshan/${KID}/focus/done`, { method: "POST", body: JSON.stringify({ minutes, note }) }),
  library: () => req<{ open: boolean; left: number }>(`/kanshan/${KID}/library`),
  libraryBorrow: (id: string) => req<LibrarySlip>(`/kanshan/${KID}/lessons/${id}/library`, { method: "POST" }),
  lessonHint: (id: string) =>
    req<{ lesson: LessonInfo; cards: LessonCards | null; more: boolean }>(`/kanshan/${KID}/lessons/${id}/hint`, { method: "POST" }),
  lessonConfirm: (id: string, ok: boolean, point?: string) =>
    req<LessonTurn>(`/kanshan/${KID}/lessons/${id}/confirm`, { method: "POST", body: JSON.stringify({ ok, point }) }),
  notebook: () => req<NotebookEntry[]>(`/kanshan/${KID}/notebook`),
  teachers: () => req<Teachers>(`/kanshan/${KID}/teachers`),
  keys: () => req<KeysView>(`/kanshan/${KID}/keys`),
  keysSave: (body: Record<string, string>) => req<KeysView>(`/kanshan/${KID}/keys`, { method: "PUT", body: JSON.stringify(body) }),
  careView: () => req<CareView>(`/kanshan/${KID}/care`),
  care: (act: "pet" | "feed" | "play") =>
    req<CareView & { line: string; action: string; gain: number; up: string | null }>(`/kanshan/${KID}/care`, { method: "POST", body: JSON.stringify({ act }) }),
  keysDelete: (what: "llm" | "zhihu" | "all") => req<KeysView>(`/kanshan/${KID}/keys?what=${what}`, { method: "DELETE" }),
  /** 贴上 key 拉这家能用的模型（key 只用这一次，不存） */
  keysModels: (body: { provider: string; key: string; base?: string }) =>
    req<{ models: { id: string; tag: string }[]; live: boolean; note?: string }>(`/kanshan/${KID}/keys/models`, { method: "POST", body: JSON.stringify(body) }),
  handout: (url: string) => req<Handout>(`/kanshan/${KID}/handout?url=${encodeURIComponent(url)}`),
  handoutMake: (url: string) => req<Handout>(`/kanshan/${KID}/handout`, { method: "POST", body: JSON.stringify({ url }) }),
  paper: () => req<PaperIssue>(`/kanshan/${KID}/paper`),
  paperPeek: () => req<{ status: "new" | "unread" | "read" | "fixed" }>(`/kanshan/${KID}/paper/peek`),
  museum: () => req<MuseumData>(`/kanshan/${KID}/museum`),
  court: () => req<CourtCase>(`/kanshan/${KID}/court`),
  courtPeek: () => req<{ status: "open" | "judged"; weekend: boolean }>(`/kanshan/${KID}/court/peek`),
  courtJudge: (side: string, reason: string) => req<CourtCase>(`/kanshan/${KID}/court/judge`, { method: "POST", body: JSON.stringify({ side, reason }) }),
  museumSeen: (ids: string[]) => req<{ ok: boolean }>(`/kanshan/${KID}/museum/seen`, { method: "POST", body: JSON.stringify({ ids }) }),
  paperMore: () => req<PaperIssue>(`/kanshan/${KID}/paper/more`, { method: "POST" }),
  paperFix: (i: number) => req<{ right: boolean; line?: string; paper: PaperIssue }>(`/kanshan/${KID}/paper/fix`, { method: "POST", body: JSON.stringify({ i }) }),
  visit: () =>
    req<{ ok: boolean; first_today?: boolean; streak?: number; grew?: string[]; day?: DayInfo | null; night?: string | null; night_tonight?: boolean }>(`/kanshan/${KID}/visit`, { method: "POST" }),
  dayPreview: (grow = false) => req<DayInfo>(`/kanshan/${KID}/day${grow ? "?grow=1" : ""}`),
  zhihuDraft: (lid: string) =>
    req<{ title: string; body: string; note: string; said: string[]; search_url: string }>(`/kanshan/${KID}/lessons/${lid}/zhihu-draft`, { method: "POST" }),
  meme: () => req<{ visit: MemeVisit | null }>(`/kanshan/${KID}/meme`),
  memeExplain: (vid: number, text: string) =>
    req<{ visit?: MemeVisit; later?: boolean; line?: string; crisis?: string }>(`/kanshan/${KID}/meme/${vid}/explain`, { method: "POST", body: JSON.stringify({ text }) }),
  memeFix: (vid: number, i: number) => req<{ right: boolean; visit: MemeVisit }>(`/kanshan/${KID}/meme/${vid}/fix`, { method: "POST", body: JSON.stringify({ i }) }),
  memeSkip: (vid: number) => req<{ visit: MemeVisit }>(`/kanshan/${KID}/meme/${vid}/skip`, { method: "POST" }),
  occasion: (preview?: string) => req<{ event: OccasionEvent | null; upcoming: OccasionDay[]; user_bday: string | null }>(`/kanshan/${KID}/occasion${preview ? `?preview=${preview}` : ""}`),
  occasionAnswer: (kind: string, choice: string, text: string | null, preview: boolean) =>
    req<OccasionReply>(`/kanshan/${KID}/occasion/${kind}`, { method: "POST", body: JSON.stringify({ choice, text, preview }) }),
  reports: () => req<ReportList>(`/kanshan/${KID}/report`),
  report: (n: number | "preview") => req<GrowthReport>(`/kanshan/${KID}/report/${n}`),
  reportSeen: (n: number) => req<ReportList & { ok: boolean }>(`/kanshan/${KID}/report/${n}/seen`, { method: "POST" }),
  setBday: (mmdd: string | null) => req<{ user_bday: string | null; occasions: OccasionDay[] }>(`/kanshan/${KID}/bday`, { method: "POST", body: JSON.stringify({ mmdd }) }),
  night: (day: string) => req<NightEntry>(`/kanshan/${KID}/night/${day}`),
  diary: (month?: string) => req<Diary>(`/kanshan/${KID}/diary${month ? `?month=${month}` : ""}`),
  forget: (id: string) => req<{ ok: boolean }>(`/kanshan/${KID}/notebook/${id}`, { method: "DELETE" }),
  /** 远征：track 不给就用上次选的那条（存在本机），再没有就让后端挑 */
  expedition: (track?: string | null) => {
    const t = track ?? lastTrack();
    return req<Expedition>(`/kanshan/${KID}/expedition${t ? `?track=${t}` : ""}`).then((x) => {
      rememberTrack(x.track);
      return x;
    });
  },
  placement: (track: string) => req<{ track: string; questions: PlacementQ[]; now: Placement }>(`/kanshan/${KID}/placement/${track}`),
  placementSubmit: (track: string, answers: string[]) =>
    req<PlacementResult>(`/kanshan/${KID}/placement/${track}`, { method: "POST", body: JSON.stringify({ answers }) }),
  quiz: (level: string) => req<Quiz>(`/kanshan/${KID}/levels/${level}/quiz`, { method: "POST" }),
  judge: (level: string, i: number, verdict: boolean) =>
    req<Verdict>(`/kanshan/${KID}/levels/${level}/quiz/${i}`, { method: "POST", body: JSON.stringify({ verdict }) }),
  finish: (level: string) => req<Finish>(`/kanshan/${KID}/levels/${level}/finish`, { method: "POST" }),
  cave: () => req<CaveOverview>(`/kanshan/${KID}/cave`),
  caveStart: () => req<CaveRun>(`/kanshan/${KID}/cave/start`, { method: "POST" }),
  caveGo: (node: string) => req<CaveRun>(`/kanshan/${KID}/cave/go`, { method: "POST", body: JSON.stringify({ node }) }),
  caveEcho: (text: string | null) => req<CaveRun>(`/kanshan/${KID}/cave/echo`, { method: "POST", body: JSON.stringify({ text }) }),
  caveJudge: (verdict: boolean) => req<CaveRun>(`/kanshan/${KID}/cave/judge`, { method: "POST", body: JSON.stringify({ verdict }) }),
  caveLeave: () => req<CaveRun>(`/kanshan/${KID}/cave/leave`, { method: "POST" }),
  soup: () => req<{ game: SoupGame | null; ready: boolean; zhihu: boolean }>(`/kanshan/${KID}/soup`),
  soupStart: (kind: "science" | "puzzle" = "science") => req<SoupGame>(`/kanshan/${KID}/soup/start?kind=${kind}`, { method: "POST" }),
  soupImport: (text: string) =>
    req<{ game?: SoupGame; care?: string }>(`/kanshan/${KID}/soup/import`, { method: "POST", body: JSON.stringify({ text }) }),
  soupExport: (id: number) => req<Record<string, unknown>>(`/kanshan/${KID}/soup/export/${id}`),
  soupAsk: (q: string) =>
    req<{ a?: string; new?: string[]; game?: SoupGame; care?: string }>(`/kanshan/${KID}/soup/ask`, { method: "POST", body: JSON.stringify({ q }) }),
  soupGuess: (text: string) =>
    req<{ solved: boolean; line: string; game: SoupGame }>(`/kanshan/${KID}/soup/guess`, { method: "POST", body: JSON.stringify({ text }) }),
  soupHint: () => req<SoupGame>(`/kanshan/${KID}/soup/hint`, { method: "POST" }),
  soupKanshan: () => req<SoupGame>(`/kanshan/${KID}/soup/kanshan`, { method: "POST" }),
  soupReveal: () => req<SoupGame>(`/kanshan/${KID}/soup/reveal`, { method: "POST" }),
  soupSwap: () => req<SoupGame>(`/kanshan/${KID}/soup/swap`, { method: "POST" }),
  mystery: () => req<{ case: MysteryCase | null; ready: boolean }>(`/kanshan/${KID}/mystery`),
  mysteryStart: (kind: "science" | "logic" = "science") => req<MysteryCase>(`/kanshan/${KID}/mystery/start?kind=${kind}`, { method: "POST" }),
  mysteryImport: (text: string) =>
    req<{ case?: MysteryCase; care?: string }>(`/kanshan/${KID}/mystery/import`, { method: "POST", body: JSON.stringify({ text }) }),
  mysteryExport: (id: number) => req<Record<string, unknown>>(`/kanshan/${KID}/mystery/export/${id}`),
  mysteryTalk: (sid: string, q: string) =>
    req<{ line?: string; case?: MysteryCase; care?: string }>(`/kanshan/${KID}/mystery/talk`, { method: "POST", body: JSON.stringify({ sid, q }) }),
  mysteryAccuse: (sid: string, quote: string) =>
    req<{ solved: boolean; line?: string; case: MysteryCase }>(`/kanshan/${KID}/mystery/accuse`, { method: "POST", body: JSON.stringify({ sid, quote }) }),
  mysteryKanshan: () => req<MysteryCase>(`/kanshan/${KID}/mystery/kanshan`, { method: "POST" }),
  mysteryReveal: () => req<MysteryCase>(`/kanshan/${KID}/mystery/reveal`, { method: "POST" }),
  mysterySwap: () => req<MysteryCase>(`/kanshan/${KID}/mystery/swap`, { method: "POST" }),
  mysteryHistory: () => req<{ cases: (MysteryCase & { at: string })[] }>(`/kanshan/${KID}/mystery/history`),
  soupHistory: () => req<{ games: (SoupGame & { at: string })[] }>(`/kanshan/${KID}/soup/history`),
  caveRestart: () => req<CaveRun>(`/kanshan/${KID}/cave/restart`, { method: "POST" }),
  caveHistory: () => req<{ runs: CaveHistoryRun[] }>(`/kanshan/${KID}/cave/history`),
  caveReset: () => req<CaveOverview>(`/kanshan/${KID}/cave/reset`, { method: "POST" }),
  pastime: () => req<{ pastime: Pastime | null }>(`/kanshan/${KID}/pastime`),
  wish: () => req<{ wish: Wish | null }>(`/kanshan/${KID}/wish`),
  growth: () => req<{ history: { stage: string; name: string; cm: number; day: string }[] }>(`/kanshan/${KID}/growth`),
  street: (n = 5) => req<StreetWalk>(`/kanshan/${KID}/street?n=${n}`),
  streetKeep: (id: string, on = true) =>
    req<{ pocket: StreetPost[] }>(`/kanshan/${KID}/street/${encodeURIComponent(id)}/keep?on=${on}`, { method: "POST" }),
  kinChat: (host: number) => req<KinChat>(`/kanshan/${KID}/kin/${host}/chat`, { method: "POST" }),
  kinNote: (host: number, text: string) => req<KinChat>(`/kanshan/${KID}/kin/${host}/note`, { method: "POST", body: JSON.stringify({ text }) }),
  kinLearn: (lid: string) => req<{ ok: boolean; lesson: string; track: string | null }>(`/kanshan/${KID}/kin/learn/${encodeURIComponent(lid)}`, { method: "POST" }),
  kinPref: () => req<{ share: boolean }>(`/kanshan/${KID}/kin/pref`),
  kinSetPref: (share: boolean) => req<{ share: boolean }>(`/kanshan/${KID}/kin/pref`, { method: "POST", body: JSON.stringify({ share }) }),
  streetOpen: (id: string) => req<{ ok: boolean }>(`/kanshan/${KID}/street/${encodeURIComponent(id)}/open`, { method: "POST" }),
  brain: () => req<BrainData>(`/kanshan/${KID}/brain`),
  brainForget: (nid: string) => req<BrainData>(`/kanshan/${KID}/brain/${encodeURIComponent(nid)}`, { method: "DELETE" }),
  thoughts: () => req<{ thoughts: { line: string; inner: string; action: string }[] }>(`/kanshan/${KID}/thoughts`),
  fog: () => req<FogOverview>(`/kanshan/${KID}/fogsea`),
  fogStart: () => req<FogRun>(`/kanshan/${KID}/fogsea/start`, { method: "POST" }),
  fogRestart: () => req<FogRun>(`/kanshan/${KID}/fogsea/restart`, { method: "POST" }),
  fogGo: (node: string) => req<FogRun>(`/kanshan/${KID}/fogsea/go`, { method: "POST", body: JSON.stringify({ node }) }),
  fogFight: (won: boolean, hp: number, said: string[], quiz?: { asked: number; right: number }) => req<FogRun>(`/kanshan/${KID}/fogsea/fight`, { method: "POST", body: JSON.stringify({ won, hp, said, quiz }) }),
  fogQuiz: (results: boolean[]) => req<FogRun>(`/kanshan/${KID}/fogsea/quiz`, { method: "POST", body: JSON.stringify({ results }) }),
  fogGate: () => req<FogRun>(`/kanshan/${KID}/fogsea/gate`, { method: "POST" }),
  fogFork: (choice: string) => req<FogRun>(`/kanshan/${KID}/fogsea/fork`, { method: "POST", body: JSON.stringify({ choice }) }),
  fogBook: () => req<FogBook>(`/kanshan/${KID}/fogsea/qbook`),
  fogFav: (q: FogQ, on: boolean) => req<{ ok: boolean; on: boolean }>(`/kanshan/${KID}/fogsea/fav`, { method: "POST", body: JSON.stringify({ q, on }) }),
  fogAnswered: (q: FogQ, ok: boolean, review = false) => req<{ ok: boolean }>(`/kanshan/${KID}/fogsea/answered`, { method: "POST", body: JSON.stringify({ q, ok, review }) }),
  fogPractice: (n = 8, topics?: string[]) => req<{ qs: FogQ[] }>(`/kanshan/${KID}/fogsea/practice?n=${n}${topics?.length ? `&topics=${topics.join(",")}` : ""}`),
  fogPick: (word: string | null) => req<FogRun>(`/kanshan/${KID}/fogsea/pick`, { method: "POST", body: JSON.stringify({ word }) }),
  fogTeach: (answer: unknown) => req<FogRun>(`/kanshan/${KID}/fogsea/teach`, { method: "POST", body: JSON.stringify({ answer }) }),
  fogTaught: () => req<FogRun>(`/kanshan/${KID}/fogsea/taught`, { method: "POST" }),
  fogBossRelic: (relic: string | null) => req<FogRun>(`/kanshan/${KID}/fogsea/boss-relic`, { method: "POST", body: JSON.stringify({ relic }) }),
  fogRest: (choice: string, index?: number) => req<FogRun>(`/kanshan/${KID}/fogsea/rest`, { method: "POST", body: JSON.stringify({ choice, index }) }),
  fogBuy: (kind: string, index?: number) => req<FogRun>(`/kanshan/${KID}/fogsea/buy`, { method: "POST", body: JSON.stringify({ kind, index }) }),
  fogEvent: (choice: number, extra?: Record<string, unknown>) => req<FogRun>(`/kanshan/${KID}/fogsea/event`, { method: "POST", body: JSON.stringify({ choice, extra }) }),
  fogLeave: () => req<FogRun>(`/kanshan/${KID}/fogsea/leave`, { method: "POST" }),
  fogReset: () => req<FogOverview>(`/kanshan/${KID}/fogsea/reset`, { method: "POST" }),
  fogPrefs: (p: Partial<FogPrefs>) => req<FogPrefs>(`/kanshan/${KID}/fogsea/prefs`, { method: "POST", body: JSON.stringify(p) }),
  fogBank: () => req<{ rows: [string, string, string, number][]; levels: Record<string, string> }>(`/kanshan/${KID}/fogsea/bank`),
  fogSpell: (answers: string[]) => req<FogRun>(`/kanshan/${KID}/fogsea/spell`, { method: "POST", body: JSON.stringify({ answers }) }),
  fogListen: (picks: number[]) => req<FogRun>(`/kanshan/${KID}/fogsea/listen`, { method: "POST", body: JSON.stringify({ picks }) }),
  fogRoom: (kind: string, pick?: number, index?: number) => req<FogRun>(`/kanshan/${KID}/fogsea/room`, { method: "POST", body: JSON.stringify({ kind, pick, index }) }),
  fogRewardOpen: () => req<FogRun>(`/kanshan/${KID}/fogsea/reward-open`, { method: "POST" }),
  fogSeen: () => req<{ ok: boolean }>(`/kanshan/${KID}/fogsea/seen`, { method: "POST" }),
  lang: () => req<LangOverview>(`/kanshan/${KID}/lang`),
  langStart: (deck: string) => req<LangState>(`/kanshan/${KID}/lang/${deck}/start`, { method: "POST" }),
  fish: () => req<FishOverview>(`/kanshan/${KID}/fish`),
  fishCast: (bait?: string | null) =>
    req<{ catch?: FishCatch; bait?: string | null; missed?: boolean; care?: string }>(`/kanshan/${KID}/fish/cast`, {
      method: "POST",
      body: JSON.stringify({ bait: bait || null }),
    }),
  fishDecide: (id: string, keep: boolean) =>
    req<FishOverview>(`/kanshan/${KID}/fish/decide`, { method: "POST", body: JSON.stringify({ id, keep }) }),
  fishTouch: (id: string) => req<{ ok: boolean }>(`/kanshan/${KID}/fish/touch`, { method: "POST", body: JSON.stringify({ id }) }),
  interestReset: () => req<FishOverview>(`/kanshan/${KID}/interest/reset`, { method: "POST" }),
  langHint: (deck: string) => req<LangState>(`/kanshan/${KID}/lang/${deck}/hint`, { method: "POST" }),
  langAnswer: (deck: string, answer: string | boolean | number | string[] | null) =>
    req<LangState>(`/kanshan/${KID}/lang/${deck}/answer`, { method: "POST", body: JSON.stringify({ answer }) }),
  starmap: () => req<StarMapData>(`/kanshan/${KID}/starmap`),
  starHot: () => req<{ off: string | null; units: StarHot }>(`/kanshan/${KID}/starmap/hot`),
  starLook: (unit: string) => req<{ off: string | null; q?: string; items: ZhihuPick[] }>(`/kanshan/${KID}/starmap/look/${unit}`),
  memory: () => req<{ memory: Mem[]; clock: string }>(`/kanshan/${KID}/memory`),
  memoryAdvance: (days: number) =>
    req<{ offset_days: number; memory: Mem[] }>(`/kanshan/${KID}/memory/advance`, { method: "POST", body: JSON.stringify({ days }) }),
  askSimilar: (id: number) => req<AskSimilar>(`/kanshan/${KID}/askbox/${id}/similar`),
  askSend: (id: number, url: string, title: string) =>
    req<Mail>(`/kanshan/${KID}/askbox/${id}/send`, { method: "POST", body: JSON.stringify({ url, title: title || null }) }),
  guides: () => req<{ seen: string[] }>(`/kanshan/${KID}/guides`),
  guideSeen: (id: string) => req<{ seen: string[] }>(`/kanshan/${KID}/guides/${id}`, { method: "POST" }),
  guidesReset: () => req<{ seen: string[] }>(`/kanshan/${KID}/guides`, { method: "DELETE" }),
  askDraft: (id: number) => req<AskDraft>(`/kanshan/${KID}/askbox/${id}/draft`, { method: "POST" }),
  askDrop: (id: number) => req<Mail>(`/kanshan/${KID}/askbox/${id}/drop`, { method: "POST" }),
  sendQuestion: (url: string, title: string) =>
    req<Mail>(`/kanshan/${KID}/zhihu/questions`, { method: "POST", body: JSON.stringify({ url, title: title || null }) }),
};
