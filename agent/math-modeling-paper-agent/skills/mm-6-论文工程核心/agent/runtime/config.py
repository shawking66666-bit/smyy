"""配置加载与解析。

优先级：显式参数 > 环境变量 > 运行目录 config.json > 智能体 manifest 默认值。
环境变量使用 MM_AGENT_ 前缀，便于在 Qoder 与脚手架中复用。
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .errors import ConfigError

try:
    import yaml
except ImportError:  # pragma: no cover - 环境缺失时给出明确指引
    yaml = None


SKILL_ROOT = Path(__file__).resolve().parents[2]
AGENT_DIR = SKILL_ROOT / "agent"


def _require_yaml():
    if yaml is None:
        raise ConfigError("缺少 PyYAML。请安装 pyyaml 后重试。")
    return yaml


def load_yaml(path: str | Path) -> Any:
    path = Path(path)
    if not path.exists():
        raise ConfigError(f"配置文件不存在: {path}")
    with path.open("r", encoding="utf-8") as fh:
        return _require_yaml().safe_load(fh) or {}


def load_json(path: str | Path) -> Any:
    path = Path(path)
    if not path.exists():
        raise ConfigError(f"JSON 文件不存在: {path}")
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def deep_merge(base: dict, override: dict) -> dict:
    result = dict(base)
    for key, value in (override or {}).items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = deep_merge(result[key], value)
        else:
            result[key] = value
    return result


def _env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, "") else default


def _env_float(name: str, default: float) -> float:
    raw = _env(name)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError as exc:
        raise ConfigError(f"环境变量 {name} 不是合法数字: {raw}") from exc


def _env_int(name: str, default: int) -> int:
    raw = _env(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError as exc:
        raise ConfigError(f"环境变量 {name} 不是合法整数: {raw}") from exc


def _env_bool(name: str, default: bool) -> bool:
    raw = _env(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass
class ModelConfig:
    provider: str = "openai-compatible"
    base_url: str = "https://api.deepseek.com/v1"
    api_key: str = ""
    model: str = "deepseek-chat"
    temperature: float = 0.2
    max_tokens: int = 8192
    timeout: int = 180
    max_retries: int = 3
    json_mode: bool = False

    @property
    def has_credentials(self) -> bool:
        return bool(self.api_key)

    def public_dict(self) -> dict:
        return {
            "provider": self.provider,
            "base_url": self.base_url,
            "model": self.model,
            "temperature": self.temperature,
            "max_tokens": self.max_tokens,
            "timeout": self.timeout,
            "api_key_present": self.has_credentials,
        }


@dataclass
class RuntimeConfig:
    skill_root: Path
    run_dir: Path | None = None
    mode: str = "host"
    language: str = "zh-CN"
    max_repair_rounds: int = 2
    step_timeout: int = 600
    allow_exec: bool = False
    model: ModelConfig = field(default_factory=ModelConfig)
    raw: dict = field(default_factory=dict)

    def ensure_run_dir(self) -> Path:
        if self.run_dir is None:
            raise ConfigError("未指定运行目录。使用 --run 或设置 MM_AGENT_RUN_DIR。")
        return self.run_dir


def manifest_defaults(skill_root: Path = SKILL_ROOT) -> dict:
    manifest_path = skill_root / "agent" / "manifest.yaml"
    if not manifest_path.exists():
        return {}
    return load_yaml(manifest_path)


def resolve_config(
    *,
    skill_root: str | Path = SKILL_ROOT,
    run_dir: str | Path | None = None,
    mode: str | None = None,
    allow_exec: bool | None = None,
    overrides: dict | None = None,
) -> RuntimeConfig:
    skill_root = Path(skill_root).resolve()
    manifest = manifest_defaults(skill_root)
    defaults = manifest.get("defaults", {}) or {}
    paths = manifest.get("paths", {}) or {}
    ports = manifest.get("ports", {}) or {}
    llm_port = ports.get("llm", {}) or {}

    file_cfg: dict = {}
    resolved_run = Path(run_dir).resolve() if run_dir else (
        Path(_env("MM_AGENT_RUN_DIR")).resolve() if _env("MM_AGENT_RUN_DIR") else None
    )
    if resolved_run and (resolved_run / "config.json").exists():
        file_cfg = load_json(resolved_run / "config.json")

    merged = deep_merge(defaults, file_cfg)
    if overrides:
        merged = deep_merge(merged, overrides)

    resolved_mode = mode or _env("MM_AGENT_MODE") or merged.get("mode") or "host"
    model_cfg = ModelConfig(
        provider=llm_port.get("protocol", "openai-chat-completions"),
        base_url=_env("MM_AGENT_BASE_URL") or (merged.get("model") or {}).get("base_url")
        or llm_port.get("default_base_url", "https://api.deepseek.com/v1"),
        api_key=_env("MM_AGENT_API_KEY") or (merged.get("model") or {}).get("api_key", ""),
        model=_env("MM_AGENT_MODEL") or (merged.get("model") or {}).get("model")
        or llm_port.get("default_model", "deepseek-chat"),
        temperature=_env_float("MM_AGENT_TEMPERATURE", float((merged.get("model") or {}).get("temperature", 0.2))),
        max_tokens=_env_int("MM_AGENT_MAX_TOKENS", int((merged.get("model") or {}).get("max_tokens", 8192))),
        timeout=_env_int("MM_AGENT_TIMEOUT", int((merged.get("model") or {}).get("timeout", 180))),
        max_retries=_env_int("MM_AGENT_MAX_RETRIES", int((merged.get("model") or {}).get("max_retries", 3))),
        json_mode=_env_bool("MM_AGENT_JSON_MODE", bool((merged.get("model") or {}).get("json_mode", False))),
    )

    resolved_exec = allow_exec
    if resolved_exec is None:
        resolved_exec = _env_bool("MM_AGENT_ALLOW_EXEC", False)

    return RuntimeConfig(
        skill_root=skill_root,
        run_dir=resolved_run,
        mode=resolved_mode,
        language=merged.get("language", "zh-CN"),
        max_repair_rounds=int(merged.get("max_repair_rounds", 2)),
        step_timeout=int(merged.get("step_timeout_seconds", 600)),
        allow_exec=bool(resolved_exec),
        model=model_cfg,
        raw={"manifest": manifest, "paths": paths, "merged": merged},
    )


def artifact_dirs(config: RuntimeConfig) -> dict:
    manifest = config.raw.get("manifest", {})
    return (manifest.get("paths", {}) or {}).get("artifact_dirs", {}) or {
        "parse": "解析",
        "code": "代码",
        "data": "数据",
        "figures": "图表",
        "paper": "论文",
        "audit": "校验报告",
    }
