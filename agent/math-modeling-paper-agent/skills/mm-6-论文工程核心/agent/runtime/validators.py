"""步骤校验器。

每个校验器返回 {name, status, detail, evidence}，status 为 pass / warn / fail。
fail 会阻止步骤完成并触发修复轮次；warn 记录但不阻断。
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from agent.runtime.errors import AgentError
from agent.runtime.schema import validate as schema_validate
from agent.tools import check_artifacts, paper_depth
from agent.tools.validate_numbers import audit_paper, load_trace


def _result(name: str, status: str, detail: str, evidence: list | None = None) -> dict:
    return {"name": name, "status": status, "detail": detail, "evidence": evidence or []}


def _schema(skill_root: Path, data: dict, name: str) -> list[str]:
    path = skill_root / "agent" / "schemas" / name
    return schema_validate(data, json.loads(path.read_text(encoding="utf-8")))


def problem_text_readable(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "解析" / "problem_text.md"
    if not path.exists():
        return _result("problem_text_readable", "fail", "解析/problem_text.md 不存在")
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    if len(text.strip()) < 200:
        return _result("problem_text_readable", "fail", f"题面文本仅 {len(text.strip())} 字符，疑似提取失败")
    return _result("problem_text_readable", "pass", f"题面 {len(text)} 字符", [path.as_posix()])


def problem_spec_valid(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "解析" / "problem_spec.json"
    if not path.exists():
        return _result("problem_spec_valid", "fail", "解析/problem_spec.json 不存在")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return _result("problem_spec_valid", "fail", f"JSON 解析失败: {exc}")
    errors = _schema(skill_root, data, "problem_spec.schema.json")
    if errors:
        return _result("problem_spec_valid", "fail", "；".join(errors[:6]), errors[:20])
    missing_source = [q.get("id") for q in data.get("questions", []) if not q.get("source")]
    if missing_source:
        return _result("problem_spec_valid", "fail", f"问题缺少出处: {missing_source}")
    if not data.get("constants"):
        return _result("problem_spec_valid", "warn", "未提取到题面常数；若题面确无常数可忽略")
    return _result("problem_spec_valid", "pass", f"{len(data['questions'])} 个问题 / {len(data['constants'])} 个常数")


def attachments_profiled(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "解析" / "attachments_profile.json"
    dictionary = run_dir / "解析" / "data_dictionary.csv"
    if not path.exists():
        return _result("attachments_profiled", "fail", "解析/attachments_profile.json 不存在")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return _result("attachments_profiled", "fail", f"画像 JSON 解析失败: {exc}")
    if data.get("errors"):
        return _result("attachments_profiled", "fail", f"{len(data['errors'])} 个附件解析失败", data["errors"])
    totals = data.get("totals", {})
    if totals.get("files", 0) == 0:
        return _result("attachments_profiled", "warn", "未登记附件；若题目无附件可忽略")
    if not dictionary.exists():
        return _result("attachments_profiled", "fail", "解析/data_dictionary.csv 不存在")
    lines = dictionary.read_text(encoding="utf-8-sig", errors="replace").splitlines()
    if len(lines) < 2:
        return _result("attachments_profiled", "fail", "data_dictionary.csv 为空")
    return _result("attachments_profiled", "pass",
                   f"{totals.get('sheets', 0)} 张表 / {totals.get('rows', 0)} 行 / {len(lines) - 1} 个字段")


def plan_valid(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "解析" / "plan.json"
    if not path.exists():
        return _result("plan_valid", "fail", "解析/plan.json 不存在")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return _result("plan_valid", "fail", f"JSON 解析失败: {exc}")
    errors = _schema(skill_root, data, "plan.schema.json")
    if errors:
        return _result("plan_valid", "fail", "；".join(errors[:6]), errors[:20])
    for question in data.get("questions", []):
        if not question.get("risks"):
            return _result("plan_valid", "fail", f"{question.get('id')} 未列出风险")
    return _result("plan_valid", "pass", f"{len(data['questions'])} 个问题均有方案、可行性与风险")


def plan_covers_all_questions(run_dir: Path, skill_root: Path) -> dict:
    spec_path = run_dir / "解析" / "problem_spec.json"
    plan_path = run_dir / "解析" / "plan.json"
    if not spec_path.exists() or not plan_path.exists():
        return _result("plan_covers_all_questions", "fail", "缺少 problem_spec.json 或 plan.json")
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    expected = {q.get("id") for q in spec.get("questions", [])}
    actual = {q.get("id") for q in plan.get("questions", [])}
    missing = sorted(expected - actual)
    extra = sorted(actual - expected)
    if missing:
        return _result("plan_covers_all_questions", "fail", f"方案缺少问题: {missing}")
    if extra:
        return _result("plan_covers_all_questions", "warn", f"方案包含题面外问题: {extra}")
    return _result("plan_covers_all_questions", "pass", f"覆盖 {len(expected)} 个问题")


def code_present(run_dir: Path, skill_root: Path) -> dict:
    scripts = list((run_dir / "代码").rglob("*.py")) if (run_dir / "代码").exists() else []
    scripts = [p for p in scripts if ".runlogs" not in p.parts]
    if not scripts:
        return _result("code_present", "fail", "代码/ 下没有求解脚本")
    return _result("code_present", "pass", f"{len(scripts)} 个脚本")


def outputs_present(run_dir: Path, skill_root: Path) -> dict:
    data_files = [p for p in (run_dir / "数据").rglob("*") if p.is_file() and p.name != "manifest.json"] if (run_dir / "数据").exists() else []
    figures = [p for p in (run_dir / "图表").rglob("*") if p.is_file()] if (run_dir / "图表").exists() else []
    if not data_files and not figures:
        return _result("outputs_present", "fail", "数据/ 与 图表/ 均为空，代码未导出论文所需产物")
    return _result("outputs_present", "pass", f"数据 {len(data_files)} 个 / 图表 {len(figures)} 个")


def artifact_manifest_valid(run_dir: Path, skill_root: Path) -> dict:
    checks = check_artifacts.check_manifest(run_dir)
    failures = [c for c in checks if c["status"] == "fail"]
    if failures:
        return _result("artifact_manifest_valid", "fail", failures[0]["detail"])
    return _result("artifact_manifest_valid", "pass", checks[0]["detail"] if checks else "清单通过")


def runs_succeeded(run_dir: Path, skill_root: Path) -> dict:
    checks = check_artifacts.scan_run_logs(run_dir)
    failures = [c for c in checks if c["status"] == "fail"]
    if failures:
        return _result("runs_succeeded", "fail", "；".join(c["detail"] for c in failures))
    return _result("runs_succeeded", "pass", "；".join(c["detail"] for c in checks if c["status"] == "pass"))


def verification_report_present(run_dir: Path, skill_root: Path) -> dict:
    md = run_dir / "校验报告" / "data_verification.md"
    js = run_dir / "校验报告" / "validation.json"
    if not md.exists():
        return _result("verification_report_present", "fail", "缺少 校验报告/data_verification.md")
    if len(md.read_text(encoding="utf-8-sig", errors="replace").strip()) < 200:
        return _result("verification_report_present", "fail", "data_verification.md 内容过短")
    if not js.exists():
        return _result("verification_report_present", "fail", "缺少 校验报告/validation.json")
    return _result("verification_report_present", "pass", "核验报告与 JSON 均存在")


def verification_passed(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "校验报告" / "validation.json"
    if not path.exists():
        return _result("verification_passed", "fail", "validation.json 不存在")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return _result("verification_passed", "fail", f"JSON 解析失败: {exc}")
    errors = _schema(skill_root, data, "validation.schema.json")
    if errors:
        return _result("verification_passed", "fail", "；".join(errors[:6]))
    summary = data.get("summary", {})
    fail = int(summary.get("fail", 0))
    if data.get("status") == "fail" or fail > 0:
        failed = [c.get("name") for c in data.get("checks", []) if c.get("status") == "fail"]
        return _result("verification_passed", "fail", f"{fail} 项核验失败: {failed[:5]}")
    warn = int(summary.get("warn", 0))
    if data.get("status") == "warn" or warn > 0:
        return _result("verification_passed", "pass", f"无失败项，{warn} 项警告")
    return _result("verification_passed", "pass", f"{summary.get('pass', 0)} 项核验通过")


def paper_present(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "论文" / "paper.md"
    if not path.exists():
        return _result("paper_present", "fail", "论文/paper.md 不存在")
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    if len(text.strip()) < 1000:
        return _result("paper_present", "fail", f"论文仅 {len(text.strip())} 字符，未达到初稿要求")
    return _result("paper_present", "pass", f"论文 {len(text)} 字符")


def paper_depth_rubric(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "论文" / "paper.md"
    if not path.exists():
        return _result("paper_depth_rubric", "fail", "论文/paper.md 不存在")
    result = paper_depth.evaluate(path)
    evidence = [
        f"{item['label']}: {item['detail']}"
        for item in result["items"]
        if item["status"] != "pass"
    ]
    return _result(
        "paper_depth_rubric",
        result["status"],
        paper_depth.format_detail(result),
        evidence[:10],
    )


def paper_pdf_present(run_dir: Path, skill_root: Path) -> dict:
    from agent.tools import env_check

    capability = env_check.pdf_capability()
    path = run_dir / "论文" / "paper.pdf"
    if not path.exists():
        if not capability["available"]:
            return _result(
                "paper_pdf_present",
                "warn",
                "PDF 未生成：宿主缺少 " + "、".join(capability["missing"]) + "；已记 not_tested",
            )
        return _result("paper_pdf_present", "fail", "论文/paper.pdf 不存在")
    size = path.stat().st_size
    if size < 10000 or path.read_bytes()[:5] != b"%PDF-":
        return _result("paper_pdf_present", "fail", f"论文/paper.pdf 无效（{size} 字节）")
    try:
        import pymupdf

        doc = pymupdf.open(str(path))
        pages = doc.page_count
        text = doc[0].get_text() if pages else ""
        doc.close()
    except Exception as exc:
        if not capability["available"]:
            return _result(
                "paper_pdf_present",
                "warn",
                f"PDF 存在（{size / 1048576:.1f} MB），但本机缺少 {('、'.join(capability['missing']) or '校验工具')}，无法解析验证",
            )
        return _result("paper_pdf_present", "fail", f"论文/paper.pdf 无法解析: {exc}")
    if pages < 1 or len(text.strip()) < 20:
        return _result("paper_pdf_present", "fail", "论文/paper.pdf 无有效页面或首页无文本")
    return _result("paper_pdf_present", "pass", f"PDF {pages} 页 / {size / 1048576:.1f} MB")


def paper_manifest_valid(run_dir: Path, skill_root: Path) -> dict:
    trace_path = run_dir / "论文" / "paper_trace.yaml"
    if not trace_path.exists():
        return _result("paper_manifest_valid", "fail", "论文/paper_trace.yaml 不存在")
    path = run_dir / "论文" / "paper_manifest.json"
    if not path.exists():
        return _result("paper_manifest_valid", "fail", "论文/paper_manifest.json 不存在")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return _result("paper_manifest_valid", "fail", f"JSON 解析失败: {exc}")
    errors = _schema(skill_root, data, "paper_manifest.schema.json")
    if errors:
        return _result("paper_manifest_valid", "fail", "；".join(errors[:6]), errors[:20])
    trace = load_trace(run_dir)
    claim_ids = {str(c.get("id")) for c in trace.get("claims", [])}
    manifest_ids = {str(c.get("id")) for c in data.get("claims", [])}
    missing = sorted(claim_ids - manifest_ids)
    if missing:
        return _result("paper_manifest_valid", "fail", f"manifest 缺少 trace 声明: {missing[:5]}")
    return _result("paper_manifest_valid", "pass", f"{len(data['sections'])} 节 / {len(data['figures'])} 图 / {len(data['tables'])} 表")


def paper_numbers_traceable(run_dir: Path, skill_root: Path) -> dict:
    try:
        result = audit_paper(run_dir)
    except AgentError as exc:
        return _result("paper_numbers_traceable", "fail", str(exc))
    if result["issues"]:
        detail = "；".join(
            f"第{i.get('line')}行 {i.get('token')}" if "line" in i else f"{i.get('claim')} {i.get('token')}"
            for i in result["issues"][:5]
        )
        return _result("paper_numbers_traceable", "fail",
                       f"{len(result['issues'])} 个数字无法溯源：{detail}", result["issues"][:20])
    return _result("paper_numbers_traceable", "pass",
                   f"数字 {result['totals']['numbers']} 个全部可溯源或豁免")


def paper_web_traceable(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "论文" / "paper_web.md"
    if not path.exists():
        return _result("paper_web_traceable", "fail", "论文/paper_web.md 不存在")
    try:
        result = audit_paper(
            run_dir,
            path,
            validate_claims=False,
            extra_values=_audit_stat_values(run_dir),
        )
    except AgentError as exc:
        return _result("paper_web_traceable", "fail", str(exc))
    if result["issues"]:
        detail = "；".join(
            f"第{i.get('line')}行 {i.get('token')}" for i in result["issues"][:5]
        )
        return _result(
            "paper_web_traceable",
            "fail",
            f"{len(result['issues'])} 个网页稿数字无法溯源：{detail}",
            result["issues"][:20],
        )
    return _result(
        "paper_web_traceable",
        "pass",
        f"网页稿 {result['totals']['numbers']} 个数字全部可溯源或豁免",
    )


def _audit_stat_values(run_dir: Path) -> list[float]:
    """校验报告自身的统计数可被网页稿引用，这里只放行总计字段。"""
    values: list[float] = []
    for rel in ("校验报告/paper_number_audit.json", "校验报告/audit.json"):
        path = run_dir / rel
        if not path.exists():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        totals = data.get("totals") or {}
        for key in ("numbers", "traceable", "exempt", "issues", "claims", "claims_verified"):
            value = totals.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                values.append(float(value))
        summary = data.get("artifact_summary") or {}
        for key in ("pass", "warn", "fail"):
            value = summary.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                values.append(float(value))
    return values


def paper_html_present(run_dir: Path, skill_root: Path) -> dict:
    path = run_dir / "论文" / "paper.html"
    if not path.exists():
        return _result("paper_html_present", "fail", "论文/paper.html 不存在")
    size = path.stat().st_size
    if size < 3000:
        return _result("paper_html_present", "fail", f"网页稿仅 {size} 字节，疑似未完整构建")
    text = path.read_text(encoding="utf-8", errors="replace")
    if not re.search(r"<!DOCTYPE html>", text, flags=re.I):
        return _result("paper_html_present", "fail", "缺少 <!DOCTYPE html>")
    for marker, label in (
        ('class="paper"', '论文容器 class="paper"'),
        ("<style>", "内联样式"),
        ('class="runhead"', "页眉 runhead"),
    ):
        if marker not in text:
            return _result("paper_html_present", "fail", f"缺少{label}")
    leftovers = sorted(set(re.findall(r"@@[A-Z_]+@@", text)))
    if leftovers:
        return _result("paper_html_present", "fail", f"模板占位符未替换: {leftovers[:3]}")
    if re.search(r'(?:src|href)="https?://', text, flags=re.I):
        return _result("paper_html_present", "fail", "引用了外部资源，网页稿必须离线自包含")
    sections = text.count("<h2>")
    tables = text.count("<table>")
    figures = text.count("<figure>")
    if sections < 3:
        return _result("paper_html_present", "fail", f"仅 {sections} 个二级章节，网页稿结构不完整")
    return _result(
        "paper_html_present",
        "pass",
        f"HTML {size / 1024:.0f} KB / {sections} 节 / {tables} 表 / {figures} 图",
    )


def audit_report_present(run_dir: Path, skill_root: Path) -> dict:
    js = run_dir / "校验报告" / "audit.json"
    md = run_dir / "校验报告" / "校验清单.md"
    if not js.exists():
        return _result("audit_report_present", "fail", "缺少 校验报告/audit.json")
    if not md.exists():
        return _result("audit_report_present", "fail", "缺少 校验报告/校验清单.md")
    return _result("audit_report_present", "pass", "校验报告完整")


def audit_clean(run_dir: Path, skill_root: Path) -> dict:
    try:
        result = audit_paper(run_dir)
    except AgentError as exc:
        return _result("audit_clean", "fail", str(exc))
    if result["issues"]:
        return _result("audit_clean", "fail", f"{len(result['issues'])} 个待修正项", result["issues"][:50])
    return _result("audit_clean", "pass", "待修正项为 0")


VALIDATORS = {
    "problem_text_readable": problem_text_readable,
    "problem_spec_valid": problem_spec_valid,
    "attachments_profiled": attachments_profiled,
    "plan_valid": plan_valid,
    "plan_covers_all_questions": plan_covers_all_questions,
    "code_present": code_present,
    "outputs_present": outputs_present,
    "artifact_manifest_valid": artifact_manifest_valid,
    "runs_succeeded": runs_succeeded,
    "verification_report_present": verification_report_present,
    "verification_passed": verification_passed,
    "paper_present": paper_present,
    "paper_depth_rubric": paper_depth_rubric,
    "paper_pdf_present": paper_pdf_present,
    "paper_manifest_valid": paper_manifest_valid,
    "paper_numbers_traceable": paper_numbers_traceable,
    "paper_web_traceable": paper_web_traceable,
    "paper_html_present": paper_html_present,
    "audit_report_present": audit_report_present,
    "audit_clean": audit_clean,
}


def run_validators(names: list[str], run_dir: str | Path, skill_root: str | Path) -> list[dict]:
    run_dir = Path(run_dir)
    skill_root = Path(skill_root)
    results = []
    for name in names:
        func = VALIDATORS.get(name)
        if func is None:
            results.append(_result(name, "fail", f"未知校验器: {name}"))
            continue
        try:
            results.append(func(run_dir, skill_root))
        except Exception as exc:  # 校验器异常视为失败，避免带病放行
            results.append(_result(name, "fail", f"校验器异常: {exc}"))
    return results
