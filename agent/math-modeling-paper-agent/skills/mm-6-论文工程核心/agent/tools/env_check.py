"""环境与导出能力预检。

目标：在成员机器上先回答三个问题，再开始或导出：
1. 核心依赖是否齐全；
2. PDF、DOCX 是否能真实生成；
3. 运行目录是否可写。

本模块只做检查和报告，不安装依赖，不改动运行产物。
"""

from __future__ import annotations

import importlib.util
import json
import os
import platform
import sys
import tempfile
from pathlib import Path
from typing import Any

from agent.runtime.artifacts import atomic_write_json, now_iso, read_json
from agent.runtime.errors import ToolError

_PACKAGES: tuple[tuple[str, str, bool, str], ...] = (
    ("yaml", "PyYAML", True, "读取 workflow、manifest 与论文 trace"),
    ("openpyxl", "openpyxl", True, "解析 xlsx 附件与数据核验"),
    ("pymupdf", "PyMuPDF", False, "PDF 解析、页码与校验"),
    ("docx", "python-docx", False, "DOCX 导出"),
    ("matplotlib", "matplotlib", False, "公式渲染"),
    ("numpy", "numpy", False, "求解脚本常用依赖"),
)


def _available(module: str) -> bool:
    try:
        return importlib.util.find_spec(module) is not None
    except (ImportError, ValueError):
        return False


def _check(check_id: str, label: str, status: str, detail: str, required: bool) -> dict:
    return {
        "id": check_id,
        "label": label,
        "status": status,
        "detail": detail,
        "required": required,
    }


def _find_browser() -> str | None:
    from agent.tools.md_to_pdf import find_browser

    return find_browser()


def pdf_capability() -> dict:
    browser = _find_browser()
    has_pymupdf = _available("pymupdf")
    missing = []
    if not browser:
        missing.append("浏览器（Edge/Chrome）")
    if not has_pymupdf:
        missing.append("PyMuPDF")
    return {
        "available": not missing,
        "browser": browser,
        "pymupdf": has_pymupdf,
        "missing": missing,
    }


def docx_capability() -> dict:
    has_docx = _available("docx")
    return {
        "available": has_docx,
        "python_docx": has_docx,
        "missing": [] if has_docx else ["python-docx"],
    }


def require_pdf() -> dict:
    capability = pdf_capability()
    if not capability["available"]:
        raise ToolError(
            "PDF 导出不可用：缺少 "
            + "、".join(capability["missing"])
            + "。运行 `python scripts/mm_agent.py doctor --json` 查看详情。"
        )
    return capability


def require_docx() -> dict:
    capability = docx_capability()
    if not capability["available"]:
        raise ToolError(
            "DOCX 导出不可用：缺少 python-docx。运行 `python scripts/mm_agent.py doctor --json` 查看详情；"
            "需要网页稿时改用 export --format html。"
        )
    return capability


def _writable(path: Path) -> tuple[bool, str]:
    try:
        path.mkdir(parents=True, exist_ok=True)
        handle, probe = tempfile.mkstemp(prefix=".mm_write_", dir=str(path))
        os.close(handle)
        os.unlink(probe)
        return True, ""
    except Exception as exc:  # noqa: BLE001 - 需要把系统错误原文带回报告
        return False, str(exc)


def _model_config(run_dir: Path | None) -> dict:
    base_url = os.environ.get("MM_AGENT_BASE_URL", "")
    model = os.environ.get("MM_AGENT_MODEL", "")
    has_key = bool(os.environ.get("MM_AGENT_API_KEY"))
    source = "env"
    if run_dir:
        config_path = run_dir / "config.json"
        if config_path.exists():
            try:
                model_cfg = (read_json(config_path).get("model") or {})
            except Exception:  # noqa: BLE001 - 配置损坏由 doctor 报告，不在此抛出
                model_cfg = {}
            base_url = base_url or str(model_cfg.get("base_url") or "")
            model = model or str(model_cfg.get("model") or "")
            has_key = has_key or bool(model_cfg.get("api_key"))
            source = "env+config" if base_url else source
    return {
        "base_url": base_url,
        "model": model,
        "api_key_present": has_key,
        "source": source,
    }


