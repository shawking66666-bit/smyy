"""Render audited S2 parts as independent, offline puzzle-v1 HTML files."""
from base64 import b64encode
from hashlib import sha256
from html import escape, unescape
import json
from math import isfinite
from pathlib import Path
import re
from xml.etree.ElementTree import tostring
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from analysis_motion import STATIC_INTERACTION, brief_errors, scene_brief_errors
from data_facts import resolve_fact_ref
from deck_enricher import chinese_number

PROTOCOL = "puzzle-v1"
OFFLINE_ARCHIVE = "animation-offline.zip"
LIBRARY = Path(__file__).resolve().parents[2] / "templates" / PROTOCOL
IMPORT = re.compile(r"""(\bfrom\s*['"])(\./[^'"]+)(['"])""")
MATH = re.compile(
    r"(?<!\\)(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|"
    r"\\\(([^\r\n]+?)\\\)|(?<!\$)\$(?![\s$])((?:\\[^\r\n]|[^\\$\r\n])+?)\$(?![$0-9]))"
)
PURPOSES = {
    "trend": {"chart.line", "chart.area", "chart.areaStack", "chart.gantt"},
    "comparison": {"chart.bar", "chart.barH", "chart.barStack", "chart.scatter", "chart.radar", "chart.parallel", "chart.line", "chart.boxplot"},
    "classification": {"chart.heatmap", "chart.scatter", "chart.bubble", "chart.treemap"},
    "relationship": {"chart.network", "chart.sankey", "chart.heatmap", "scene.grid"},
    "process": {"chart.network", "chart.gantt", "chart.sankey", "chart.waterfall", "chart.funnel"},
    "distribution": {"chart.boxplot", "chart.scatter", "chart.bubble", "chart.heatmap", "chart.pareto", "chart.contour", "chart.surface"},
    "threshold": {"chart.line", "chart.area", "chart.bar", "chart.gauge", "chart.heatmap", "chart.scatter"},
}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def json_text(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False)


def script_json(value):
    return json_text(value).replace("<", "\\u003c")


def collect_math(value, formulas, warnings, part):
    if isinstance(value, dict):
        value = value.values()
    elif isinstance(value, str):
        for match in MATH.finditer(value):
            source = match[0]
            if source in formulas:
                continue
            from latex2mathml.converter import convert_to_element

            tex = match[match.lastindex].strip()
            display = "block" if match.lastindex <= 2 else "inline"
            try:
                # Serialize the tree ourselves to keep LaTeX text escaped in the HTML.
                tree = convert_to_element(tex, display=display)
                for node in tree.iter():
                    for attribute in ("href", "style", "id", "class"):
                        node.attrib.pop(attribute, None)
                    if node.text:
                        node.text = unescape(node.text)
                formulas[source] = [display, tostring(tree, encoding="unicode")]
            except Exception as exc:
                formulas[source] = None
                warnings.append(f"{part} 公式转换失败，请核对 LaTeX：{source[:100]} ({type(exc).__name__})")
        return
    elif not isinstance(value, list):
        return
    for item in value:
        collect_math(item, formulas, warnings, part)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def part_name(question):
    return "全局问题分析" if question == "global" else f"问题{chinese_number(int(question[1:]))}分析"


def resolve_facts(value, facts, refs):
    if isinstance(value, list):
        return [resolve_facts(item, facts, refs) for item in value]
    if not isinstance(value, dict):
        if isinstance(value, str) and re.search(r"<\s*[/!?a-zA-Z]", value):
            raise ValueError("组件内容须为纯文本，不能嵌入 HTML")
        return value
    if "from" in value and set(value) <= {"from", "as", "x_from"}:
        key = value["from"]
        series = resolve_fact_ref(facts, key)
        if not isinstance(series, list) or not series:
            raise ValueError(f"附件序列缺失或为空：{key}")
        refs.add(key)
        if value.get("as") == "points":
            x_ref = value.get("x_from")
            xs = resolve_fact_ref(facts, x_ref) if x_ref else list(range(1, len(series) + 1))
            if not isinstance(xs, list) or len(xs) != len(series):
                raise ValueError(f"横轴与序列长度不一致：{x_ref} / {key}")
            if x_ref:
                refs.add(x_ref)
            return [{"x": x, "y": y} for x, y in zip(xs, series)]
        if "as" in value or "x_from" in value:
            raise ValueError(f"不支持的事实绑定方式：{key}")
        return series
    return {key: resolve_facts(item, facts, refs) for key, item in value.items()}


