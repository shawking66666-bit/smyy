# -*- coding: utf-8 -*-
"""Deterministic deck normalization and enrichment.

The LLM supplies the narrative; this module guarantees the reference-example
structure, real attachment charts, and usable interactions on every run.
"""
from __future__ import annotations

import html
import json
import math
import re
from copy import deepcopy
from typing import Any, Dict, Iterable, List, Optional, Tuple

_CN_DIGITS = "零一二三四五六七八九十"
_CN_MAP = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}


def chinese_number(value: int) -> str:
    if value <= 0:
        return str(value)
    if value <= 10:
        return _CN_DIGITS[value]
    if value < 20:
        return "十" + (_CN_DIGITS[value - 10] if value > 10 else "")
    tens, ones = divmod(value, 10)
    return _CN_DIGITS[tens] + "十" + (_CN_DIGITS[ones] if ones else "")


def _parse_number(token: str) -> Optional[int]:
    token = (token or "").strip()
    if token.isdigit():
        return int(token)
    if token in _CN_MAP:
        return _CN_MAP[token]
    if token.startswith("十"):
        return 10 + _CN_MAP.get(token[1:], 0)
    if "十" in token:
        left, right = token.split("十", 1)
        return _CN_MAP.get(left, 1) * 10 + _CN_MAP.get(right, 0)
    return None


def infer_question_count(question: str, parts: Optional[List[dict]] = None) -> int:
    nums = []
    for token in re.findall(r"问题\s*([一二三四五六七八九十百0-9]+)", question or ""):
        value = _parse_number(token)
        if value:
            nums.append(value)
    if nums:
        return max(1, min(12, max(nums)))
    return max(1, min(12, max(0, len(parts or []) - 1) or 1))


def _blank_global_scene(index: int) -> dict:
    defaults = [
        ("一  对象与关系", "全局底图", "先把系统中的角色、能量流与决策流连起来", "点击节点查看每个对象的职责与约束。"),
        ("二  附件与任务", "数据地图", "把每个附件准确送到对应子问题", "点击矩阵列或切换标签，核对输入、输出模板和数据粒度。"),
        ("三  共同底座", "统一口径", "把时间尺度、状态递推与评价指标统一", "拖动时段游标并悬停曲线，观察所有子问题共享的数据底座。"),
    ]
    title, kicker, h1, lead = defaults[max(0, min(2, index))]
    return {"title": title, "kicker": kicker, "h1": h1, "small": "", "lead": lead, "blocks": []}


def _blank_question_scene(index: int) -> dict:
    cn = chinese_number(index)
    return {"title": f"问题{cn}  建模分析", "kicker": f"QUESTION {index}",
            "h1": f"问题{cn}：从新增条件到可交付策略",
            "small": "同一幕完成数据、模型、交互图表与结果口径",
            "lead": "只讲相对前一问新增的条件，并把决策变量、约束、费用和输出文件逐项对齐。", "blocks": []}


def _fill_scene_meta(scene: dict, fallback: dict) -> dict:
    out = deepcopy(scene) if isinstance(scene, dict) else {}
    for key in ("title", "kicker", "h1", "small", "lead"):
        if not str(out.get(key) or "").strip():
            out[key] = fallback.get(key, "")
    if not isinstance(out.get("blocks"), list):
        out["blocks"] = []
    return out


def _merge_question_scenes(scenes: List[dict], fallback: dict) -> dict:
    if not scenes:
        return deepcopy(fallback)
    merged = _fill_scene_meta(scenes[0], fallback)
    merged["blocks"] = [b for scene in scenes if isinstance(scene, dict) for b in (scene.get("blocks") or []) if isinstance(b, dict)]
    return merged


def _question_scenes(part: Optional[dict], index: int) -> List[dict]:
    """每问保留 1~3 幕：LLM 给的前 3 幕各自补齐元信息，第 4 幕起并入第 3 幕。"""
    fallback = _blank_question_scene(index)
    raw = [s for s in ((part or {}).get("scenes") or []) if isinstance(s, dict)]
    if not raw:
        return [_fill_scene_meta({}, fallback)]
    kept = [_fill_scene_meta(s, fallback) for s in raw[:3]]
    for extra in raw[3:]:
        kept[-1]["blocks"].extend(extra.get("blocks") or [])
    return kept


_INTERACTIVE_TYPES = {"pills", "matrix", "svgclick", "slider", "chart", "steps", "flow"}


def _collapse_thin_extra_scenes(part: dict) -> None:
    """第二幕/第三幕太薄就并回前一幕，避免把稀疏页交给结构闸门。"""
    scenes = part.get("scenes") or []
    i = 1
    while i < len(scenes):
        scene = scenes[i]
        blocks = [b for b in (scene.get("blocks") or []) if isinstance(b, dict)]
        has_interactive = any(str(b.get("type") or "") in _INTERACTIVE_TYPES or 'data-story=' in str(b.get("html") or "") for b in blocks)
        rich = len(blocks) >= 3 and has_interactive and len(json.dumps(scene, ensure_ascii=False)) >= 900
        if rich:
            i += 1
            continue
        scenes[i - 1].setdefault("blocks", []).extend(blocks)
        if not scenes[i - 1].get("takeaway") and scene.get("takeaway"):
            scenes[i - 1]["takeaway"] = scene["takeaway"]
        if not scenes[i - 1].get("source_anchor") and scene.get("source_anchor"):
            scenes[i - 1]["source_anchor"] = scene["source_anchor"]
        del scenes[i]


# 兼容旧调用名
_collapse_thin_second_scene = _collapse_thin_extra_scenes


def normalize_parts(parts: List[dict], question: str) -> Tuple[List[dict], int]:
    raw = [deepcopy(p) for p in (parts or []) if isinstance(p, dict)]
    count = infer_question_count(question, raw)
    global_part = next((p for p in raw if "全局" in str(p.get("name") or "")), None)
    if global_part is None and len(raw) >= count + 1:
        global_part = raw[0]
    remaining = [p for p in raw if p is not global_part]
    mapped: Dict[int, dict] = {}
    leftovers: List[dict] = []
    for part in remaining:
        match = re.search(r"问题\s*([一二三四五六七八九十百0-9]+)", str(part.get("name") or ""))
        idx = _parse_number(match.group(1)) if match else None
        if idx and 1 <= idx <= count and idx not in mapped:
            mapped[idx] = part
        else:
            leftovers.append(part)

    global_scenes = list((global_part or {}).get("scenes") or [])
    scenes: List[dict] = []
    for index in range(3):
        base = _blank_global_scene(index)
        scene = global_scenes[index] if index < len(global_scenes) else base
        scenes.append(_fill_scene_meta(scene, base))
    for extra in global_scenes[3:]:
        if isinstance(extra, dict):
            scenes[2]["blocks"].extend(extra.get("blocks") or [])
    normalized = [{"name": "全局问题分析", "scenes": scenes}]
    for index in range(1, count + 1):
        part = mapped.get(index) or (leftovers.pop(0) if leftovers else None)
        normalized.append({"name": f"问题{chinese_number(index)}分析", "scenes": _question_scenes(part, index)})
    return normalized, count


