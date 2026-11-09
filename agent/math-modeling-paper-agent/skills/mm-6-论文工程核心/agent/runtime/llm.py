"""OpenAI 兼容 Chat Completions 客户端。

仅依赖 urllib，兼容 DeepSeek / 通义千问 / Kimi / vLLM / Ollama 等提供
/chat/completions 的服务。API Key 只从环境变量或运行配置读取，不写入日志。
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from .artifacts import atomic_write_json, now_iso, sleep_backoff
from .config import ModelConfig
from .errors import LLMError


class OpenAICompatibleClient:
    def __init__(self, config: ModelConfig, log_dir: str | Path | None = None):
        self.config = config
        self.log_dir = Path(log_dir) if log_dir else None
        self._counter = 0

    @property
    def endpoint(self) -> str:
        return self.config.base_url.rstrip("/") + "/chat/completions"

    def _payload(self, messages: list[dict], json_mode: bool) -> dict:
        payload: dict[str, Any] = {
            "model": self.config.model,
            "messages": messages,
            "temperature": self.config.temperature,
            "max_tokens": self.config.max_tokens,
            "stream": False,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        return payload

    def _log(self, record: dict) -> None:
        if not self.log_dir:
            return
        self._counter += 1
        path = self.log_dir / f"{int(time.time())}-{self._counter:03d}.json"
        atomic_write_json(path, record)

    def chat(self, messages: list[dict], *, json_mode: bool | None = None) -> str:
        if not self.config.api_key:
            raise LLMError(
                "未配置 API Key。设置环境变量 MM_AGENT_API_KEY，或在运行目录 config.json 中填入 model.api_key。"
            )
        use_json = self.config.json_mode if json_mode is None else json_mode
        payload = self._payload(messages, use_json)
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.config.api_key}",
        }

        last_error: Exception | None = None
        for attempt in range(1, max(1, self.config.max_retries) + 1):
            request = urllib.request.Request(self.endpoint, data=body, headers=headers, method="POST")
            started = time.time()
            try:
                with urllib.request.urlopen(request, timeout=self.config.timeout) as response:
                    raw = response.read().decode("utf-8", errors="replace")
                data = json.loads(raw)
                content = data["choices"][0]["message"]["content"]
                self._log({
                    "at": now_iso(),
                    "event": "llm_call",
                    "endpoint": self.endpoint,
                    "model": self.config.model,
                    "attempt": attempt,
                    "duration_s": round(time.time() - started, 3),
                    "usage": data.get("usage"),
                    "ok": True,
                    "response_chars": len(content or ""),
                })
                if not content:
                    raise LLMError("模型返回空内容")
                return content
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", errors="replace")[:800]
                last_error = LLMError(f"模型 HTTP {exc.code}: {detail}")
                self._log({
                    "at": now_iso(), "event": "llm_error", "attempt": attempt,
                    "status": exc.code, "detail": detail[:400], "ok": False,
                })
                if exc.code in (400, 401, 403, 404):
                    raise last_error from exc
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError) as exc:
                last_error = LLMError(f"模型调用失败: {exc}")
                self._log({
                    "at": now_iso(), "event": "llm_error", "attempt": attempt,
                    "detail": str(exc)[:400], "ok": False,
                })
                if attempt >= self.config.max_retries:
                    break
            if attempt < self.config.max_retries:
                sleep_backoff(attempt)
        raise last_error or LLMError("模型调用失败，未获得响应")


def messages_for_step(system_text: str, step_text: str, context_text: str) -> list[dict]:
    return [
        {"role": "system", "content": system_text},
        {"role": "user", "content": step_text + "\n\n" + context_text},
    ]
