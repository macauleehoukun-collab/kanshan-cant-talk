/**
 * 雾海的牌战规则（后端 server/app/fogsea.py 发卡组和雾，这里算一整场）。
 * 结构参考开源的 oskarrough/slaytheweb：一个纯数据的状态 + 一个个动作改状态（只参考设计，没抄代码）。
 *
 * 自己的东西：卡是英语单词，按词性分工；一回合出的牌按顺序排成一句话——
 *   名词打人；形容词 / 冠词 / 动词给"下一个名词"加修饰；凑成完整的句子回合结束时全场多一下，看山念出来。
 */

export type Pos = "n" | "v" | "adj" | "fn";
export type Fx = {
  dmg?: number; hits?: number; aoe?: boolean; block?: number; heal?: number; draw?: number; energy?: number;
  weak?: number; vuln?: number; ally?: number; cancel?: number; recall?: number;
};
export type Mod = { plus?: number; times?: number; also_block?: number; also_heal?: number; weak?: number; vuln?: number; aoe?: boolean; keep?: boolean; amp?: number };
export type CardDef = {
  id: string; word: string; zh: string; pos: Pos; tier: number; cost: number; fx: Fx; mod: Mod;
  up: { fx?: Fx; mod?: Mod; cost?: number }; role: "subj" | "det" | "conj" | "adv" | "neg" | null; vi: boolean; icon: string; exhaust: boolean;
  /** 词库里的词（没有手画的图，卡面排大字）；lv 是学段 1 小学 … 5 六级 */
  gen?: boolean; lv?: number;
};
export type DeckCard = { w: string; up?: boolean; half?: boolean };
export type Card = {
  uid: number; w: string; up?: boolean; half?: boolean;
  /** 混词：字母打乱了的 target，拼对了变成 target 这张 */
  muddle?: { target: string; letters: string[] };
  /** 拼好的混词：这一场用完就没了 */
  temp?: boolean;
};
export type Intent = {
  en: string; zh: string; dmg?: number; hits?: number; block?: number; str?: number; strAll?: number;
  weakP?: number; vulnP?: number; muddle?: number; forget?: number; grow?: boolean;
};
export type Enemy = {
  uid: number; kind: string; hp: number; max: number; block: number; str: number; weak: number; vuln: number;
  step: number; intent: Intent | null; canceled?: boolean; grown?: boolean;
};
export type Token = { w: string; pos: Pos; role: CardDef["role"]; vi: boolean };
export type Ev =
  | { t: "hit"; to: number | "me"; n: number; blocked?: number }
  | { t: "block"; to: number | "me"; n: number }
  | { t: "heal"; n: number }
  | { t: "status"; to: number | "me"; s: "weak" | "vuln" | "str"; n: number }
  | { t: "sentence"; text: string; n: number }
  | { t: "muddle"; n: number }
  | { t: "forget"; words: string[] }
  | { t: "ally"; to: number; n: number }
  | { t: "cancel"; to: number }
  | { t: "die"; to: number }
  | { t: "say"; text: string };
export type State = {
  turn: number; hp: number; maxHp: number; block: number; energy: number; maxEnergy: number;
  weak: number; vuln: number;
  draw: Card[]; hand: Card[]; discard: Card[]; exhaust: Card[];
  enemies: Enemy[];
  pending: Mod & { amp?: number };
  sentence: Token[];
  said: string[]; fullCount: number; scarfUsed: boolean; dictUsed: boolean;
  nextDraw: number; nextEnergy: number; playedThisTurn: number;
  relics: string[]; kids: boolean; seed: number; uid: number;
  /** 难度：雾出手的伤害倍数（平静 0.75 / 有浪 1 / 风暴 1.3） */
  dmgMul?: number;
  /** 大家伙 / 大雾考的题：问了几道、对了几道 */
  asked?: number; right?: number; lastAsk?: number;
  over: null | "won" | "lost";
  ev: Ev[];
};

