"""产物契约检查。

检查运行目录结构、各步骤产物、数据/图表清单、脚本静态风险与执行日志；
并可为 数据/ 与 图表/ 生成带 SHA256 的 manifest.json。
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import sys
from pathlib import Path

from agent.runtime.artifacts import (
    atomic_write_json,
    build_manifest,
    list_files,
    now_iso,
    read_json,
    verify_manifest,
)
from agent.runtime.config import load_yaml
from agent.runtime.errors import ToolError
from agent.runtime.schema import validate as schema_validate
from agent.runtime.workflow import load_workflow

_ABS_PATH_RE = re.compile(r"(?<![A-Za-z0-9_])[A-Za-z]:[\\/][^\s'\"\)]+")
_DANGEROUS = [
    (re.compile(r"\bshell\s*=\s*True\b"), "使用了 shell=True"),
    (re.compile(r"\bos\.system\s*\("), "使用了 os.system"),
    (re.compile(r"\bshutil\.rmtree\s*\("), "使用了 shutil.rmtree"),
]


def _status(checks: list[dict]) -> str:
    statuses = {c["status"] for c in checks}
    if "fail" in statuses:
        return "fail"
    if "warn" in statuses:
        return "warn"
    return "pass"


def _add(checks: list[dict], cid: str, name: str, status: str, detail: str, **extra) -> None:
    checks.append({"id": cid, "name": name, "status": status, "detail": detail, **extra})


def check_layout(run_dir: Path) -> list[dict]:
    checks = []
    for name in ("解析", "代码", "数据", "图表", "论文", "校验报告"):
        path = run_dir / name
        if path.is_dir():
            _add(checks, f"layout.{name}", f"目录 {name}/", "pass", "存在")
        else:
            _add(checks, f"layout.{name}", f"目录 {name}/", "fail", "缺失")
    return checks


def check_step_outputs(run_dir: Path, skill_root: Path, step_id: str) -> list[dict]:
    workflow = load_workflow(skill_root)
    step = workflow.step(step_id)
    checks = []
    for output in step.outputs:
        rel = output.get("path", "")
        kind = output.get("kind", "file")
        target = run_dir / rel
        cid = f"{step_id}.{rel}".replace("/", ".")
        if kind == "dir":
            if not target.is_dir():
                _add(checks, cid, f"{rel} 目录", "fail", "目录不存在")
                continue
            extensions = output.get("extensions")
            files = list_files(target, suffixes=extensions)
            minimum = int(output.get("min_files", 0))
            if len(files) < minimum:
                _add(checks, cid, f"{rel} 文件数", "fail", f"至少需要 {minimum} 个文件，实际 {len(files)}")
            else:
                _add(checks, cid, f"{rel} 文件数", "pass", f"{len(files)} 个文件")
            continue

        if not target.exists() or not target.is_file():
            if output.get("optional"):
                _add(checks, cid, f"{rel}", "warn", "可选产物未生成")
            else:
                _add(checks, cid, f"{rel}", "fail", "文件不存在")
            continue
        min_chars = output.get("min_chars")
        if min_chars:
            text = target.read_text(encoding="utf-8-sig", errors="replace")
            if len(text.strip()) < int(min_chars):
                _add(checks, cid, f"{rel} 内容长度", "fail", f"少于 {min_chars} 字符")
                continue
        if target.suffix == ".json":
            try:
                data = read_json(target)
            except Exception as exc:
                _add(checks, cid, f"{rel} JSON", "fail", str(exc))
                continue
            schema_rel = output.get("schema")
            if schema_rel:
                schema_path = skill_root / schema_rel
                if not schema_path.exists():
                    _add(checks, cid, f"{rel} Schema", "fail", f"Schema 不存在: {schema_rel}")
                    continue
                errors = schema_validate(data, json.loads(schema_path.read_text(encoding="utf-8")))
                if errors:
                    _add(checks, cid, f"{rel} Schema", "fail", "；".join(errors[:5]), errors=errors[:20])
                    continue
        _add(checks, cid, f"{rel}", "pass", "存在且通过格式校验")
    return checks


def scan_code(run_dir: Path) -> list[dict]:
    checks = []
    code_dir = run_dir / "代码"
    scripts = [p for p in list_files(code_dir, suffixes=(".py",))]
    if not scripts:
        _add(checks, "code.present", "求解脚本", "fail", "代码/ 下没有 .py 文件")
        return checks
    _add(checks, "code.present", "求解脚本", "pass", f"{len(scripts)} 个脚本")

    syntax_errors = []
    hardcoded = []
    dangerous = []
    for script in scripts:
        rel = script.relative_to(run_dir).as_posix()
        source = script.read_text(encoding="utf-8-sig", errors="replace")
        try:
            ast.parse(source)
        except SyntaxError as exc:
            syntax_errors.append(f"{rel}: 第 {exc.lineno} 行 {exc.msg}")
        for match in _ABS_PATH_RE.finditer(source):
            snippet = match.group(0)[:80]
            if "://" not in snippet:
                hardcoded.append(f"{rel}: {snippet}")
        for pattern, message in _DANGEROUS:
            if pattern.search(source):
                dangerous.append(f"{rel}: {message}")

    if syntax_errors:
        _add(checks, "code.syntax", "脚本语法", "fail", "；".join(syntax_errors[:5]))
    else:
        _add(checks, "code.syntax", "脚本语法", "pass", "全部可解析")
    if dangerous:
        _add(checks, "code.dangerous", "脚本安全", "fail", "；".join(dangerous[:5]))
    else:
        _add(checks, "code.dangerous", "脚本安全", "pass", "未发现 shell=True / os.system / rmtree")
    if hardcoded:
        _add(checks, "code.paths", "路径可复现", "warn",
             f"{len(hardcoded)} 处绝对路径，应改为相对运行目录或命令行参数；示例：" + "；".join(hardcoded[:3]))
    else:
        _add(checks, "code.paths", "路径可复现", "pass", "未发现硬编码绝对路径")
    return checks


def scan_run_logs(run_dir: Path) -> list[dict]:
    checks = []
    log_dir = run_dir / "代码" / ".runlogs"
    logs = []
    for path in sorted(log_dir.glob("*.json")) if log_dir.exists() else []:
        try:
            logs.append(read_json(path))
        except Exception:
            continue
    if not logs:
        _add(checks, "runs.present", "执行日志", "fail", "没有执行日志，求解脚本尚未实际运行")
        return checks
    latest: dict[str, dict] = {}
    for log in logs:
        script = log.get("script", "")
        if not script:
            continue
        if script not in latest or str(log.get("at", "")) > str(latest[script].get("at", "")):
            latest[script] = log
    successes = [s for s, log in latest.items() if log.get("ok")]
    failures = [s for s, log in latest.items() if not log.get("ok")]
    if failures:
        _add(checks, "runs.success", "脚本执行结果", "fail",
             f"{len(failures)} 个脚本最近一次执行失败：" + "；".join(failures[:5]))
    else:
        _add(checks, "runs.success", "脚本执行结果", "pass", f"{len(successes)} 个脚本最近一次执行成功")

    stale = []
    for script_rel, log in latest.items():
        script_path = run_dir / script_rel
        if script_path.exists():
            from agent.runtime.artifacts import sha256_file
            if sha256_file(script_path) != log.get("script_sha256"):
                stale.append(script_rel)
    if stale:
        _add(checks, "runs.stale", "日志时效", "warn", "脚本在最近一次运行后被修改：" + "；".join(stale[:5]))
    else:
        _add(checks, "runs.stale", "日志时效", "pass", "日志与脚本版本一致")
    return checks


def write_artifact_manifest(run_dir: Path) -> dict:
    files = []
    files.extend(list_files(run_dir / "数据"))
    files.extend(list_files(run_dir / "图表"))
    files = [p for p in files if p.name != "manifest.json"]
    manifest = build_manifest(run_dir, files)
    atomic_write_json(run_dir / "数据" / "manifest.json", manifest)
    return manifest


def check_manifest(run_dir: Path) -> list[dict]:
    checks = []
    path = run_dir / "数据" / "manifest.json"
    if not path.exists():
        _add(checks, "manifest.present", "产物清单", "fail", "数据/manifest.json 不存在")
        return checks
    try:
        manifest = read_json(path)
    except Exception as exc:
        _add(checks, "manifest.parse", "产物清单", "fail", str(exc))
        return checks
    issues = verify_manifest(run_dir, manifest)
    if issues:
        _add(checks, "manifest.verify", "产物清单", "fail", "；".join(issues[:5]), issues=issues)
    else:
        _add(checks, "manifest.verify", "产物清单", "pass", f"{manifest.get('count', 0)} 个文件校验通过")
    return checks


def check_run(run_dir: str | Path, skill_root: str | Path, step_id: str | None = None) -> dict:
    run_dir = Path(run_dir).resolve()
    skill_root = Path(skill_root).resolve()
    if not run_dir.exists():
        raise ToolError(f"运行目录不存在: {run_dir}")
    checks = check_layout(run_dir)
    if step_id:
        checks += check_step_outputs(run_dir, skill_root, step_id)
    checks += scan_code(run_dir)
    checks += scan_run_logs(run_dir)
    checks += check_manifest(run_dir)
    result = {
        "schema_version": "1.0",
        "generated_at": now_iso(),
        "run_dir": run_dir.as_posix(),
        "step": step_id,
        "status": _status(checks),
        "checks": checks,
        "summary": {
            "pass": sum(1 for c in checks if c["status"] == "pass"),
            "warn": sum(1 for c in checks if c["status"] == "warn"),
            "fail": sum(1 for c in checks if c["status"] == "fail"),
        },
    }
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="检查运行目录产物契约")
    parser.add_argument("--run", required=True)
    parser.add_argument("--skill-root", default=str(Path(__file__).resolve().parents[2]))
    parser.add_argument("--step", default=None)
    parser.add_argument("--write-manifest", action="store_true")
    parser.add_argument("--out", default=None)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    run_dir = Path(args.run).resolve()
    try:
        if args.write_manifest:
            write_artifact_manifest(run_dir)
        result = check_run(run_dir, args.skill_root, args.step)
    except ToolError as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 2

    out = Path(args.out) if args.out else run_dir / "校验报告" / "artifact_check.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_json(out, result)
    if args.json:
        print(json.dumps(result["summary"] | {"status": result["status"]}, ensure_ascii=False, indent=2))
    else:
        print(f"[{result['status'].upper()}] 通过 {result['summary']['pass']} / 警告 {result['summary']['warn']} / 失败 {result['summary']['fail']}")
        for check in result["checks"]:
            if check["status"] != "pass":
                print(f"  [{check['status']}] {check['id']}: {check['detail']}")
    return 0 if result["status"] != "fail" else 1


if __name__ == "__main__":
    raise SystemExit(main())
