import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { spring } from "./motion";
import { play } from "./sfx";
import "./judge.css";

/**
 * 评委 3 分钟通道（?judge=1；STRATEGY 第二节第 2 条，PLAN E 项）。
 * 一张能收起的导览卡（右上角）：01 / 13 计数、这一步做什么、对应哪一项评分、‹ ›。
 * 这一步要点的东西，在画面里画一圈会呼吸的环（按选择器找，找不到就不画）——不替评委点，只告诉他点哪。
 * 最后一步是证据页（?evidence=1，新标签打开）。步数记在 sessionStorage：刷新不丢。
 */

type Step = { title: string; text: string; /** 手机上换成这句（说手指不说鼠标） */ touch?: string; score: string; target?: string; link?: { href: string; label: string } };

const STEPS: Step[] = [
  {
    title: "从冰洞穿进去",
    text: "这是主界面：冰层下的海，鼠标划过有涟漪。点「冰屋」（或按回车），冰洞张开，看山飞进去——全程没有硬切。",
    touch: "这是主界面：冰层下的海，手指划过有涟漪。点「冰屋」，冰洞张开，看山飞进去——全程没有硬切。",
    score: "体验设计 10",
  },
  {
    title: "第 N 天：他睡一觉长大",
    text: "每天第一次打开是一整屏「第 N 天」。他是睡一觉长大的：天数和学会的东西够了，第二天早上身高尺往上涨，换一个阶段。正常要等好多天，这里直接放长高那一天。进冰屋以后点他本人：摸摸头、喂一条鱼、陪他玩，攒亲密度，越亲他说的话越不一样。鱼和玩具在闯关、雾海、冰窟、冰钓里每玩一次都能攒。也可以直接打字和他聊：他会陪你一起想，卡住了给你带路。",
    score: "体验设计 · 养成",
    link: { href: "?demo=1&day=grow", label: "看他长高的那一天" },
  },
  {
    title: "他讲错，你讲给他听",
    text: "点墙上的远征地图 → 第一站 → 出发。看山先讲错一个现象；你从三张说法卡里挑能让他听懂的。挑错了，他会说哪里说不通——AI 是学生，不是老师。",
    score: "AI 场景价值 40 · 反向费曼",
    target: ".wallmap",
  },
  {
    title: "卡住了？他去图书馆",
    text: "讲课时先要一次「提示」，再点「去图书馆问问」：看山去问知乎直答，带回一张借书条，落款 @写过这件事的答主。书还是要你讲给他听。",
    score: "AI 场景价值 · 知乎直答",
    target: ".tc-lib-btn, .tc-hint-btn",
  },
  {
    title: "今天的报纸",
    text: "看山脚边那份报纸：今天知乎热榜三条 + @答主的回答节选。他把第一条读歪了，你从三张卡里挑出它真正在说什么。",
    score: "知乎融合 · 热榜 / 搜索",
    target: ".paper-prop",
  },
  {
    title: "冰钓：钓上来的是真问题",
    text: "冰钓桶：冰洞里钓上来的是知乎上的真问题，答主一律 @ 出来、链回原文。鱼饵是你的兴趣。",
    score: "知乎融合 · 体验",
    target: ".bucket",
  },
  {
    title: "汤锅：自动生成的推理",
    text: "北极熊的汤锅：科学汤（出处 @答主）、推理汤（反转），「第二道菜」是极夜推理——模型现场写案子，再自己不看答案破一遍才端上来。也能导入你自己的剧本。",
    score: "创新 25 · 生成 + 自检",
    target: ".soup-prop",
  },
  {
    title: "他的本子：教过我的人",
    text: "冰架上的本子：他学会的每一课、你的原话；最后一页「教过我的人」——第一个永远是你，后面是知乎上把这件事讲得最好的答主。",
    score: "知乎融合 · 记忆",
    target: ".shelf",
  },
  {
    title: "他脑子里",
    text: "点看山头顶的心里话泡泡，泡泡撑成整屏：课、词、人、关于你的事连成一张网，时间轴从第 1 天长到今天。冰晶发灰的是快忘了的；不想让他记着的，点开能让他忘掉。",
    score: "创新 25 · 记忆可见、可删",
    target: ".thought.can-open",
  },
  {
    title: "过三周，他开始忘",
    text: "右上角设置 → 记录 →「演示 · 时间往后拨」选「过了三周」。他会按遗忘曲线（FSRS）忘掉一部分，回来要你再讲一遍——不是背答案的机器。",
    score: "创新 25 · 遗忘曲线",
    target: "[aria-label='设置']",
  },
  {
    title: "问题街：出门散步",
    text: "左上角回主界面，选「问题街」。看山在一条没有尽头的街上走，路上的小动物举着知乎上的真帖子（署名照登、链回原文），他对感兴趣的会停下来想一想。天色跟着你电脑的钟点走。",
    score: "知乎融合 · 热榜 / 按兴趣搜",
    target: ".to-menu",
  },
  {
    title: "雾海：拿单词当牌打",
    text: "主界面的「雾海」是一局一局的肉鸽牌战：英语单词就是牌，名词打雾、动词形容词加效果，拼成一句话还有额外伤害。新词要先教会看山才进他的牌堆。",
    score: "体验设计 · 学习玩法",
  },
  {
    title: "证据：做完了多少",
    text: "人设回归（120 条用例）、记忆一年模拟、内容规模——全部从代码和报告里现算，不写形容词。",
    score: "完成度 25",
    link: { href: "?evidence=1", label: "打开证据页" },
  },
];