// ---------- 随机（存进状态，刷新也能接着打） ----------
function rnd(s: State) {
  let x = s.seed >>> 0 || 1;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.seed = x >>> 0;
  return (s.seed % 100000) / 100000;
}
function shuffle<T>(s: State, a: T[]) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- 卡 ----------
export let CARDS: Record<string, CardDef> = {};
export function setCatalog(c: Record<string, CardDef>) {
  CARDS = { ...CARDS, ...c };
}
/** 这一趟里词库的词（后端按学段生成的卡）并进来 */
export function addDefs(d?: Record<string, CardDef> | null) {
  if (d) CARDS = { ...CARDS, ...d };
}
export const LV_ZH: Record<number, string> = { 1: "小学", 2: "初中", 3: "高中", 4: "四级", 5: "六级" };
/** 磨亮 / 半懂以后真正的数值 */
export function def(c: { w: string; up?: boolean; half?: boolean }, relics: string[] = []): CardDef {
  const d = CARDS[c.w];
  if (!d) return { id: c.w, word: c.w, zh: "", pos: "fn", tier: 1, cost: 0, fx: {}, mod: {}, up: {}, role: null, vi: false, icon: c.w, exhaust: false };
  let fx = { ...d.fx, ...(c.up ? d.up.fx : {}) };
  let mod = { ...d.mod, ...(c.up ? d.up.mod : {}) };
  let cost = c.up && d.up.cost != null ? d.up.cost : d.cost;
  if (c.half) {
    const h = (o: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" && !["hits", "times", "also_block", "also_heal", "amp"].includes(k) ? Math.max(1, Math.floor(v / 2)) : v]));
    fx = h(fx) as Fx;
    mod = h(mod) as Mod;
  }
  if (relics.includes("poems") && d.pos === "adj") cost = Math.max(0, cost - 1);
  return { ...d, fx, mod, cost };
}
export const POS_ZH: Record<Pos, string> = { n: "名词", v: "动词", adj: "形容词", fn: "小词" };

/** 卡面上写的效果（中文，短） */
export function describe(c: { w: string; up?: boolean; half?: boolean }, relics: string[] = []): string[] {
  const d = def(c, relics);
  const f = d.fx, m = d.mod;
  const out: string[] = [];
  const gold = relics.includes("golden") && d.pos === "n" ? 3 : 0;
  if (f.dmg != null) out.push(`${f.aoe ? "打全部 " : "打 "}${f.dmg + gold}${f.hits && f.hits > 1 ? ` ×${f.hits}` : ""}`);
  else if (f.aoe && (f.vuln || f.weak)) out.push("对全部");
  if (f.block) out.push(`挡 ${f.block}`);
  if (f.heal) out.push(`暖回 ${f.heal}`);
  if (f.draw) out.push(`抽 ${f.draw}`);
  if (f.energy) out.push(`热气 +${f.energy}`);
  if (f.weak) out.push(`虚弱 ${f.weak}`);
  if (f.vuln) out.push(`易伤 ${f.vuln}`);
  if (f.ally) out.push(`Archie 打 ${f.ally}`);
  if (f.cancel) out.push("取消它这回合的攻击");
  if (f.recall) out.push("弃牌堆拿回一张");
  const nx: string[] = [];
  if (m.plus) nx.push(`+${m.plus}`);
  if (m.times) nx.push(`×${m.times}`);
  if (m.aoe) nx.push("打全部");
  if (m.weak) nx.push(`虚弱 ${m.weak}`);
  if (m.vuln) nx.push(`易伤 ${m.vuln}`);
  if (m.also_block) nx.push("同时挡同样多");
  if (m.also_heal) nx.push("同时暖回一半");
  if (nx.length) out.push(`下一个名词 ${nx.join("、")}`);
  if (m.keep) out.push("前面的修饰留着");
  if (m.amp) out.push(`下一个形容词 ×${m.amp}`);
  if (d.exhaust) out.push("用完就没了");
  return out;
}

// ---------- 句子 ----------
const VOWEL = /^[aeiou]/i;
const THIRD: Record<string, string> = { push: "pushes", freeze: "freezes", catch: "catches" };
function third(v: string) {
  if (THIRD[v]) return THIRD[v];
  if (v === "have") return "has";
  if (/(s|sh|ch|x|z|o)$/.test(v)) return `${v}es`;
  if (/[^aeiou]y$/.test(v)) return `${v.slice(0, -1)}ies`;
  return `${v}s`;
}
/** 一串词 → 显示出来的样子（a/an、he + 动词 s、句首大写） */
export function render(tokens: Token[]): string[] {
  const out = tokens.map((t) => t.w);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.w === "a" && tokens[i + 1] && VOWEL.test(tokens[i + 1].w)) out[i] = "an";
    if (t.pos === "v" && i > 0 && tokens[i - 1].w === "he") out[i] = third(t.w);
  }
  if (out[0] && out[0] !== "I") out[0] = out[0][0].toUpperCase() + out[0].slice(1);
  return out;
}
function tag(t: Token) {
  if (t.role === "subj") return "S";
  if (t.pos === "v") return t.vi ? "I" : "V";
  if (t.role === "det") return "D";
  if (t.role === "adv") return "R";
  if (t.pos === "adj") return "A";
  if (t.pos === "n") return "N";
  if (t.role === "conj") return "C";
  return "X";
}
// 主谓宾 / 祈使句 / 主语 + 不及物动词（I run.）
const CLAUSE = [/^S[VI]D?(R?A)*N$/, /^[VI]D?(R?A)*N$/, /^SI$/];
/** 整句是不是完整的英语句子：用 and 连起来的每一段都要是完整的一句 */
export function check(tokens: Token[]): { ok: boolean; text: string; words: number } {
  if (tokens.length < 2) return { ok: false, text: "", words: 0 };
  const tags = tokens.map(tag).join("");
  const parts = tags.split("C");
  const ok = parts.length > 0 && parts.every((p) => CLAUSE.some((r) => r.test(p)));
  const words = render(tokens);
  const imperative = !/^S/.test(parts[0]);
  return { ok, text: `${words.join(" ")}${imperative ? "!" : "."}`, words: tokens.length };
}

