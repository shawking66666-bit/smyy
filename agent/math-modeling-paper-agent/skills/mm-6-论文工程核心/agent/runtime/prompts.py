"""提示词装配与产物块解析。"""

from __future__ import annotations

import re
from pathlib import Path

from .errors import ContractError

_FILE_BLOCK = re.compile(
    r"<<<FILE:\s*(?P<path>[^>\n]+?)\s*>>>\r?\n(?P<body>.*?)\r?\n<<<END>>>",
    re.DOTALL,
)


def read_prompt(skill_root: str | Path, relative: str) -> str:
    path = Path(skill_root) / relative
    if not path.exists():
        raise ContractError(f"提示词文件不存在: {relative}")
    return path.read_text(encoding="utf-8")


def render(text: str, context: dict) -> str:
    def replace(match: re.Match) -> str:
        key = match.group(1).strip()
        value = context.get(key, "")
        return str(value)

    return re.sub(r"\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}", replace, text)


def extract_file_blocks(text: str) -> list[tuple[str, str]]:
    """解析 API 模式的产物协议，返回 (相对路径, 内容) 列表。

    协议：
    <<<FILE: 解析/problem_spec.json>>>
    {...}
    <<<END>>>
    """
    blocks = []
    for match in _FILE_BLOCK.finditer(text or ""):
        rel = match.group("path").strip().strip("`'\"")
        body = match.group("body")
        if not rel:
            continue
        blocks.append((rel, body))
    return blocks


def strip_file_blocks(text: str) -> str:
    return _FILE_BLOCK.sub("", text or "").strip()


def build_context(
    *,
    step_id: str,
    run_dir: Path,
    problem_id: str,
    mode: str,
    artifact_dirs: dict,
    state_summary: dict,
    extra: str = "",
) -> str:
    lines = [
        "# 运行上下文",
        f"- 运行目录: {run_dir.as_posix()}",
        f"- 题目编号: {problem_id}",
        f"- 当前步骤: {step_id}",
        f"- 运行模式: {mode}",
        f"- 产物目录: " + ", ".join(f"{k}={v}" for k, v in artifact_dirs.items()),
        f"- 已完成步骤: " + ", ".join(
            f"{sid}({info.get('status')})" for sid, info in state_summary.get("steps", {}).items()
        ),
    ]
    if extra:
        lines += ["", extra.strip()]
    lines += [
        "",
        "# 写入协议",
        "API 模式下，所有产物必须用如下块格式返回，路径为运行目录内的相对路径：",
        "<<<FILE: 解析/example.json>>>",
        "文件内容",
        "<<<END>>>",
        "一个响应可包含多个文件块。禁止写入运行目录之外的路径。",
    ]
    return "\n".join(lines)
