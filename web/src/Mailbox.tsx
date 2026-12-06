import { AnimatePresence, motion } from "motion/react";
import { Guide } from "./Guide";
import Loader from "./Loader";
import { FindBox, hits } from "./Find";
import { FormEvent, useEffect, useRef, useState } from "react";
import { api, type AskDraft, type AskSimilar, type Letter, type Mail } from "./api";
import { ease, lerp, popIn, spring } from "./motion";
import { speak } from "./speak";
import { play } from "./sfx";
import { login, useMe } from "./account";

/**
 * 冰屋里的信箱（世界里的东西，不是界面按钮）。
 * 有新信：小旗竖起来，信封从投信口探出头，一下一下地动。
 */
export function MailboxProp({
  unread,
  spot = true,
  height,
  left,
  bottom,
  onOpen,
}: {
  unread: number;
  /** 冰屋里同一时间只亮一个标签 */
  spot?: boolean;
  height: number;
  left: number;
  bottom: number;
  onOpen: (rect: DOMRect) => void;
}) {
  return (
    <motion.button
      type="button"
      className={`mailbox${unread ? " has-mail" : ""}${unread && spot ? " spot" : ""}`}
      style={{ height, left, bottom }}
      onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
      // 它是屋里本来就有的东西：悬停只是被光照亮一点，不跳、不晃
      whileTap={{ scale: 0.97 }}
      aria-label={unread ? `信箱，有 ${unread} 封新信` : "信箱"}
    >
      <motion.img
        src="/scene/mailflag.webp"
        className="mb-flag"
        alt=""
        draggable={false}
        initial={false}
        animate={{ rotate: unread ? 0 : 92 }}
        transition={spring.swing}
        style={{ originX: 0.2, originY: 0.96 }}
      />
      <img src="/scene/mailbox.webp" className="mb-body" alt="" draggable={false} />
      <AnimatePresence>
        {unread > 0 && (
          <motion.i
            key="peek"
            className="mb-peek"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12, transition: { duration: 0.2 } }}
            transition={{ duration: 0.3 }}
          />
        )}
      </AnimatePresence>
      <span className="mb-tag slant">{unread ? `${unread} 封新信` : "信箱"}</span>
    </motion.button>
  );
}

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};

/** 信封：按发信人分颜色的火漆印 */
function Seal({ kind }: { kind: string }) {
  return (
    <svg className={`seal ${kind}`} viewBox="-20 -20 40 40" aria-hidden>
      <path d="M0-17 5-12 12-12 12-5 17 0 12 5 12 12 5 12 0 17-5 12-12 12-12 5-17 0-12-5-12-12-5-12Z" />
      <text y="6" textAnchor="middle">{kind === "zhihu" ? "知" : kind === "kanshan" ? "山" : "雪"}</text>
    </svg>
  );
}

/**
 * 打开的信箱：镜头推进信箱以后出现。
 * 信像一手牌一样扇形摊开（参考合集里的卡牌扇面），点一封，信封原地展开成信纸（同一个 layoutId）。
 */
