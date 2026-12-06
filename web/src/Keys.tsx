import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { api, type KeysView } from "./api";
import { spring } from "./motion";
import { play } from "./sfx";

/**
 * 设置 → 钥匙：用自己的大模型 key / 知乎开放平台 Access Secret（12-06）。
 * 只给这个人自己的看山用；服务器只存、不回原文（页面上只看到末四位）；保存前先真连一下，不通不存。
 */
const NAMES: Record<string, string> = {
  deepseek: "DeepSeek",
  qwen: "通义千问",
  kimi: "Kimi",
  glm: "智谱 GLM",
  siliconflow: "硅基流动",
  openrouter: "OpenRouter",
  anthropic: "Claude",
  custom: "其他（OpenAI 兼容）",
};
const WHERE: Record<string, { url: string; tip: string }> = {
  deepseek: { url: "https://platform.deepseek.com/api_keys", tip: "注册后在「API keys」里创建，复制 sk- 开头那串。新账号充十块钱能和看山聊很久。" },
  qwen: { url: "https://bailian.console.aliyun.com/", tip: "阿里云百炼 → API-KEY 管理 → 创建。" },
  kimi: { url: "https://platform.moonshot.cn/console/api-keys", tip: "月之暗面开放平台 → API Key 管理。模型名填 moonshot-v1-8k 之类。" },
  glm: { url: "https://open.bigmodel.cn/usercenter/apikeys", tip: "智谱开放平台 → API keys。模型名填 glm-4-flash 之类。" },
  siliconflow: { url: "https://cloud.siliconflow.cn/account/ak", tip: "硅基流动 → API 密钥。模型名填 deepseek-ai/DeepSeek-V3 之类。" },
  openrouter: { url: "https://openrouter.ai/keys", tip: "OpenRouter → Keys。模型名填 openai/gpt-4o-mini 之类。" },
  anthropic: { url: "https://console.anthropic.com/settings/keys", tip: "Claude 官方接口在中国大陆和香港不可用。" },
  custom: { url: "", tip: "任何兼容 OpenAI /chat/completions 的接口：填接口地址、key 和模型名。" },
};

/** 接口报错 "409 {"detail":"…"}" → 只要中文那句 */
function detail(e: unknown): string {
  const t = e instanceof Error ? e.message : "";
  const m = t.match(/"detail"\s*:\s*"([^"]+)"/);
  return m ? m[1] : "没连上，等一下再试。";
}

export default function Keys() {
  const [v, setV] = useState<KeysView | null>(null);
  const [prov, setProv] = useState("deepseek");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [base, setBase] = useState("");
  const [zk, setZk] = useState("");
  const [busy, setBusy] = useState<"" | "llm" | "zhihu">("");
  const [msg, setMsg] = useState<{ llm?: string; zhihu?: string }>({});
  const [ok, setOk] = useState<{ llm?: boolean; zhihu?: boolean }>({});

  useEffect(() => {
    api
      .keys()
      .then((r) => {
        setV(r);
        if (r.llm?.provider) setProv(r.llm.provider);
      })
      .catch(() => {});
  }, []);
  const preset = v?.presets.find((p) => p.name === prov);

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
  return (
    <motion.div className="st-mykeys" initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.05 } } }}>
      <motion.h3 variants={row}>用自己的钥匙</motion.h3>
      <motion.p variants={row} className="st-note">
        看山说话要用大模型，读知乎要用知乎开放平台。默认用的是我们的；你也可以换成自己的。
        钥匙只存在看山的服务器上，<b>只给你这一只看山用</b>，页面上只看得到最后四位，随时可以删掉。保存前会先连一下，连不上不会存。
      </motion.p>
      {v?.today && !(v.llm && v.zhihu) && (
        <motion.p variants={row} className="st-note ks-today">
          不填也能玩：服务器每天送每个人一份，今天还剩
          {!v.llm && <b> 说话 {v.today.llm.person} 次</b>}
          {!v.llm && !v.zhihu && "、"}
          {!v.zhihu && (
            <b>
              读知乎 {v.today.zhihu.person} 次、去图书馆问直答 {v.today.zhida.person} 次
            </b>
          )}
          。用完了明天再来，或者在下面换成自己的。
        </motion.p>
      )}

      <motion.section variants={row} className="ks-card">
        <header>
          <b className="slant">大模型</b>
          <span>{v?.llm ? `正在用你的：${NAMES[v.llm.provider ?? "custom"] ?? v.llm.provider} ${v.llm.key}` : "正在用默认的"}</span>
        </header>
        <ol className="ks-steps">
          <li>
            选一家：
            <span className="ks-provs">
              {Object.keys(NAMES).map((n) => (
                <button key={n} type="button" className={`ks-prov${prov === n ? " on" : ""}`} onClick={() => setProv(n)}>
                  {NAMES[n]}
                </button>
              ))}
            </span>
          </li>
          <li>
            去拿 key：
            {WHERE[prov].url ? (
              <a href={WHERE[prov].url} target="_blank" rel="noopener noreferrer">
                {WHERE[prov].url.replace(/^https:\/\//, "").split("/")[0]}
              </a>
            ) : null}{" "}
            <small>{WHERE[prov].tip}</small>
          </li>
          <li>贴在下面，点「连一下并保存」。</li>
        </ol>
        <div className="ks-form">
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
          <input
            className="ks-in"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={preset?.model ? `模型名（不填就用 ${preset.model}）` : "模型名"}
            aria-label="模型名"
          />
          <div className="ks-acts">
            <button type="button" className="ks-go" disabled={!key.trim() || busy !== ""} onClick={() => void save("llm")}>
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
      </motion.section>

      <motion.section variants={row} className="ks-card">
        <header>
          <b className="slant">知乎开放平台</b>
          <span>{v?.zhihu ? `正在用你的：Access Secret ${v.zhihu.key}` : "正在用默认的"}</span>
        </header>
        <ol className="ks-steps">
          <li>
            打开{" "}
            <a href="https://developer.zhihu.com/profile" target="_blank" rel="noopener noreferrer">
              developer.zhihu.com
            </a>
            ，用知乎账号登录。
          </li>
          <li>「个人中心」里复制你的 Access Secret（不是 App Key）。</li>
          <li>贴在下面保存。之后热榜、搜索、直答、讲义都用你自己的免费额度，用量在「个人中心 → 用量统计」里看。</li>
        </ol>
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
      </motion.section>
      <motion.p variants={row} className="st-note">
        知乎登录（右上角）和这里的 Access Secret 是两回事：登录是让看山认得你、读你的收藏和帖子；Access Secret 决定读知乎时算谁的额度。
      </motion.p>
    </motion.div>
  );
}
