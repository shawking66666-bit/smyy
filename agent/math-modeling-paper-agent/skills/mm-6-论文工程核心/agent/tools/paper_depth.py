"""论文深度评分。

按结构与证据要素给 paper.md 打分，不评价具体结论是否正确。评分结果用于
步骤 5 提交校验与最终校验清单，缺核心要素时阻止提交。
"""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path

_HEADING = re.compile(r"^(#{1,4})\s+(.+?)\s*$")
_NUMBER = re.compile(r"(?<![\w.])((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?![\w.])")
_YEAR = re.compile(r"^(?:19|20)\d{2}$")
_TABLE_ROW = re.compile(r"^\s*\|.+\|\s*$")
_TABLE_SEP = re.compile(r"^\s*\|[\s:|-]+\|\s*$")
_LIST_ITEM = re.compile(r"^\s*(?:[-*+]|\d+[.)、])\s+(.+)$")

_JUSTIFY = ("因为", "由于", "题面", "依据", "未给出", "保证", "避免", "不计", "只", "无法")
_METHODS = (
    "算法", "求解", "迭代", "递推", "单纯形", "动态规划", "线性规划",
    "整数规划", "非线性规划", "遗传", "模拟退火", "启发式", "枚举", "搜索",
)
_VALIDATION = (
    "检验", "验证", "残差", "误差", "回代", "守恒", "敏感性", "灵敏度",
    "稳健", "鲁棒", "边界", "对比", "基准", "复算", "核对", "复现",
)
_LIMIT = ("局限", "不足", "改进", "推广", "后续")
_HYPE = ("赋能", "助力", "深度融合", "综上所述", "新篇章", "里程碑")

_WEIGHTS = {
    "abstract": 2,
    "assumptions": 2,
    "symbols": 1,
    "model": 2,
    "solution": 1,
    "results": 2,
    "validation": 2,
    "limitations": 1,
    "references": 1,
    "writing": 1,
    "length": 2,
    "exhibits": 1,
}

_MANDATORY = ("abstract", "assumptions", "model", "results", "validation", "limitations")


def _now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _split_sections(text: str) -> list[dict]:
    """按二级标题聚合成章，三级标题只作为章的节目录保留。"""
    sections: list[dict] = []
    current: dict | None = None
    for line in text.splitlines():
        match = _HEADING.match(line)
        if match:
            level = len(match.group(1))
            title = match.group(2).strip()
            if level <= 2:
                if current is not None:
                    current["body"] = "\n".join(current.pop("lines")).strip()
                current = {
                    "level": level,
                    "title": title,
                    "children": [],
                    "lines": [line],
                }
                sections.append(current)
            elif current is not None:
                current["children"].append(title)
                current["lines"].append(line)
        elif current is not None:
            current["lines"].append(line)
    if current is not None:
        current["body"] = "\n".join(current.pop("lines")).strip()
    for section in sections:
        section.setdefault("body", "")
    return sections


def _h2(sections: list[dict]) -> list[dict]:
    return [s for s in sections if s["level"] == 2]


def _matches(section: dict, needles: tuple[str, ...]) -> bool:
    titles = [section["title"], *section.get("children", [])]
    return any(needle in title for title in titles for needle in needles)


def _find(sections: list[dict], *needles: str) -> list[dict]:
    return [s for s in _h2(sections) if _matches(s, needles)]


def _numbers(text: str) -> list[str]:
    values = []
    for match in _NUMBER.finditer(text):
        raw = match.group(1).replace(",", "")
        if _YEAR.match(raw):
            continue
        values.append(raw)
    return values


def _result_numbers(text: str) -> list[str]:
    out = []
    for match in _NUMBER.finditer(text):
        raw = match.group(1)
        digits = raw.replace(",", "").replace(".", "")
        if _YEAR.match(raw.replace(",", "")):
            continue
        if "." in raw or "," in raw or len(digits) >= 3:
            out.append(raw)
    return out


def _paragraphs(body: str) -> list[str]:
    blocks = [b.strip() for b in re.split(r"\n\s*\n", body) if b.strip()]
    items = [m.group(1).strip() for line in body.splitlines() if (m := _LIST_ITEM.match(line))]
    if items:
        return items
    numbered = [
        line.strip()
        for line in body.splitlines()
        if re.match(r"^(?:假设|设)\s*[一二三四五六七八九十\d]", line.strip())
    ]
    return numbered if len(numbered) >= 3 else blocks


def _count_tables(text: str) -> int:
    return sum(1 for line in text.splitlines() if _TABLE_SEP.match(line))


def _has_equation(text: str) -> bool:
    if re.search(r"\$\$.+?\$\$", text, re.S):
        return True
    if re.search(r"\\\[.+?\\\]", text, re.S) or re.search(r"\\begin\{", text):
        return True
    return bool(re.search(r"(?<!\$)\$[^$\n]+\$(?!\$)", text))