/** 出这张牌对这回合的句子有什么影响：凑成一句 / 把已经成句的打断 / 无所谓 */
export function sentenceHint(s: State, c: Card): "make" | "break" | null {
  if (c.muddle) return null;
  const d = def(c, s.relics);
  const cur = check(s.sentence).ok;
  const next = check([...s.sentence, { w: d.word, pos: d.pos, role: d.role, vi: d.vi }]).ok;
  return !cur && next ? "make" : cur && !next ? "break" : null;
}

// ---------- 雾的招式（意图用英文写，小字中文） ----------
type AI = (e: Enemy, s: State) => Intent;
const cyc = (list: Intent[]): AI => (e) => list[e.step % list.length];
export const AIS: Record<string, AI> = {
  mumble: (e, s) => (e.step === 0 || rnd(s) < 0.55 ? { en: "BITE", zh: "咬", dmg: 7 } : { en: "MUMBLE", zh: "嘟囔", muddle: 1, block: 5, dmg: 3 }),
  gull: cyc([{ en: "PECK", zh: "啄", dmg: 3, hits: 2 }, { en: "FLY", zh: "飞起来", block: 5 }, { en: "PECK", zh: "啄", dmg: 3, hits: 2 }]),
  crab: cyc([{ en: "PINCH", zh: "夹", dmg: 10 }, { en: "HARDEN", zh: "变硬", block: 7, str: 2 }]),
  seal: cyc([{ en: "ROAR", zh: "吼", weakP: 2 }, { en: "SLAM", zh: "砸", dmg: 15 }, { en: "MUMBLE", zh: "嘟囔", muddle: 2, dmg: 6 }]),
  whale: cyc([
    { en: "SPLASH", zh: "拍水", dmg: 9, muddle: 1 },
    { en: "DIVE", zh: "潜下去", block: 14, str: 2 },
    { en: "SWALLOW", zh: "吞掉", forget: 2, dmg: 8 },
    { en: "SPOUT", zh: "喷水", dmg: 26 },
  ]),
  mist: cyc([{ en: "DRIFT", zh: "飘过来", weakP: 1, dmg: 6 }, { en: "CHILL", zh: "冷", dmg: 11 }]),
  lantern: cyc([{ en: "GLOW", zh: "发光", strAll: 3 }, { en: "BITE", zh: "咬", dmg: 9 }, { en: "BITE", zh: "咬", dmg: 9 }]),
  arm: (e, s) => (e.step % 2 === 0 ? { en: "GRAB", zh: "抓", dmg: 7 } : rnd(s) < 0.6 ? { en: "SQUEEZE", zh: "勒", weakP: 1, dmg: 4 } : { en: "GRAB", zh: "抓", dmg: 7 }),
  ghost: cyc([{ en: "SHINE", zh: "照", dmg: 14 }, { en: "MUMBLE", zh: "嘟囔", muddle: 3, block: 10 }, { en: "FLASH", zh: "闪", vulnP: 2, dmg: 6 }]),
  storm: cyc([
    { en: "HOWL", zh: "嚎", str: 2, block: 12 },
    { en: "GUST", zh: "一阵阵风", dmg: 4, hits: 3 },
    { en: "MUMBLE", zh: "嘟囔", muddle: 2, dmg: 10 },
    { en: "ROAR", zh: "怒吼", dmg: 21 },
  ]),
  smog: cyc([{ en: "COUGH", zh: "咳", vulnP: 2, dmg: 5 }, { en: "CHOKE", zh: "呛", dmg: 14 }]),
  pigeon: (e, s) => (rnd(s) < 0.65 || e.step === 0 ? { en: "PECK", zh: "啄", dmg: 4, hits: 2 } : { en: "COO", zh: "咕咕", block: 6, str: 1 }),
  clock: cyc([{ en: "TICK", zh: "滴", dmg: 4 }, { en: "TOCK", zh: "答", dmg: 18 }]),
  piper: cyc([{ en: "DRONE", zh: "嗡嗡", str: 3, block: 12 }, { en: "SKIRL", zh: "尖响", dmg: 7, hits: 2 }, { en: "MUMBLE", zh: "嘟囔", muddle: 2, vulnP: 1, dmg: 8 }]),
  // 雾心：无声。不说话，只把你的词收走；血掉到一半雾会更深一次
  hush: (e) => {
    if (!e.grown && e.hp < e.max / 2) return { en: "DEEPEN", zh: "雾更深了", str: 4, block: 24, grow: true };
    return [
      { en: "HUSH", zh: "噤声", forget: 2, block: 18 },
      { en: "SWALLOW", zh: "吞掉", dmg: 13, muddle: 2 },
      { en: "SILENCE", zh: "说不出", weakP: 2, vulnP: 2, dmg: 6 },
      { en: "CRUSH", zh: "压下来", dmg: 8, hits: 3 },
    ][e.step % 4];
  },
  // 雾的另一边：另一只看山，学你出招
  shade: (e) => {
    if (!e.grown && e.hp < e.max / 2) return { en: "BECOME YOU", zh: "变成你", str: 3, block: 20, grow: true };
    return [
      { en: "COPY", zh: "学你", dmg: 7, hits: 2 },
      { en: "HIDE", zh: "躲起来", block: 15, str: 2 },
      { en: "MUMBLE", zh: "嘟囔", muddle: 3, dmg: 6 },
      { en: "PUSH", zh: "推", dmg: 19, vulnP: 1 },
    ][e.step % 4];
  },
  greatfog: (e) => {
    if (!e.grown && e.hp < e.max / 2) return { en: "GROW", zh: "变大", str: 3, block: 16 };
    return [
      { en: "FORGET", zh: "让你忘", forget: 3, block: 18 },
      { en: "ENGULF", zh: "吞没", dmg: 10, hits: 1 },
      { en: "MUMBLE", zh: "嘟囔", muddle: 3, weakP: 2 },
      { en: "CRUSH", zh: "压", dmg: 24 },
    ][e.step % 4];
  },
};

