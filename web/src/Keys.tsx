import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type KeysView } from "./api";
import { spring } from "./motion";
import { play } from "./sfx";

/**
 * 设置 → 钥匙：用自己的大模型 key / 知乎开放平台 Access Secret（12-06）。
 * 只给这个人自己的看山用；服务器只存、不回原文（页面上只看到末四位）；保存前先真连一下，不通不存。
 * 贴上 key 就自动拉这家能用的模型（拉不到给常用的），点一下就选好，不用自己记模型名。
 */
type Prov = { id: string; name: string; badge?: string; url: string; site: string; steps: string[]; note?: string };

// 有免费模型的排前面
const PROVS: Prov[] = [
  {
    id: "glm",
    name: "智谱 GLM",
    badge: "有免费的",
    url: "https://open.bigmodel.cn/usercenter/apikeys",
    site: "open.bigmodel.cn",
    steps: ["用手机号注册、登录，按提示做一下实名认证。", "右上角头像 →「API Keys」→「添加新的 API Key」，起个名字。", "复制生成的那一串，贴到下面。"],
    note: "glm-4-flash 不要钱，平时和看山聊天够用。",
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    badge: "有免费的",
    url: "https://cloud.siliconflow.cn/account/ak",
    site: "cloud.siliconflow.cn",
    steps: ["用手机号注册、登录。", "左边「API 密钥」→「新建 API 密钥」。", "复制 sk- 开头那串，贴到下面。"],
    note: "模型后面标着「免费」的不花钱。",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    badge: "便宜",
    url: "https://platform.deepseek.com/api_keys",
    site: "platform.deepseek.com",
    steps: ["注册、登录。", "左边「API keys」→「创建 API key」，复制 sk- 开头那串（只显示这一次）。", "在「充值」里充几块钱，够聊很久。"],
  },
  {
    id: "qwen",
    name: "通义千问",
    url: "https://bailian.console.aliyun.com/",
    site: "bailian.console.aliyun.com",
    steps: ["用阿里云账号登录，开通「百炼」。", "右上角「API-KEY」→「创建 API-KEY」。", "复制 sk- 开头那串。"],
  },
  {
    id: "kimi",
    name: "Kimi",
    url: "https://platform.moonshot.cn/console/api-keys",
    site: "platform.moonshot.cn",
    steps: ["注册、登录。", "「API Key 管理」→「新建」。", "复制 sk- 开头那串。"],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    badge: "有免费的",
    url: "https://openrouter.ai/keys",
    site: "openrouter.ai",
    steps: ["注册、登录（这是海外网站）。", "「Keys」→「Create Key」。", "复制 sk-or- 开头那串。"],
    note: "名字带 :free 的模型不花钱。",
  },
  {
    id: "anthropic",
    name: "Claude",
    url: "https://console.anthropic.com/settings/keys",
    site: "console.anthropic.com",
    steps: ["注册、登录。", "「API Keys」→「Create Key」。", "复制 sk-ant- 开头那串。"],
    note: "Claude 官方接口在中国大陆和香港用不了。",
  },
  {
    id: "custom",
    name: "其他",
    url: "",
    site: "",
    steps: ["任何兼容 OpenAI 的接口都行：先填接口地址（一般以 /v1 结尾）。", "再贴 key。模型能拉就拉，拉不到就自己填名字。"],
  },
];
const BY_ID = Object.fromEntries(PROVS.map((p) => [p.id, p]));

type Model = { id: string; tag: string };

/** 接口报错 "409 {"detail":"…"}" → 只要中文那句 */
function detail(e: unknown): string {
  const t = e instanceof Error ? e.message : "";
  const m = t.match(/"detail"\s*:\s*"([^"]+)"/);
  return m ? m[1] : "没连上，等一下再试。";
}