def _item(item_id: str, label: str, status: str, detail: str, weight: int | None = None) -> dict:
    weight = _WEIGHTS[item_id] if weight is None else weight
    earned = weight if status == "pass" else weight / 2 if status == "partial" else 0
    return {
        "id": item_id,
        "label": label,
        "status": status,
        "weight": weight,
        "earned": earned,
        "detail": detail,
    }


def evaluate(paper_path: str | Path) -> dict:
    path = Path(paper_path)
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    sections = _split_sections(text)
    h2 = _h2(sections)
    items: list[dict] = []

    abstract = _find(sections, "摘要")
    if not abstract:
        items.append(_item("abstract", "摘要含方法与结果", "fail", "未找到摘要章节"))
    else:
        body = abstract[0]["body"]
        nums = _result_numbers(body)
        if len(body) < 150:
            items.append(_item("abstract", "摘要含方法与结果", "fail", f"摘要仅 {len(body)} 字符"))
        elif len(nums) < 2:
            items.append(_item("abstract", "摘要含方法与结果", "partial", "摘要缺少两个以上结果数字"))
        else:
            items.append(_item("abstract", "摘要含方法与结果", "pass", f"摘要 {len(body)} 字符，结果数字 {len(nums)} 个"))

    assumption_sections = _find(sections, "假设")
    if not assumption_sections:
        items.append(_item("assumptions", "假设成条且给出理由", "fail", "未找到模型假设章节"))
    else:
        assumption_body = "\n\n".join(s["body"] for s in assumption_sections)
        blocks = _paragraphs(assumption_body)
        if len([b for b in blocks if len(b) >= 12]) < 3:
            rows = [
                line.strip()
                for line in assumption_body.splitlines()
                if _TABLE_ROW.match(line) and not _TABLE_SEP.match(line)
            ]
            if len(rows) >= 4:
                blocks = rows[1:]
        substantive = [b for b in blocks if len(b) >= 12]
        justified = [b for b in substantive if any(word in b for word in _JUSTIFY)]
        if len(substantive) < 3:
            items.append(_item("assumptions", "假设成条且给出理由", "fail",
                               f"有效假设 {len(substantive)} 条，少于 3 条"))
        elif len(justified) < 2:
            items.append(_item("assumptions", "假设成条且给出理由", "partial",
                               f"{len(substantive)} 条假设中仅 {len(justified)} 条说明理由"))
        else:
            items.append(_item("assumptions", "假设成条且给出理由", "pass",
                               f"{len(substantive)} 条假设，{len(justified)} 条带理由"))

    symbol_sections = _find(sections, "符号")
    if not symbol_sections:
        items.append(_item("symbols", "符号说明齐全", "fail", "未找到符号说明章节"))
    else:
        body = "\n".join(s["body"] for s in symbol_sections)
        symbol_tokens = {m.group(0) for m in re.finditer(r"(?<![A-Za-z])[A-Za-z](?:[_^][A-Za-z0-9{]+)?(?![A-Za-z])", body)}
        if _count_tables(body) >= 1 or len(body) >= 80 or len(symbol_tokens) >= 3:
            items.append(_item("symbols", "符号说明齐全", "pass",
                               f"{len(symbol_tokens)} 个符号 / {_count_tables(body)} 张表"))
        else:
            items.append(_item("symbols", "符号说明齐全", "partial", "符号说明过短"))

    model_sections = _find(sections, "模型")
    if not model_sections:
        items.append(_item("model", "模型建立含公式", "fail", "未找到模型建立章节"))
    else:
        body = "\n\n".join(s["body"] for s in model_sections)
        if not _has_equation(body):
            items.append(_item("model", "模型建立含公式", "fail", "模型章节没有公式"))
        elif len(body) < 250:
            items.append(_item("model", "模型建立含公式", "partial", f"模型章节仅 {len(body)} 字符"))
        else:
            items.append(_item("model", "模型建立含公式", "pass", f"模型章节 {len(body)} 字符且含公式"))

    methods = [word for word in _METHODS if word in text]
    reproducible = any(word in text for word in ("代码/", "脚本", "求解器", "复现"))
    if len(methods) >= 2 and reproducible:
        items.append(_item("solution", "求解方法与可复现线索", "pass",
                           f"方法关键词 {len(methods)} 个，含代码或复现说明"))
    elif methods and reproducible:
        items.append(_item("solution", "求解方法与可复现线索", "partial", f"仅识别到方法 {methods[0]}"))
    else:
        items.append(_item("solution", "求解方法与可复现线索", "fail", "缺少求解方法或复现线索"))

    result_sections = _find(sections, "结果")
    if not result_sections:
        items.append(_item("results", "结果章有表图与数字", "fail", "未找到结果章节"))
    else:
        body = "\n\n".join(s["body"] for s in result_sections)
        has_table = _count_tables(body) >= 1
        has_figure = "![" in body
        nums = _result_numbers(body)
        if len(body) < 200:
            items.append(_item("results", "结果章有表图与数字", "fail", f"结果章节仅 {len(body)} 字符"))
        elif not (has_table or has_figure):
            items.append(_item("results", "结果章有表图与数字", "fail", "结果章节没有表或图"))
        elif len(nums) < 3:
            items.append(_item("results", "结果章有表图与数字", "partial", "结果数字少于 3 个"))
        else:
            items.append(_item("results", "结果章有表图与数字", "pass",
                               f"{len(body)} 字符 / 表 {_count_tables(body)} / 图 {'有' if has_figure else '无'}"))

    found_validation = [word for word in _VALIDATION if word in text]
    if len(found_validation) >= 3:
        items.append(_item("validation", "检验或敏感性分析", "pass",
                           f"识别到 {len(found_validation)} 类校验线索"))
    elif len(found_validation) >= 2:
        items.append(_item("validation", "检验或敏感性分析", "partial",
                           f"仅识别到 {'、'.join(found_validation)}"))
    else:
        items.append(_item("validation", "检验或敏感性分析", "fail", "缺少检验、误差或敏感性分析"))

    limit_sections = _find(sections, "评价", "局限")
    limit_words = [word for word in _LIMIT if word in text]
    if limit_sections and limit_words:
        items.append(_item("limitations", "局限与改进方向", "pass",
                           f"评价章节存在，含 {'、'.join(limit_words[:3])}"))
    elif limit_sections or limit_words:
        items.append(_item("limitations", "局限与改进方向", "partial", "有评价文字但缺少局限或改进"))
    else:
        items.append(_item("limitations", "局限与改进方向", "fail", "缺少模型评价与局限"))

    ref_sections = _find(sections, "参考文献")
    citations = len(re.findall(r"\[\d+\]", text))
    if ref_sections:
        items.append(_item("references", "参考文献", "pass", f"参考文献章节 {len(ref_sections)} 个"))
    elif citations >= 3:
        items.append(_item("references", "参考文献", "partial", f"{citations} 处编号引用但无参考文献表"))
    else:
        items.append(_item("references", "参考文献", "fail", "缺少参考文献"))

    hype = [word for word in _HYPE if word in text]
    if re.search(r"显著(?!性)", text):
        hype.append("显著")
    if re.search(r"不仅[^。；\n]{0,30}而且", text):
        hype.append("不仅…而且")
    if hype:
        items.append(_item("writing", "技术书面语", "fail", f"禁用套话: {'、'.join(hype[:4])}"))
    else:
        items.append(_item("writing", "技术书面语", "pass", "未发现禁用套话"))

    chars = len(text.strip())
    if chars >= 8000:
        items.append(_item("length", "正文篇幅", "pass", f"{chars} 字符"))
    elif chars >= 5000:
        items.append(_item("length", "正文篇幅", "partial", f"{chars} 字符，偏短"))
    else:
        items.append(_item("length", "正文篇幅", "fail", f"{chars} 字符，不足 5000"))

    tables = _count_tables(text)
    figures = len(re.findall(r"!\[", text))
    if tables >= 2 and figures >= 1:
        items.append(_item("exhibits", "表图数量", "pass", f"{tables} 表 / {figures} 图"))
    elif tables >= 1 and figures >= 1:
        items.append(_item("exhibits", "表图数量", "partial", f"{tables} 表 / {figures} 图，表偏少"))
    elif tables >= 2:
        items.append(_item("exhibits", "表图数量", "partial", f"{tables} 表 / 无图"))
    else:
        items.append(_item("exhibits", "表图数量", "fail", f"{tables} 表 / {figures} 图"))

    earned = sum(item["earned"] for item in items)
    total = sum(item["weight"] for item in items)
    ratio = earned / total if total else 0
    percent = round(100 * ratio)
    failed = [item["id"] for item in items if item["status"] == "fail"]
    missing = [item["label"] for item in items if item["status"] != "pass"]
    if any(item_id in _MANDATORY for item_id in failed):
        status = "fail"
    elif ratio < 0.85:
        status = "warn"
    else:
        status = "pass"

    return {
        "schema_version": "1.0",
        "generated_at": _now(),
        "status": status,
        "score": round(earned, 1),
        "total": total,
        "percent": percent,
        "stats": {
            "chars": chars,
            "sections": len(h2),
            "tables": tables,
            "figures": figures,
            "equations": len(re.findall(r"\$\$.+?\$\$", text, re.S))
            + len(re.findall(r"(?<!\$)\$[^$\n]+\$(?!\$)", text)),
            "result_numbers": len(_result_numbers(text)),
        },
        "items": items,
        "missing": missing,
        "failed": failed,
    }


def format_detail(result: dict) -> str:
    if result["status"] == "pass":
        return f"深度 {result['score']}/{result['total']}（{result['percent']}%），要素齐全"
    text = f"深度 {result['score']}/{result['total']}（{result['percent']}%），待补：{'、'.join(result['missing'][:6])}"
    if len(result["missing"]) > 6:
        text += f" 等 {len(result['missing'])} 项"
    return text