// ---------- 开一场 ----------
export function newFight(o: {
  deck: DeckCard[]; enemies: { kind: string; hp: number; max: number }[]; hp: number; maxHp: number; relics: string[]; kids: boolean; seed: number; dmgMul?: number;
}): State {
  const s: State = {
    turn: 0, hp: o.hp, maxHp: o.maxHp, block: 0, energy: 3, maxEnergy: 3 + (o.relics.includes("shell") ? 1 : 0),
    weak: 0, vuln: 0, draw: [], hand: [], discard: [], exhaust: [],
    enemies: o.enemies.map((e, i) => ({ uid: 1000 + i, kind: e.kind, hp: e.hp, max: e.max, block: 0, str: 0, weak: 0, vuln: 0, step: 0, intent: null })),
    pending: {}, sentence: [], said: [], fullCount: 0, scarfUsed: false, dictUsed: false,
    nextDraw: o.relics.includes("biscuits") ? 2 : 0, nextEnergy: o.relics.includes("lantern") ? 1 : 0, playedThisTurn: 0,
    relics: o.relics, kids: o.kids, seed: o.seed || 7, uid: 1, over: null, ev: [], dmgMul: o.dmgMul ?? 1,
  };
  s.draw = shuffle(s, o.deck.map((c) => ({ uid: s.uid++, w: c.w, up: c.up, half: c.half })));
  if (o.relics.includes("umbrella")) s.block = 6;
  if (o.relics.includes("snowball")) for (const e of s.enemies) e.vuln = 1;
  // 雾痕
  if (o.relics.includes("chill")) s.hp = Math.max(1, s.hp - 3);
  if (o.relics.includes("crack")) for (const e of s.enemies) e.str = 1;
  if (o.relics.includes("hollow")) s.nextDraw -= 1;
  if (o.relics.includes("murmur")) {
    const ws = o.deck.map((c) => c.w).filter((w) => w.length >= 2);
    const w = ws.length ? ws[Math.floor(rnd(s) * ws.length)] : "snow";
    s.draw.splice(Math.floor(rnd(s) * (s.draw.length + 1)), 0, { uid: s.uid++, w: "muddle", muddle: { target: w, letters: scramble(s, w) } });
  }
  startTurn(s, true);
  return s;
}

