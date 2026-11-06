"""论文数字溯源校验。

建立三通道数值注册表：
- quote  ：题面文本与 problem_spec 常数；
- data   ：数据/ 下代码导出的表格与 JSON；
- derived：论文/paper_trace.yaml 中声明、且与源文件核对一致的推导值。

然后扫描论文正文，排除年份、日期、章节号、表图号、参考文献等非数值语境，
任何无法匹配注册表的数字都判为「无出处数字」。
"""

from __future__ import annotations

import argparse
import bisect
import csv
import json
import math
import re
import sys
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable

from agent.runtime.artifacts import atomic_write_json, atomic_write_text, now_iso
from agent.runtime.errors import ContractError, ToolError

try:
    import yaml
except ImportError:  # pragma: no cover
    yaml = None

_TOKEN_RE = re.compile(
    r"(?<![A-Za-z0-9_.])[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?(?![\d.])"
)
_DATE_RE = re.compile(r"^\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?")
_SHORT_DATE_RE = re.compile(r"^\d{1,2}月\d{1,2}日")
_TIME_RE = re.compile(r"^\d{1,2}:\d{2}")
_SCALE_RE = re.compile(r"^\s*(亿|万|千|百)")
_NUMBERING_RE = re.compile(r"^\s*(?:[-*+]\s+)?(?:\d+(?:\.\d+)*)[.、)]?\s")
_ASCII_DIGITS = str.maketrans("０１２３４５６７８９，．－＋％", "0123456789,.-+%")

_CHANNEL_PRIORITY = {"derived": 3, "data": 2, "quote": 1}
_SCALES = {"百": 1e2, "千": 1e3, "万": 1e4, "亿": 1e8}


@dataclass
class Token:
    text: str
    value: float
    start: int
    end: int
    decimals: int
    percent: bool
    scale: float


class Registry:
    def __init__(self) -> None:
        self._channels: dict[float, set[str]] = {}
        self._sorted: list[float] = []
        self._built = False

    def add(self, value: Any, channel: str) -> None:
        number = _as_float(value)
        if number is None or not math.isfinite(number):
            return
        key = round(number, 9)
        self._channels.setdefault(key, set()).add(channel)
        self._built = False

    def extend(self, values: Iterable[Any], channel: str) -> None:
        for value in values:
            self.add(value, channel)

    def build(self) -> None:
        self._sorted = sorted(self._channels)
        self._built = True

    def match(self, value: float, tolerance: float) -> set[str]:
        if not self._built:
            self.build()
        if not self._sorted:
            return set()
        target = round(value, 9)
        idx = bisect.bisect_left(self._sorted, target - tolerance)
        found: set[str] = set()
        while idx < len(self._sorted) and self._sorted[idx] <= target + tolerance:
            found |= self._channels.get(self._sorted[idx], set())
            idx += 1
        return found

    def counts(self) -> dict:
        counts = {"quote": 0, "data": 0, "derived": 0}
        for channels in self._channels.values():
            for channel in channels:
                counts[channel] = counts.get(channel, 0) + 1
        return counts

    def __len__(self) -> int:
        return len(self._channels)


