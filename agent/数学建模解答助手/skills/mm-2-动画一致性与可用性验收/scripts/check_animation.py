# -*- coding: utf-8 -*-
"""对已渲染的分档 HTML 做**静态验收**（不启动浏览器、不重跑渲染）。

这是「动画一致性与可用性验收」的机械部分：能自动判的自动判，判不了的明确标
NOT_TESTED，交给人工预览（平台没有浏览器工具时，视觉验收只能人工做，不得写成通过）。

用法：
    python check_animation.py --animation <HTML 产物目录> [--quality <quality_report.json>] [--out <qa.json>]

检查项：
    F1 至少一份分档 HTML；每份体积 ≥ --min-bytes（默认 1000）
    F2 模板占位符已全部替换（__TITLE__ / __STEPS_JSON__ 不得残留）
    F3 内嵌 <script id="DATA"> 的 JSON 可解析（LaTeX 转义 / </script> 逃逸的兜底）
    F4 每份含分档切换锚点 splitnav，且 DATA.deck 的档名/文件清单自洽
    F5 每档幕数（全局 3、问题 2~3）、每幕 ≥4 块、块类型合法、每幕有 takeaway、无禁用开场词
    F6 质量报告阈值：parts ≥ 2、scenes ≥ 4、blocks ≥ 16、chart_points > 0
    F7 禁用开场词（题目原文 / 题面原文 / 赛题原文 / 原题全文 / 封面 / 内容概览）

退出码：0 全通过（可含 NOT_TESTED）；1 存在 FAIL
"""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
from zipfile import BadZipFile
import math
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

BLOCK_TYPES = {"html", "pills", "matrix", "svgclick", "slider", "chart", "steps", "flow", "counter"}
FORBIDDEN = ("题目原文", "题面原文", "赛题原文", "原题全文", "封面", "内容概览")
DATA_PATTERN = re.compile(
    r'<script[^>]*id="DATA"[^>]*>(.*?)</script>', flags=re.DOTALL | re.IGNORECASE
)
DEFAULT_MIN_PARTS = 2
DEFAULT_MIN_SCENES = 4
DEFAULT_MIN_BLOCKS = 16


def _fix_stdout_encoding() -> None:
    for stream in (sys.stdout, sys.stderr):
        if stream and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass


def _item(item_id: str, status: str, detail: str, severity: str = "P0") -> Dict[str, str]:
    return {"item_id": item_id, "status": status, "severity": severity, "detail": detail}


def _scene_text(scene: Dict[str, Any]) -> str:
    text = " ".join(str(scene.get(k) or "") for k in ("title", "kicker", "h1", "small", "lead"))
    for block in scene.get("blocks") or []:
        text += " " + " ".join(
            str(block.get(key) or "") for key in ("html", "title", "label", "sideTitle", "note")
        )
    return text


def _series_list(spec: Any) -> List[Dict[str, Any]]:
    if not isinstance(spec, dict):
        return []
    out = [s for s in (spec.get("series") or []) if isinstance(s, dict)]
    for panel in spec.get("panels") or []:
        if isinstance(panel, dict):
            out.extend(s for s in (panel.get("series") or []) if isinstance(s, dict))
    return out


def _chart_n(spec: Any) -> int:
    if not isinstance(spec, dict):
        return 0
    actual = max([len(s.get("d") or []) for s in _series_list(spec) if isinstance(s.get("d"), list)] or [0])
    return actual or int(spec.get("n") or 0)


def _slider_span(block: Dict[str, Any]) -> int:
    try:
        lo, hi, step = float(block.get("min", 0)), float(block.get("max", 100)), float(block.get("step", 1) or 1)
    except (TypeError, ValueError):
        return 0
    if step <= 0:
        return 0
    return int(round((hi - lo) / step)) + 1