function drawN(s: State, n: number) {
  for (let i = 0; i < n; i++) {
    if (s.hand.length >= 10) return;
    if (!s.draw.length) {
      if (!s.discard.length) return;
      s.draw = shuffle(s, s.discard);
      s.discard = [];
    }
    const c = s.draw.pop()!;
    if (c.muddle && s.relics.includes("dictionary") && !s.dictUsed) {
      s.dictUsed = true;
      s.hand.push({ uid: s.uid++, w: c.muddle.target, temp: true });
      s.ev.push({ t: "say", text: `字典帮他拼好了：${c.muddle.target}` });
      continue;
    }
    s.hand.push(c);
  }
}

function pickIntents(s: State) {
  for (const e of s.enemies) {
    if (e.hp <= 0) continue;
    e.intent = AIS[e.kind]?.(e, s) ?? { en: "WAIT", zh: "发呆" };
    e.canceled = false;
  }
}

function startTurn(s: State, first = false) {
  s.turn += 1;
  if (!first || !s.relics.includes("umbrella")) s.block = first ? s.block : 0;
  s.energy = s.maxEnergy + s.nextEnergy;
  s.nextEnergy = 0;
  drawN(s, 5 + s.nextDraw + (s.relics.includes("backpack") ? 1 : 0));
  s.nextDraw = 0;
  s.pending = {};
  s.sentence = [];
  s.playedThisTurn = 0;
  pickIntents(s);
}

// ---------- 伤害 ----------
function hitEnemy(s: State, e: Enemy, raw: number) {
  if (e.hp <= 0) return;
  let n = raw;
  if (s.weak > 0) n = Math.floor(n * 0.75);
  if (e.vuln > 0) n = Math.floor(n * 1.5);
  const blocked = Math.min(e.block, n);
  e.block -= blocked;
  e.hp = Math.max(0, e.hp - (n - blocked));
  s.ev.push({ t: "hit", to: e.uid, n: n - blocked, blocked });
  if (e.hp <= 0) s.ev.push({ t: "die", to: e.uid });
}
function hitMe(s: State, raw: number, e?: Enemy) {
  let n = raw + (e?.str ?? 0);
  if (e && e.weak > 0) n = Math.floor(n * 0.75);
  if (s.vuln > 0) n = Math.floor(n * 1.5);
  if (s.kids) n = Math.ceil(n * 0.7);
  if (s.dmgMul && s.dmgMul !== 1) n = Math.max(1, Math.round(n * s.dmgMul));
  const blocked = Math.min(s.block, n);
  s.block -= blocked;
  s.hp = Math.max(0, s.hp - (n - blocked));
  s.ev.push({ t: "hit", to: "me", n: n - blocked, blocked });
}
const alive = (s: State) => s.enemies.filter((e) => e.hp > 0);
function checkOver(s: State) {
  if (!alive(s).length) s.over = "won";
  else if (s.hp <= 0) s.over = "lost";
}