def _as_float(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        value = float(value)
        return value if math.isfinite(value) else None
    if isinstance(value, str):
        text = value.strip().replace(",", "").replace("，", "").replace("%", "")
        try:
            return float(text)
        except ValueError:
            return None
    return None


def _mask_pattern(text: str, pattern: re.Pattern, replacement: str | None = None) -> str:
    def repl(match: re.Match) -> str:
        if replacement is not None:
            return replacement + " " * max(0, len(match.group(0)) - len(replacement))
        return re.sub(r"[^\n]", " ", match.group(0))

    return pattern.sub(repl, text)


def mask_non_auditable(text: str) -> str:
    """屏蔽代码块、URL、引用编号与表格分隔行，保持字符位置不变。"""
    text = text.translate(_ASCII_DIGITS)
    text = _mask_pattern(text, re.compile(r"```.*?```", re.DOTALL))
    text = _mask_pattern(text, re.compile(r"`[^`\n]*`"))
    text = _mask_pattern(text, re.compile(r"<!--.*?-->", re.DOTALL))
    text = _mask_pattern(text, re.compile(r"https?://\S+"))
    text = _mask_pattern(text, re.compile(r"\]\([^)\n]*\)"), "]")
    text = _mask_pattern(text, re.compile(r"\[[0-9,\-\s]+\]"))
    text = _mask_pattern(text, re.compile(r"^\s*\|?[\s:|\-]{3,}\|?\s*$", re.MULTILINE))
    return text


def iter_tokens(text: str) -> Iterable[Token]:
    for match in _TOKEN_RE.finditer(text):
        raw = match.group(0)
        numeric = raw.replace(",", "")
        try:
            value = float(numeric)
        except ValueError:
            continue
        decimals = len(numeric.split(".", 1)[1]) if "." in numeric else 0
        if "e" in numeric.lower():
            decimals = 0
        after = text[match.end():match.end() + 4]
        percent = after.lstrip().startswith("%") or text[max(0, match.start() - 3):match.start()].endswith("百分之")
        scale_match = _SCALE_RE.match(after)
        scale = _SCALES.get(scale_match.group(1), 1.0) if scale_match else 1.0
        yield Token(raw, value, match.start(), match.end(), decimals, percent, scale)


def _line_context(text: str, start: int, end: int) -> tuple[int, str]:
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", end)
    if line_end == -1:
        line_end = len(text)
    return text.count("\n", 0, start) + 1, text[line_start:line_end].strip()


def exemption_reason(token: Token, text: str) -> str | None:
    raw = token.text.replace(",", "")
    before = text[max(0, token.start - 16):token.start]
    after = text[token.end:token.end + 16]
    before_trim = before.rstrip()
    after_trim = after.lstrip()
    tail = text[token.start:token.start + 24]
    line_no, line = _line_context(text, token.start, token.end)

    if _DATE_RE.match(tail) or _SHORT_DATE_RE.match(tail) or _TIME_RE.match(tail):
        return "日期或时刻"
    if re.search(r"[A-Za-z]{2,}[\s\-_/]+$", before):
        return "技术标识"
    if re.fullmatch(r"\d{4}", raw) and 1900 <= token.value <= 2099:
        return "年份"
    if re.fullmatch(r"\d{1,2}", raw) and after_trim.startswith(("月", "日", "时", "分", "秒")):
        return "日期或时刻"
    if re.search(r"(?:表|图|Table|Figure|Fig\.?)\s*[\dA-Za-z.\-]*$", before):
        return "表图编号"
    if before_trim.endswith(("第", "式")) and after_trim.startswith(("章", "节", "部分", "步", "阶段", "问", "页", "式", "条", "类", "种", "组")):
        return "章节或编号"
    if before_trim.endswith(("问题", "Q", "A", "题")) and token.value < 1000:
        return "题号"
    line_start = text.rfind("\n", 0, token.start) + 1
    offset = token.start - line_start
    if _NUMBERING_RE.match(line) and offset <= len(line) - len(line.lstrip()) + 3:
        return "列表编号"
    if re.match(r"^\s*[（(]\s*\d+\s*[）)]", line) and token.value <= 50:
        return "列表编号"
    return None


def token_candidates(token: Token) -> list[tuple[float, float]]:
    """返回 (候选值, 容差) 列表，覆盖百分数、万/亿单位与四舍五入。"""
    if token.decimals == 0:
        tolerance = 0.5 if abs(token.value) >= 1000 else 0.0
    else:
        tolerance = 0.5 * (10 ** -token.decimals)
    base = token.value * token.scale
    candidates = [(base, tolerance * token.scale)]
    if token.percent:
        candidates.append((base / 100.0, tolerance * token.scale / 100.0))
    if token.scale != 1.0:
        candidates.append((token.value, tolerance))
    return candidates


def value_matches(value: float, token: Token) -> bool:
    for candidate, tolerance in token_candidates(token):
        if abs(value - candidate) <= tolerance + 1e-9:
            return True
    return False


def _extract_csv(path: Path, maximum_bytes: int) -> list[float]:
    values: list[float] = []
    for encoding in ("utf-8-sig", "gb18030"):
        try:
            with path.open("r", encoding=encoding, newline="") as fh:
                reader = csv.reader(fh)
                for row in reader:
                    for cell in row:
                        number = _as_float(cell)
                        if number is not None:
                            values.append(number)
            return values
        except UnicodeDecodeError:
            values = []
    return values


def _extract_xlsx(path: Path) -> list[float]:
    try:
        import openpyxl
    except ImportError:
        return []
    values: list[float] = []
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        for sheet in workbook.worksheets:
            for row in sheet.iter_rows(values_only=True):
                for cell in row:
                    number = _as_float(cell)
                    if number is not None:
                        values.append(number)
    finally:
        workbook.close()
    return values


def _extract_json_numbers(data: Any, depth: int = 0) -> list[float]:
    if depth > 12:
        return []
    values: list[float] = []
    if isinstance(data, dict):
        for value in data.values():
            values.extend(_extract_json_numbers(value, depth + 1))
    elif isinstance(data, list):
        for value in data:
            values.extend(_extract_json_numbers(value, depth + 1))
    elif isinstance(data, (int, float)) and not isinstance(data, bool):
        number = _as_float(data)
        if number is not None:
            values.append(number)
    elif isinstance(data, str):
        number = _as_float(data)
        if number is not None:
            values.append(number)
    return values


def extract_numbers_from_file(path: str | Path, maximum_bytes: int = 80 * 1024 * 1024) -> list[float]:
    path = Path(path)
    if not path.exists() or not path.is_file():
        return []
    if path.stat().st_size > maximum_bytes:
        return []
    suffix = path.suffix.lower()
    if suffix in (".xlsx", ".xlsm"):
        return _extract_xlsx(path)
    if suffix == ".csv":
        return _extract_csv(path, maximum_bytes)
    if suffix == ".json":
        try:
            return _extract_json_numbers(json.loads(path.read_text(encoding="utf-8")))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return []
    if suffix in (".md", ".txt"):
        try:
            text = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            return []
        return [t.value for t in iter_tokens(mask_non_auditable(text))]
    return []


def data_files(run_dir: Path) -> list[Path]:
    root = run_dir / "数据"
    if not root.exists():
        return []
    files = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if path.name == "manifest.json":
            continue
        if any(part.startswith(".") for part in path.relative_to(root).parts):
            continue
        if path.suffix.lower() in (".csv", ".xlsx", ".xlsm", ".json", ".md", ".txt"):
            files.append(path)
    return files


def problem_numbers(run_dir: Path) -> list[float]:
    values: list[float] = []
    text_path = run_dir / "解析" / "problem_text.md"
    if text_path.exists():
        text = mask_non_auditable(text_path.read_text(encoding="utf-8-sig"))
        values.extend(t.value for t in iter_tokens(text))
    spec_path = run_dir / "解析" / "problem_spec.json"
    if spec_path.exists():
        try:
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            spec = {}
        for item in spec.get("constants", []) or []:
            number = _as_float(item.get("value"))
            if number is None:
                continue
            values.append(number)
            unit = str(item.get("unit", ""))
            if "亿" in unit:
                values.append(number * 1e8)
            elif "万" in unit:
                values.append(number * 1e4)
    return values


def build_registry(run_dir: str | Path) -> tuple[Registry, dict]:
    run_dir = Path(run_dir)
    registry = Registry()
    quote = problem_numbers(run_dir)
    registry.extend(quote, "quote")
    data_count = 0
    files = data_files(run_dir)
    for path in files:
        values = extract_numbers_from_file(path)
        registry.extend(values, "data")
        data_count += len(values)
    registry.build()
    return registry, {
        "quote_values": len(quote),
        "data_files": len(files),
        "data_values": data_count,
        "registry_size": len(registry),
    }


def load_trace(run_dir: Path) -> dict:
    path = run_dir / "论文" / "paper_trace.yaml"
    if not path.exists():
        return {"claims": []}
    if yaml is None:
        raise ContractError("缺少 PyYAML，无法读取 paper_trace.yaml")
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    data.setdefault("claims", [])
    return data


def _source_path(run_dir: Path, source: str) -> Path | None:
    source = (source or "").strip()
    if not source:
        return None
    candidate = Path(source)
    if not candidate.is_absolute():
        candidate = run_dir / candidate
    return candidate.resolve()


def _allowed_source(run_dir: Path, path: Path, channel: str) -> bool:
    allowed_roots = [run_dir / "数据", run_dir / "图表"]
    if channel == "quote":
        allowed_roots += [run_dir / "解析"]
    for root in allowed_roots:
        try:
            if path == root.resolve() or root.resolve() in path.parents:
                return True
        except OSError:
            continue
    return False


def _value_in_text(value: float, text: str, decimals: int = 6) -> bool:
    tolerance = 0.5 * (10 ** -decimals) + 1e-9
    for token in iter_tokens(mask_non_auditable(text)):
        for candidate, tol in token_candidates(token):
            if abs(candidate - value) <= max(tol, tolerance):
                return True
    return False


def validate_trace(run_dir: Path, registry: Registry, paper_text: str) -> tuple[list[dict], int]:
    trace = load_trace(run_dir)
    issues: list[dict] = []
    verified = 0
    for index, claim in enumerate(trace.get("claims", []) or [], start=1):
        cid = str(claim.get("id") or f"C{index:03d}")
        raw_value = claim.get("value")
        value = _as_float(raw_value)
        channel = str(claim.get("channel", "derived"))
        source = str(claim.get("source", ""))
        if value is None:
            issues.append({
                "id": f"T{index:03d}", "claim": cid, "token": str(raw_value),
                "reason": "trace 声明的 value 不是数值", "source": source,
            })
            continue
        path = _source_path(run_dir, source)
        if path is None or not path.exists():
            issues.append({
                "id": f"T{index:03d}", "claim": cid, "token": str(raw_value),
                "reason": f"trace 源文件不存在: {source or '(空)'}", "source": source,
            })
            continue
        if not _allowed_source(run_dir, path, channel):
            issues.append({
                "id": f"T{index:03d}", "claim": cid, "token": str(raw_value),
                "reason": f"trace 源文件不在允许目录: {source}", "source": source,
            })
            continue
        source_values = extract_numbers_from_file(path)
        decimals = len(str(raw_value).split(".", 1)[1]) if "." in str(raw_value) else 0
        tolerance = 0.5 * (10 ** -min(decimals, 6)) + 1e-9
        if not any(abs(v - value) <= tolerance for v in source_values):
            issues.append({
                "id": f"T{index:03d}", "claim": cid, "token": str(raw_value),
                "reason": f"trace 值 {raw_value} 未在源文件 {source} 中找到", "source": source,
            })
            continue
        if not _value_in_text(value, paper_text, decimals=min(decimals, 6)):
            issues.append({
                "id": f"T{index:03d}", "claim": cid, "token": str(raw_value),
                "reason": f"trace 值 {raw_value} 未在论文正文中出现", "source": source,
            })
            continue
        registry.add(value, "derived")
        verified += 1
    registry.build()
    return issues, verified


def audit_paper(
    run_dir: str | Path,
    paper_path: str | Path | None = None,
    max_issues: int = 200,
    *,
    validate_claims: bool = True,
    extra_values: Iterable[float] = (),
) -> dict:
    """扫描论文数字是否可溯源。

    `validate_claims=False` 用于网页稿等全文子集：只核对数字是否在注册表中，
    不要求每条 trace 声明都出现在该文件里。`extra_values` 用于登记校验报告
    自身的统计数（总数、可溯源数等），这些数已在报告中生成，可被二次引用。
    """
    run_dir = Path(run_dir).resolve()
    paper = Path(paper_path) if paper_path else run_dir / "论文" / "paper.md"
    if not paper.is_absolute():
        paper = run_dir / paper
    if not paper.exists():
        raise ToolError(f"论文不存在: {paper}")

    registry, stats = build_registry(run_dir)
    extra = [float(value) for value in extra_values if value is not None]
    if extra:
        registry.extend(extra, "derived")
        registry.build()
    raw_text = paper.read_text(encoding="utf-8-sig")
    text = mask_non_auditable(raw_text)
    if validate_claims:
        trace_issues, claims_verified = validate_trace(run_dir, registry, raw_text)
        claims_total = len(load_trace(run_dir).get("claims", []) or [])
    else:
        trace_issues, claims_verified, claims_total = [], 0, 0

    issues: list[dict] = []
    exempt: dict[str, int] = {}
    channels = {"quote": 0, "data": 0, "derived": 0}
    total = 0
    traceable = 0
    for token in iter_tokens(text):
        total += 1
        reason = exemption_reason(token, text)
        if reason:
            exempt[reason] = exempt.get(reason, 0) + 1
            continue
        matched: set[str] = set()
        for candidate, tolerance in token_candidates(token):
            matched |= registry.match(candidate, tolerance)
        if matched:
            traceable += 1
            channel = max(matched, key=lambda c: _CHANNEL_PRIORITY.get(c, 0))
            channels[channel] = channels.get(channel, 0) + 1
        elif len(issues) < max_issues:
            line_no, context = _line_context(text, token.start, token.end)
            issues.append({
                "id": f"N{len(issues) + 1:03d}",
                "line": line_no,
                "token": token.text,
                "context": context[:160],
                "reason": "未在题面、附件数据或已核验 trace 中找到同源数值",
            })

    issues.extend(trace_issues)
    for issue in issues:
        if "issue_id" not in issue:
            issue["issue_id"] = issue.get("id", "")

    status = "pass" if not issues else "fail"
    result = {
        "schema_version": "1.0",
        "generated_at": now_iso(),
        "paper": paper.as_posix(),
        "status": status,
        "totals": {
            "numbers": total,
            "traceable": traceable,
            "exempt": sum(exempt.values()),
            "issues": len(issues),
            "claims": claims_total,
            "claims_verified": claims_verified,
        },
        "channels": channels,
        "exemptions": exempt,
        "registry": stats,
        "issues": issues,
    }
    return result


def write_audit_markdown(result: dict, out_path: str | Path) -> Path:
    lines = [
        "# 论文数字溯源校验清单",
        "",
        f"- 生成时间：{result['generated_at']}",
        f"- 论文文件：{Path(result['paper']).name}",
        f"- 结论：**{'通过' if result['status'] == 'pass' else '存在待修正项'}**",
        "",
        "## 统计",
        "",
        "| 指标 | 数量 |",
        "| --- | ---: |",
        f"| 正文数字（含语境判断） | {result['totals']['numbers']} |",
        f"| 可溯源数字 | {result['totals']['traceable']} |",
        f"| 豁免数字 | {result['totals']['exempt']} |",
        f"| 待修正项 | {result['totals']['issues']} |",
        f"| trace 声明 | {result['totals']['claims']} |",
        f"| trace 已核验 | {result['totals']['claims_verified']} |",
        "",
        "## 溯源渠道",
        "",
        "| 渠道 | 命中数 |",
        "| --- | ---: |",
        f"| 题面引文 | {result['channels'].get('quote', 0)} |",
        f"| 附件与导出数据 | {result['channels'].get('data', 0)} |",
        f"| 代码推导 trace | {result['channels'].get('derived', 0)} |",
        "",
    ]
    if result.get("exemptions"):
        lines += ["## 豁免类型", "", "| 类型 | 数量 |", "| --- | ---: |"]
        for reason, count in sorted(result["exemptions"].items(), key=lambda kv: -kv[1]):
            lines.append(f"| {reason} | {count} |")
        lines.append("")

    if result["issues"]:
        lines += ["## 待修正项", "", "| 编号 | 位置 | 数字 | 语境 | 原因 |", "| --- | --- | --- | --- | --- |"]
        for issue in result["issues"]:
            if "line" in issue:
                position = f"第 {issue['line']} 行"
            else:
                position = f"trace {issue.get('claim', '')}"
            context = str(issue.get("context") or issue.get("reason", "")).replace("|", "\\|")[:100]
            reason = str(issue.get("reason", "")).replace("|", "\\|")
            lines.append(f"| {issue['id']} | {position} | {issue.get('token', '')} | {context} | {reason} |")
        lines.append("")
        lines.append("处置方式：补数据来源、改模型重算、或改为不含该数字的定性表述，随后复跑校验。")
    else:
        lines += ["## 待修正项", "", "无。", ""]

    lines += ["## 说明", "", "豁免仅覆盖年份、日期时刻、章节号、表图号、列表编号与参考文献编号，不覆盖任何计算结论。"]
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(out_path, "\n".join(lines) + "\n")
    return out_path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="校验论文数字是否可溯源")
    parser.add_argument("--run", required=True, help="运行目录")
    parser.add_argument("--paper", default=None, help="论文路径，缺省为 论文/paper.md")
    parser.add_argument("--out", default=None, help="JSON 输出路径")
    parser.add_argument("--markdown", default=None, help="Markdown 清单输出路径")
    parser.add_argument("--max-issues", type=int, default=200)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    try:
        result = audit_paper(args.run, args.paper, max_issues=args.max_issues)
    except (ToolError, ContractError) as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 2

    out = Path(args.out) if args.out else Path(args.run) / "校验报告" / "number_audit.json"
    atomic_write_json(out, result)
    if args.markdown:
        write_audit_markdown(result, args.markdown)

    if args.json:
        print(json.dumps({k: result[k] for k in ("status", "totals", "channels", "registry")}, ensure_ascii=False, indent=2))
    else:
        print(f"[{result['status'].upper()}] 数字 {result['totals']['numbers']} 个，可溯源 {result['totals']['traceable']} 个，"
              f"豁免 {result['totals']['exempt']} 个，待修正 {result['totals']['issues']} 项")
        for issue in result["issues"][:10]:
            location = f"第{issue['line']}行" if "line" in issue else issue.get("claim", "")
            print(f"  {issue['id']} {location}: {issue.get('token')} — {issue.get('reason')}")
        if len(result["issues"]) > 10:
            print(f"  ……其余 {len(result['issues']) - 10} 项见 {out}")
    return 0 if result["status"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