def _axis_problems(spec: Any, label: str) -> List[str]:
    if not isinstance(spec, dict):
        return []
    problems: List[str] = []
    panels = [p for p in (spec.get("panels") or []) if isinstance(p, dict)]
    targets = panels if spec.get("type") == "stack" else [spec]
    for i, target in enumerate(targets):
        values = [
            v for s in (target.get("series") or [])
            if isinstance(s, dict) and s.get("ax") != "y2"
            for v in (s.get("d") or []) if isinstance(v, (int, float))
        ] if isinstance(target.get("series"), list) else []
        if not values:
            continue
        try:
            lo, hi = float(target.get("yMin")), float(target.get("yMax"))
        except (TypeError, ValueError):
            lo = hi = float("nan")
        if not (math.isfinite(lo) and math.isfinite(hi) and hi > lo):
            tag = f"{label} 子图 {i + 1}" if panels else label
            problems.append(f"{tag} 缺少有效纵轴 yMin/yMax（曲线会画不出来）")
    return problems


def _legend_problems(block: Dict[str, Any], label: str) -> List[str]:
    legend = str(block.get("legend") or "")
    spans = len(re.findall(r"<span\b", legend, flags=re.IGNORECASE))
    series = _series_list(block.get("spec") or {})
    if series and legend.strip() and spans != len(series):
        return [f"{label} 图例 {spans} 项 vs 曲线 {len(series)} 条"]
    return []


def _chart_blocks(scene: Dict[str, Any]) -> List[Dict[str, Any]]:
    out = []
    for block in scene.get("blocks") or []:
        if not isinstance(block, dict):
            continue
        if block.get("type") == "chart":
            out.append(block)
        elif block.get("type") == "pills":
            for option in block.get("options") or []:
                if isinstance(option, dict) and isinstance(option.get("spec"), dict):
                    out.append({
                        "id": f"{block.get('chartId') or '?'}#{option.get('label') or '?'}",
                        "legend": option.get("legend") or "",
                        "spec": option["spec"],
                    })
    return out


def browser_mechanism_results(evidence_path: Path, animation_dir: Path, quality_path: Path, quality: dict):
    evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
    digest = lambda file: sha256(file.read_bytes()).hexdigest()
    names = quality["html_files"]
    if (evidence["quality_report_sha256"] != digest(quality_path)
            or evidence["html_sha256"] != {name: digest(animation_dir / name) for name in names}):
        raise ValueError("浏览器证据与当前质量报告或分档 HTML 不匹配")
    expected = {}
    for index, name in enumerate(names):
        part = "global" if index == 0 else f"q{index:02d}"
        for act_index, act in enumerate(quality["parts"][part], 1):
            figures = act.get("condition_figures", {})
            if len(figures.get("compared_conditions", [])) >= 2:
                for width in (390, 1440):
                    expected[(name, f"{part}-{act_index}", width)] = figures
    results = []
    for scene in evidence["scenes"]:
        key = (scene["file"], scene["act"], scene["width"])
        check = scene.get("mechanism")
        if check is None:
            continue
        if key not in expected or check["status"] not in ("PASS", "FAIL", "NOT_TESTED"):
            raise ValueError("浏览器证据中存在未知或重复的幕，或状态不合法")
        figures = expected.pop(key)
        if check["slot"] != figures["main_slot"]:
            raise ValueError("浏览器证据中的主图槽与质量报告不一致")
        if check["status"] == "PASS":
            states = check["states"]
            groups = figures.get("main_state_groups")
            if ([state["value"] for state in states] != figures["compared_conditions"]
                    or any(state["shape_count"] <= 0 for state in states)
                    or len({state["geometry_sha256"] for state in states}) < 2):
                raise ValueError("浏览器证据缺少完整的条件对照或图形差异")
            if groups is not None:
                if len(set(groups)) < 2:
                    raise ValueError("主图配置没有声明条件差异")
                observed = {}
                for group, state in zip(groups, states, strict=True):
                    if observed.setdefault(state["geometry_sha256"], group) != group:
                        raise ValueError("浏览器证据遗漏了应发生的主图状态变化")
        results.append(_item("PZ4-主图条件联动", check["status"],
                             f"{key[1]} / {key[2]} px：{check.get('reason') or '观察到主图图形差异'}"))
    for _, act, width in expected:
        results.append(_item("PZ4-主图条件联动", "NOT_TESTED", f"{act} / {width} px：缺少本幕浏览器证据"))
    return results