/** 这张牌现在出不出得了 */
export function playable(s: State, c: Card): boolean {
  if (s.over) return false;
  if (c.muddle) return true;
  return def(c, s.relics).cost <= s.energy;
}
/** 这张要不要先选一个雾（单体伤害、易伤、取消），场上只剩一个就不用选 */
export function needsTarget(s: State, c: Card): boolean {
  if (c.muddle) return false;
  const d = def(c, s.relics);
  if (alive(s).length < 2) return false;
  const single = (d.fx.dmg != null && !d.fx.aoe && !(d.pos === "n" && s.pending.aoe)) || (!!d.fx.vuln && !d.fx.aoe) || !!d.fx.weak || !!d.fx.cancel || !!d.fx.ally;
  return single;
}

/** 出一张牌（target 是雾的 uid；不给就打第一个活着的） */
export function play(s: State, uid: number, target?: number): boolean {
  const i = s.hand.findIndex((c) => c.uid === uid);
  if (i < 0 || s.over) return false;
  const c = s.hand[i];
  if (c.muddle) return false; // 混词要先拼（solve）
  const d = def(c, s.relics);
  if (d.cost > s.energy) return false;
  s.energy -= d.cost;
  s.hand.splice(i, 1);
  s.playedThisTurn += 1;
  const tgt = s.enemies.find((e) => e.uid === target && e.hp > 0) ?? alive(s)[0];
  const f = d.fx, p = s.pending;

  if (d.pos === "n") {
    const base = (f.dmg ?? 0) + (p.plus ?? 0) + (s.relics.includes("golden") ? 3 : 0);
    const times = (f.hits ?? 1) * (p.times ?? 1);
    const aoe = f.aoe || p.aoe;
    let dealt = 0;
    for (let k = 0; k < times; k++) {
      for (const e of aoe ? alive(s) : tgt ? [tgt] : []) {
        const before = e.hp;
        hitEnemy(s, e, base);
        dealt += before - e.hp;
      }
    }
    const wk = (f.weak ?? 0) + (p.weak ?? 0), vu = (f.vuln ?? 0) + (p.vuln ?? 0);
    for (const e of aoe ? alive(s) : tgt ? [tgt] : []) {
      if (wk) { e.weak += wk; s.ev.push({ t: "status", to: e.uid, s: "weak", n: wk }); }
      if (vu) { e.vuln += vu; s.ev.push({ t: "status", to: e.uid, s: "vuln", n: vu }); }
    }
    let block = f.block ?? 0;
    let heal = f.heal ?? 0;
    if (p.also_block) block += Math.round(base * times * p.also_block);
    if (p.also_heal) heal += Math.max(1, Math.round(dealt * p.also_heal));
    if (block) { s.block += block; s.ev.push({ t: "block", to: "me", n: block }); }
    if (heal) { s.hp = Math.min(s.maxHp, s.hp + heal); s.ev.push({ t: "heal", n: heal }); }
    if (f.draw) drawN(s, f.draw);
    s.pending = {};
  } else {
    // 自己的效果
    if (f.dmg) for (const e of f.aoe ? alive(s) : tgt ? [tgt] : []) hitEnemy(s, e, f.dmg);
    if (f.block) { s.block += f.block; s.ev.push({ t: "block", to: "me", n: f.block }); }
    if (f.heal) { s.hp = Math.min(s.maxHp, s.hp + f.heal); s.ev.push({ t: "heal", n: f.heal }); }
    for (const e of f.aoe ? alive(s) : tgt ? [tgt] : []) {
      if (f.weak) { e.weak += f.weak; s.ev.push({ t: "status", to: e.uid, s: "weak", n: f.weak }); }
      if (f.vuln) { e.vuln += f.vuln; s.ev.push({ t: "status", to: e.uid, s: "vuln", n: f.vuln }); }
    }
    if (f.ally && tgt) { s.ev.push({ t: "ally", to: tgt.uid, n: f.ally }); hitEnemy(s, tgt, f.ally); }
    if (f.cancel && tgt && tgt.intent && (tgt.intent.dmg || tgt.intent.muddle || tgt.intent.forget)) {
      tgt.canceled = true;
      s.ev.push({ t: "cancel", to: tgt.uid });
    }
    if (f.recall && s.discard.length) {
      const j = s.discard.length - 1;
      s.hand.push(s.discard.splice(j, 1)[0]);
    }
    if (f.draw) drawN(s, f.draw);
    if (f.energy) s.energy += f.energy;
    // 留给下一个名词的修饰
    const m = d.mod;
    if (d.role === "adv") {
      p.amp = m.amp ?? 2;
    } else if (!m.keep) {
      const amp = d.pos === "adj" ? (p.amp ?? 1) : 1;
      if (m.plus) p.plus = (p.plus ?? 0) + m.plus * amp;
      if (m.times) p.times = Math.max(p.times ?? 1, m.times);
      if (m.weak) p.weak = (p.weak ?? 0) + m.weak * amp;
      if (m.vuln) p.vuln = (p.vuln ?? 0) + m.vuln * amp;
      if (m.aoe) p.aoe = true;
      if (m.also_block) p.also_block = m.also_block;
      if (m.also_heal) p.also_heal = m.also_heal;
      if (d.pos === "adj") delete p.amp;
    }
  }
  s.sentence.push({ w: d.word, pos: d.pos, role: d.role, vi: d.vi });
  if (d.exhaust || c.temp) s.exhaust.push(c);
  else s.discard.push(c);
  checkOver(s);
  return true;
}