def _numbers(values: Any) -> List[float]:
    if not isinstance(values, list):
        return []
    out: List[float] = []
    for value in values:
        if isinstance(value, bool):
            continue
        try:
            number = float(value)
        except (TypeError, ValueError):
            continue
        if math.isfinite(number):
            out.append(number)
    return out


def _series(facts: Dict[str, Any], key: str) -> List[float]:
    return _numbers((facts.get("_series") or {}).get(key))


def _axis(values: Iterable[float], include_zero: bool = True) -> Tuple[float, float]:
    nums = [float(v) for v in values if isinstance(v, (int, float)) and math.isfinite(float(v))]
    if not nums:
        return 0.0, 1.0
    lo, hi = min(nums), max(nums)
    if include_zero and lo >= 0:
        lo = 0.0
    span = max(hi - lo, abs(hi), 1.0)
    pad = span * 0.08
    return (max(0.0, lo - pad) if include_zero else lo - pad, hi + pad)


def _chart_block(chart_id: str, title: str, spec: dict, legend: str = "", em: str = "") -> dict:
    return {"type": "chart", "id": chart_id, "title": title, "em": em, "legend": legend, "spec": spec}


def _slider_block(slider_id: str, chart_id: str, n: int, label: str, unit: str = "") -> dict:
    return {"type": "slider", "id": slider_id, "label": label, "min": 1, "max": max(1, n),
            "step": 1, "value": 1, "unit": unit, "valueFmt": "%v", "chartIds": [chart_id],
            "cursorOffset": -1, "labelW": 190}


_INDEX_COLUMN_RE = re.compile(
    r"^(?:时间|时刻|日期时间|日期|序号|编号|索引)"          # 中文的时间/序号列
    r"|^(?:time|timestamp|datetime|date|index|idx|no|id|day|hour|month|year)\b",
    re.IGNORECASE,
)

def _column_of(key: str) -> str:
    return str(key).split("/")[-1].split(":")[0]


def _is_index_column(column: str) -> bool:
    """时间/序号列只适合当横轴，不该被当成"被测量的数据"画成曲线。"""
    return bool(_INDEX_COLUMN_RE.match((column or "").strip()))


def _time_unit_seconds(column: str, step: float) -> float:
    """按列名或采样步长推断时间列的单位，返回 1 个刻度值等于多少秒。"""
    name = (column or "").lower()
    for token, scale in (("小时", 3600.0), ("hour", 3600.0), ("(h)", 3600.0), ("（h）", 3600.0),
                         ("分钟", 60.0), ("min", 60.0), ("分", 60.0),
                         ("秒", 1.0), ("second", 1.0), ("(s)", 1.0), ("（s）", 1.0)):
        if token in name:
            return scale
    # 没有单位线索时按步长猜：整分钟的步长多半是"秒"。
    return 1.0 if step >= 60 and step % 60 == 0 else 60.0


def _clock_label(value: float, unit_seconds: float) -> str:
    hours, mins = divmod(int(round(value * unit_seconds / 60.0)), 60)
    return f"{hours}:{mins:02d}"


