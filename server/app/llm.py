"""模型网关：主力 + 备用两家，主力超时 / 限流 / 报错时自动换备用。

- OpenAI 兼容接口（DeepSeek、通义、Kimi、智谱、硅基流动、OpenRouter、自定义）用 httpx 直接调。
- Claude 用官方 anthropic SDK 调 Messages API。
没配任何一家时由调用方走 mock。
"""
from __future__ import annotations

import asyncio
import json
import re

import httpx

from .config import Provider, settings


class LLMError(RuntimeError):
    pass


class QuotaOut(LLMError):
    """服务器的模型今天给这个人（或全站）的免费额度用完了；各处的兜底照常接住"""


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.S)
_OBJ = re.compile(r"\{.*\}", re.S)


def parse_json(text: str) -> dict:
    text = _FENCE.sub("", text.strip())
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = _OBJ.search(text)
        if not m:
            raise LLMError(f"模型没有返回 JSON：{text[:200]}")
        try:
            return json.loads(m.group(0))
        except json.JSONDecodeError as e:
            raise LLMError(f"JSON 解析失败：{e}；原文：{text[:200]}") from e


# ---------- OpenAI 兼容 ----------

async def _openai(p: Provider, messages: list[dict], model: str, temperature: float, max_tokens: int) -> str:
    url = f"{p.base_url}/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    headers = {"Authorization": f"Bearer {p.api_key}"}
    # 网络抖动、限流、服务端 5xx：等一下再试，最多再试 2 次（0.8 秒、2 秒）
    r = None
    for wait in (0.0, 0.8, 2.0):
        if wait:
            await asyncio.sleep(wait)
        try:
            async with httpx.AsyncClient(timeout=settings.llm_timeout) as client:
                r = await client.post(url, json=payload, headers=headers)
                if r.status_code == 400 and "response_format" in r.text:
                    # 有的平台不支持 json_object，去掉再试一次
                    payload.pop("response_format")
                    r = await client.post(url, json=payload, headers=headers)
        except httpx.TimeoutException as e:
            raise LLMError(f"{p.label} 超时") from e  # 超时不重试，直接交给备用那家
        except httpx.HTTPError as e:
            if wait == 2.0:
                raise LLMError(f"{p.label} 连不上：{type(e).__name__}") from e
            continue
        if r.status_code in (429, 500, 502, 503, 504) and wait != 2.0:
            continue
        break
    assert r is not None
    if r.status_code >= 400:
        raise LLMError(f"{p.label} 返回 {r.status_code}：{r.text[:300]}")
    try:
        return r.json()["choices"][0]["message"]["content"] or ""
    except (KeyError, IndexError, TypeError, ValueError) as e:
        raise LLMError(f"{p.label} 返回格式不对：{r.text[:200]}") from e


# ---------- Claude（官方 SDK） ----------

# 支持服务端拒答兜底（fallbacks="default"）的模型
_CLAUDE_FALLBACK_OK = {"claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"}
_claude_clients: dict[Provider, object] = {}


def _claude_client(p: Provider):
    import anthropic

    if p not in _claude_clients:
        _claude_clients[p] = anthropic.AsyncAnthropic(
            api_key=p.api_key,
            base_url=p.base_url or None,
            timeout=settings.llm_timeout,
            max_retries=1,  # 失败了交给备用那家，不在这里久等
        )
    return _claude_clients[p]


def _split_for_claude(messages: list[dict]) -> tuple[str, list[dict]]:
    """开头的 system 合并进顶层 system；后面的 system（重写反馈）保留为对话中的 system 消息。"""
    system, rest = [], []
    for m in messages:
        if m["role"] == "system" and not rest:
            system.append(m["content"])
        else:
            rest.append({"role": m["role"], "content": m["content"]})
    while rest and rest[0]["role"] != "user":
        rest.pop(0)
    return "\n\n".join(system), rest


def _fold_system(rest: list[dict]) -> list[dict]:
    """给不支持对话中 system 消息的旧模型用：把它并进前一条用户消息。"""
    out: list[dict] = []
    for m in rest:
        if m["role"] == "system" and out and out[-1]["role"] == "user":
            out[-1] = {"role": "user", "content": f"{out[-1]['content']}\n\n（系统提示：{m['content']}）"}
        elif m["role"] != "system":
            out.append(m)
    return out