def run_checks(run_dir: str | Path | None = None) -> dict:
    root = Path(run_dir).resolve() if run_dir else None
    checks: list[dict] = []

    version = sys.version_info
    version_ok = version >= (3, 10)
    checks.append(_check(
        "python.version",
        "Python 版本",
        "pass" if version_ok else "fail",
        f"{platform.python_version()} ({sys.executable})",
        True,
    ))

    for module, label, required, purpose in _PACKAGES:
        present = _available(module)
        checks.append(_check(
            f"package.{module}",
            label,
            "pass" if present else ("fail" if required else "warn"),
            ("已安装；" + purpose) if present else ("未安装；" + purpose),
            required,
        ))

    browser = _find_browser()
    checks.append(_check(
        "pdf.browser",
        "PDF 浏览器",
        "pass" if browser else "warn",
        browser or "未找到 Edge/Chrome；可用 MM_PDF_BROWSER 指定路径",
        False,
    ))

    pdf = pdf_capability()
    checks.append(_check(
        "capability.pdf",
        "PDF 导出能力",
        "pass" if pdf["available"] else "warn",
        "可用" if pdf["available"] else "缺少 " + "、".join(pdf["missing"]),
        False,
    ))

    docx = docx_capability()
    checks.append(_check(
        "capability.docx",
        "DOCX 导出能力",
        "pass" if docx["available"] else "warn",
        "可用" if docx["available"] else "缺少 python-docx；导出会明确失败，不再静默降级",
        False,
    ))

    if root:
        for sub in ("", "论文", ".state"):
            target = root / sub if sub else root
            ok, error = _writable(target)
            checks.append(_check(
                f"write.{sub or 'run'}",
                f"写权限 {sub or '运行目录'}",
                "pass" if ok else "fail",
                "可写" if ok else error,
                True,
            ))
    else:
        checks.append(_check(
            "write.run",
            "运行目录写权限",
            "warn",
            "未指定 --run，跳过写权限检查",
            False,
        ))

    model = _model_config(root)
    if model["api_key_present"]:
        model_status = "pass"
        model_detail = f"{model['model'] or '未指定模型'} @ {model['base_url'] or '未指定地址'}；API Key 已配置"
    else:
        model_status = "warn"
        model_detail = "未配置 API Key；Host 模式可忽略，API 模式需先配置"
    checks.append(_check("model.config", "模型配置", model_status, model_detail, False))

    required_failed = [c for c in checks if c["required"] and c["status"] == "fail"]
    warnings = [c for c in checks if c["status"] == "warn"]
    if required_failed:
        status = "blocked"
    elif warnings:
        status = "degraded"
    else:
        status = "ready"

    recommendations = []
    if not pdf["available"]:
        recommendations.append("PDF 不可用：论文步骤会跳过 PDF 并记 not_tested；需要 PDF 时安装浏览器与 PyMuPDF。")
    if not docx["available"]:
        recommendations.append("DOCX 不可用：export --format docx 会失败；可先导出 HTML 或安装 python-docx。")
    if not model["api_key_present"]:
        recommendations.append("API 模式需配置 MM_AGENT_API_KEY；Host 模式由当前对话模型完成写作。")
    if required_failed:
        recommendations.insert(0, "核心依赖或写权限不满足，先修复后再开始运行。")

    return {
        "schema_version": "1.0",
        "generated_at": now_iso(),
        "status": status,
        "host": {
            "system": platform.system(),
            "release": platform.release(),
            "python": platform.python_version(),
            "executable": sys.executable,
        },
        "run_dir": root.as_posix() if root else None,
        "checks": checks,
        "capabilities": {"pdf": pdf, "docx": docx},
        "model": model,
        "recommendations": recommendations,
    }


def write_report(report: dict, run_dir: str | Path) -> Path:
    path = Path(run_dir).resolve() / "校验报告" / "doctor.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_json(path, report)
    return path


def format_summary(report: dict) -> str:
    marks = {"pass": "OK", "warn": "WARN", "fail": "FAIL"}
    lines = [f"环境状态: {report['status']}"]
    for check in report["checks"]:
        lines.append(f"  [{marks.get(check['status'], check['status'])}] {check['label']}: {check['detail']}")
    for item in report.get("recommendations", []):
        lines.append(f"  建议: {item}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(description="检查依赖、导出能力与运行目录写权限")
    parser.add_argument("--run", default=None)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--strict", action="store_true", help="出现 WARN 也返回非零")
    args = parser.parse_args(argv)

    report = run_checks(args.run)
    if args.run:
        write_report(report, args.run)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(format_summary(report))
    if report["status"] == "blocked":
        return 1
    if args.strict and report["status"] != "ready":
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