def _tick_positions(n: int) -> List[int]:
    if n <= 1:
        return [0]
    return sorted({0, (n - 1) // 4, (n - 1) // 2, 3 * (n - 1) // 4, n - 1})


def _x_axis_for(facts: Dict[str, Any], key: str, n: int) -> Tuple[List[dict], str]:
    """横轴优先用同一附件的时间列标真实时刻，没有时间列就退回观测点序号。"""
    if n <= 1:
        return [{"i": 0, "t": "起点"}], "第 %i 个观测点"
    namespace = key.split("/", 1)[0] if "/" in key else ""
    for column in ("时间", "时刻", "日期时间", "time", "Time"):
        times = _series(facts, f"{namespace}/{column}:series")
        if len(times) != n:
            continue
        scale = _time_unit_seconds(column, times[1] - times[0])
        return [{"i": index, "t": _clock_label(times[index], scale)} for index in _tick_positions(n)], "第 %i 个观测点"
    return [{"i": index, "t": str(index + 1)} for index in _tick_positions(n)], "第 %i 个观测点"


def _cited_attachments(hint: str) -> set:
    """题面开头点名的附件（如「根据附件2」）是本问的数据来源，作图优先用它。"""
    return set(re.findall(r"附件\s*(\d+)", (hint or "")[:200]))


def _first_real_series(facts: Dict[str, Any], min_points: int = 8,
                       hint: str = "") -> Tuple[str, List[float]]:
    """挑一条最值得画的真实序列。

    排序依据（越靠前越优先）：不是时间/序号列 → 属于本问引用的附件 → 该列在题面里
    被提到的次数 → 序列长度。不同物理量的"波动幅度"单位不可比，只作为最后的兜底，
    否则温度这种量纲大的列会永远压掉水分浓度。
    """
    candidates = []
    text = hint or ""
    cited = _cited_attachments(text)
    for key, raw in (facts.get("_series") or {}).items():
        values = _numbers(raw)
        if len(values) < min_points:
            continue
        spread = max(values) - min(values) if values else 0.0
        column = _column_of(str(key))
        namespace = str(key).split("/", 1)[0]
        cited_hit = any(digits in cited for digits in re.findall(r"\d+", namespace))
        hits = text.count(column) if (text and column) else 0
        candidates.append((
            1 if _is_index_column(column) else 0,
            0 if cited_hit else 1,
            0 if "slot_mean" in key else 1 if "daily_mean" in key else 2,
            -hits, -len(values), -spread, str(key), values))
    if not candidates:
        return "", []
    candidates.sort(key=lambda row: row[:7])
    _, _, _, _, _, _, key, values = candidates[0]
    return key, values


def _legend(items: List[Tuple[str, str]]) -> str:
    return "".join(
        f'<span><i class="ln" style="background:{html.escape(color)}"></i>{html.escape(name)}</span>'
        for name, color in items
    )



def _chart_view_pills(chart: dict) -> dict:
    """Build buttons that switch one canvas between useful chart views."""
    chart_id = str(chart.get("id") or "")
    title = str(chart.get("title") or "")
    original = deepcopy(chart.get("spec") or {})
    options: List[dict] = []

    def add(label: str, spec: dict, suffix: str, explanation: str) -> None:
        series = list(spec.get("series") or [])
        if not series:
            for panel in spec.get("panels") or []:
                series.extend(panel.get("series") or [])
        legend = _legend([(str(item.get("name") or suffix), str(item.get("c") or "#146c87"))
                          for item in series if isinstance(item, dict)])
        options.append({
            "label": label,
            "html": f"<div class='note'><strong>{html.escape(label)}:</strong>{html.escape(explanation)}</div>",
            "chartTitle": f"{title} \u00b7 {suffix}",
            "legend": legend,
            "spec": spec,
        })

    if original.get("type") == "stack" and original.get("panels"):
        add("\u8054\u5408\u89c6\u56fe", deepcopy(original), "\u540c\u65f6\u5bf9\u9f50", "\u540c\u4e00\u6e38\u6807\u4e0b\u5bf9\u9f50\u4ef7\u683c\u3001\u8d1f\u8f7d\u4e0e\u5149\u4f0f\u3002")
        for panel in original.get("panels") or []:
            variant = deepcopy(original)
            variant["type"] = "line"
            variant.pop("panels", None)
            variant.pop("gap", None)
            variant["h"] = 280
            variant["yMin"] = panel.get("yMin", 0)
            variant["yMax"] = panel.get("yMax", 1)
            variant["yFmt"] = panel.get("fmt", "x")
            variant["series"] = deepcopy(panel.get("series") or [])
            for item in variant["series"]:
                item.pop("ax", None)
            cap = str(panel.get("cap") or "\u5b50\u56fe")
            add(cap.split("  ")[0][:10], variant, cap, "\u9694\u79bb\u8be5\u7c7b\u91cf\u7eb2\uff0c\u4fbf\u4e8e\u8bfb\u53d6\u5c40\u90e8\u6ce2\u52a8\u3002")
    else:
        series = [item for item in (original.get("series") or []) if isinstance(item, dict)]
        if len(series) > 1:
            add("\u5168\u90e8\u5e8f\u5217", deepcopy(original), "\u5bf9\u6bd4", "\u4fdd\u7559\u6240\u6709\u5e8f\u5217\uff0c\u7528\u4e8e\u6bd4\u8f83\u76f8\u4f4d\u3001\u5cf0\u503c\u4e0e\u8d8b\u52bf\u3002")
            for item in series[:4]:
                variant = deepcopy(original)
                one = deepcopy(item)
                if one.get("ax") == "y2" and isinstance(original.get("y2"), dict):
                    y2 = original["y2"]
                    variant["yMin"], variant["yMax"] = y2.get("min", 0), y2.get("max", 1)
                    variant["yFmt"] = y2.get("fmt", variant.get("yFmt", "x"))
                    one.pop("ax", None)
                    variant.pop("y2", None)
                variant["series"] = [one]
                name = str(one.get("name") or "\u5355\u5e8f\u5217")
                add(name[:10], variant, name, "\u53ea\u663e\u793a\u8be5\u5e8f\u5217\uff0c\u907f\u514d\u591a\u66f2\u7ebf\u91cd\u53e0\u5e72\u6270\u3002")
        elif series:
            add("\u539f\u59cb\u66f2\u7ebf", deepcopy(original), "\u539f\u59cb\u503c", "\u4fdd\u7559\u9644\u4ef6\u4e2d\u6bcf\u4e2a\u89c2\u6d4b\u70b9\uff0c\u7528\u4e8e\u7cbe\u786e\u60ac\u505c\u8bfb\u503c\u3002")
            values = _numbers(series[0].get("d"))
            if len(values) >= 3:
                window = max(3, min(15, len(values) // 10 or 3))
                smooth = []
                for index in range(len(values)):
                    start = max(0, index - window + 1)
                    bucket = values[start:index + 1]
                    smooth.append(sum(bucket) / len(bucket))
                smooth_spec = deepcopy(original)
                smooth_spec["series"] = [deepcopy(series[0])]
                smooth_spec["series"][0]["name"] = f"{series[0].get('name') or ''} \u6ed1\u52a8\u5747\u503c"
                smooth_spec["series"][0]["d"] = smooth
                smooth_spec["series"][0].pop("fill", None)
                add("\u5e73\u6ed1\u8d8b\u52bf", smooth_spec, f"{window} \u70b9\u6ed1\u52a8\u5747\u503c", "\u538b\u4f4e\u9ad8\u9891\u6ce2\u52a8\uff0c\u66f4\u6e05\u695a\u5730\u770b\u8d8b\u52bf\u4e0e\u8f6c\u6298\u3002")
                mean_value = sum(values) / len(values)
                relative = [value - mean_value for value in values]
                rel_spec = deepcopy(original)
                rel_spec["series"] = [deepcopy(series[0])]
                rel_spec["series"][0]["name"] = "\u76f8\u5bf9\u5747\u503c"
                rel_spec["series"][0]["d"] = relative
                rel_spec["series"][0].pop("fill", None)
                rel_spec["yMin"], rel_spec["yMax"] = _axis(relative, include_zero=False)
                rel_spec["yFmt"] = "x"
                rel_spec["hlines"] = [{"v": 0, "c": "#8aa3aa", "label": "\u5747\u503c\u57fa\u7ebf"}]
                add("\u76f8\u5bf9\u504f\u5dee", rel_spec, "\u76f8\u5bf9\u5747\u503c", "\u4ee5\u96f6\u7ebf\u4e3a\u57fa\u51c6\uff0c\u76f4\u63a5\u89c2\u5bdf\u9ad8\u4e8e\u6216\u4f4e\u4e8e\u5747\u503c\u7684\u533a\u95f4\u3002")

    if not options:
        add("\u4ea4\u4e92\u89c6\u56fe", deepcopy(original), "\u6570\u636e", "\u62d6\u52a8\u6ed1\u6746\u6216\u56fe\u4e2d\u6e38\u6807\uff0c\u5e76\u60ac\u505c\u8bfb\u503c\u3002")
    return {
        "type": "pills",
        "chartId": chart_id,
        "defaultIndex": 0,
        "options": options,
        "note": "<span class='badge q'>\u56fe\u8868\u5207\u6362</span>\u70b9\u51fb\u4e0d\u540c\u6309\u94ae\u53ef\u5728\u540c\u4e00 canvas \u4e2d\u5207\u6362\u53ef\u89c6\u5316\u89c6\u56fe\u3002",
    }

def _catalog_pills(facts: Dict[str, Any]) -> dict:
    options = []
    for item in facts.get("_catalog") or []:
        sheets = item.get("sheets") or []
        rows = []
        for sheet in sheets:
            shape = f"{int(sheet.get('rows') or 0)}  {int(sheet.get('columns') or 0)}"
            kind = "数值数据" if sheet.get("numeric") else "结果模板"
            rows.append(f"<tr><td>{html.escape(str(sheet.get('name') or 'Sheet'))}</td><td class='num'>{shape}</td><td>{kind}</td></tr>")
        table = "".join(rows) or "<tr><td colspan='3'>未发现可解析工作表</td></tr>"
        body = (
            f"<div class='card'><h3>{html.escape(str(item.get('name') or item.get('label') or '附件'))}</h3>"
            f"<table class='tb'><thead><tr><th>工作表</th><th>行  数值列</th><th>读取类型</th></tr></thead><tbody>{table}</tbody></table>"
            "<p class='small'>这里显示的是程序实际打开并检查到的工作表，不是模型猜测的附件说明。</p></div>"
        )
        options.append({"label": str(item.get("label") or item.get("name") or "附件"), "html": body})
    if not options:
        options = [
            {"label": "\u9898\u9762\u8f93\u5165", "html": "<div class='card'><h3>\u9898\u9762\u53c2\u6570</h3><p>\u672c\u9898\u6ca1\u6709\u53ef\u89e3\u6790\u7684\u672c\u5730\u9644\u4ef6\uff0c\u6240\u6709\u6570\u503c\u5fc5\u987b\u56de\u6eaf\u5230\u9898\u9762\u5e76\u6807\u660e\u5355\u4f4d\u3002</p></div>"},
            {"label": "\u6570\u636e\u53e3\u5f84", "html": "<div class='card'><h3>\u6700\u5c0f\u6570\u636e\u8868</h3><p>\u5148\u5efa\u7acb\u5b57\u6bb5\u3001\u65f6\u95f4\u7c92\u5ea6\u3001\u5355\u4f4d\u3001\u7f3a\u5931\u503c\u548c\u8f93\u51fa\u5217\u6e05\u5355\uff0c\u518d\u8fdb\u5165\u5efa\u6a21\u3002</p></div>"},
        ]
    return {"type": "pills", "defaultIndex": 0, "options": options,
            "note": f"<span class='badge q'>已读取</span>共核验 {len(facts.get('_catalog') or [])} 个本地附件文件；点击标签查看真实工作表结构。"}

def _attachment_matrix(facts: Dict[str, Any], question_count: int) -> dict:
    cols = [f"问题{chinese_number(i)}" for i in range(1, question_count + 1)]
    rows = [
        {"label": str(item.get("label") or item.get("name") or "附件"),
         "cells": ["待按题面核对"] * question_count}
        for item in facts.get("_catalog") or []
    ] or [{"label": "题面输入", "cells": ["建立数据口径"] * question_count}]
    return {"type": "matrix", "title": "附件  子问题数据血缘", "em": "点选问题列，核对附件用途",
            "cols": cols, "rows": rows,
            "style": f"grid-template-columns:142px repeat({max(1, question_count)},1fr)",
            "noteFor": [f"按题面核对问题{chinese_number(i)}所需的输入和交付物。"
                        for i in range(1, question_count + 1)],
            "cellNote": "附件与各问的对应关系以当前题面和分析为准。"}


def _generic_system_block() -> dict:
    svg = """<svg viewBox="0 0 660 250" xmlns="http://www.w3.org/2000/svg">
<path id="g1" d="M165 125H285" stroke="#12a594" stroke-width="4"/><path id="g2" d="M375 125H495" stroke="#146c87" stroke-width="4"/>
<g class="nd" data-k="input"><rect x="35" y="82" width="130" height="86" rx="14" fill="#eef8f6" stroke="#12a594" stroke-width="2"/><text x="100" y="132" text-anchor="middle" font-size="16">题面与附件</text></g>
<g class="nd" data-k="model"><rect x="285" y="82" width="90" height="86" rx="14" fill="#fdf4e8" stroke="#e0a04a" stroke-width="2"/><text x="330" y="132" text-anchor="middle" font-size="16">模型</text></g>
<g class="nd" data-k="output"><rect x="495" y="82" width="130" height="86" rx="14" fill="#eef4f8" stroke="#146c87" stroke-width="2"/><text x="560" y="132" text-anchor="middle" font-size="16">结果与核验</text></g></svg>"""
    return {"type": "svgclick", "sideTitle": "点击节点查看分析链路", "sideP": "先确定输入，再定义模型，最后对齐交付与验证。", "svg": svg,
            "nodes": [{"key": "input", "title": "输入", "p": "只登记题面与已读取附件中的事实。", "q": "未知量与假设分开标注。", "src": "题面/附件", "links": ["g1"]},
                      {"key": "model", "title": "模型", "p": "变量、约束、目标与算法必须对应任务。", "q": "先做最小可行路线。", "src": "逐问分析", "links": ["g1", "g2"]},
                      {"key": "output", "title": "输出", "p": "结果格式、图表和误差核验构成交付闭环。", "q": "没有验证就不宣称完成。", "src": "交付要求", "links": ["g2"]}]}


def _append_if_missing(scene: dict, block: dict, btype: str) -> None:
    blocks = scene.setdefault("blocks", [])
    if not any(isinstance(item, dict) and item.get("type") == btype for item in blocks):
        blocks.append(block)



def _chart_has_source(spec: Any) -> bool:
    if not isinstance(spec, dict):
        return False
    pools = [spec.get("series") or []]
    pools.extend((panel.get("series") or []) for panel in spec.get("panels") or [] if isinstance(panel, dict))
    for pool in pools:
        for item in pool:
            if not isinstance(item, dict):
                continue
            data = item.get("d")
            if isinstance(data, list) and len(data) >= 2:
                return True
            if isinstance(data, dict) and (
                str(data.get("from") or "").startswith("facts:") or data.get("op")
            ):
                return True
    return False


def _drop_broken_blocks(scene: dict) -> None:
    kept = []
    for block in scene.get("blocks") or []:
        if not isinstance(block, dict):
            continue
        kind = block.get("type")
        if kind == "pills" and len(block.get("options") or []) < 2:
            continue
        if kind == "matrix" and (not block.get("cols") or not block.get("rows")):
            continue
        if kind == "svgclick" and (not block.get("svg") or len(block.get("nodes") or []) < 2):
            continue
        if kind == "chart" and not _chart_has_source(block.get("spec")):
            continue
        kept.append(block)
    scene["blocks"] = kept


# ---------------------------------------------------------------------------
# 图表默认值归一化：纵轴、点数、图例与横轴
# ---------------------------------------------------------------------------

_CHART_COLORS = ("#146c87", "#12a594", "#b8543a", "#e0a04a", "#1e9fc4", "#0b6e68")


def _series_values(series: Any) -> List[float]:
    if not isinstance(series, dict):
        return []
    return _numbers(series.get("d"))


def _spec_series(spec: Dict[str, Any]) -> List[dict]:
    out: List[dict] = []
    if not isinstance(spec, dict):
        return out
    for item in spec.get("series") or []:
        if isinstance(item, dict):
            out.append(item)
    for panel in spec.get("panels") or []:
        if isinstance(panel, dict):
            for item in panel.get("series") or []:
                if isinstance(item, dict):
                    out.append(item)
    return out


def _auto_axis(values: Iterable[Any], *, include_zero: bool = False) -> Tuple[float, float]:
    nums = [float(v) for v in values if isinstance(v, (int, float)) and math.isfinite(float(v))]
    if not nums:
        return 0.0, 1.0
    lo, hi = min(nums), max(nums)
    if lo == hi:
        pad = abs(lo) * 0.10 or 1.0
        return lo - pad, hi + pad
    span = hi - lo
    pad = span * 0.06
    lo2, hi2 = lo - pad, hi + pad
    if include_zero:
        lo2 = min(0.0, lo2)
        hi2 = max(0.0, hi2)
    elif lo >= 0 and lo2 < 0:
        lo2 = 0.0
    return lo2, hi2


def _axis_values(spec: Dict[str, Any], axis: str = "y") -> List[float]:
    values: List[float] = []
    for series in _spec_series(spec):
        if axis == "y2":
            if series.get("ax") == "y2":
                values.extend(_series_values(series))
        elif series.get("ax") != "y2":
            values.extend(_series_values(series))
    if axis == "y":
        band = spec.get("band")
        if isinstance(band, dict):
            for key in ("lo", "hi"):
                if isinstance(band.get(key), (int, float)):
                    values.append(float(band[key]))
        for item in spec.get("hlines") or []:
            if isinstance(item, dict) and isinstance(item.get("v"), (int, float)):
                values.append(float(item["v"]))
        for item in spec.get("tags") or []:
            if isinstance(item, dict) and isinstance(item.get("v"), (int, float)):
                values.append(float(item["v"]))
        mark = spec.get("mark")
        if isinstance(mark, dict) and isinstance(mark.get("v"), (int, float)):
            values.append(float(mark["v"]))
    return values


def _auto_fmt(max_abs: float) -> str:
    if max_abs >= 1000:
        return "k"
    if max_abs <= 100:
        return "x"
    return "0"


def _fit_axis(spec: Dict[str, Any], axis: str = "y") -> None:
    values = _axis_values(spec, axis)
    if axis == "y":
        lo = spec.get("yMin")
        hi = spec.get("yMax")
        if not isinstance(lo, (int, float)) or not math.isfinite(float(lo)):
            lo = None
        if not isinstance(hi, (int, float)) or not math.isfinite(float(hi)):
            hi = None
        if values and (lo is None or hi is None):
            auto_lo, auto_hi = _auto_axis(values)
            spec["yMin"] = float(lo) if lo is not None else auto_lo
            spec["yMax"] = float(hi) if hi is not None else auto_hi
        if float(spec.get("yMax", 1)) <= float(spec.get("yMin", 0)):
            auto_lo, auto_hi = _auto_axis(values)
            spec["yMin"], spec["yMax"] = auto_lo, auto_hi
        if values and not spec.get("yFmt"):
            spec["yFmt"] = _auto_fmt(max(abs(float(v)) for v in values))
        if values and not spec.get("fmt"):
            spec["fmt"] = spec.get("yFmt") or _auto_fmt(max(abs(float(v)) for v in values))
    else:
        y2 = spec.get("y2")
        if not isinstance(y2, dict) and values:
            y2 = {}
            spec["y2"] = y2
        if isinstance(y2, dict) and values:
            lo = y2.get("min")
            hi = y2.get("max")
            if not isinstance(lo, (int, float)) or not isinstance(hi, (int, float)) or float(hi) <= float(lo):
                auto_lo, auto_hi = _auto_axis(values)
                y2["min"], y2["max"] = auto_lo, auto_hi
            if not y2.get("fmt"):
                y2["fmt"] = _auto_fmt(max(abs(float(v)) for v in values))


def _legend_html(series: List[dict]) -> str:
    items = []
    for i, item in enumerate(series):
        name = str(item.get("name") or f"序列{i + 1}")
        color = str(item.get("c") or _CHART_COLORS[i % len(_CHART_COLORS)])
        items.append(
            f'<span><i class="ln" style="background:{html.escape(color)}"></i>{html.escape(name)}</span>'
        )
    return "".join(items)


def _normalize_ticks(spec: Dict[str, Any], n: int) -> None:
    ticks = spec.get("xTicks")
    if isinstance(ticks, list) and len(ticks) >= 2:
        return
    if n < 2:
        return
    spec["xTicks"] = [{"i": i, "t": str(i + 1)} for i in _tick_positions(n)]
    if not spec.get("xName"):
        spec["xName"] = "第 %i 点"


def _normalize_one_chart(spec: Any, holder: Dict[str, Any]) -> None:
    if not isinstance(spec, dict):
        return
    if spec.get("type") == "stack":
        panels = [p for p in spec.get("panels") or [] if isinstance(p, dict)]
        n = max([len(_series_values(s)) for p in panels for s in (p.get("series") or [])] or [0])
        if n >= 2:
            spec["n"] = n
        for panel in panels:
            _fit_axis(panel, "y")
            y2_values = _axis_values(panel, "y2")
            if y2_values:
                _fit_axis(panel, "y2")
        _normalize_ticks(spec, int(spec.get("n") or n or 0))
    else:
        series_list = _spec_series(spec)
        n = max([len(_series_values(s)) for s in series_list] or [0])
        if n >= 2:
            spec["n"] = n
        _fit_axis(spec, "y")
        if _axis_values(spec, "y2") or isinstance(spec.get("y2"), dict):
            _fit_axis(spec, "y2")
        _normalize_ticks(spec, int(spec.get("n") or n or 0))
    series = _spec_series(spec)
    legend = str(holder.get("legend") or "")
    span_count = len(re.findall(r"<span\b", legend, flags=re.IGNORECASE))
    if series and (not legend.strip() or span_count != len(series)):
        holder["legend"] = _legend_html(series)


def normalize_chart_specs(deck: Dict[str, Any]) -> None:
    """渲染前补齐纵轴/点数/图例/横轴，保证缺省 spec 也能画出曲线。

    这是对缺失字段的确定性兜底，不改变作者给出的显式值；纵轴只补缺，不覆盖。
    """
    for part in deck.get("parts") or []:
        for scene in part.get("scenes") or []:
            for block in scene.get("blocks") or []:
                if not isinstance(block, dict):
                    continue
                if block.get("type") == "chart":
                    _normalize_one_chart(block.get("spec"), block)
                elif block.get("type") == "pills" and block.get("chartId"):
                    for option in block.get("options") or []:
                        if isinstance(option, dict) and isinstance(option.get("spec"), dict):
                            _normalize_one_chart(option.get("spec"), option)


def enrich_parts(parts: List[dict], question: str, facts: Optional[Dict[str, Any]] = None) -> Tuple[List[dict], int]:
    """Normalize the model output and deterministically backfill a rich interactive deck."""
    facts = facts or {}
    normalized, count = normalize_parts(parts, question)

    # Preserve authored question visuals: choosing a fact series is a modeling decision.
    for part in normalized:
        for scene in part.get("scenes") or []:
            _drop_broken_blocks(scene)
    g0, g1, g2 = normalized[0]["scenes"]
    _append_if_missing(g0, _generic_system_block(), "svgclick")
    if not any(b.get("type") == "html" for b in g0.get("blocks") or [] if isinstance(b, dict)):
        g0["blocks"].insert(0, {"type": "html", "html": "<div class='grid3'><div class='card'><h3>输入</h3><p>题面参数与已读取附件。</p></div><div class='card'><h3>模型</h3><p>变量、约束与目标。</p></div><div class='card'><h3>输出</h3><p>结果、图表与验证。</p></div></div>"})
    if len(g0.get("blocks") or []) < 3:
        g0["blocks"].append({"type": "html", "html": "<div class='note'><strong>结构判断：</strong>每项输出都要沿模型约束回溯到已经核验的输入。</div>"})
    _append_if_missing(g1, _attachment_matrix(facts, count), "matrix")
    _append_if_missing(g1, _catalog_pills(facts), "pills")
    if not any(b.get("type") == "html" for b in g1.get("blocks") or [] if isinstance(b, dict)):
        g1["blocks"].append({"type": "html", "html": "<div class='note'><strong>数据血缘：</strong>每个附件字段都要映射到明确的问题列和可核验输出。</div>"})
    g1["blocks"].append({"type": "html", "html": "<div class='card'><h3>附件核验清单</h3><p>逐项确认本地路径、工作表名、行列规模、单位、缺失值、时间粒度，以及该表是输入数据还是空白结果模板；再由矩阵把每个已核验字段映射到实际使用它的问题和交付物。</p></div>"})
    if not any(block.get("type") == "chart" for block in g2.get("blocks") or []):
        key, values = _first_real_series(facts, min_points=2, hint=question)
        if values:
            chart_id, slider_id = "globalBaseChart", "globalCursor"
            lo, hi = _axis(values)
            ticks, x_name = _x_axis_for(facts, key, len(values))
            spec = {"type": "line", "n": len(values), "h": 260, "yMin": lo, "yMax": hi,
                    "xTicks": ticks, "xName": x_name, "cursor": {"i": 0}, "drag": slider_id,
                    "series": [{"name": key, "c": "#146c87", "d": values}]}
            chart = _chart_block(chart_id, "本题附件序列预览", spec, _legend([(key, "#146c87")]))
            g2["blocks"].extend([_slider_block(slider_id, chart_id, len(values), "当前观测：第 %v 点"),
                                 _chart_view_pills(chart), chart])
        else:
            g2["blocks"].append({"type": "html", "html": "<div class='note'>本题暂无可绘制的附件数值序列。</div>"})
    if not any(b.get("type") == "html" for b in g2.get("blocks") or [] if isinstance(b, dict)):
        g2["blocks"].insert(0, {"type": "html", "html": "<div class='card'><h3>共同底座</h3><p>统一时间粒度、变量单位、状态递推、边界条件和评价指标，再逐问替换新增模块。</p></div>"})
    for index in range(1, count + 1):
        scene = normalized[index]["scenes"][0]
        _collapse_thin_second_scene(normalized[index])
    return normalized, count


def _chart_point_count(spec: Any) -> int:
    if not isinstance(spec, dict):
        return 0
    total = 0
    for series in spec.get("series") or []:
        if isinstance(series, dict):
            total += len(_numbers(series.get("d")))
    for panel in spec.get("panels") or []:
        if isinstance(panel, dict):
            for series in panel.get("series") or []:
                if isinstance(series, dict):
                    total += len(_numbers(series.get("d")))
    return total


_APPENDIX_REF_RE = re.compile(r"附录\s*\d+")
_MATH_MARKERS = ("math-display", "math-inline", "math-fallback")
_QUESTION_PART_RE = re.compile(r"问题\s*[一二三四五六七八九十百0-9]+")
_TITLE_NUM_RE = re.compile(r"(\d+)\s*(天|日|段|小时|h)\b", re.IGNORECASE)
_STRONG_CLAIM_RE = re.compile(r"(恒为零|必然结果|必然为|一定为零|可以证明|无需验证|绝对最优|百分之百)")
_HEDGE_RE = re.compile(r"(待运行|待验证|待核对|前提|推论|假设|若|在.{0,12}口径下|条件成立|需复核)")
_UNIT_RE = re.compile(r"(元\s*/\s*kWh|元/kWh|kWh|kW|MW|元|%|℃|m/s|小时|h)\s*$")


def _scene_text(scene: Dict[str, Any]) -> str:
    text = " ".join(str(scene.get(k) or "") for k in ("title", "kicker", "h1", "small", "lead"))
    for block in scene.get("blocks") or []:
        if not isinstance(block, dict):
            continue
        text += " " + " ".join(
            str(block.get(k) or "") for k in ("html", "title", "label", "sideTitle", "note")
        )
        for option in block.get("options") or []:
            if isinstance(option, dict):
                text += " " + str(option.get("label") or "") + " " + str(option.get("html") or "")
    takeaway = scene.get("takeaway")
    if isinstance(takeaway, dict):
        text += " " + str(takeaway.get("conclusion") or "")
    return text


def _chart_n(spec: Any) -> int:
    if not isinstance(spec, dict):
        return 0
    try:
        declared = int(spec.get("n") or 0)
    except (TypeError, ValueError):
        declared = 0
    actual = max([len(_series_values(s)) for s in _spec_series(spec)] or [0])
    return actual or declared


def _slider_span(block: Dict[str, Any]) -> int:
    try:
        lo = float(block.get("min", 0))
        hi = float(block.get("max", 100))
        step = float(block.get("step", 1) or 1)
    except (TypeError, ValueError):
        return 0
    if step <= 0:
        return 0
    return int(round((hi - lo) / step)) + 1


def chart_binding_errors(deck: Dict[str, Any]) -> List[str]:
    """滑杆长度与图表点数不一致时直接报错（日期/时段错绑的机械拦截）。"""
    errors: List[str] = []
    for part in deck.get("parts") or []:
        name = str(part.get("name") or "")
        charts: Dict[str, dict] = {}
        for scene in part.get("scenes") or []:
            for block in scene.get("blocks") or []:
                if isinstance(block, dict) and block.get("type") == "chart":
                    charts[str(block.get("id") or "")] = block
        for scene in part.get("scenes") or []:
            for block in scene.get("blocks") or []:
                if not isinstance(block, dict) or block.get("type") != "slider":
                    continue
                sid = str(block.get("id") or "")
                span = _slider_span(block)
                for cid in block.get("chartIds") or []:
                    chart = charts.get(str(cid))
                    if not chart:
                        continue
                    n = _chart_n(chart.get("spec"))
                    if n >= 2 and span >= 2 and span != n:
                        errors.append(
                            f"{name}: 滑杆 {sid} 有 {span} 个取值，但图表 {cid} 有 {n} 个点；"
                            "滑杆长度必须与图表点数一致（不要用「第几天」滑杆拖「144 段」曲线）"
                        )
    return errors


def _layout_signature(scene: Dict[str, Any]) -> Tuple[str, ...]:
    return tuple(str(b.get("type") or "") for b in scene.get("blocks") or [] if isinstance(b, dict))


def _primary_visual(types: Iterable[str], blocks: List[dict]) -> str:
    for kind in ("svgclick", "chart", "flow", "matrix"):
        if kind in types:
            return kind
    for block in blocks:
        html_text = str(block.get("html") or "").lower()
        if "<svg" in html_text or "canvasbox" in html_text:
            return "html-svg"
    return "none"


def _has_process_stage(part: Dict[str, Any]) -> bool:
    for scene in part.get("scenes") or []:
        for block in scene.get("blocks") or []:
            if not isinstance(block, dict):
                continue
            if block.get("type") == "flow":
                return True
            if "data-story=" in str(block.get("html") or ""):
                return True
    return False


def _has_story_stage(part: Dict[str, Any]) -> bool:
    for scene in part.get("scenes") or []:
        for block in scene.get("blocks") or []:
            if isinstance(block, dict) and "data-story=" in str(block.get("html") or ""):
                return True
    return False


def _has_result_surface(part: Dict[str, Any]) -> bool:
    for scene in part.get("scenes") or []:
        for block in scene.get("blocks") or []:
            if not isinstance(block, dict):
                continue
            if block.get("type") in {"chart", "matrix"}:
                return True
            html_text = str(block.get("html") or "")
            if "<table" in html_text or "待运行" in html_text or "结果" in html_text:
                return True
    return False


def _motion_score(scene: Dict[str, Any]) -> float:
    """估算一幕的动画元素数量：图表、SVG 路径、流程节点、故事拍、KPI、表格行等。"""
    score = 0.0
    for block in scene.get("blocks") or []:
        if not isinstance(block, dict):
            continue
        btype = str(block.get("type") or "")
        score += 1
        if btype == "chart":
            score += 4 + len(_spec_series(block.get("spec") or {}))
        elif btype == "svgclick":
            score += len(block.get("nodes") or [])
            score += min(len(re.findall(r"<(?:path|line|polyline)\b", str(block.get("svg") or ""), re.I)), 12)
        elif btype == "flow":
            score += len(block.get("nodes") or []) * 2 + len(block.get("edges") or [])
        elif btype == "steps":
            score += len(block.get("items") or [])
        elif btype == "pills":
            score += len(block.get("options") or [])
        elif btype == "slider":
            score += 2
        elif btype == "counter":
            score += len(block.get("items") or [])
        elif btype == "matrix":
            score += min(len(block.get("rows") or []) * max(1, len(block.get("cols") or [])), 8) * 0.5
        elif btype == "html":
            html_text = str(block.get("html") or "")
            score += min(len(re.findall(r"<(?:path|line|polyline)\b", html_text, re.I)), 10)
            rows = len(re.findall(r"<tr\b", html_text, re.I))
            if rows > 1:
                score += min(rows - 1, 6)
            score += min(len(re.findall(r"class=[\"'][^\"']*\bkpi\b", html_text, re.I)), 6)
            score += min(len(re.findall(r"class=[\"'][^\"']*\bcard\b", html_text, re.I)), 4)
            if "data-story=" in html_text:
                score += 6
    return round(score, 1)


def _chart_series_sources(part: Dict[str, Any]) -> List[str]:
    sources: List[str] = []
    for scene in part.get("scenes") or []:
        for block in scene.get("blocks") or []:
            if not isinstance(block, dict):
                continue
            pools: List[List[dict]] = []
            if block.get("type") == "chart" and isinstance(block.get("spec"), dict):
                pools.append(_spec_series(block["spec"]))
            if block.get("type") == "pills":
                for option in block.get("options") or []:
                    if isinstance(option, dict) and isinstance(option.get("spec"), dict):
                        pools.append(_spec_series(option["spec"]))
            for pool in pools:
                for series in pool:
                    src = str(series.get("source") or "").strip()
                    if src:
                        sources.append(src)
    return sources


def _scene_strings(value: Any) -> List[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [text for item in value for text in _scene_strings(item)]
    if isinstance(value, dict):
        return [text for item in value.values() for text in _scene_strings(item)]
    return []


def _formula_warnings(part_name: str, part: dict) -> List[str]:
    """问题档引用了附录却整档没有公式——这种页面读者单独打开时会缺掉所依赖的公式。"""
    if not _QUESTION_PART_RE.search(part_name or ""):
        return []
    strings = _scene_strings(part.get("scenes") or [])
    if any(marker in text for marker in _MATH_MARKERS for text in strings):
        return []
    if any("$$" in text for text in strings):
        return []
    refs = sorted({match.group(0) for text in strings for match in _APPENDIX_REF_RE.finditer(text)})
    if not refs:
        return []
    return [f"{part_name} 提到 {'/'.join(refs)} 却没有任何公式，请在 prompt 要求的本档公式重述处补上 $$…$$"]


def deck_quality_report(deck: Dict[str, Any], facts: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    facts = facts or {}
    parts = deck.get("parts") or []
    analysis_only = deck.get("analysis_only")
    type_counts: Dict[str, int] = {}
    scenes = 0
    blocks = 0
    chart_points = 0
    takeaways = 0
    scene_interactions = []
    warnings: List[str] = []
    layout_signatures: List[str] = []
    average_only: List[str] = []
    missing_process: List[str] = []
    missing_result: List[str] = []
    story_parts = 0
    missing_source: List[str] = []
    title_mismatch: List[str] = []
    series_length_mismatch: List[str] = []
    unit_mix_charts: List[str] = []
    strong_claims: List[str] = []
    unit_mix: List[str] = []
    text_heavy: List[str] = []
    motion_scores: List[Dict[str, Any]] = []
    low_motion_scenes: List[str] = []
    card_heavy_scenes: List[str] = []
    for pi, part in enumerate(parts):
        part_name = str(part.get("name") or "")
        for scene in part.get("scenes") or []:
            scenes += 1
            takeaway = scene.get("takeaway")
            if isinstance(takeaway, dict) and str(takeaway.get("conclusion") or "").strip():
                takeaways += 1
            elif isinstance(takeaway, str) and takeaway.strip():
                takeaways += 1
            types = []
            for block in scene.get("blocks") or []:
                if not isinstance(block, dict):
                    continue
                blocks += 1
                btype = str(block.get("type") or "html")
                types.append(btype)
                type_counts[btype] = type_counts.get(btype, 0) + 1
                if btype == "chart":
                    chart_points += _chart_point_count(block.get("spec"))
            scene_interactions.append(sum(1 for t in types if t in {"pills", "matrix", "svgclick", "slider", "chart", "steps", "flow"}))
            motion = _motion_score(scene)
            motion_scores.append({
                "part": part_name,
                "scene": str(scene.get("title") or scene.get("h1") or "一幕"),
                "score": motion,
            })
            if pi > 0 and motion < 8:
                low_motion_scenes.append(f"{part_name} · {scene.get('title') or scene.get('h1') or '一幕'}（{motion}）")
            card_blocks = sum(
                1 for block in (scene.get("blocks") or [])
                if isinstance(block, dict) and block.get("type") == "html"
                and re.search(r"class=[\"'][^\"']*\bcard\b", str(block.get("html") or ""))
            )
            dynamic_visual = any(
                isinstance(block, dict)
                and (block.get("type") in {"chart", "flow", "svgclick"}
                     or "data-story=" in str(block.get("html") or ""))
                for block in (scene.get("blocks") or [])
            )
            if card_blocks >= 4 and not dynamic_visual:
                card_heavy_scenes.append(f"{part_name} · {scene.get('title') or scene.get('h1') or '一幕'}（{card_blocks} 张卡片）")
            text = _scene_text(scene)
            prose = text
            if analysis_only:
                prose = re.sub(r"<svg\b[^>]*>.*?</svg\s*>", " ", prose, flags=re.S | re.I)
                prose = re.sub(r"<[^>]+>", "", prose)
            if len(str(scene.get("lead") or "")) > 420 or len(prose) > 1800:
                text_heavy.append(f"{part_name} · {scene.get('title') or scene.get('h1') or '一幕'}")
            hits = sorted({m.group(0) for m in _STRONG_CLAIM_RE.finditer(text)})
            if hits and not _HEDGE_RE.search(text):
                strong_claims.append(f"{part_name}: {'/'.join(hits)}")
            if "kW" in text and "kWh" in text and not re.search(r"(1/6|÷\s*6|×\s*1/6|Δt|小时|h\b)", text):
                unit_mix.append(f"{part_name}: 同段出现 kW 与 kWh，未见段长换算说明")
            if not str(scene.get("source_anchor") or "").strip():
                missing_source.append(f"{part_name} · {scene.get('title') or scene.get('h1') or '一幕'}")
            for block in scene.get("blocks") or []:
                if not isinstance(block, dict) or block.get("type") != "chart":
                    continue
                spec = block.get("spec") or {}
                n = _chart_n(spec)
                title_text = str(block.get("title") or "")
                nums = [int(m.group(1)) for m in _TITLE_NUM_RE.finditer(title_text)]
                if n >= 2 and nums and n not in nums:
                    title_mismatch.append(f"{part_name}: 图「{title_text}」标 {nums} 但实际 {n} 个点")
                series = _spec_series(spec)
                lengths = {len(item.get("d") or []) for item in series if isinstance(item.get("d"), list)}
                if len(lengths) > 1:
                    series_length_mismatch.append(
                        f"{part_name}: 图「{title_text}」各曲线长度不一致 {sorted(lengths)}（日序列与时段谱不能同图）"
                    )
                units = set()
                for item in series:
                    match = _UNIT_RE.search(str(item.get("name") or ""))
                    if match:
                        units.add(re.sub(r"\s+", "", match.group(1)))
                if len(units) > 1 and not any(item.get("ax") == "y2" for item in series):
                    unit_mix_charts.append(
                        f"{part_name}: 图「{title_text}」混用单位 {'/'.join(sorted(units))}（应拆图或用 y2 双轴）"
                    )
        warnings.extend(_formula_warnings(part_name, part))
        if pi > 0 and "问题" in part_name and part.get("scenes"):
            first_scene = part["scenes"][0]
            sig = _layout_signature(first_scene)
            first_types = [str(b.get("type") or "") for b in first_scene.get("blocks") or [] if isinstance(b, dict)]
            visual = _primary_visual(first_types, first_scene.get("blocks") or [])
            layout_signatures.append(f"{part_name}:{visual}:" + "→".join(sig))
            sources = _chart_series_sources(part)
            mean_like = [s for s in sources if ("slot_mean" in s or "daily_mean" in s)]
            concrete = [
                s for s in sources
                if (":row" in s or s.endswith(":series")
                    or s.startswith(("sub(", "add(", "mul(", "div(", "scale(", "offset(", "cumsum(", "diff(")))
            ]
            if sources and mean_like and not concrete:
                average_only.append(part_name)
            if not _has_process_stage(part):
                missing_process.append(part_name)
            if _has_story_stage(part):
                story_parts += 1
            if not deck.get("analysis_only") and not _has_result_surface(part):
                missing_result.append(part_name)

    # 三个以上问题档首幕的块类型顺序完全相同 → 重复布局。
    repeated: List[str] = []
    seen: Dict[str, List[str]] = {}
    for sig in layout_signatures:
        prefix, _visual, body = sig.split(":", 2)
        seen.setdefault(body, []).append(prefix)
    for body, names in seen.items():
        if len(names) >= 3:
            repeated.append("、".join(names) + f" 首幕块序列均为 {body}")

    def add_warning(text: str) -> None:
        if text not in warnings:
            warnings.append(text)

    if average_only:
        add_warning("以下问题档的图表全部使用平均序列，缺少具体日期/时段：" + "、".join(average_only))
    if repeated and not deck.get("analysis_only"):
        add_warning("以下问题档首幕布局完全重复，需换主视觉或改变讲述结构：" + "；".join(repeated))
    if missing_process and not analysis_only:
        add_warning("以下问题档缺少连续过程演示（flow 或 explain-story）：" + "、".join(missing_process))
    if len(layout_signatures) and story_parts == 0 and not analysis_only:
        add_warning("整份动画没有 explain-story 连续形变演示；至少选一个机制较复杂的问题做逐拍演示")
    if missing_result:
        add_warning("以下问题档没有结果/交付可视化（图表、矩阵或结果表）：" + "、".join(missing_result))
    if title_mismatch:
        add_warning("图表标题与实际点数不一致：" + "；".join(title_mismatch[:6]))
    if unit_mix_charts:
        add_warning("同一图表混用不同量纲：" + "；".join(unit_mix_charts[:6]))
    if series_length_mismatch:
        add_warning("同一图表混用不同长度/维度的序列：" + "；".join(series_length_mismatch[:6]))
    if strong_claims:
        add_warning("结论强度偏高且未见前提/待验证标记：" + "；".join(strong_claims[:6]))
    if unit_mix:
        add_warning("可能混淆功率与电量口径：" + "；".join(unit_mix[:6]))
    if text_heavy:
        add_warning("文字偏多、图形与交互不突出：" + "；".join(text_heavy[:6]))
    if low_motion_scenes and not deck.get("analysis_only"):
        add_warning("以下问题场景动画元素偏少（低于 8 个，容易像静态 PPT）：" + "；".join(low_motion_scenes[:6]))
    if card_heavy_scenes:
        add_warning("以下问题场景卡片过多且没有图表/flow/过程舞台：" + "；".join(card_heavy_scenes[:6]))
    if missing_source:
        add_warning(f"缺少 source_anchor 的场景 {len(missing_source)} 个（无法回溯数据/模型/参数来源）")

    return {
        "parts": len(parts),
        "scenes": scenes,
        "blocks": blocks,
        "takeaways": takeaways,
        "block_types": dict(sorted(type_counts.items())),
        "chart_points": chart_points,
        "scene_interactions": scene_interactions,
        "attachment_files": len(facts.get("_catalog") or []),
        "fact_series": len(facts.get("_series") or {}),
        "fact_stats": len(facts.get("_stats") or {}),
        "fact_notes": list(facts.get("_notes") or []),
        "layout_signatures": layout_signatures,
        "average_only_parts": average_only,
        "repeated_layouts": repeated,
        "missing_process_parts": missing_process,
        "story_parts": story_parts,
        "missing_result_parts": missing_result,
        "missing_source_scenes": missing_source,
        "chart_title_mismatch": title_mismatch,
        "series_length_mismatch": series_length_mismatch,
        "unit_mix_charts": unit_mix_charts,
        "strong_claims": strong_claims,
        "unit_mix": unit_mix,
        "text_heavy": text_heavy,
        "motion_scores": motion_scores,
        "motion_score_total": round(sum(item["score"] for item in motion_scores), 1),
        "low_motion_scenes": low_motion_scenes,
        "card_heavy_scenes": card_heavy_scenes,
        "warnings": warnings,
    }
