"""Validate authored mechanism states in the same story markup the browser reads."""
import json
from html.parser import HTMLParser
from pathlib import Path


STATIC_INTERACTION = "none"


class StoryMarkup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.payloads = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if "explain-story" in (attributes.get("class") or "").split():
            self.payloads.append(attributes.get("data-story"))


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _number(value, minimum, maximum):
    return type(value) in (int, float) and minimum <= value <= maximum


def validate_storyboards(question_count, records, *, check_files=False, protocol=None):
    expected_ids = ["global", *(f"q{i:02d}" for i in range(1, question_count + 1))]
    by_question = {}
    errors = []
    for path, result in records:
        brief = result.get("animation_brief") if isinstance(result, dict) else None
        question = brief.get("question_id") if isinstance(brief, dict) else None
        if not isinstance(question, str) or question not in expected_ids or question in by_question:
            errors.append(f"{path}：分镜题号缺失、未知或重复")
            continue
        by_question[question] = brief
        primary = result.get("primary_artifacts")
        if not isinstance(primary, list) or not primary or not _text(primary[0]) or brief.get("analysis_ref") != primary[0]:
            errors.append(f"{question}：分镜不是当前分析版本，请由题目解析智能体补齐")
        elif check_files:
            analysis = Path(primary[0])
            if analysis.name == primary[0]:
                analysis = path.parent / analysis
            try:
                with analysis.open(encoding="utf-8") as handle:
                    if not handle.read().strip():
                        raise ValueError("分析文件为空")
            except (OSError, ValueError) as exc:
                errors.append(f"{question}：无法读取当前分析 {analysis}：{exc}")
        if question != "global" and (not _text(result.get("selected_model_id"))
                or result["selected_model_id"] != brief.get("selected_model_id")):
            errors.append(f"{question}：分镜与当前模型不一致")

    for question in expected_ids:
        if question not in by_question:
            errors.append(f"{question}：缺题目解析智能体编写的分镜")
            continue
        brief_scenes = by_question[question].get("scenes")
        allowed = (1, 2, 3) if protocol == "puzzle-v1" else (3,) if question == "global" else (2, 3)
        if not isinstance(brief_scenes, list) or len(brief_scenes) not in allowed:
            errors.append(f"{question}：分镜需要 {' / '.join(map(str, allowed))} 幕")
            continue
        for index, brief in enumerate(brief_scenes, 1):
            label = f"{question} 第 {index} 幕"
            text_fields = ("viewer_question", "claim", "visual_kind", "visual_change", "interaction", "expected_feedback")
            static = protocol == "puzzle-v1" and isinstance(brief, dict) and brief.get("interaction") == STATIC_INTERACTION
            list_fields = {"entities": 1, "states": 1 if static else 2, "source_anchors": 1}
            if not isinstance(brief, dict) or not all(_text(brief.get(k)) for k in text_fields) or any(
                not isinstance(brief.get(k), list) or len(brief[k]) < minimum or not all(_text(v) for v in brief[k])
                for k, minimum in list_fields.items()
            ):
                errors.append(f"{label}：分镜缺主要对象、状态、操作、反馈或来源")
            elif static and len(brief["states"]) != 1:
                errors.append(f"{label}：固定证据幕须登记一个状态")
            elif protocol == "puzzle-v1" and "morph_id" in brief and not _text(brief["morph_id"]):
                errors.append(f"{label}：morph_id 须为非空的共享对象标识")
    return by_question, errors


def brief_errors(parts, records, *, protocol=None):
    """Match each authored scene to the corresponding current S1 storyboard."""
    storyboards, errors = validate_storyboards(len(parts) - 1, records, protocol=protocol)
    if errors:
        return errors
    for index, part in enumerate(parts):
        question = "global" if index == 0 else f"q{index:02d}"
        errors.extend(scene_brief_errors(question, part, storyboards[question]))
    return errors


def scene_brief_errors(question, part, storyboard):
    scenes, brief_scenes = part["scenes"], storyboard["scenes"]
    if len(brief_scenes) != len(scenes):
        return [f"{question}：渲染幕数与分镜不一致"]
    errors = []
    for index, (scene, brief) in enumerate(zip(scenes, brief_scenes), 1):
        if scene["h1"] != brief["claim"].strip() or not all(
            anchor in scene.get("source_anchor", "") for anchor in brief["source_anchors"]
        ):
            errors.append(f"{question} 第 {index} 幕：画面标题或来源与分镜不一致")
    return errors


