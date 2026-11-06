"""运行目录初始化。

建立标准产物目录，写入 config.json 与 inputs.json。
不复制大附件，只登记绝对路径与哈希，避免重复占用空间。
"""

from __future__ import annotations

import argparse
import json
import sys
import uuid
from pathlib import Path

from agent.runtime.artifacts import atomic_write_json, ensure_run_dirs, now_iso, sha256_file
from agent.runtime.errors import ToolError


def create_run(
    run_dir: str | Path,
    *,
    problem_id: str,
    title: str = "",
    pdf: str | Path | None = None,
    attachments: list[str | Path] | None = None,
    mode: str = "host",
) -> dict:
    run_dir = Path(run_dir).resolve()
    if run_dir.exists() and any(run_dir.iterdir()) and not (run_dir / ".state").exists():
        raise ToolError(f"目录非空且不是已初始化的运行目录: {run_dir}")
    ensure_run_dirs(run_dir)

    inputs = {"problem_pdf": None, "attachments": [], "extras": []}
    if pdf:
        pdf_path = Path(pdf).resolve()
        if not pdf_path.exists():
            raise ToolError(f"题面 PDF 不存在: {pdf_path}")
        inputs["problem_pdf"] = {
            "path": pdf_path.as_posix(),
            "bytes": pdf_path.stat().st_size,
            "sha256": sha256_file(pdf_path),
        }
    for item in attachments or []:
        path = Path(item).resolve()
        if not path.exists():
            raise ToolError(f"附件不存在: {path}")
        inputs["attachments"].append({
            "path": path.as_posix(),
            "bytes": path.stat().st_size,
            "sha256": sha256_file(path),
        })

    config = {
        "schema_version": "1.0",
        "problem_id": problem_id,
        "title": title or problem_id,
        "mode": mode,
        "model": {
            "base_url": "https://api.deepseek.com/v1",
            "api_key": "",
            "model": "deepseek-chat",
            "temperature": 0.2,
            "max_tokens": 8192,
        },
        "max_repair_rounds": 2,
        "created_at": now_iso(),
    }
    atomic_write_json(run_dir / "config.json", config)
    atomic_write_json(run_dir / "inputs.json", {
        "schema_version": "1.0",
        "registered_at": now_iso(),
        "inputs": inputs,
    })
    atomic_write_json(run_dir / ".state" / "init.json", {
        "run_id": f"{problem_id}-{uuid.uuid4().hex[:8]}",
        "created_at": now_iso(),
        "run_dir": run_dir.as_posix(),
        "mode": mode,
    })
    return {"run_dir": run_dir.as_posix(), "problem_id": problem_id, "inputs": inputs}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="初始化数模论文运行目录")
    parser.add_argument("--run", required=True)
    parser.add_argument("--problem-id", required=True)
    parser.add_argument("--title", default="")
    parser.add_argument("--pdf", default=None)
    parser.add_argument("--attachment", action="append", default=[])
    parser.add_argument("--mode", default="host", choices=["host", "api", "mock"])
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    try:
        result = create_run(
            args.run,
            problem_id=args.problem_id,
            title=args.title,
            pdf=args.pdf,
            attachments=args.attachment,
            mode=args.mode,
        )
    except ToolError as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2) if args.json else f"已初始化: {result['run_dir']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