async def _claude(p: Provider, messages: list[dict], model: str, max_tokens: int) -> str:
    import anthropic

    client = _claude_client(p)
    system, rest = _split_for_claude(messages)
    # 新模型思考关不掉，max_tokens 要给思考留空间；不传 temperature（新模型会 400）
    kw: dict = {"model": model, "max_tokens": max(max_tokens, 4000), "system": system, "messages": rest}
    if settings.llm_effort:
        kw["output_config"] = {"effort": settings.llm_effort}

    async def call(kwargs: dict):
        if model in _CLAUDE_FALLBACK_OK:
            return await client.beta.messages.create(
                **kwargs, betas=["server-side-fallback-2026-07-01"], fallbacks="default"
            )
        return await client.messages.create(**kwargs)

    try:
        try:
            resp = await call(kw)
        except anthropic.BadRequestError as e:
            if "role 'system'" not in str(e.message):
                raise
            resp = await call({**kw, "messages": _fold_system(rest)})
    except anthropic.BadRequestError as e:
        raise LLMError(f"{p.label} 请求被拒（400）：{e.message[:200]}") from e
    except anthropic.AuthenticationError as e:
        raise LLMError(f"{p.label} key 无效") from e
    except anthropic.PermissionDeniedError as e:
        raise LLMError(f"{p.label} 没有权限（可能是所在地区不支持）") from e
    except anthropic.RateLimitError as e:
        raise LLMError(f"{p.label} 限流了") from e
    except anthropic.APIStatusError as e:
        raise LLMError(f"{p.label} 返回 {e.status_code}：{str(e.message)[:200]}") from e
    except anthropic.APIConnectionError as e:
        raise LLMError(f"{p.label} 连不上：{type(e).__name__}") from e

    if resp.stop_reason == "refusal":
        raise LLMError(f"{p.label} 拒绝回答")
    return "".join(b.text for b in resp.content if b.type == "text")


# ---------- 对外 ----------

async def _call(p: Provider, messages: list[dict], model: str, temperature: float, max_tokens: int) -> str:
    if p.kind == "anthropic":
        return await _claude(p, messages, model, max_tokens)
    return await _openai(p, messages, model, temperature, max_tokens)


async def chat_json_ex(
    messages: list[dict],
    *,
    model: str | None = None,
    temperature: float = 0.8,
    max_tokens: int = 600,
) -> tuple[dict, str]:
    """按顺序试主力、备用；返回 (解析好的 JSON, 实际回答的 "厂商/模型")。"""
    from . import quota, userkeys

    own = userkeys.providers()
    provs = own or settings.providers
    if not provs:
        raise LLMError("没有配置模型")
    pub = None
    if not own:
        # 大众：配了给大众用的模型（免费的那种）就先用它，主力（花钱的）垫底
        pub = quota.public_provider() if quota.is_public() else None
        if pub:
            provs = [pub, *settings.providers]
    if not own:  # 花的是服务器的：先扣今天的免费额度
        try:
            quota.take("llm")
        except quota.Out:
            raise QuotaOut("今天的免费额度用完了") from None
    errors: list[str] = []
    for i, p in enumerate(provs):
        m = (model if i == 0 and model and not pub else None) or p.model
        try:
            text = await _call(p, messages, m, temperature, max_tokens)
        except LLMError as e:
            errors.append(str(e))
            continue
        return parse_json(text), f"{p.name}/{m}"
    raise LLMError("；".join(errors))


async def chat_json(messages: list[dict], **kw) -> dict:
    data, _ = await chat_json_ex(messages, **kw)
    return data


def not_longest(opts: list[dict], slack: int = 3) -> bool:
    """选择题去偏：对的那个不能比最长的错项还长出 slack 个字以上（不然挑最长的就能蒙对）"""
    ok = [len(str(o.get("t", ""))) for o in opts if o.get("ok") is True]
    bad = [len(str(o.get("t", ""))) for o in opts if o.get("ok") is not True]
    return bool(ok and bad) and ok[0] <= max(bad) + slack


def using_mock() -> bool:
    """这次请求没有可用的模型（服务器没配、用户也没填）"""
    from . import userkeys

    return not (userkeys.providers() or settings.providers)