/** 拼混词：拼对了这张变成真的词（这一场用完就没了），不花热气 */
export function solve(s: State, uid: number, answer: string): boolean {
  const i = s.hand.findIndex((c) => c.uid === uid);
  const c = s.hand[i];
  if (!c?.muddle) return false;
  if (answer.toLowerCase() !== c.muddle.target.toLowerCase()) return false;
  s.hand[i] = { uid: s.uid++, w: c.muddle.target, temp: true };
  return true;
}

function scramble(s: State, w: string): string[] {
  const a = w.split("");
  for (let k = 0; k < 6; k++) {
    shuffle(s, a);
    if (a.join("") !== w) break;
  }
  return a;
}

/** 结束回合：先说出这句话，再轮到雾 */
export function endTurn(s: State) {
  if (s.over) return;
  // 1. 句子
  const chk = check(s.sentence);
  if (chk.ok) {
    s.fullCount += 1;
    let n = 2 * chk.words;
    if (s.relics.includes("grammar")) n = Math.round(n * 1.5);
    s.ev.push({ t: "sentence", text: chk.text, n });
    if (!s.said.includes(chk.text)) s.said.push(chk.text);
    for (const e of alive(s)) hitEnemy(s, e, n);
    if (s.relics.includes("scarf") && !s.scarfUsed) {
      s.scarfUsed = true;
      s.nextDraw += 2;
    }
    if (s.relics.includes("postbox") && s.fullCount % 3 === 0) for (const e of alive(s)) hitEnemy(s, e, 10);
  }
  if (s.relics.includes("watch") && s.playedThisTurn <= 3) s.nextDraw += 2;
  checkOver(s);
  if (s.over) return;
  // 2. 手牌进弃牌堆；手里没拼的混词冻他一下
  const muddles = s.hand.filter((c) => c.muddle).length;
  if (muddles) {
    s.hp = Math.max(0, s.hp - 2 * muddles);
    s.ev.push({ t: "hit", to: "me", n: 2 * muddles });
  }
  for (const c of s.hand) (c.temp ? s.exhaust : s.discard).push(c);
  s.hand = [];
  if (s.weak > 0) s.weak -= 1;
  if (s.vuln > 0) s.vuln -= 1;
  checkOver(s);
  if (s.over) return;
  // 3. 雾的回合
  for (const e of s.enemies) {
    if (e.hp <= 0 || !e.intent) continue;
    e.block = 0;
    const it = e.intent;
    if (!e.canceled) {
      if (it.dmg) for (let k = 0; k < (it.hits ?? 1); k++) hitMe(s, it.dmg, e);
      if (it.muddle) {
        const words = [...s.draw, ...s.discard].filter((c) => !c.muddle && CARDS[c.w] && c.w.length >= 2).map((c) => c.w);
        for (let k = 0; k < it.muddle; k++) {
          const w = words.length ? words[Math.floor(rnd(s) * words.length)] : "snow";
          s.discard.push({ uid: s.uid++, w: "muddle", muddle: { target: w, letters: scramble(s, w) } });
        }
        s.ev.push({ t: "muddle", n: it.muddle });
      }
      if (it.forget) {
        const gone: string[] = [];
        for (let k = 0; k < it.forget && s.draw.length; k++) {
          const j = Math.floor(rnd(s) * s.draw.length);
          const c = s.draw.splice(j, 1)[0];
          s.exhaust.push(c);
          gone.push(c.muddle ? "?" : c.w);
        }
        if (gone.length) s.ev.push({ t: "forget", words: gone });
      }
      if (it.weakP) { s.weak += it.weakP; s.ev.push({ t: "status", to: "me", s: "weak", n: it.weakP }); }
      if (it.vulnP) { s.vuln += it.vulnP; s.ev.push({ t: "status", to: "me", s: "vuln", n: it.vulnP }); }
    }
    if (it.block) { e.block += it.block; s.ev.push({ t: "block", to: e.uid, n: it.block }); }
    if (it.str) { e.str += it.str; s.ev.push({ t: "status", to: e.uid, s: "str", n: it.str }); }
    if (it.strAll) for (const o of alive(s)) { o.str += it.strAll; s.ev.push({ t: "status", to: o.uid, s: "str", n: it.strAll }); }
    if (it.en === "GROW" || it.grow) e.grown = true;
    else e.step += 1;
    if (e.weak > 0) e.weak -= 1;
    if (e.vuln > 0) e.vuln -= 1;
    checkOver(s);
    if (s.over) return;
  }
  // 4. 下一回合
  startTurn(s);
}