def slot_items(value):
    if isinstance(value, dict):
        return value.get("items", [value])
    return value if isinstance(value, list) else []


def figure_signature(state, slot):
    return json.dumps([{k: v for k, v in item.items() if k not in ("caption", "sub", "pick")}
                       for item in slot_items(state.get(slot))], sort_keys=True, ensure_ascii=False)


def condition_figure_slots(states, figure_slots):
    """Find figure slots with differences beyond captions and interaction metadata."""
    changed = []
    for slot in sorted(figure_slots):
        specs = {figure_signature(state, slot) for state in states}
        if len(specs) > 1:
            changed.append(slot)
    return changed


def validate_scatter(widget, limits, context):
    series = widget["series"]
    if not isinstance(series, list) or any(not isinstance(item, dict)
            or not isinstance(item.get("points"), list) or not item["points"] for item in series):
        raise ValueError(f"{context} POINTS_NOT_ARRAY：散点序列须提供非空点数组")
    for field, count in (("series", len(series)), ("points", max((len(item["points"]) for item in series), default=0))):
        low, high = limits[field]
        if not low <= count <= high:
            raise ValueError(f"{context} LIMIT_EXCEEDED：{field} 数量应在 {low}–{high}，实际 {count}")
    if any(not isinstance(point, dict) or any(
            type(point.get(axis)) not in (int, float) or not isfinite(point[axis]) for axis in ("x", "y")
    ) for item in series for point in item["points"]):
        raise ValueError(f"{context} POINT_NOT_FINITE：散点须提供有限数值的 x 和 y")
    mark = widget.get("mark")
    positions = mark.get("positions") if isinstance(mark, dict) else None
    if positions is None:
        return
    ids = [point["id"] for item in series for point in item["points"] if "id" in point]
    domains = [widget.get(f"{axis}_domain") for axis in ("x", "y")]
    if (not ids or any(not isinstance(item, str) or not item for item in ids)
            or len(set(ids)) != len(ids) or not isinstance(positions, list)
            or any(not isinstance(domain, list) or len(domain) != 2
                   or any(type(v) not in (int, float) or not isfinite(v) for v in domain)
                   or domain[0] >= domain[1] for domain in domains)):
        raise ValueError(f"{context} SCATTER_MOTION：移动点须有唯一字符串 ID、位置数组和固定轴域")
    seen = set()
    for point in positions:
        if (not isinstance(point, dict) or not isinstance(point.get("id"), str)
                or point["id"] not in ids or point["id"] in seen
                or any(type(point.get(axis)) not in (int, float)
                       or not domain[0] <= point[axis] <= domain[1]
                       for axis, domain in zip(("x", "y"), domains))):
            raise ValueError(f"{context} SCATTER_MOTION：移动位置须引用已登记点，且坐标位于固定轴域内")
        seen.add(point["id"])


def validate_pick_mappings(options, values, context):
    mappings = {}
    for i, option in enumerate(options):
        if "match" not in option:
            continue
        match = option["match"]
        field = f"link.options[{i}].match"
        if not isinstance(match, dict):
            raise ValueError(f"{context} {field} PICK_INVALID_MATCH: expected an object")
        for key, target in match.items():
            if type(target) not in (str, int, float) or str(target) not in values:
                raise ValueError(f"{context} {field} PICK_UNMAPPED: {key!r} -> {target!r}")
            if key in mappings and mappings[key] != str(target):
                raise ValueError(f"{context} {field} PICK_AMBIGUOUS: {key!r}")
            mappings[key] = str(target)