export function MailView({
  mail,
  onClose,
  onRead,
  onSend,
  onMail,
}: {
  mail: Mail;
  onClose: () => void;
  onRead: (id: number) => void;
  onSend: (url: string, title: string) => Promise<string | null>;
  /** 问题箱改了信箱（寄了 / 划掉了），把新的信箱交回去 */
  onMail?: (m: Mail) => void;
}) {
  const [open, setOpen] = useState<Letter | null>(null);
  // 幼幼模式：拆开的信读出来；合上就停
  useEffect(() => {
    if (document.documentElement.dataset.mode !== "toddler") return;
    if (open) speak(`${open.title}。${open.body.split("\n").join("，")}`, "zh-CN");
    else window.speechSynthesis?.cancel();
  }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // 问题箱：现在摊开的是哪一条；"自己去知乎问"之后，投进来的链接记在这一条名下
  const [ask, setAsk] = useState<AskSimilar | null>(null);
  const [askBusy, setAskBusy] = useState<number | null>(null);
  const [askFor, setAskFor] = useState<number | null>(null);
  // 提问草稿：都不是 → 看山把这条理成一个知乎提问（题目 + 描述），你改好了复制去问
  const [draft, setDraft] = useState<AskDraft | null>(null);
  const [drafting, setDrafting] = useState(false);
  const asks = mail.asks ?? [];
  const me = useMe();
  // 登录了知乎：你在知乎问的、写的自己寄过来，不用贴链接
  const linked = !!mail.zhihu.account;
  // 能不能用知乎登录（评委导览 / 演示用的是公共的那只看山，不让登）
  const canLogin = !!me?.login_ready && !me.account && !/[?&](judge|demo)=/.test(location.search);
  // 贴链接是退路：登录了只用来盯别人的问题；没登录先请他登录。点了才展开
  const [linkOpen, setLinkOpen] = useState(false);
  const showLink = linkOpen || askFor !== null || (!linked && !canLogin);

  async function openAsk(id: number) {
    setDraft(null);
    if (ask?.id === id) return setAsk(null);
    setAskBusy(id);
    try {
      setAsk(await api.askSimilar(id));
    } catch {
      setNote("知乎那边没应声，等一下再点。");
    } finally {
      setAskBusy(null);
    }
  }
  async function askDone(p: Promise<Mail>, msg: string) {
    try {
      onMail?.(await p);
      setAsk(null);
      setAskFor(null);
      setNote(msg);
    } catch (err) {
      setNote((err as Error & { detail?: string }).detail ?? "没寄出去，再试一次。");
    }
  }
  async function makeDraft(a: AskSimilar) {
    setDrafting(true);
    try {
      setDraft(await api.askDraft(a.id));
    } catch {
      setDraft({ id: a.id, text: a.text, title: a.text.replace(/[。.!！]+$/, "") + (/[？?]$/.test(a.text) ? "" : "？"), detail: "", by: "plain", ask_url: a.ask_url });
    } finally {
      setDrafting(false);
    }
  }
  function askMyself(d: AskDraft) {
    const t = d.title.trim();
    navigator.clipboard?.writeText(d.detail.trim() ? `${t}

${d.detail.trim()}` : t).catch(() => {});
    window.open(d.ask_url, "_blank", "noopener,noreferrer");
    setAsk(null);
    setDraft(null);
    if (linked) {
      // 账号连着：看山去你的知乎里按题目认，认出来就挂上，不用贴回链接
      void askDone(api.askWait(d.id, t.slice(0, 60)), "问题复制好了。在知乎问出去，看山会自己认出来。");
      return;
    }
    setTitle(t.slice(0, 60));
    setAskFor(d.id);
    setNote("问题复制好了。在知乎问出去以后，把链接贴回这里。");
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (open) setOpen(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // 信多了能找（用户 2026-11-26：东西会越积越多的地方都加搜索）
  const [q, setQ] = useState("");
  const letters = mail.letters.filter((l) => hits(q, l.sender, l.sender_note, l.title, l.body));
  const n = letters.length;
  const spread = Math.min(9, 40 / Math.max(1, n)); // 每张牌转多少度
  // 信多了（电脑 > 5 封、手机 > 3 封）：扇形叠在一起点不到，改成一排能左右滑的，滑到中间的那封就是选中的（用户 12-06）
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;
  const strip = n > (narrow ? 3 : 5);
  const fan = useRef<HTMLDivElement>(null);
  const [cur, setCur] = useState(0);
  const tick = useRef(0);
  function onStripScroll() {
    cancelAnimationFrame(tick.current);
    tick.current = requestAnimationFrame(() => {
      const el = fan.current;
      if (!el) return;
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best = 0;
      let bestD = Infinity;
      el.querySelectorAll<HTMLElement>(".envelope").forEach((e, i) => {
        const d = Math.abs(e.offsetLeft + e.offsetWidth / 2 - mid);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      setCur(best);
    });
  }
  function nudge(dir: number) {
    const el = fan.current;
    const env = el?.querySelector<HTMLElement>(".envelope");
    if (el && env) el.scrollBy({ left: dir * (env.offsetWidth + 14), behavior: "smooth" });
  }
  useEffect(() => {
    // 电脑上用滚轮也能左右翻
    const el = fan.current;
    if (!el || !strip) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [strip]);
  useEffect(() => {
    setCur(0);
    if (fan.current) fan.current.scrollLeft = 0;
  }, [q]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!url.trim() || sending) return;
    setSending(true);
    if (askFor !== null) {
      await askDone(api.askSend(askFor, url.trim(), title.trim()), "寄出去了。有人回答，就会寄到这里。");
      setSending(false);
      setUrl("");
      setTitle("");
      return;
    }
    const err = await onSend(url.trim(), title.trim());
    setSending(false);
    if (err) {
      setNote(err);
      return;
    }
    setUrl("");
    setTitle("");
    const isQ = /zhihu\.com\/question\/\d+\/?(\?|#|$)/.test(url.trim());
    setNote(!mail.zhihu.enabled ? "记下了。知乎接口接上以后，回答会寄到这里。" : isQ ? "寄出去了。有人回答，就会寄到这里。" : "投进去了。有人评论，就会寄到这里。");
  }

  return (
    <>
      <Guide id="mailbox" />
    <motion.div
      className="mailview"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.25 } }}
      transition={lerp(0.35)}
      role="dialog"
      aria-label="信箱"
    >
      <div className="mv-scrim" onClick={() => (open ? setOpen(null) : onClose())} />

      <motion.header
        className="mv-head"
        initial={{ x: "-110%" }}
        animate={{ x: 0 }}
        exit={{ x: "-110%", transition: { duration: 0.25, ease: ease.in } }}
        transition={lerp(0.45, 0.05)}
      >
        <div className="mv-band slant">
          <b>信箱</b>
          <span>{mail.unread ? `${mail.unread} 封没拆` : "都拆过了"}</span>
        </div>
        <motion.button
          type="button"
          className="close mv-close"
          onClick={onClose}
          aria-label="关上信箱"
          whileHover={{ rotate: 90 }}
          whileTap={{ scale: 0.88 }}
          transition={spring.snappy}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </motion.button>
      </motion.header>
      {mail.letters.length > 4 && !open && (
        <motion.div className="mv-find" initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring.swing, delay: 0.2 }}>
          <FindBox value={q} onChange={setQ} placeholder={`在 ${mail.letters.length} 封信里找：谁寄的、写了什么`} label="在信箱里找" />
        </motion.div>
      )}

      {/* 扇形摊开的信 */}
      {strip && !open && (
        <div className="mv-nav" aria-hidden>
          <button type="button" className="mv-nav-b" onClick={() => nudge(-1)} disabled={cur === 0} tabIndex={-1}>
            <svg viewBox="0 0 16 16" width="14" height="14"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <span className="mv-nav-n">
            <b>{cur + 1}</b> / {n} · 左右滑
          </span>
          <button type="button" className="mv-nav-b" onClick={() => nudge(1)} disabled={cur >= n - 1} tabIndex={-1}>
            <svg viewBox="0 0 16 16" width="14" height="14"><path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
      )}
      <div ref={fan} className={`mv-fan${strip ? " strip" : ""}`} onScroll={strip ? onStripScroll : undefined}>
        {n === 0 && <p className="mv-empty">{q.trim() ? `没找到"${q.trim()}"。` : "信箱是空的。"}</p>}
        {letters.map((l, i) => {
          const mid = (n - 1) / 2;
          const k = i - mid;
          const hidden = open?.id === l.id;
          const on = strip && i === cur;
          return (
            <motion.button
              key={l.id}
              type="button"
              layoutId={`letter-${l.id}`}
              className={`envelope ${l.kind}${l.read_at ? "" : " unread"}${on ? " cur" : ""}`}
              style={{ zIndex: strip ? (on ? 30 : 10) : 10 + i, visibility: hidden ? "hidden" : "visible" }}
              initial={{ opacity: 0, y: 120, rotate: 0 }}
              animate={
                strip
                  ? { opacity: 1, y: on ? -6 : 8, rotate: on ? 0 : i % 2 ? 2.5 : -2.5, x: 0, scale: on ? 1.06 : 0.94 }
                  : { opacity: 1, y: Math.abs(k) * Math.abs(k) * 6, rotate: k * spread, x: k * Math.min(130, 520 / Math.max(1, n)) }
              }
              exit={{ opacity: 0, y: 140, transition: { duration: 0.2, ease: ease.in } }}
              transition={{ ...spring.swing, delay: strip ? Math.min(i, 6) * 0.04 : 0.12 + i * 0.05 }}
              whileHover={strip ? { y: -10, transition: spring.snappy } : { y: -26, rotate: 0, scale: 1.06, zIndex: 50, transition: spring.snappy }}
              onClick={() => {
                setOpen(l);
                play("mail");
                if (!l.read_at) onRead(l.id);
              }}
            >
              <Seal kind={l.kind} />
              <span className="env-from">{l.sender}</span>
              <span className="env-note">{l.sender_note}</span>
              <span className="env-title">{l.title}</span>
              <span className="env-date">{fmtDate(l.created_at)}</span>
              {!l.read_at && <i className="env-new">新</i>}
            </motion.button>
          );
        })}
      </div>

      {/* 拆开的信：信封原地展开成信纸 */}
      <AnimatePresence>
        {open && (
          <motion.article
            key={open.id}
            layoutId={`letter-${open.id}`}
            className={`letter ${open.kind}`}
            transition={spring.morph}
            style={{ borderRadius: 4 }}
          >
            <motion.div
              className="letter-inner"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.18, duration: 0.3 } }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
            >
              <div className="letter-head">
                <Seal kind={open.kind} />
                <div>
                  <b>{open.title}</b>
                  <span>
                    {open.sender} · {open.sender_note} · {fmtDate(open.created_at)}
                  </span>
                </div>
              </div>
              <div className="letter-body">
                {open.body.split("\n").map((p, i) => (
                  <motion.p
                    key={i}
                    initial={popIn.hidden}
                    animate={popIn.shown}
                    transition={lerp(0.4, 0.25 + i * 0.06)}
                  >
                    {p || " "}
                  </motion.p>
                ))}
              </div>
              {open.kind === "zhihu" && open.url && (
                <a className="letter-link slant" href={open.url} target="_blank" rel="noreferrer">
                  {open.sender.startsWith("@") ? `去知乎看 ${open.sender} 的回答` : open.sender === "知乎上的人" ? "去知乎看是谁说的" : open.sender === "知乎" ? "去知乎看大家说了什么" : "去知乎看完整的回答，和是谁写的"}
                </a>
              )}
              <button type="button" className="letter-back" onClick={() => setOpen(null)}>
                放回信箱
              </button>
            </motion.div>
          </motion.article>
        )}
      </AnimatePresence>

      {/* 寄知乎问题 */}
      <motion.form
        className="mv-send"
        onSubmit={send}
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 0, opacity: open ? 0 : 1, pointerEvents: open ? "none" : "auto" }}
        exit={{ y: 80, opacity: 0, transition: { duration: 0.2 } }}
        transition={{ ...spring.swing, delay: 0.2 }}
      >
        {asks.length > 0 && (
          <div className="mv-asks">
            <span className="mv-asks-k">沙漏边上记下的</span>
            <div className="mv-asks-row">
              {asks.map((a, i) => (
                <motion.button
                  key={a.id}
                  type="button"
                  className={`mv-ask${ask?.id === a.id ? " on" : ""}${askFor === a.id ? " pending" : ""}`}
                  initial={{ x: 30, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  transition={{ ...spring.pop, delay: 0.3 + i * 0.06 }}
                  onClick={() => openAsk(a.id)}
                  aria-expanded={ask?.id === a.id}
                >
                  <small>{a.waiting ? "等你发出去" : `No·${i + 1}`}</small>
                  <span>{askBusy === a.id ? <Loader size="sm" tone="light" say="看山在知乎找……" /> : a.text}</span>
                </motion.button>
              ))}
            </div>
            <AnimatePresence initial={false}>
              {ask && (
                <motion.div
                  key={ask.id}
                  className="mv-similar"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0, transition: { duration: 0.2 } }}
                  transition={spring.swing}
                >
                  <p className="mv-sim-say">
                    {ask.questions.length
                      ? "看山先在知乎找了找——这些是不是你想问的？"
                      : ask.searched === false
                        ? "知乎那边这会儿没应声。先把问题理一理，待会儿再去问。"
                        : "看山在知乎找了一圈，好像还没人这么问过。"}
                  </p>
                  <ol>
                    {ask.questions.map((q) => (
                      <li key={q.url}>
                        <a href={q.url} target="_blank" rel="noreferrer" className="mv-sim-t">
                          {q.title}
                        </a>
                        {q.top && (
                          <a href={q.top.url} target="_blank" rel="noreferrer" className="mv-sim-by">
                            {q.top.author.avatar && <img src={q.top.author.avatar} alt="" referrerPolicy="no-referrer" />}
                            <b>@{q.top.author.name}</b>
                            {q.top.author.votes > 0 && <small>{q.top.author.votes} 赞同</small>}
                          </a>
                        )}
                        <button type="button" className="mv-sim-go slant" onClick={() => askDone(api.askSend(ask.id, q.url, q.title), "寄出去了。这个问题下有新回答，就会寄到这里。")}>
                          就寄这个
                        </button>
                      </li>
                    ))}
                  </ol>
                  {draft?.id === ask.id ? (
                    <motion.div className="mv-draft" initial={{ opacity: 0, y: 10, rotate: -1 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={spring.swing}>
                      <header>
                        <b className="slant">知乎提问 · 草稿</b>
                        {draft.by === "model" && <span className="ai-mark" title="题目和描述由 AI 帮你理过">AI 理过</span>}
                      </header>
                      <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={60} aria-label="问题题目，可以改" />
                      <textarea value={draft.detail} onChange={(e) => setDraft({ ...draft, detail: e.target.value })} rows={3} maxLength={400} placeholder="问题描述（可以不写）" aria-label="问题描述，可以改" />
                      <div className="mv-sim-acts">
                        <button type="button" className="mv-sim-own slant" disabled={!draft.title.trim()} onClick={() => askMyself(draft)}>
                          复制，去知乎问
                        </button>
                        <button type="button" className="mv-sim-drop" onClick={() => setDraft(null)}>
                          先不了
                        </button>
                      </div>
                    </motion.div>
                  ) : (
                    <div className="mv-sim-acts">
                      <button type="button" className="mv-sim-own slant" disabled={drafting} onClick={() => makeDraft(ask)}>
                        {drafting ? "看山在理……" : ask.questions.length ? "都不是，理成一个提问" : "理成一个提问"}
                      </button>
                      <button type="button" className="mv-sim-drop" onClick={() => askDone(api.askDrop(ask.id), "划掉了。")}>
                        不问了
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
        <div className="mv-send-head">
          <b className="slant">寄到知乎</b>
          <span>
            {linked
              ? (() => {
                  const nq = mail.zhihu.questions.length;
                  const np = mail.zhihu.posts?.length ?? 0;
                  const who = me?.account?.name ? `「${me.account.name}」` : "你";
                  return nq + np
                    ? `${who}在知乎的 ${[nq && `${nq} 个问题`, np && `${np} 篇回答和想法`].filter(Boolean).join("、")}都挂在这儿了，有人回、有人评论就寄来。`
                    : `${who}在知乎问的、写的，会自己挂到这儿，有人回、有人评论就寄来。`;
                })()
              : canLogin
                ? "用知乎账号登录，你在知乎问的、写的会自己挂到这儿，有人回、有人评论就寄来。"
                : "在知乎发一个问题、一篇文章或一条想法，把链接投进来。有人回答、有人评论，就会寄到这个信箱。"}
          </span>
          {!linked && canLogin && (
            <button type="button" className="mv-login slant" onClick={login}>
              用知乎登录
            </button>
          )}
          {!showLink && (
            <button type="button" className="mv-linkt" onClick={() => setLinkOpen(true)}>
              {linked ? "盯一个别人的问题" : "不登录，贴链接"}
            </button>
          )}
        </div>
        {linked && (mail.zhihu.posts?.some((p) => p.likes != null) ?? false) && (
          <ul className="mv-stats" aria-label="你在知乎发的">
            {mail.zhihu.posts!
              .filter((p) => p.likes != null)
              .slice(0, 8)
              .map((p, i) => (
                <motion.li key={p.url} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring.swing, delay: 0.05 * i }}>
                  <a href={p.url} target="_blank" rel="noopener noreferrer">
                    <em>{p.kind || "帖子"}</em>
                    <b>{p.title || "（没有标题）"}</b>
                  </a>
                  <span>
                    <i>赞同 {p.likes ?? 0}</i>
                    <i>评论 {p.comments ?? 0}</i>
                    <i>收藏 {p.favs ?? 0}</i>
                  </span>
                </motion.li>
              ))}
          </ul>
        )}
        <AnimatePresence initial={false}>
          {showLink && (
            <motion.div
              key="row"
              className="mv-send-row"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0, transition: { duration: 0.18 } }}
              transition={spring.swing}
            >
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={linked ? "别人的知乎问题链接" : "知乎链接：问题、回答、文章、想法都行"}
                inputMode="url"
                aria-label="知乎链接"
                autoFocus={linkOpen}
              />
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="写的是什么（可以不写）" maxLength={60} aria-label="写的是什么" />
              <motion.button type="submit" className="mv-post slant" whileTap={{ scale: 0.92 }} disabled={!url.trim() || sending}>
                {sending ? "投递中" : "投进去"}
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence mode="popLayout">
          {(note || mail.zhihu.questions.length > 0 || (mail.zhihu.posts?.length ?? 0) > 0) && (
            <motion.p key={note ?? "q"} className="mv-note" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              {note ??
                [
                  mail.zhihu.questions.length ? `${mail.zhihu.questions.length} 个问题在等回答` : "",
                  mail.zhihu.posts?.length ? `${mail.zhihu.posts.length} 条在等评论` : "",
                ]
                  .filter(Boolean)
                  .join("，") + "。"}
            </motion.p>
          )}
        </AnimatePresence>
      </motion.form>
    </motion.div>
    </>
  );
}