/** 大家伙考的题答完了：对了它愣住（这回合的招落空）、你多 1 口热气；错了它变强 2 */
export function answerAsk(s: State, ok: boolean) {
  s.asked = (s.asked ?? 0) + 1;
  const big = alive(s).filter((e) => e.max >= 50);
  const who = big.length ? big : alive(s);
  if (ok) {
    s.right = (s.right ?? 0) + 1;
    s.energy += 1;
    for (const e of who) {
      e.canceled = true;
      s.ev.push({ t: "cancel", to: e.uid });
    }
  } else {
    for (const e of who) {
      e.str += 2;
      s.ev.push({ t: "status", to: e.uid, s: "str", n: 2 });
    }
  }
}

/** 这张牌现在出出去会造成多少（卡面上实时显示） */
export function preview(s: State, c: Card): number | null {
  const d = def(c, s.relics);
  if (d.pos !== "n" || d.fx.dmg == null) return null;
  let n = d.fx.dmg + (s.pending.plus ?? 0) + (s.relics.includes("golden") ? 3 : 0);
  if (s.weak > 0) n = Math.floor(n * 0.75);
  return n;
}
export function previewTimes(s: State, c: Card): number {
  const d = def(c, s.relics);
  return (d.fx.hits ?? 1) * (d.pos === "n" ? s.pending.times ?? 1 : 1);
}
export function intentDamage(s: State, e: Enemy): number | null {
  const it = e.intent;
  if (!it?.dmg || e.canceled) return null;
  let n = it.dmg + e.str;
  if (e.weak > 0) n = Math.floor(n * 0.75);
  if (s.vuln > 0) n = Math.floor(n * 1.5);
  if (s.kids) n = Math.ceil(n * 0.7);
  if (s.dmgMul && s.dmgMul !== 1) n = Math.max(1, Math.round(n * s.dmgMul));
  return n;
}