def validate_line_limits(widget, line_limits, slot_field, context):
    field = f"{slot_field}.series"
    series_list = widget["series"]
    low, high = line_limits["series"]
    if not isinstance(series_list, list):
        raise ValueError(f"{context} SERIES_NOT_ARRAY: {field}")
    if not low <= len(series_list) <= high:
        raise ValueError(
            f"{context} LIMIT_EXCEEDED: "
            f"{field} {widget['type']} requires {low}–{high} series, got {len(series_list)}"
        )
    low, high = line_limits["points"]
    first_x = None
    for series_index, series in enumerate(series_list):
        points = series.get("points") if isinstance(series, dict) else None
        field = f"{slot_field}.series[{series_index}].points"
        if not isinstance(points, list):
            raise ValueError(f"{context} POINTS_NOT_ARRAY: {field}")
        if not low <= len(points) <= high:
            raise ValueError(
                f"{context} LIMIT_EXCEEDED: "
                f"{field} {widget['type']} requires {low}–{high} points, got {len(points)}"
            )
        x_values = [point.get("x") if isinstance(point, dict) else None for point in points]
        if first_x is not None and x_values != first_x:
            raise ValueError(f"{context} SERIES_X_MISMATCH: {field} 各序列须使用相同横坐标；独立时间段请分图")
        first_x = x_values