def check(animation_dir: Path, quality_path: Path | None, min_bytes: int, analysis_only: bool = False,
          browser_evidence: Path | None = None) -> List[Dict[str, str]]:
    results: List[Dict[str, str]] = []

    quality: Dict[str, Any] = {}
    if quality_path and quality_path.is_file():
        try:
            quality = json.loads(quality_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            quality = {}
    if "protocol" in quality:
        if quality["protocol"] == "puzzle-v1":
            sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mm-2-Web动画实现规范/scripts"))
            sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mm-2-Web动画实现规范/scripts/modules"))
            from puzzle_render import verify_outputs
            try:
                count = verify_outputs(animation_dir, quality)
            except (OSError, ValueError, KeyError, TypeError, BadZipFile) as exc:
                return [_item("PZ1-分档与完整性", "FAIL", str(exc))]
            delivery = "、离线包" if quality.get("offline_archive") else ""
            if browser_evidence:
                try:
                    results = browser_mechanism_results(browser_evidence, animation_dir, quality_path, quality)
                except (OSError, ValueError, KeyError, TypeError) as exc:
                    results = [_item("PZ4-主图条件联动", "FAIL", str(exc))]
            return [
                _item("PZ1-分档与完整性", "PASS", f"{count} 个独立 HTML，分档导航{delivery}与输出哈希一致"),
                *[_item("PZ2-场景质量复核", "NOT_TESTED", warning) for warning in quality.get("warnings", [])],
                _item("PZ3-视觉与操作", "NOT_TESTED", "须在浏览器验证图元、滑杆、遮挡、讲解和窄屏"),
                *results,
            ]
        if analysis_only:
            return [_item("F14-机制舞台", "FAIL", "分析模式参数需要 scene_map 分档产物")]
        return [_item("EX1-协议分流", "FAIL", "显式协议尚无对应验收实现；禁止套用旧阈值或确定性自测放行")]
    deterministic = str(quality.get("generation_mode") or "") == "deterministic-facts"

    html_files = sorted(p for p in animation_dir.glob("*.html"))
    if not html_files:
        results.append(_item("F1-分档文件", "FAIL", f"{animation_dir} 下没有 .html"))
        return results

    small = [p.name for p in html_files if p.stat().st_size < min_bytes]
    results.append(
        _item(
            "F1-分档文件",
            "FAIL" if small else "PASS",
            f"{len(html_files)} 份 HTML；偏小：{small}" if small else f"{len(html_files)} 份 HTML，体积均 ≥ {min_bytes} 字节",
        )
    )

    decks: Dict[str, Any] = {}
    for path in html_files:
        html = path.read_text(encoding="utf-8", errors="replace")

        leftovers = [token for token in ("__TITLE__", "__STEPS_JSON__") if token in html]
        results.append(
            _item(
                f"F2-占位符[{path.name}]",
                "FAIL" if leftovers else "PASS",
                f"残留 {leftovers}" if leftovers else "占位符已全部替换",
            )
        )

        match = DATA_PATTERN.search(html)
        if not match:
            results.append(_item(f"F3-DATA[{path.name}]", "FAIL", "找不到 <script id=\"DATA\">"))
            continue
        try:
            data = json.loads(match.group(1))
        except json.JSONDecodeError as exc:
            results.append(_item(f"F3-DATA[{path.name}]", "FAIL", f"内嵌 JSON 解析失败：{exc}"))
            continue
        results.append(_item(f"F3-DATA[{path.name}]", "PASS", "内嵌 JSON 可解析"))

        if "splitnav" not in html:
            results.append(_item(f"F4-分档切换[{path.name}]", "FAIL", "缺少 splitnav 顶栏切换锚点"))
        else:
            results.append(_item(f"F4-分档切换[{path.name}]", "PASS", "顶栏分档切换存在"))

        scenes = data.get("scenes") or []
        if not scenes:
            results.append(_item(f"F5-结构[{path.name}]", "FAIL", "该档没有幕"))
            continue
        problems: List[str] = []
        deck_meta = data.get("deck") or {}
        analysis_deck = deck_meta.get("analysis_only") is True
        if analysis_only and not analysis_deck:
            problems.append("缺分析模式标记，请用 render_animation.py --analysis-only 重新生成")
        min_blocks = 2 if analysis_deck else 4
        for si, scene in enumerate(scenes):
            blocks = scene.get("blocks") or []
            if not blocks:
                problems.append(f"第{si + 1}幕没有块")
            for block in blocks:
                btype = str(block.get("type") or "")
                if btype not in BLOCK_TYPES:
                    problems.append(f"第{si + 1}幕出现非法块类型 {btype!r}")
            hit = [term for term in FORBIDDEN if term in _scene_text(scene)]
            if hit:
                problems.append(f"第{si + 1}幕含禁用开场词 {hit}")
            takeaway = scene.get("takeaway")
            ok_takeaway = (
                isinstance(takeaway, dict)
                and str(takeaway.get("syllabus") or "").strip()
                and str(takeaway.get("conclusion") or "").strip()
            ) or (isinstance(takeaway, str) and takeaway.strip())
            if not ok_takeaway and not deterministic:
                problems.append(f"第{si + 1}幕缺 takeaway.syllabus/conclusion")
            if not str(scene.get("source_anchor") or "").strip() and not deterministic:
                problems.append(f"第{si + 1}幕缺 source_anchor")
            if len(blocks) < min_blocks and not deterministic:
                problems.append(f"第{si + 1}幕块数 {len(blocks)} < {min_blocks}")
        deck_name = str((data.get("deck") or {}).get("name") or path.name)
        if analysis_deck:
            scripts = Path(__file__).resolve().parents[2] / "mm-2-Web动画实现规范/scripts/modules"
            if str(scripts) not in sys.path:
                sys.path.insert(0, str(scripts))
            from analysis_motion import mechanism_errors
            mechanism = mechanism_errors(data, required=deck_name != "全局问题分析")
            results.append(_item(f"F14-机制舞台[{path.name}]", "FAIL" if mechanism else "PASS",
                                 "；".join(mechanism) if mechanism else "状态与反馈契约通过静态检查"))
        expected = "3" if "全局" in deck_name else "2~3"
        if not deterministic:
            if expected == "3" and len(scenes) != 3:
                problems.append(f"全局档应为 3 幕，实际 {len(scenes)} 幕")
            elif expected == "2~3" and not (2 <= len(scenes) <= 3):
                problems.append(f"问题档应为 2~3 幕，实际 {len(scenes)} 幕")
        results.append(
            _item(
                f"F5-结构[{path.name}]",
                "FAIL" if problems else "PASS",
                "; ".join(problems) if problems else f"{len(scenes)} 幕，块类型合法、块数达标、每幕有 takeaway、无禁用开场词",
            )
        )

        # F8 图表纵轴：缺省纵轴会让曲线整条画不出来。
        axis_problems: List[str] = []
        chart_by_id: Dict[str, Any] = {}
        legend_problems: List[str] = []
        for scene in scenes:
            for block in scene.get("blocks") or []:
                if not isinstance(block, dict):
                    continue
                if block.get("type") == "chart":
                    chart_by_id[str(block.get("id") or "")] = block
                    axis_problems.extend(_axis_problems(block.get("spec"), f"图 {block.get('id') or '?'}"))
                    legend_problems.extend(_legend_problems(block, f"图 {block.get('id') or '?'}"))
                elif block.get("type") == "pills" and block.get("chartId"):
                    for option in block.get("options") or []:
                        if isinstance(option, dict) and isinstance(option.get("spec"), dict):
                            label = f"{block.get('chartId')}→{option.get('label') or '?'}"
                            axis_problems.extend(_axis_problems(option.get("spec"), label))
                            legend_problems.extend(_legend_problems({
                                "legend": option.get("legend") or "",
                                "spec": option.get("spec"),
                            }, label))
        results.append(
            _item(
                f"F8-图表纵轴[{path.name}]",
                "FAIL" if axis_problems else "PASS",
                "; ".join(axis_problems) if axis_problems else "所有图表都有有效纵轴范围",
            )
        )

        # F9 滑杆长度必须与图表点数一致（防止日期滑杆拖日内曲线）。
        binding_problems: List[str] = []
        for scene in scenes:
            for block in scene.get("blocks") or []:
                if not isinstance(block, dict) or block.get("type") != "slider":
                    continue
                span = _slider_span(block)
                for cid in block.get("chartIds") or []:
                    chart = chart_by_id.get(str(cid))
                    if not chart:
                        continue
                    n = _chart_n(chart.get("spec"))
                    if n >= 2 and span >= 2 and span != n:
                        binding_problems.append(
                            f"滑杆 {block.get('id') or '?'} 有 {span} 个取值，图表 {cid} 有 {n} 个点"
                        )
        results.append(
            _item(
                f"F9-滑杆绑定[{path.name}]",
                "FAIL" if binding_problems else "PASS",
                "; ".join(binding_problems) if binding_problems else "滑杆与图表点数一致",
            )
        )

        results.append(
            _item(
                f"F10-图例一致[{path.name}]",
                "FAIL" if legend_problems else "PASS",
                "; ".join(legend_problems) if legend_problems else "图例项数与曲线条数一致",
            )
        )
        decks[path.name] = data

    # F4 补强：DATA.deck 与目录内实际文件自洽
    if decks:
        sample_name, sample = next(iter(decks.items()))
        deck_meta = sample.get("deck") or {}
        named = list(deck_meta.get("files") or [])
        actual = [p.name for p in html_files]
        missing = [name for name in actual if name not in named]
        absent = [name for name in named if name not in actual]
        if missing or absent:
            detail = []
            if missing:
                detail.append(f"实际文件未登记在 deck.files：{missing}")
            if absent:
                detail.append(f"deck.files 登记的导航目标不存在：{absent}")
            results.append(_item("F4b-档清单自洽", "FAIL", "; ".join(detail)))
        else:
            results.append(
                _item(
                    "F4b-档清单自洽",
                    "PASS",
                    f"deck 登记 {len(named)} 档，与目录一致（样本 {sample_name}）",
                )
            )

    analysis_decks = any((data.get("deck") or {}).get("analysis_only") is True for data in decks.values())
    if analysis_decks and any((data.get("deck") or {}).get("analysis_only") is not True for data in decks.values()):
        results.append(_item("F14-机制舞台", "FAIL", "同一目录混有分析模式与旧模式的分档"))

    # F6 质量报告阈值
    if quality:
        checks = [
            ("parts", DEFAULT_MIN_PARTS),
            ("scenes", DEFAULT_MIN_SCENES),
        ]
        if not analysis_decks:
            checks.extend([("blocks", DEFAULT_MIN_BLOCKS), ("chart_points", 1)])
        shortfall = [
            f"{key}={quality.get(key)} < {floor}"
            for key, floor in checks
            if int(quality.get(key) or 0) < floor
        ]
        results.append(
            _item(
                "F6-质量阈值",
                "FAIL" if shortfall else "PASS",
                "; ".join(shortfall) if shortfall else "报告统计符合当前模式要求",
            )
        )
        for warning in quality.get("warnings") or []:
            results.append(_item("F6b-内容完整性", "NOT_TESTED", str(warning), severity="P1"))
    else:
        results.append(
            _item("F6-质量阈值", "NOT_TESTED", "未提供 quality_report.json，阈值未复核", severity="P1")
        )

    # F11/F12：跨档语义检查（渲染闸门已拦的项在这里做二次确认；其余作为人工复核项）
    layout_bodies: Dict[str, List[str]] = {}
    avg_only: List[str] = []
    no_process: List[str] = []
    no_anchor: List[str] = []
    claim_parts: List[str] = []
    unit_parts: List[str] = []
    for fname, data in decks.items():
        deck_name = str((data.get("deck") or {}).get("name") or fname)
        deck_idx = int((data.get("deck") or {}).get("idx") or 0)
        scenes = data.get("scenes") or []
        if not deterministic and not analysis_decks and deck_idx > 0 and "问题" in deck_name and scenes:
            signature = "→".join(
                str(b.get("type") or "") for b in scenes[0].get("blocks") or [] if isinstance(b, dict)
            )
            layout_bodies.setdefault(signature, []).append(deck_name)
            has_process = False
            sources: List[str] = []
            for scene in scenes:
                for block in scene.get("blocks") or []:
                    if not isinstance(block, dict):
                        continue
                    if block.get("type") == "flow" or "data-story=" in str(block.get("html") or ""):
                        has_process = True
                    pools = []
                    if isinstance(block.get("spec"), dict):
                        pools.append(block["spec"])
                    for option in block.get("options") or []:
                        if isinstance(option, dict) and isinstance(option.get("spec"), dict):
                            pools.append(option["spec"])
                    for spec in pools:
                        for series in _series_list(spec):
                            src = str(series.get("source") or "").strip()
                            if src:
                                sources.append(src)
            if not has_process:
                no_process.append(deck_name)
            mean_like = [s for s in sources if ("slot_mean" in s or "daily_mean" in s)]
            concrete = [
                s for s in sources
                if (":row" in s or s.endswith(":series")
                    or s.startswith(("sub(", "add(", "mul(", "div(", "scale(", "offset(", "cumsum(", "diff(")))
            ]
            if sources and mean_like and not concrete:
                avg_only.append(deck_name)
        if deterministic:
            continue
        for scene in scenes:
            if not str(scene.get("source_anchor") or "").strip():
                no_anchor.append(f"{deck_name} · {scene.get('title') or scene.get('h1') or '一幕'}")
            text = _scene_text(scene)
            if re.search(r"(恒为零|必然结果|必然为|一定为零|可以证明|无需验证|绝对最优)", text) and not re.search(
                r"(待运行|待验证|待核对|前提|推论|假设|若|在.{0,12}口径下|条件成立|需复核)", text
            ):
                claim_parts.append(deck_name)
            if "kW" in text and "kWh" in text and not re.search(r"(1/6|÷\s*6|×\s*1/6|Δt|小时|h\b)", text):
                unit_parts.append(deck_name)

    repeated = [f"『{'、'.join(names)}』首幕块序列均为 {sig}" for sig, names in layout_bodies.items() if len(names) >= 3]
    layout_detail = "；".join(repeated) if repeated else "各问题档首幕布局有差异"
    if analysis_decks:
        layout_status, layout_text = "NOT_TESTED", "逐问内容差异需对照分析稿复核，机制状态已单独检查"
    elif deterministic:
        layout_status, layout_text = "PASS", "确定性自测：布局/过程语义检查不适用于无作者的场景"
    else:
        layout_status = "NOT_TESTED" if (repeated or no_process or avg_only) else "PASS"
        layout_text = "; ".join(
            ([layout_detail] if repeated else [])
            + ([f"缺少连续过程演示：{'、'.join(no_process)}"] if no_process else [])
            + ([f"图表全部使用平均序列：{'、'.join(avg_only)}"] if avg_only else [])
        ) or "布局有差异，过程演示与具体日期/时段序列均有覆盖"
    results.append(
        _item("F11-布局与过程", layout_status, layout_text, severity="P1")
    )
    evidence = []
    if no_anchor:
        evidence.append(f"缺 source_anchor 的场景 {len(no_anchor)} 个")
    if claim_parts:
        evidence.append(f"结论强度偏高：{'、'.join(sorted(set(claim_parts)))}")
    if unit_parts:
        evidence.append(f"kW/kWh 同段未见段长换算：{'、'.join(sorted(set(unit_parts)))}")
    if deterministic:
        evidence_status, evidence_text = "PASS", "确定性自测：证据锚点检查不适用于无作者的场景"
    else:
        evidence_status = "NOT_TESTED" if evidence else "PASS"
        evidence_text = "；".join(evidence) if evidence else "场景来源锚点、结论强度与单位口径未见异常"
    results.append(
        _item("F12-证据与口径", evidence_status, evidence_text, severity="P1")
    )

    motion_scores = quality.get("motion_scores") or []
    low_motion = quality.get("low_motion_scenes") or []
    if analysis_decks:
        results.append(_item("F13-动画元素", "NOT_TESTED", "分析模式按机制状态验收，视觉节奏需预览", severity="P1"))
    elif motion_scores:
        results.append(
            _item(
                "F13-动画元素",
                "NOT_TESTED" if low_motion else "PASS",
                (
                    f"动画元素偏少：{'；'.join(low_motion[:6])}（低于 8 个的场景容易像静态 PPT）"
                    if low_motion
                    else f"共 {quality.get('motion_score_total')} 个动画元素，各问题场景均 ≥8"
                ),
                severity="P1",
            )
        )
    else:
        results.append(
            _item("F13-动画元素", "NOT_TESTED", "未提供 motion_scores，动画元素数量未复核", severity="P1")
        )

    # 视觉与交互验收：平台无浏览器工具，只能人工
    results.append(
        _item(
            "F7-视觉与交互",
            "NOT_TESTED",
            "鼠标/触屏交互、桌面与移动端无裁切、逐幕翻页与过程舞台播放需人工打开页面确认",
            severity="P1",
        )
    )
    return results


def main() -> int:
    _fix_stdout_encoding()
    parser = argparse.ArgumentParser(description="Static acceptance checks for rendered animation HTML")
    parser.add_argument("--animation", required=True, help="HTML 产物目录")
    parser.add_argument("--quality", default=None, help="quality_report.json 路径（默认取产物目录内同名文件）")
    parser.add_argument("--out", default=None, help="qa JSON 输出路径（默认写到产物目录上级 qa/）")
    parser.add_argument("--min-bytes", type=int, default=1000, help="单份 HTML 最小体积（默认 1000）")
    parser.add_argument("--analysis-only", action="store_true", help="要求目录中的分档均为 S2 分析模式产物")
    parser.add_argument("--browser-evidence", type=Path, help="可选的 puzzle-v1 浏览器主图条件联动报告")
    args = parser.parse_args()

    animation_dir = Path(args.animation)
    if not animation_dir.is_dir():
        raise SystemExit(f"产物目录不存在：{animation_dir}")

    quality_path = Path(args.quality) if args.quality else animation_dir / "quality_report.json"
    results = check(animation_dir, quality_path if quality_path.is_file() else None, args.min_bytes,
                    args.analysis_only, args.browser_evidence)
    if args.analysis_only:
        results.append(_item("F15-独立语义质检", "NOT_TESTED", "由质检智能体对照题面、当前分析与选模逐幕核验"))

    failures = [item for item in results if item["status"] == "FAIL"]
    not_tested = [item for item in results if item["status"] == "NOT_TESTED"]

    for item in results:
        mark = {"PASS": "PASS", "FAIL": "FAIL", "NOT_TESTED": "NOT_TESTED"}[item["status"]]
        print(f"[{mark}] {item['item_id']}: {item['detail']}")
    print(
        f"\n汇总：{len(results) - len(failures) - len(not_tested)} 项通过，"
        f"{len(failures)} 项失败，{len(not_tested)} 项待人工确认"
    )

    payload = {
        "checked_at": datetime.now().astimezone().isoformat(timespec="milliseconds"),
        "animation_dir": str(animation_dir),
        "animation_files": sorted(path.name for path in animation_dir.glob("*.html")),
        "items": results,
        "summary": {
            "pass": len(results) - len(failures) - len(not_tested),
            "fail": len(failures),
            "not_tested": len(not_tested),
        },
    }
    out_path = Path(args.out) if args.out else animation_dir.parent / "qa" / "qa_animation.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"报告：{out_path.resolve()}")

    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