def _states(story):
    if not isinstance(story, dict) or not all(_text(story.get(key)) for key in ("title", "source")):
        raise ValueError("舞台缺标题或来源")
    nodes, beats = story.get("nodes"), story.get("beats")
    if not isinstance(nodes, list) or not 2 <= len(nodes) <= 7:
        raise ValueError("舞台需要 2–7 个对象")
    if not isinstance(beats, list) or not 2 <= len(beats) <= 7:
        raise ValueError("舞台需要 2–7 个状态")
    if any(not isinstance(node, dict) or not all(_text(node.get(k)) for k in ("id", "label", "note")) for node in nodes):
        raise ValueError("对象需要 ID、名称与解释")
    ids = {node["id"] for node in nodes}
    if len(ids) != len(nodes):
        raise ValueError("对象 ID 重复")
    lanes = story.get("lanes")
    if lanes is not None and (not isinstance(lanes, list) or not 2 <= len(lanes) <= 4 or not all(_text(lane) for lane in lanes)):
        raise ValueError("舞台分区需要 2–4 个文字标签")
    comparison = story.get("comparison")
    if comparison is not None and (
        not isinstance(comparison, dict)
        or not all(_text(comparison.get(key)) for key in ("amount_label", "limit_label", "unit"))
        or not _number(comparison.get("scale_max"), 0.000001, 1e12)
    ):
        raise ValueError("对比量需要金额标签、上限标签、单位与正数标尺")
    if comparison is not None and "threshold" in comparison and not _number(comparison["threshold"], 0, 100):
        raise ValueError("整组门槛须为 0–100 的百分比")

    for index, beat in enumerate(beats, 1):
        if not isinstance(beat, dict) or not all(_text(beat.get(key)) for key in ("title", "caption")):
            raise ValueError(f"第 {index} 拍缺标题或可观察反馈")
        positions = beat.get("positions")
        scales = beat.get("scales", {})
        active, edges = beat.get("active"), beat.get("edges")
        if not isinstance(positions, dict) or not positions or positions.keys() - ids:
            raise ValueError(f"第 {index} 拍的位置必须引用已登记对象")
        if any(not isinstance(p, list) or len(p) != 2 or not _number(p[0], 13, 87) or not _number(p[1], 15, 85)
               for p in positions.values()):
            raise ValueError(f"第 {index} 拍坐标超出舞台范围")
        if not isinstance(scales, dict) or scales.keys() - positions.keys() or not all(_number(s, .5, 1) for s in scales.values()):
            raise ValueError(f"第 {index} 拍缩放只能绑定可见对象，比例为 0.5–1")
        if not isinstance(active, list) or any(not isinstance(k, str) or k not in positions for k in active):
            raise ValueError(f"第 {index} 拍焦点必须引用可见对象")
        if not isinstance(edges, list) or any(not isinstance(edge, list) or len(edge) != 2
                or any(not isinstance(k, str) or k not in positions for k in edge) for edge in edges):
            raise ValueError(f"第 {index} 拍连线必须引用可见对象")
        values = None
        if comparison is not None:
            values = beat.get("values")
            if not isinstance(values, dict) or not all(
                _number(values.get(key), 0, comparison["scale_max"]) for key in ("amount", "limit")
            ):
                raise ValueError(f"第 {index} 拍的投入和上限必须在共用标尺内")
            values = (values["amount"], values["limit"])
        yield ({key: (*point, scales.get(key, 1)) for key, point in positions.items()},
               {tuple(edge) for edge in edges}, beat["caption"].strip(), values)


def mechanism_errors(part, *, required=True):
    """Require a visible state change with a retained object and a changed explanation."""
    errors = []
    has_mechanism = False
    for index, scene in enumerate(part.get("scenes") or [], 1):
        markup = StoryMarkup()
        for block in scene.get("blocks") or []:
            if block.get("evidence_chart") and 'data-viz-filter=' in block.get("html", ""):
                has_mechanism = True
            if block.get("type") == "html":
                markup.feed(block.get("html") or "")
        markup.close()
        for payload in markup.payloads:
            try:
                states = list(_states(json.loads(payload or "")))
            except ValueError as exc:
                errors.append(f"第 {index} 幕：{exc}")
                continue
            for (before, links, caption, values), (after, next_links, next_caption, next_values) in zip(states, states[1:]):
                changed = before != after or links != next_links or values != next_values
                if before.keys() & after.keys() and changed and caption != next_caption:
                    has_mechanism = True
    if required and not has_mechanism:
        errors.append("缺少有实际变化的机制舞台或数据对照图。交互须改变对象、连接或对比量，并同步说明变化")
    return errors
