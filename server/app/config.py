from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
# 部署用：`.env` 在 .gitignore 里，发布时可能不跟着源码走；这个文件放运行时配置（同样不进 git）。
# 已经在环境变量里的值优先，所以它只补缺。
load_dotenv(ROOT / "server" / "runtime.env")

# 名字 → (接口地址, 默认模型)。默认模型为空的，必须在 .env 里填 *_MODEL。
# 官方不发 agent 用的 key，所以角色模型自己接一家，再配一家备用。
PRESETS: dict[str, tuple[str, str]] = {
    "deepseek": ("https://api.deepseek.com/v1", "deepseek-chat"),
    "qwen": ("https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-plus"),
    "kimi": ("https://api.moonshot.cn/v1", "moonshot-v1-8k"),
    "glm": ("https://open.bigmodel.cn/api/paas/v4", "glm-4-flash"),  # glm-4-flash 是智谱的免费模型
    "siliconflow": ("https://api.siliconflow.cn/v1", "Qwen/Qwen2.5-7B-Instruct"),
    "openrouter": ("https://openrouter.ai/api/v1", ""),
    "anthropic": ("", "claude-opus-5-5"),  # 走官方 SDK，不走 OpenAI 兼容层
    "custom": ("", ""),
}


@dataclass(frozen=True)
class Provider:
    name: str
    kind: str  # "openai"（OpenAI 兼容）或 "anthropic"
    base_url: str
    api_key: str
    model: str

    @property
    def ready(self) -> bool:
        if self.kind == "anthropic":
            return bool(self.api_key and self.model)
        return bool(self.base_url and self.api_key and self.model)

    @property
    def label(self) -> str:
        return f"{self.name}/{self.model or '?'}"


def _env(name: str) -> str:
    return os.getenv(name, "").strip()


def _provider(prefix: str, errors: list[str]) -> Provider | None:
    name = _env(f"{prefix}_PROVIDER").lower()
    base = _env(f"{prefix}_BASE_URL").rstrip("/")
    key = _env(f"{prefix}_API_KEY")
    model = _env(f"{prefix}_MODEL")
    if not name:
        if not (base or key):
            return None
        name = "custom"  # 旧写法：只填了 BASE_URL / KEY / MODEL
    if name not in PRESETS:
        errors.append(f"{prefix}_PROVIDER={name} 不认识，可选：{'、'.join(PRESETS)}")
        return None
    default_base, default_model = PRESETS[name]
    if name == "anthropic" and not key:
        key = _env("ANTHROPIC_API_KEY")
    p = Provider(name, "anthropic" if name == "anthropic" else "openai", base or default_base, key, model or default_model)
    if not p.ready:
        missing = [k for k, v in (("API_KEY", p.api_key), ("MODEL", p.model), ("BASE_URL", p.base_url or p.kind == "anthropic")) if not v]
        if key:  # 只填了一半才算配置错误；完全没填就是没开
            errors.append(f"{prefix}（{name}）缺 {'、'.join(f'{prefix}_{m}' for m in missing)}")
        return None
    return p


class Settings:
    def __init__(self) -> None:
        self.config_errors: list[str] = []
        self.providers: list[Provider] = [
            p for p in (_provider("LLM", self.config_errors), _provider("LLM_FALLBACK", self.config_errors)) if p
        ]
        self.llm_timeout = float(_env("LLM_TIMEOUT") or 60)  # 长 JSON（汤、案子）单次就要二三十秒
        self.llm_effort = _env("LLM_EFFORT") or "low"  # 只对 Claude 生效
        self.checker_model = _env("CHECKER_MODEL") or self.llm_model
        self.checker_mode = _env("CHECKER_MODE") or "off"
        self.zhihu_secret = _env("ZHIHU_ACCESS_SECRET")
        # 知乎登录（黑客松 OAuth）：App ID / Key 在赛事页面创建项目后分配；回调地址要和登记的一字不差
        self.zhihu_oauth_app_id = _env("ZHIHU_OAUTH_APP_ID")
        self.zhihu_oauth_app_key = _env("ZHIHU_OAUTH_APP_KEY")
        self.zhihu_oauth_redirect = _env("ZHIHU_OAUTH_REDIRECT_URI")
        # 只给本地联调 / 自动测试：整条登录走假数据
        self.zhihu_oauth_mock = _env("ZHIHU_OAUTH_MOCK") == "1"
        # 线上（Linux 主机）用 live.db：从干净的演示库拷来，演示看山（id=1，评委通道）是大人模式的"小满"；
        # 本机开发（Windows）照旧 kanshan.db。显式给了 DB_PATH 就听它的。
        live = ROOT / "server" / "data" / "live.db"
        default_db = live if (os.name != "nt" and live.exists()) else ROOT / "server" / "data" / "kanshan.db"
        self.db_path = Path(_env("DB_PATH") or str(default_db))
        self.packs_dir = ROOT / "packs"
        # 部署时前端产物要跟着源码走：`web/dist` 会被当成构建产物跳过，
        # 所以发布前把 dist 拷到 `server/static`（`tools/pack_static.py` 干这个），有就用它。
        self.web_dist = next((p for p in (ROOT / "server" / "static", ROOT / "web" / "dist") if p.exists()),
                             ROOT / "web" / "dist")

    @property
    def llm_model(self) -> str:
        return self.providers[0].model if self.providers else ""

    @property
    def use_mock(self) -> bool:
        return not self.providers


settings = Settings()
