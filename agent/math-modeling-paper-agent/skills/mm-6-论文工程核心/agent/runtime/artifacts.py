"""运行目录布局、原子写入与产物清单。"""

from __future__ import annotations

import hashlib
import json
import os
import time
from datetime import datetime
from pathlib import Path
from typing import Iterable

from .errors import ContractError


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def ensure_run_dirs(run_dir: str | Path, dirs: Iterable[str] | None = None) -> Path:
    run_dir = Path(run_dir).resolve()
    run_dir.mkdir(parents=True, exist_ok=True)
    for name in dirs or ("解析", "代码", "数据", "图表", "论文", "校验报告", ".state", ".state/llm"):
        (run_dir / name).mkdir(parents=True, exist_ok=True)
    return run_dir


def safe_path(run_dir: str | Path, relative: str | Path) -> Path:
    """把相对路径约束在运行目录内，阻止路径穿越。"""
    run_dir = Path(run_dir).resolve()
    candidate = (run_dir / relative).resolve()
    if candidate != run_dir and run_dir not in candidate.parents:
        raise ContractError(f"路径越界: {relative}")
    return candidate


def atomic_write_text(path: str | Path, text: str) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f".tmp{os.getpid()}")
    with tmp.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    os.replace(tmp, path)
    return path


def atomic_write_json(path: str | Path, data, indent: int = 2) -> Path:
    return atomic_write_text(path, json.dumps(data, ensure_ascii=False, indent=indent) + "\n")


def read_json(path: str | Path):
    path = Path(path)
    if not path.exists():
        raise ContractError(f"JSON 文件不存在: {path}")
    try:
        with path.open("r", encoding="utf-8") as fh:
            return json.load(fh)
    except json.JSONDecodeError as exc:
        raise ContractError(f"JSON 解析失败: {path}: {exc}") from exc


def sha256_file(path: str | Path, chunk: int = 1 << 20) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as fh:
        while True:
            block = fh.read(chunk)
            if not block:
                break
            digest.update(block)
    return digest.hexdigest()


def file_size(path: str | Path) -> int:
    return Path(path).stat().st_size


def list_files(root: str | Path, suffixes: Iterable[str] | None = None) -> list[Path]:
    root = Path(root)
    if not root.exists():
        return []
    allowed = {s.lower() for s in suffixes} if suffixes else None
    files = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if any(part.startswith(".") for part in path.relative_to(root).parts):
            continue
        if allowed and path.suffix.lower() not in allowed:
            continue
        files.append(path)
    return files


def build_manifest(run_dir: str | Path, paths: Iterable[str | Path]) -> dict:
    run_dir = Path(run_dir).resolve()
    entries = []
    for raw in paths:
        path = Path(raw)
        if not path.is_absolute():
            path = run_dir / path
        path = path.resolve()
        if not path.exists() or not path.is_file():
            continue
        entries.append({
            "path": path.relative_to(run_dir).as_posix(),
            "bytes": file_size(path),
            "sha256": sha256_file(path),
            "modified_at": datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(timespec="seconds"),
        })
    return {
        "schema_version": "1.0",
        "generated_at": now_iso(),
        "count": len(entries),
        "total_bytes": sum(e["bytes"] for e in entries),
        "files": entries,
    }


def verify_manifest(run_dir: str | Path, manifest: dict, ignore_missing: bool = False) -> list[str]:
    run_dir = Path(run_dir).resolve()
    issues = []
    for entry in manifest.get("files", []):
        rel = entry.get("path", "")
        path = run_dir / rel
        if not path.exists():
            if not ignore_missing:
                issues.append(f"清单文件缺失: {rel}")
            continue
        actual = sha256_file(path)
        if actual != entry.get("sha256"):
            issues.append(f"文件哈希不一致: {rel}")
    return issues


def tail_text(text: str, limit: int = 20000) -> str:
    if len(text) <= limit:
        return text
    return text[-limit:]


class EventLog:
    """追加式事件日志，便于复盘与外部系统接管。"""

    def __init__(self, path: str | Path):
        self.path = Path(path)

    def append(self, event: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        record = {"at": now_iso(), **event}
        with self.path.open("a", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")


def sleep_backoff(attempt: int, base: float = 1.5, cap: float = 20.0) -> None:
    time.sleep(min(cap, base ** attempt))