def prepare_part(question, part, storyboard, facts, catalog=None):
    catalog = catalog or read_json(LIBRARY / "index.json")
    if part.get("protocol") != PROTOCOL or part.get("name") != part_name(question):
        raise ValueError(f"{question}：档名须为「{part_name(question)}」且 protocol 为 {PROTOCOL}")
    scenes = part.get("scenes")
    if not isinstance(scenes, list) or not scenes or any(
        not isinstance(scene, dict) or not all(
            isinstance(scene.get(key), str) and scene[key].strip()
            for key in ("h1", "source_anchor", "takeaway")
        ) for scene in scenes
    ):
        raise ValueError(f"{question}：每幕须有 h1、source_anchor 和 takeaway")
    errors = scene_brief_errors(question, part, storyboard)
    if errors:
        raise ValueError("\n".join(errors))
    canvases = {item["id"]: item for item in catalog["canvases"]}
    widgets = {item["id"]: item for item in catalog["charts"] + catalog["texts"]}
    widgets["scene.grid"] = {"id": "scene.grid"}
    line_limits = read_json(LIBRARY / "charts/line-limits.json")
    scatter_limits = read_json(LIBRARY / "charts/scatter-limits.json")
    operation_widgets = read_json(LIBRARY / "canvases/single-act-op.json")
    acts, audit = [], []
    for i, (scene, brief_scene) in enumerate(zip(scenes, storyboard["scenes"]), 1):
        context = f"{question} 第 {i} 幕"
        static = brief_scene["interaction"] == STATIC_INTERACTION
        refs = set()
        spec = resolve_facts(scene.get("board"), facts, refs)
        if not isinstance(spec, dict) or spec.get("canvas") not in canvases:
            raise ValueError(f"{context}：缺少已登记的 board.canvas")
        slots = spec.get("slots")
        if not isinstance(slots, dict):
            raise ValueError(f"{context}：board.slots 须为对象")
        canvas = canvases[spec["canvas"]]
        if spec["canvas"].startswith("single-act"):
            heading = next((item for item in slot_items(slots.get("open"))
                            if isinstance(item, dict) and item.get("type") == "text.heading"), None)
            if not heading or heading.get("title") != scene["h1"]:
                raise ValueError(f"{context}：开场标题须沿用已审核分镜的 h1")
            slots.setdefault("foot", [
                {"type": "text.note", "kind": "judgment", "label": "本幕判断", "text": scene["takeaway"]},
                {"type": "text.source", "text": scene["source_anchor"]},
            ])
        slot_limits = {}
        figure_slots = set()
        for item in canvas["slots"].split():
            slot, descriptor = item.split(":", 1)
            slot_limits[slot] = tuple(map(int, descriptor.rsplit("·", 1)[1].split("-")))
            if descriptor.startswith("figure·"):
                figure_slots.add(slot)
        link = spec.get("link", {})
        if not isinstance(link, dict):
            raise ValueError(f"{context}：link 须为对象")
        if static and link:
            raise ValueError(f"{context}：固定证据幕不配置 board.link")
        options = link.get("options", [])
        if not isinstance(options, list) or (link and not options):
            raise ValueError(f"{context}：link 须登记非空 options")
        values, variants = [], [slots]
        for option in options:
            if not isinstance(option, dict) or type(option.get("value")) not in (str, int, float):
                raise ValueError(f"{context}：option.value 须为字符串或数值")
            value = str(option["value"])
            if value in values:
                raise ValueError(f"{context}：重复条件 {value}")
            values.append(value)
            patch = option.get("patch", {})
            if not isinstance(patch, dict) or not isinstance(patch.get("slots", {}), dict) or "canvas" in patch:
                raise ValueError(f"{context}：条件只在当前画布内更新")
            variants.append(patch.get("slots", {}))
        if "value" in link and str(link["value"]) not in values:
            raise ValueError(f"{context}：初始条件不在 options 中")
        validate_pick_mappings(options, values, context)
        varying_figures = figure_slots.intersection(slot for patch in variants[1:] for slot in patch)
        for value, option, patch in zip(values, options, variants[1:]):
            shared = option.get("sharedSlots", [])
            if not isinstance(shared, list) or any(not isinstance(slot, str) for slot in shared):
                raise ValueError(f"{context} condition={value!r}：sharedSlots 须为槽位 ID 数组")
            for slot in sorted(varying_figures.difference(patch, shared)):
                raise ValueError(f"{context} condition={value!r} COND_SLOT_DATA_MISSING: {slot} 须提供条件图数据或声明 sharedSlots")
        for variant in variants:
            for slot, slot_spec in variant.items():
                if slot not in slot_limits:
                    raise ValueError(f"{context}：未知槽位 {slot}")
                items = slot_items(slot_spec)
                if not isinstance(items, list):
                    raise ValueError(f"{context}：{slot}.items 须为数组")
                for widget in items:
                    kind = widget.get("type") if isinstance(widget, dict) else None
                    if kind not in widgets:
                        raise ValueError(f"{context}：未知组件 {kind}")
                    if static and kind == "text.slider":
                        raise ValueError(f"{context}：固定证据幕不配置滑杆")
                    if spec["canvas"] == "single-act" and slot == "op" and kind not in operation_widgets:
                        raise ValueError(f"{context} SLOT_TYPE_MISMATCH: {slot} 不接受 {kind}")
                    for field in widgets[kind].get("req", []):
                        if widget.get(field) in (None, "", []):
                            raise ValueError(f"{context}：{slot}/{kind} 缺字段 {field}")
        composed = [{**slots, **patch} for patch in variants[1:]] if options else [slots]
        for condition, state in zip(values or [None], composed):
            for slot, (minimum, maximum) in slot_limits.items():
                items = slot_items(state.get(slot))
                if not minimum <= len(items) <= maximum:
                    raise ValueError(f"{context}：{slot} 的组件数须为 {minimum}–{maximum}")
                for widget_index, widget in enumerate(items):
                    field = f"{slot}[{widget_index}]"
                    if widget["type"] in {"chart.line", "chart.area", "chart.areaStack"}:
                        limits = line_limits if widget["type"] == "chart.line" else {"series": [1, 3] if widget["type"] == "chart.area" else [2, 5], "points": [2, 80]}
                        validate_line_limits(widget, limits, field, f"{context} condition={condition!r}")
                    elif widget["type"] == "chart.scatter":
                        validate_scatter(widget, scatter_limits, f"{context} condition={condition!r} {field}")
                    elif widget["type"] == "chart.funnel":
                        steps = widget["steps"]
                        values_in_funnel = [step.get("value") if isinstance(step, dict) else None
                                            for step in steps] if isinstance(steps, list) else []
                        if (not 2 <= len(values_in_funnel) <= 8
                                or any(type(v) not in (int, float) or not isfinite(v) or v < 0
                                       for v in values_in_funnel)
                                or any(a < b for a, b in zip(values_in_funnel, values_in_funnel[1:]))):
                            raise ValueError(
                                f"{context} condition={condition!r}：{field}.steps FUNNEL_ORDER "
                                "须为 2–8 个同一批对象的非负、非递增阶段值；独立统计量改用条形或读数卡"
                            )
        choice = scene.get("visual_choice")
        if (not isinstance(choice, dict) or choice.get("purpose") not in PURPOSES
                or not isinstance(choice.get("reason"), str) or not choice["reason"].strip()):
            raise ValueError(f"{context}：须给出主视觉用途 visual_choice.purpose 和选型理由 reason")
        main_slot = choice.get("slot")
        main_chart = next((w["type"] for w in slot_items(slots.get(main_slot))
                           if w["type"].startswith(("chart.", "scene."))), None)
        if not main_chart:
            raise ValueError(f"{context}：主视觉须指向一个已配置的图槽位")
        steps = scene.get("script")
        if not isinstance(steps, list) or not steps:
            raise ValueError(f"{context}：须提供讲解步骤")
        for step in steps:
            if (not isinstance(step, dict) or step.get("focus") not in slot_limits
                    or not isinstance(step.get("caption"), str) or not step["caption"].strip()
                    or ("value" in step and str(step["value"]) not in values)):
                raise ValueError(f"{context}：讲解步骤须有真实槽位、讲解文案及有效条件")
            if "hold" in step and (type(step["hold"]) not in (int, float)
                                   or not isfinite(step["hold"]) or step["hold"] < 600):
                raise ValueError(f"{context} HOLD_INVALID：hold 按毫秒填写，至少 600 ms，4 秒写 4000")
        played_values = {str(step["value"]) for step in steps if "value" in step}
        if question != "global" and not static and len(played_values) < 2:
            raise ValueError(f"{context}：分题机制幕须演示至少两个可比较条件")
        played_states = [state for value, state in zip(values, composed) if value in played_values]
        changed_slots = condition_figure_slots(played_states, figure_slots)
        main_groups = {}
        main_state_groups = [main_groups.setdefault(signature, len(main_groups))
                             for signature in (figure_signature(state, main_slot) for state in played_states)]
        act = {"id": f"{question}-{i}", "title": scene.get("title") or scene["h1"], "spec": spec, "script": steps}
        if "morph_id" in brief_scene:
            act["morph"] = {"id": brief_scene["morph_id"].strip(), "slot": main_slot}
        acts.append(act)
        audit.append({"chart": main_chart, "purpose": choice["purpose"], "reason": choice["reason"],
                      "source_anchor": scene["source_anchor"], "takeaway": scene["takeaway"], "facts_refs": sorted(refs),
                      "expected_feedback": brief_scene["expected_feedback"],
                      "condition_figures": {"main_slot": main_slot, "changed_slots": changed_slots,
                                            "main_state_groups": main_state_groups,
                                            "compared_conditions": [v for v in values if v in played_values]}})
    return acts, audit