const KEY = "ks-judge-step";

export default function JudgeTour({ corner = false }: { corner?: boolean }) {
  const [i, setI] = useState(() => {
    try {
      return Math.min(STEPS.length - 1, Math.max(0, Number(sessionStorage.getItem(KEY) ?? 0)));
    } catch {
      return 0;
    }
  });
  // 手机上默认收成一条（展开会盖住半屏）
  const [open, setOpen] = useState(() => window.innerWidth >= 600);
  const [ring, setRing] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const s = STEPS[i];

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, String(i));
    } catch {
      /* 刷新会回到第一步，不影响用 */
    }
  }, [i]);

  // 找这一步要点的东西：每半秒量一次（场景镜头会动、东西会被碰撞布局挪）
  useEffect(() => {
    if (!s.target) {
      setRing(null);
      return;
    }
    const find = () => {
      const el = [...document.querySelectorAll<HTMLElement>(s.target!)].find((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
      });
      if (!el) return setRing(null);
      const r = el.getBoundingClientRect();
      setRing({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height });
    };
    find();
    const iv = setInterval(find, 500);
    return () => clearInterval(iv);
  }, [s.target]);

  // 环圈住的东西被说明卡压着（手机上卡片占了上半屏，墙上的地图、冰架正好在底下）：卡片挪到环的上面或下面
  const card = useRef<HTMLElement>(null);
  const [dodge, setDodge] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = card.current;
    if (!ring || !el) return setDodge(null);
    const size = Math.max(ring.w, ring.h) + 26;
    const rt = ring.y - size / 2, rb = ring.y + size / 2, rl = ring.x - size / 2, rr = ring.x + size / 2;
    // 按卡片原来的位置判断（挪过以后再量会来回跳）
    const was = el.style.top;
    el.style.top = "";
    const c = el.getBoundingClientRect();
    el.style.top = was;
    const hit = rl < c.right && rr > c.left && rt < c.bottom && rb > c.top;
    if (!hit) return setDodge(null);
    const below = rb + 14, above = rt - 14 - c.height;
    // 底下留出对话框和输入框
    if (below + c.height < innerHeight - 190) setDodge(below);
    else if (above > 8) setDodge(above);
    else setDodge(null);
  }, [ring, open, i]);

  function go(d: number) {
    const n = Math.min(STEPS.length - 1, Math.max(0, i + d));
    if (n === i) return;
    play("tap");
    setI(n);
    setOpen(true);
  }

  return (
    <>
      <AnimatePresence>
        {ring && (
          <motion.div
            key={`ring-${i}`}
            className="jt-ring"
            aria-hidden
            initial={{ opacity: 0, scale: 1.6 }}
            animate={{ opacity: 1, scale: 1, left: ring.x, top: ring.y, width: Math.max(ring.w, ring.h) + 26, height: Math.max(ring.w, ring.h) + 26 }}
            exit={{ opacity: 0 }}
            transition={spring.soft}
          >
            <i />
          </motion.div>
        )}
      </AnimatePresence>
      <motion.aside ref={card} className={`jt${open ? "" : " folded"}${corner ? " corner" : ""}`} style={dodge != null && !corner ? { top: dodge } : undefined} layout transition={spring.swing} aria-label="评委导览">
        <button type="button" className="jt-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <b className="slant">评委导览</b>
          <span className="jt-n">
            <em>{String(i + 1).padStart(2, "0")}</em>/{String(STEPS.length).padStart(2, "0")}
          </span>
          <small>{open ? "收起" : "展开"}</small>
        </button>
        <AnimatePresence initial={false} mode="wait">
          {open && (
            <motion.div key={i} className="jt-body" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.12 } }} transition={spring.swing}>
              <h3>{s.title}</h3>
              <p>{s.touch && matchMedia("(pointer: coarse)").matches ? s.touch : s.text}</p>
              <span className="jt-score">{s.score}</span>
              {s.link && (
                <a className="jt-link slant" href={s.link.href} target="_blank" rel="noopener noreferrer">
                  {s.link.label}
                </a>
              )}
              <div className="jt-nav">
                <button type="button" onClick={() => go(-1)} disabled={i === 0} aria-label="上一步">
                  ‹
                </button>
                <div className="jt-dots" aria-hidden>
                  {STEPS.map((_, k) => (
                    <i key={k} className={k === i ? "on" : k < i ? "done" : ""} />
                  ))}
                </div>
                <button type="button" onClick={() => go(1)} disabled={i === STEPS.length - 1} aria-label="下一步">
                  ›
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.aside>
    </>
  );
}