export default function Keys() {
  const [v, setV] = useState<KeysView | null>(null);
  const [prov, setProv] = useState("glm");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [base, setBase] = useState("");
  const [zk, setZk] = useState("");
  const [busy, setBusy] = useState<"" | "llm" | "zhihu">("");
  const [msg, setMsg] = useState<{ llm?: string; zhihu?: string }>({});
  const [ok, setOk] = useState<{ llm?: boolean; zhihu?: boolean }>({});
  const [models, setModels] = useState<Model[]>([]);
  const [mState, setMState] = useState<"" | "loading" | "live" | "common" | "bad">("");
  const [mNote, setMNote] = useState("");
  const [q, setQ] = useState("");
  const asked = useRef(0);

  useEffect(() => {
    api
      .keys()
      .then((r) => {
        setV(r);
        if (r.llm?.provider && BY_ID[r.llm.provider]) setProv(r.llm.provider);
      })
      .catch(() => {});
  }, []);

  // 换了家 / 贴了 key：自动拉模型（贴完停半秒再拉）
  useEffect(() => {
    const k = key.trim();
    if (prov === "custom" && !/^https:\/\//.test(base.trim())) {
      setModels([]);
      setMState("");
      return;
    }
    const n = ++asked.current;
    const t = setTimeout(
      () => {
        setMState("loading");
        api
          .keysModels({ provider: prov, key: k, base: base.trim() })
          .then((r) => {
            if (n !== asked.current) return;
            setModels(r.models);
            setMState(r.live ? "live" : "common");
            setMNote(k.length >= 16 ? r.note ?? "" : "");
            setModel((m) => (m && r.models.some((x) => x.id === m) ? m : (r.models[0]?.id ?? "")));
          })
          .catch((e) => {
            if (n !== asked.current) return;
            setMState("bad");
            setMNote(detail(e));
          });
      },
      k.length >= 16 ? 500 : 0,
    );
    return () => clearTimeout(t);
  }, [prov, key, base]);

  const p = BY_ID[prov];
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? models.filter((m) => m.id.toLowerCase().includes(s)) : models;
    return list.slice(0, s ? 60 : 12);
  }, [models, q]);

  async function save(what: "llm" | "zhihu") {
    setBusy(what);
    setMsg((m) => ({ ...m, [what]: "在连……" }));
    try {
      const body: Record<string, string> =
        what === "llm"
          ? { llm_provider: prov, llm_key: key.trim(), llm_model: model.trim(), llm_base: prov === "custom" ? base.trim() : "" }
          : { zhihu_secret: zk.trim() };
      const r = await api.keysSave(body);
      setV(r);
      setOk((o) => ({ ...o, [what]: true }));
      setMsg((m) => ({
        ...m,
        [what]: what === "llm" ? `连上了：${r.checked?.llm ?? ""}。以后看山用你的 key 说话。` : `连上了。以后知乎热榜、搜索、直答都记在你自己的额度上。`,
      }));
      if (what === "llm") setKey("");
      else setZk("");
      play("unlock");
    } catch (e: unknown) {
      setOk((o) => ({ ...o, [what]: false }));
      setMsg((m) => ({ ...m, [what]: detail(e) }));
      play("wrong");
    } finally {
      setBusy("");
    }
  }
  async function drop(what: "llm" | "zhihu") {
    const r = await api.keysDelete(what).catch(() => null);
    if (r) setV(r);
    setOk((o) => ({ ...o, [what]: undefined }));
    setMsg((m) => ({ ...m, [what]: "删掉了，换回默认的。" }));
    play("close");
  }

  const row = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0, transition: spring.swing } };
  const keyReady = key.trim().length >= 8 && model.trim() && (prov !== "custom" || base.trim());
  return (
    <motion.div className="st-mykeys" initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.05 } } }}>
      <motion.h3 variants={row}>用自己的钥匙</motion.h3>
      <motion.p variants={row} className="st-note">
        看山说话要用大模型，读知乎要用知乎开放平台。默认用的是我们的；换成你自己的，就不受每天的份数限制。
        钥匙只存在看山的服务器上，<b>只给你这一只看山用</b>，页面上只看得到最后四位，随时可以删掉。
      </motion.p>
      {v?.today && !(v.llm && v.zhihu) && (
        <motion.p variants={row} className="st-note ks-today">
          不填也能玩：每个人每天有一份，今天还剩
          {!v.llm && <b> 说话 {v.today.llm.person} 次</b>}
          {!v.llm && !v.zhihu && "、"}
          {!v.zhihu && (
            <b>
              读知乎 {v.today.zhihu.person} 次、去图书馆问直答 {v.today.zhida.person} 次
            </b>
          )}
          。
        </motion.p>
      )}

      <motion.section variants={row} className="ks-card">
        <header>
          <b className="slant">大模型</b>
          <span>{v?.llm ? `正在用你的：${BY_ID[v.llm.provider ?? "custom"]?.name ?? v.llm.provider} ${v.llm.model ?? ""} ${v.llm.key}` : "正在用默认的"}</span>
        </header>

        <div className="ks-step">
          <i>1</i>
          <div>
            <p className="ks-h">选一家</p>
            <div className="ks-provs">
              {PROVS.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className={`ks-prov${prov === x.id ? " on" : ""}`}
                  onClick={() => {
                    setProv(x.id);
                    setModel("");
                    setQ("");
                  }}
                >
                  {x.name}
                  {x.badge && <em>{x.badge}</em>}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="ks-step">
          <i>2</i>
          <div>
            <p className="ks-h">
              拿 key
              {p.url && (
                <a className="ks-open" href={p.url} target="_blank" rel="noopener noreferrer">
                  打开 {p.site}
                </a>
              )}
            </p>
            <AnimatePresence mode="wait">
              <motion.ol key={prov} className="ks-guide" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.18 }}>
                {p.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </motion.ol>
            </AnimatePresence>
            {p.note && <p className="ks-tip">{p.note}</p>}
          </div>
        </div>

        <div className="ks-step">
          <i>3</i>
          <div className="ks-form">
            <p className="ks-h">贴在这里</p>
            {prov === "custom" && (
              <input className="ks-in" value={base} onChange={(e) => setBase(e.target.value)} placeholder="接口地址，例如 https://xxx/v1" aria-label="接口地址" />
            )}
            <input
              className="ks-in"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={v?.llm ? `已保存 ${v.llm.key}，要换就贴新的` : "API key"}
              aria-label="大模型 API key"
            />
          </div>
        </div>

        <div className="ks-step">
          <i>4</i>
          <div className="ks-form">
            <p className="ks-h">
              选模型
              <small>
                {mState === "loading"
                  ? "在拉这家的模型……"
                  : mState === "live"
                    ? `这家现在有 ${models.length} 个能用`
                    : mState === "common"
                      ? key.trim().length >= 16
                        ? mNote || "先给你常用的"
                        : "贴上 key 会拉这家全部的；先列常用的"
                      : ""}
              </small>
            </p>
            {mState === "bad" && <p className="ks-msg bad">{mNote}</p>}
            {models.length > 12 && (
              <input className="ks-in ks-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`在 ${models.length} 个里找，例如 free、qwen`} aria-label="找模型" />
            )}
            <div className="ks-models" role="listbox" aria-label="模型">
              {shown.map((m) => (
                <button key={m.id} type="button" role="option" aria-selected={model === m.id} className={`ks-model${model === m.id ? " on" : ""}`} onClick={() => setModel(m.id)}>
                  {m.id}
                  {m.tag && <em className={m.tag === "免费" ? "free" : ""}>{m.tag}</em>}
                </button>
              ))}
            </div>
            <input className="ks-in" value={model} onChange={(e) => setModel(e.target.value)} placeholder="都不是？在这里填模型名" aria-label="模型名" />
            <div className="ks-acts">
              <button type="button" className="ks-go" disabled={!keyReady || busy !== ""} onClick={() => void save("llm")}>
                {busy === "llm" ? "在连……" : "连一下并保存"}
              </button>
              {v?.llm && (
                <button type="button" className="ks-del" onClick={() => void drop("llm")}>
                  删掉，用默认的
                </button>
              )}
            </div>
            {msg.llm && <p className={`ks-msg${ok.llm === false ? " bad" : ""}`}>{msg.llm}</p>}
          </div>
        </div>
      </motion.section>

      <motion.section variants={row} className="ks-card">
        <header>
          <b className="slant">知乎开放平台</b>
          <span>{v?.zhihu ? `正在用你的：Access Secret ${v.zhihu.key}` : "正在用默认的"}</span>
        </header>
        <div className="ks-step">
          <i>1</i>
          <div>
            <p className="ks-h">
              拿 Access Secret
              <a className="ks-open" href="https://developer.zhihu.com/profile" target="_blank" rel="noopener noreferrer">
                打开 developer.zhihu.com
              </a>
            </p>
            <ol className="ks-guide">
              <li>用知乎账号登录。</li>
              <li>「个人中心」里复制 Access Secret（不是 App Key）。</li>
            </ol>
            <p className="ks-tip">之后热榜、搜索、直答、讲义都用你自己的免费额度，用量在「个人中心 → 用量统计」里看。</p>
          </div>
        </div>
        <div className="ks-step">
          <i>2</i>
          <div className="ks-form">
            <input
              className="ks-in"
              type="password"
              autoComplete="off"
              value={zk}
              onChange={(e) => setZk(e.target.value)}
              placeholder={v?.zhihu ? `已保存 ${v.zhihu.key}，要换就贴新的` : "Access Secret"}
              aria-label="知乎 Access Secret"
            />
            <div className="ks-acts">
              <button type="button" className="ks-go" disabled={!zk.trim() || busy !== ""} onClick={() => void save("zhihu")}>
                {busy === "zhihu" ? "在连……" : "连一下并保存"}
              </button>
              {v?.zhihu && (
                <button type="button" className="ks-del" onClick={() => void drop("zhihu")}>
                  删掉，用默认的
                </button>
              )}
            </div>
            {msg.zhihu && <p className={`ks-msg${ok.zhihu === false ? " bad" : ""}`}>{msg.zhihu}</p>}
          </div>
        </div>
      </motion.section>
      <motion.p variants={row} className="st-note">
        知乎登录（右上角）和这里的 Access Secret 是两回事：登录是让看山认得你、读你的收藏和帖子；Access Secret 决定读知乎时算谁的额度。
      </motion.p>
    </motion.div>
  );
}