def bundle():
    imports, assets = {}, {}

    def include(path):
        relative = path.relative_to(LIBRARY).as_posix()
        key = "pz/" + relative
        if key not in imports:
            source = path.read_text(encoding="utf-8-sig")
            source = IMPORT.sub(lambda m: m[1] + include(path.parent / m[2][2:]) + m[3], source)
            mime = "application/json" if path.suffix == ".json" else "text/javascript"
            imports[key] = f"data:{mime};base64," + b64encode(source.encode()).decode()
            assets[relative] = digest(path)
        return key

    for name in ("assemble.js", "player.js"):
        include(LIBRARY / name)
    css = []
    for name in ("board.css", "player.css"):
        path = LIBRARY / name
        css.append(path.read_text(encoding="utf-8-sig"))
        assets[name] = digest(path)
    assets["index.json"] = digest(LIBRARY / "index.json")
    return script_json({"imports": imports}), "\n".join(css), assets


def render_page(title, acts, imports, css, *, navigation=(), formulas=None, brand_note="赛题分析动画"):
    data = script_json({"acts": acts, "parts": navigation, "formulas": formulas or {}, "brandNote": brand_note})
    return f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)}</title>
<style>{css}</style><script type="importmap">{imports}</script></head>
<body class="pz-player"><script type="application/json" id="puzzle-data">{data}</script>
<script type="module">
import {{ mountBoard }} from 'pz/assemble.js';
import {{ createPlayer }} from 'pz/player.js';
import {{ setMath }} from 'pz/texts/_kit.js';
const {{acts, parts, formulas, brandNote}} = JSON.parse(document.getElementById('puzzle-data').textContent);
setMath({script_json(MATH.pattern)}, formulas);
createPlayer({{mountBoard, acts, brandNote, parts: ['blob:', 'data:'].includes(location.protocol) ? [] : parts}});
</script></body></html>
"""


def generate(payload, scene_map, facts_path, records, out_dir, *, title=None, problem=None):
    parts = payload.get("parts")
    if not isinstance(parts, list) or len(parts) < 2 or any(not isinstance(part, dict) for part in parts):
        raise ValueError("puzzle-v1 须包含全局和逐问分档")
    errors = brief_errors(parts, records, protocol=PROTOCOL)
    if errors:
        raise ValueError("\n".join(errors))
    brief = {result["animation_brief"]["question_id"]: result["animation_brief"] for _, result in records}
    facts = read_json(facts_path)
    if not isinstance(facts, dict):
        raise ValueError("facts 顶层须为 JSON 对象")
    catalog = read_json(LIBRARY / "index.json")
    ids = ["global", *(f"q{i:02d}" for i in range(1, len(parts)))]
    built = [prepare_part(q, part, brief[q], facts, catalog) for q, part in zip(ids, parts)]
    names = [f"{i:02d}_{part['name']}.html" for i, part in enumerate(parts, 1)]
    imports, css, assets = bundle()
    quality = {"protocol": PROTOCOL, "generation_mode": PROTOCOL, "html_files": names,
               "offline_archive": OFFLINE_ARCHIVE,
               "parts": {q: report for q, (_, report) in zip(ids, built)}, "warnings": []}
    by_chart = {}
    for q, (_, report) in zip(ids, built):
        for i, scene in enumerate(report, 1):
            by_chart.setdefault(scene["chart"], set()).add(q)
            if scene["chart"] not in PURPOSES[scene["purpose"]]:
                quality["warnings"].append(
                    f"{q} 第 {i} 幕用 {scene['chart']} 讲 {scene['purpose']}，请复核选型理由：{scene['reason']}"
                )
            figures = scene["condition_figures"]
            if (len(figures["compared_conditions"]) >= 2
                    and figures["main_slot"] not in figures["changed_slots"]):
                quality["warnings"].append(
                    f"{q} 第 {i} 幕 MAIN_FIGURE_STATIC：讲解切换条件时，主图 {figures['main_slot']} "
                    "的数据和图形标记配置相同；请实测反馈，确认该幕是否只用于背景说明"
                )
    for kind, used in by_chart.items():
        if len(used) > 1:
            quality["warnings"].append(f"{kind} 重复用作 {', '.join(sorted(used))} 主图；按各幕的用途和选型理由复核")
    out_dir.mkdir(parents=True, exist_ok=True)
    title = str(title or payload.get("title") or "赛题分析")
    for i, (name, (acts, _)) in enumerate(zip(names, built)):
        navigation = [{"href": f, "label": "全局" if j == 0 else f"问题{chinese_number(j)}", "current": j == i}
                      for j, f in enumerate(names)]
        formulas = {}
        collect_math(acts, formulas, quality["warnings"], ids[i])
        html = render_page(f"{title} · {parts[i]['name']}", acts, imports, css,
                           navigation=navigation, formulas=formulas)
        (out_dir / name).write_text(html, encoding="utf-8")
    with ZipFile(out_dir / OFFLINE_ARCHIVE, "w") as archive:
        for name in names:
            archive.writestr(ZipInfo(name), (out_dir / name).read_bytes(), compress_type=ZIP_DEFLATED)
    quality_path = out_dir / "quality_report.json"
    quality_path.write_text(json_text(quality), encoding="utf-8")
    manifest = {
        "protocol": PROTOCOL, "title": title, "question_count": len(parts) - 1,
        "source_problem": str(problem) if problem else None,
        "source_pdf_sha256": digest(Path(problem)) if problem and Path(problem).is_file() else None,
        "scene_map": str(scene_map), "scene_map_sha256": digest(scene_map),
        "facts_path": str(facts_path), "facts_sha256": digest(facts_path),
        "analysis_briefs": [{"path": str(path), "sha256": digest(path)} for path, _ in records],
        "renderer_assets_sha256": assets, "output": {"html_files": names, "quality": quality},
        "output_sha256": {name: digest(out_dir / name) for name in [*names, OFFLINE_ARCHIVE, quality_path.name]},
    }
    (out_dir / "_generation_manifest.json").write_text(json_text(manifest), encoding="utf-8")
    return names


def verify_outputs(out_dir, quality):
    """Verify the split file set, embedded payloads and exact rendered bytes."""
    manifest = read_json(out_dir / "_generation_manifest.json")
    names = quality["html_files"]
    if not names or names[0] != "01_全局问题分析.html":
        raise ValueError("缺全局档或全局档顺序错误")
    if manifest.get("protocol") != PROTOCOL or manifest["output"]["quality"] != quality:
        raise ValueError("分档清单与质量报告不一致")
    if sorted(names) != sorted(p.name for p in out_dir.glob("*.html")):
        raise ValueError("目录的 HTML 与分档清单不一致")
    archive_name = quality.get("offline_archive")
    if archive_name is not None and archive_name != OFFLINE_ARCHIVE:
        raise ValueError("离线包文件名与协议不一致")
    expected = {*names, "quality_report.json"}
    if archive_name:
        expected.add(archive_name)
    if set(manifest["output_sha256"]) != expected:
        raise ValueError("分档哈希清单不完整")
    for name, sha in manifest["output_sha256"].items():
        if Path(name).name != name or digest(out_dir / name) != sha:
            raise ValueError(f"文件内容与渲染清单不一致：{name}")
    if archive_name:
        with ZipFile(out_dir / archive_name) as archive:
            if archive.namelist() != names or any(
                sha256(archive.read(name)).hexdigest() != manifest["output_sha256"][name] for name in names
            ):
                raise ValueError("离线包成员或内容与分档文件不一致")
    for index, name in enumerate(names):
        html = (out_dir / name).read_text(encoding="utf-8")
        match = re.search(r'<script type="application/json" id="puzzle-data">(.*?)</script>', html, re.S)
        if not match or 'type="importmap"' not in html:
            raise ValueError(f"缺少离线模板或分档配置：{name}")
        data = json.loads(match[1])
        q = "global" if index == 0 else f"q{index:02d}"
        if ([p["href"] for p in data["parts"]] != names
                or [p["href"] for p in data["parts"] if p["current"]] != [name]
                or [a["id"] for a in data["acts"]] != [f"{q}-{i}" for i in range(1, len(quality["parts"][q]) + 1)]):
            raise ValueError(f"分档链接或幕归属不一致：{name}")
    return len(names)
