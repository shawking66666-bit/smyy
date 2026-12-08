"""Build and verify one offline whole-problem demonstration from authored source."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
import math
from pathlib import Path
import re
import shutil
import sys
from zipfile import ZIP_DEFLATED, ZipFile

PROTOCOL = "whole-problem-v1"
HTML_NAME = "整题可视化分析.html"
ARCHIVE_NAME = "animation-offline.zip"
ASSETS = Path(__file__).resolve().parents[1] / "assets" / "whole-problem"
TOKENS = ("STYLES", "DATA", "VENDORS", "SCRIPTS")
KINDS = {"given", "observed", "derived", "assumption", "verified_result"}
DESKTOP_VIEWPORTS = [{"width": 1366, "height": 768}, {"width": 1440, "height": 900}, {"width": 1920, "height": 1080}]


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")


def digest(path):
    return sha256(Path(path).read_bytes()).hexdigest()


def local_file(root, name):
    """Project assets are resolved once at the source boundary, including symlinks."""
    if not isinstance(name, str) or not name or Path(name).is_absolute() or re.match(r"^[A-Za-z]:", name):
        raise ValueError(f"工程文件必须使用项目内相对路径：{name!r}")
    target = (root / name).resolve()
    if not target.is_relative_to(root.resolve()) or not target.is_file():
        raise ValueError(f"工程文件缺失或超出工程目录：{name}")
    return target


class AssetLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.external = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        key = "href" if tag == "link" else "src"
        if tag in {"script", "link", "img", "iframe", "source", "video", "audio"}:
            value = attrs.get(key, "")
            if value and not value.startswith(("data:", "#")):
                self.external.append(value)


def question_ids(contract):
    questions = contract.get("questions") or contract.get("tasks")
    if isinstance(questions, dict):
        ids = list(questions)
    elif isinstance(questions, list):
        ids = [q.get("question_id") or q.get("id") for q in questions]
    else:
        raise ValueError("题目契约缺 questions/tasks，不能确认整题覆盖范围")
    if not ids or not all(isinstance(q, str) and q for q in ids) or len(set(ids)) != len(ids):
        raise ValueError("题目契约的题号须为不重复的非空字符串")
    return ids


def pointer_value(value, pointer):
    if pointer == "":
        return value
    if not isinstance(pointer, str) or not pointer.startswith("/"):
        raise ValueError("数据引用 pointer 必须是 JSON Pointer")
    for part in pointer[1:].split("/"):
        key = part.replace("~1", "/").replace("~0", "~")
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def prepare(project, contract_path, facts_path, sources, reference):
    config = read_json(project / "demo.json")
    if config.get("protocol") != PROTOCOL or not config.get("title"):
        raise ValueError("demo.json 必须声明 whole-problem-v1 与真实标题")
    design = config.get("design", {})
    for field in ("viewer_question", "subject", "rationale"):
        if not isinstance(design.get(field), str) or not design[field].strip():
            raise ValueError(f"整题设计缺 design.{field}")
    if not design.get("causal_chain") or not design.get("mechanisms"):
        raise ValueError("整题设计须包含因果链与需要验证的机制")
    if not reference and (not contract_path or not sources):
        raise ValueError("正式构建必须注入当前题目契约和已审核分析，不能只用参考样本")
    paths = {}
    if contract_path:
        paths["contract"] = Path(contract_path)
    if facts_path:
        paths["facts"] = Path(facts_path)
    paths.update({f"analysis:{i}": Path(p) for i, p in enumerate(sources)})
    inputs = {key: {"name": p.name, "sha256": digest(p)} for key, p in paths.items()}
    if contract_path:
        expected = question_ids(read_json(contract_path))
        if set(config.get("question_ids", [])) != set(expected):
            raise ValueError("demo.json.question_ids 与当前题目契约不一致；整题演示须覆盖实际题目")
    facts = read_json(facts_path) if facts_path else None
    entries, ids = [], set()
    for item in config.get("evidence", []):
        item = dict(item)
        if not item.get("id") or item["id"] in ids or item.get("kind") not in KINDS:
            raise ValueError("证据条目须含唯一 id 和明确 kind")
        ids.add(item["id"])
        if item["kind"] == "assumption":
            if not item.get("reason"):
                raise ValueError(f"假设 {item['id']} 必须说明原因和边界")
        elif item["kind"] == "derived":
            if not item.get("formula") or not item.get("inputs"):
                raise ValueError(f"派生量 {item['id']} 必须列出公式和输入证据")
        elif not reference and (item.get("source") not in inputs or not item.get("anchor")):
            raise ValueError(f"证据 {item['id']} 缺本轮输入来源和可核对锚点")
        if "pointer" in item:
            source = item.get("source")
            if source not in paths:
                raise ValueError(f"数据引用 {item['id']} 缺输入 {source}")
            source_json = facts if source == "facts" else read_json(paths[source])
            item["value"] = pointer_value(source_json, item["pointer"])
        entries.append(item)
    if not entries:
        raise ValueError("不得生成没有来源/假设台账的演示")
    for entry in entries:
        if entry["kind"] == "derived" and not set(entry["inputs"]).issubset(ids):
            raise ValueError(f"派生量 {entry['id']} 引用了未登记的证据")
    resolved = {e["id"]: e for e in entries}

    def bind(value):
        if isinstance(value, dict):
            if set(value) == {"$evidence"}:
                return resolved[value["$evidence"]]["value"]
            return {key: bind(item) for key, item in value.items()}
        if isinstance(value, list):
            return [bind(item) for item in value]
        return value

    data = bind(read_json(local_file(project, config["data"])))
    if not config.get("checks"):
        raise ValueError("整题互动演示至少声明一个真实浏览器机制用例")
    for case in config.get("checks", []):
        if not case.get("id") or not case.get("control") or not case.get("figure") or not case.get("expected_feedback"):
            raise ValueError("每个浏览器机制用例须包含 id/control/figure/expected_feedback")
        for assertion in case.get("assertions", []):
            if not assertion.get("selector") or not assertion.get("basis") or sum(key in assertion for key in ("equals", "quantity")) != 1:
                raise ValueError("断言须包含 selector、basis，并从 equals/quantity 中选择一种预期来源")
            expected = assertion.get("equals")
            if "equals" in assertion and (not isinstance(expected, (str, int, float)) or isinstance(expected, bool)):
                raise ValueError("断言 equals 须为文本或数值")
            if assertion.get("unit_selector") and "quantity" not in assertion and not assertion.get("expected_unit"):
                raise ValueError("直接equals断言检查单位时须提供expected_unit")
            tolerance = assertion.get("tolerance", 0)
            if not isinstance(tolerance, (int, float)) or tolerance < 0:
                raise ValueError("断言 tolerance 须为非负数")
    tested = {case["id"] for case in config.get("checks", [])}
    required = {mechanism["id"] for mechanism in design["mechanisms"] if mechanism.get("interactive", True)}
    if not required.issubset(tested):
        raise ValueError("每个交互机制须有对应浏览器用例，固定证据说明可标 interactive=false")
    scene_cfg = config.get("scene")
    if isinstance(scene_cfg, dict):
        driver = scene_cfg.get("driver")
        if isinstance(driver, dict):
            axis = str(driver.get("axis") or "").strip()
            generic_axis = {"progress", "frame", "animation", "anim", "t", "step", "index", "tick", "percent", "ratio", "pct", "loop", "idle"}
            if not axis or axis.lower() in generic_axis:
                raise ValueError(f"scene.driver.axis 必须是本题自变量，不能使用通用词：{axis!r}")
            span = driver.get("range")
            if not isinstance(span, list) or len(span) != 2 or not all(isinstance(v, (int, float)) for v in span) or span[0] >= span[1]:
                raise ValueError("scene.driver.range 必须是递增的二元数值区间 [min, max]")
            derived = driver.get("derived")
            if not isinstance(derived, list) or len(derived) < 2:
                raise ValueError("scene.driver.derived 至少列出 2 个派生量")
    return config, data, entries, inputs


def resolve_quantities(quantities, data):
    resolved = {}
    for item in quantities:
        if "data_pointer" not in item:
            continue
        name = item.get("id")
        if not name or name in resolved or not item.get("display_unit"):
            raise ValueError("绑定quantity须有唯一id和display_unit")
        factor = item.get("factor", 1)
        divisor = pointer_value(data, item["divisor_pointer"]) if "divisor_pointer" in item else 1
        if any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) for v in (factor, divisor)) or divisor == 0:
            raise ValueError(f"quantity {name} 的factor/divisor须为有限数且除数非零")

        def convert(value):
            if isinstance(value, list):
                return [convert(v) for v in value]
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ValueError(f"quantity {name} 的数据须为有限数或数值数组")
            projected = value * factor / divisor
            if not math.isfinite(projected):
                raise ValueError(f"quantity {name} 的转换结果不是有限数")
            return projected

        source_value = pointer_value(data, item["data_pointer"])
        if "prepend_pointer" in item:
            if not isinstance(source_value, list):
                raise ValueError("prepend_pointer只适用于已有初值来源的状态数组")
            source_value = [pointer_value(data, item["prepend_pointer"])] + source_value
        resolved[name] = {**item, "value": convert(source_value)}
    return resolved


def resolve_assertions(checks, quantities):
    resolved = []
    for case in checks:
        assertions = []
        for original in case.get("assertions", []):
            item = dict(original)
            if "quantity" in item:
                quantity = quantities.get(item["quantity"])
                if quantity is None:
                    raise ValueError(f"断言引用未绑定的quantity：{item['quantity']}")
                value = quantity["value"]
                if "index" in item:
                    index = item["index"]
                    if isinstance(index, bool) or not isinstance(index, int) or not isinstance(value, list) or not 0 <= index < len(value):
                        raise ValueError("quantity断言index须指向实际数组元素")
                    value = value[index]
                if isinstance(value, list):
                    raise ValueError("数组quantity断言须指定标量index")
                item["equals"] = value
                item["expected_unit"] = quantity["display_unit"]
            assertions.append(item)
        resolved.append({**case, "assertions": assertions})
    return resolved


def design_warnings(config):
    warnings = []
    for mechanism in config["design"]["mechanisms"]:
        if mechanism.get("interactive", True):
            missing = [key for key in ("question", "state_change", "visual_response", "learning_value") if not mechanism.get(key)]
            if missing:
                warnings.append(f"交互 {mechanism['id']} 缺教学设计：{', '.join(missing)}；独立复核须判断保留、合并或删除")
    if not config.get("quantities"):
        warnings.append("未登记 quantities；须核对展示量的单位、时间口径、转换与来源")
    for quantity in config.get("quantities", []):
        missing = [key for key in ("id", "unit", "time_basis", "source", "display_unit", "conversion") if not quantity.get(key)]
        if missing:
            warnings.append(f"展示量 {quantity.get('id', '?')} 缺口径：{', '.join(missing)}")
    if not any(case.get("assertions") for case in config["checks"]):
        warnings.append("仅检查可见变化，尚无独立预期值断言；不能证明数值或解释正确")
    if not config.get("claims"):
        warnings.append("尚未登记讲解claims；F15须逐段核对叙述与证据，不能按截图变化判通过")
    context = config.get("semantic_context", {})
    if context.get("analysis_status") == "pending" or context.get("result_status") == "illustrative":
        warnings.append("作者声明当前为待确认分析或演示试算；此声明不是审批/结果核验凭证，不得写成正式最优解")
    return warnings


def stage3d_scale_warnings(user_scripts):
    warnings = []
    source = "\n".join(user_scripts)
    if "S2Stage3D" not in source:
        return warnings
    mount_match = re.search(r"S2Stage3D\.(?:mountSafe|create)\s*\([\s\S]{0,160}?\{([\s\S]*?)\}", source)
    opts_text = mount_match.group(1) if mount_match else ""

    def extract_num(key):
        m = re.search(rf"\b{key}\s*:\s*(-?\d+(?:\.\d+)?)", opts_text)
        return float(m.group(1)) if m else None

    half_size = extract_num("halfSize")
    distance = extract_num("distance")
    far = extract_num("far")
    fog_far = extract_num("fogFar")

    if half_size is not None and half_size > 60:
        warnings.append(f"3D 场景 halfSize={half_size:g} 偏大，建议优先将坐标归一化到 [-25, 25] 并在低仰角下复核阴影与虚线效果")

    plinth_match = re.search(r"\baddPlinth\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)", source)
    if distance is not None:
        if plinth_match:
            w, d = float(plinth_match.group(1)), float(plinth_match.group(2))
            plinth_radius = 0.5 * math.hypot(w, d)
            if plinth_radius >= distance * 0.9:
                warnings.append(f"3D 场景底座半对角线 {plinth_radius:.1f} 接近或超过相机 distance {distance:g}，旋转或低仰角可能近裁剪")
        if far is not None and far < distance * 2:
            warnings.append(f"3D 场景相机 far={far:g} 小于 distance*2（{distance * 2:g}），低仰角旋转时远端图形可能被裁剪")
        if fog_far is not None and fog_far < distance * 1.5:
            warnings.append(f"3D 场景雾效 fogFar={fog_far:g} 小于 distance*1.5（{distance * 1.5:g}），远端图形可能融入背景消失")
    return warnings


def prepare_claims(config, evidence):
    sources = {entry["id"]: entry for entry in evidence}
    claims, ids = [], set()
    for claim in config.get("claims", []):
        if not claim.get("id") or claim["id"] in ids or not claim.get("text") or not claim.get("scope"):
            raise ValueError("讲解claim须有唯一id、text与scope")
        references = claim.get("evidence_ids", [])
        if not references or any(ref not in sources for ref in references):
            raise ValueError(f"讲解claim {claim['id']} 引用了缺失或未登记证据")
        ids.add(claim["id"])
        anchors = [{key: sources[ref][key] for key in ("id", "kind", "source", "anchor", "formula", "reason") if key in sources[ref]} for ref in references]
        claims.append({**claim, "evidence": anchors, "review_status": "NOT_TESTED"})
    return claims


def build(project, out_dir, *, contract=None, facts=None, sources=(), reference=False):
    project, out_dir = Path(project).resolve(), Path(out_dir).resolve()
    config, data, evidence, inputs = prepare(project, contract, facts, sources, reference)
    quantities = resolve_quantities(config.get("quantities", []), data)
    checks = resolve_assertions(config["checks"], quantities)
    claims = prepare_claims(config, evidence)
    entry = local_file(project, config["entry"])
    html = entry.read_text(encoding="utf-8-sig")
    for token in TOKENS:
        if html.count(f"<!--S2:{token}-->") != 1:
            raise ValueError(f"页面须包含且仅包含一个 <!--S2:{token}-->")
    used = [entry, local_file(project, "demo.json"), local_file(project, config["data"])]
    styles, scripts, vendors = [], [], []
    for name in config.get("styles", []):
        source = local_file(project, name)
        used.append(source)
        css = source.read_text(encoding="utf-8-sig")
        urls = re.findall(r"url\(([^)]+)\)", css, re.I)
        if re.search(r"@import\s", css, re.I) or any(not u.strip(" \t\r\n'\"").startswith(("data:", "#")) for u in urls):
            raise ValueError(f"样式 {name} 含外部资源；先本地化并内嵌")
        styles.append(css)
    for name in config.get("scripts", []):
        source = local_file(project, name)
        used.append(source)
        code = source.read_text(encoding="utf-8-sig")
        if re.search(r"\bimport\s*(?:\(|['\"{*])|\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(", code):
            raise ValueError(f"脚本 {name} 依赖外部加载；离线演示应把数据和代码放进工程")
        scripts.append(code)
    user_scripts = list(scripts)
    story_runtime = ASSETS / "runtime" / "story-player.js"
    scripts.insert(0, story_runtime.read_text(encoding="utf-8"))
    svg_runtime = ASSETS / "runtime" / "svg-morph.js"
    scripts.insert(1, svg_runtime.read_text(encoding="utf-8"))
    drive_runtime = ASSETS / "runtime" / "drive.js"
    scripts.insert(2, drive_runtime.read_text(encoding="utf-8"))
    runtime_hashes = {
        "story-player.js": digest(story_runtime),
        "svg-morph.js": digest(svg_runtime),
        "drive.js": digest(drive_runtime),
    }
    morphdom = ASSETS / "vendor" / "morphdom-2.7.4.min.js"
    vendors.append(morphdom.read_text(encoding="utf-8"))
    if config.get("layout") == "stage-v1":
        stage_css = ASSETS / "smyy-stage.css"
        styles.insert(0, stage_css.read_text(encoding="utf-8"))
    theme = ASSETS / "smyy-theme.css"
    styles.append(theme.read_text(encoding="utf-8"))
    vendor_hashes = {"morphdom-2.7.4": digest(morphdom)}
    for name in config.get("vendors", []):
        if name != "three":
            raise ValueError(f"未打包的 vendor：{name}；新增库先完成本地许可与离线验证")
        vendor = ASSETS / "vendor" / "three-r128.min.js"
        vendors.append(vendor.read_text(encoding="utf-8"))
        vendor_hashes[name] = digest(vendor)
        stage3d_runtime = ASSETS / "runtime" / "stage3d.js"
        if stage3d_runtime.is_file():
            scripts.insert(3, stage3d_runtime.read_text(encoding="utf-8"))
            runtime_hashes["stage3d.js"] = digest(stage3d_runtime)
    def inline(code):
        return "<script>" + re.sub(r"</script", r"<\\/script", code, flags=re.I) + "</script>"
    metadata = {"protocol": PROTOCOL, "title": config["title"], "reference": reference, "question_ids": config.get("question_ids", []), "evidence": evidence, "quantities": quantities}
    safe_data = json.dumps(data, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    safe_meta = json.dumps(metadata, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    replacements = {"STYLES": "<style>" + "\n".join(styles).replace("</style", "<\\/style") + "</style>",
                    "DATA": safe_data, "VENDORS": "\n".join(inline(v) for v in vendors),
                    "SCRIPTS": '<script id="s2-metadata" type="application/json">' + safe_meta + "</script>\n" + "\n".join(inline(v) for v in scripts)}
    for token, value in replacements.items():
        html = html.replace(f"<!--S2:{token}-->", value)
    links = AssetLinks()
    links.feed(html)
    if links.external:
        raise ValueError(f"HTML 仍依赖外部资源：{links.external}")
    if re.search(r"<!--S2:|__REPLACE_|TODO_DEMO", html):
        raise ValueError("工程仍有待填的场景占位符")
    licenses = (ASSETS / "vendor" / "THREE-LICENSE.txt").read_text(encoding="utf-8")
    licenses += "\n" + (ASSETS / "vendor" / "LUCIDE-LICENSE.txt").read_text(encoding="utf-8")
    licenses += "\n" + (ASSETS / "vendor" / "MORPHDOM-LICENSE.txt").read_text(encoding="utf-8")
    html = html.replace("</body>", '<script type="text/plain" id="s2-licenses">' + licenses + "</script></body>")
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / HTML_NAME
    target.write_text(html, encoding="utf-8")
    with ZipFile(out_dir / ARCHIVE_NAME, "w", ZIP_DEFLATED) as archive:
        archive.writestr(HTML_NAME, target.read_bytes())
    project_hashes = {str(p.relative_to(project).as_posix()): digest(p) for p in used}
    manifest = {"protocol": PROTOCOL, "reference": reference, "inputs": inputs, "project_files": project_hashes,
                "runtime": runtime_hashes,
                "vendors": vendor_hashes, "theme_sha256": digest(theme),
                **({"stage_css_sha256": digest(ASSETS / "smyy-stage.css")} if config.get("layout") == "stage-v1" else {}),
                "html_files": {HTML_NAME: digest(target)}, "offline_archive": ARCHIVE_NAME,
                "archive_sha256": digest(out_dir / ARCHIVE_NAME)}
    write_json(out_dir / "_animation_manifest.json", manifest)
    quality = {"protocol": PROTOCOL, "reference": reference, "title": config["title"], "html_files": [HTML_NAME],
               "offline_archive": ARCHIVE_NAME, "question_ids": config.get("question_ids", []),
               "design": config["design"], "quantities": config.get("quantities", []),
               "semantic_context": config.get("semantic_context", {}), "claims": claims,
               "checks": checks, "resolved_quantities": quantities, "motion_checks": config.get("motion_checks", []), "inputs": inputs,
               "browser_profile": "desktop-v1", "viewports": DESKTOP_VIEWPORTS,
               "warnings": (["参考工程，不代表当前题目的正式交付"] if reference else []) + design_warnings(config) + stage3d_scale_warnings(user_scripts),
               "independent_review_required": ["F7-视觉与交互", "F15-独立语义质检"]}
    write_json(out_dir / "quality_report.json", quality)
    review_input = {"html_sha256": digest(target), "quality_sha256": digest(out_dir / "quality_report.json"),
        "inputs": inputs, "semantic_context": config.get("semantic_context", {}), "claims": claims,
        "status": "NOT_TESTED", "scope": "作者讲解与证据交接，非独立审查结果或审批凭证",
        "review_questions": ["本轮分析/选模是否已有实际确认凭证？", "数字是题给、观测、机制试算还是已核验结果？",
            "极值、比较和因果是否有足够证据，适用日期/模型/策略是否写明？", "讲解指向的图形、时段与参数是否一致？",
            "是否将示意或网格近似写成正式最优解？", "换参数后解释是否仍成立，有没有沿用旧结论？"]}
    write_json(out_dir / "semantic_review_input.json", review_input)
    return {"html": str(target), "manifest": str(out_dir / "_animation_manifest.json"), "quality": str(out_dir / "quality_report.json"), "offline_archive": str(out_dir / ARCHIVE_NAME), "semantic_review_input": str(out_dir / "semantic_review_input.json")}


def verify_output(animation_dir):
    animation_dir = Path(animation_dir)
    manifest = read_json(animation_dir / "_animation_manifest.json")
    quality = read_json(animation_dir / "quality_report.json")
    if manifest.get("protocol") != PROTOCOL or quality.get("protocol") != PROTOCOL:
        raise ValueError("整题协议不一致")
    if quality.get("html_files") != [HTML_NAME] or set(manifest["html_files"]) != {HTML_NAME}:
        raise ValueError("默认整题交付必须只有一个完整页面")
    html = animation_dir / HTML_NAME
    if digest(html) != manifest["html_files"][HTML_NAME]:
        raise ValueError("HTML 已修改，必须重建并重新验收")
    if digest(animation_dir / ARCHIVE_NAME) != manifest["archive_sha256"]:
        raise ValueError("离线 ZIP 已修改")
    with ZipFile(animation_dir / ARCHIVE_NAME) as archive:
        if archive.namelist() != [HTML_NAME] or archive.read(HTML_NAME) != html.read_bytes():
            raise ValueError("离线 ZIP 与最终 HTML 不一致")
    return manifest, quality


def qa_items(animation_dir, browser_path=None, review_path=None):
    manifest, quality = verify_output(animation_dir)
    html_hash = manifest["html_files"][HTML_NAME]
    items = [{"item_id": "F1-分档文件", "status": "PASS", "detail": "单份整题 HTML、离线包与生成哈希一致"}]
    if quality.get("reference"):
        items.append({"item_id": "WP0-正式来源", "status": "NOT_TESTED", "detail": "当前仅为参考工程验证，不能登记正式动画通过"})
    browser = read_json(browser_path) if browser_path else None
    if browser and (browser.get("html_sha256") != html_hash or browser.get("quality_sha256") != digest(Path(animation_dir) / "quality_report.json")):
        raise ValueError("浏览器证据不属于当前 HTML/质量报告")
    expected = {case["id"] for case in quality["checks"]}
    if browser and browser.get("status") == "PASS" and not expected.issubset({c["id"] for c in browser.get("mechanisms", [])}):
        raise ValueError("浏览器证据遗漏了已声明的机制")
    browser_status = browser.get("status", "NOT_TESTED") if browser else "NOT_TESTED"
    if browser_status == "PASS" and (not browser.get("layouts") or any(c.get("status") != "PASS" for c in browser.get("layouts", []) + browser.get("mechanisms", []))):
        raise ValueError("浏览器 PASS 与逐项实际检查状态不一致")
    if browser_status == "PASS" and quality.get("browser_profile") == "desktop-v1":
        required_layouts = {(v["width"], v["height"], mode) for v in DESKTOP_VIEWPORTS for mode in ("no-preference", "reduce")}
        actual_layouts = {(v["width"], v.get("height"), v.get("motion_mode")) for v in browser["layouts"]}
        required_checks = {(item, mode) for item in expected for mode in ("no-preference", "reduce")}
        actual_checks = {(c["id"], c.get("motion_mode")) for c in browser["mechanisms"]}
        if browser.get("profile") != "desktop-v1" or not required_layouts.issubset(actual_layouts) or not required_checks.issubset(actual_checks):
            raise ValueError("浏览器证据缺桌面宽高组合或正常/低动效双模式检查")
    items.append({"item_id": "WP1-浏览器机制", "status": browser_status, "detail": "真实浏览器的布局、异常、操作与可见图形/读数检查" if browser else "尚无浏览器证据"})
    review = read_json(review_path) if review_path else None
    if review and (review.get("html_sha256") != html_hash or review.get("quality_sha256") != digest(Path(animation_dir) / "quality_report.json")):
        raise ValueError("独立复核不属于当前交付版本")
    for item_id in quality["independent_review_required"]:
        reviewed = next((c for c in (review or {}).get("items", []) if c.get("item_id") == item_id), None)
        if reviewed and (reviewed.get("status") not in {"PASS", "FAIL", "NOT_TESTED"} or not reviewed.get("detail")):
            raise ValueError("独立复核必须列出明确状态与具体证据")
        items.append(reviewed or {"item_id": item_id, "status": "NOT_TESTED", "detail": "须由独立质检读取题面并检查最终画面；机器运行成功不能代替此项"})
    return items


def write_qa(animation_dir, out, browser_path=None, review_path=None):
    items = qa_items(animation_dir, browser_path, review_path)
    status = "FAIL" if any(i["status"] == "FAIL" for i in items) else "PASS" if all(i["status"] == "PASS" for i in items) else "NOT_TESTED"
    report = {"protocol": PROTOCOL, "checked_at": datetime.now(timezone.utc).isoformat(), "animation_files": [HTML_NAME],
              "items": items, "summary": {"PASS": sum(i["status"] == "PASS" for i in items), "FAIL": sum(i["status"] == "FAIL" for i in items), "NOT_TESTED": sum(i["status"] == "NOT_TESTED" for i in items)}, "status": status}
    write_json(out, report)
    return report


def main():
    for _stream in (sys.stdout, sys.stderr):
        if hasattr(_stream, "reconfigure"):
            _stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    init = commands.add_parser("init")
    init.add_argument("--project", required=True, type=Path)
    init.add_argument("--example", choices=("stage3d", "drive", "starter", "solar-shading", "routing"), default="stage3d")
    build_cli = commands.add_parser("build")
    build_cli.add_argument("--project", required=True, type=Path)
    build_cli.add_argument("--out-dir", required=True, type=Path)
    build_cli.add_argument("--contract", type=Path)
    build_cli.add_argument("--facts", type=Path)
    build_cli.add_argument("--source", action="append", default=[], type=Path)
    build_cli.add_argument("--reference", action="store_true")
    check = commands.add_parser("check")
    check.add_argument("--animation", required=True, type=Path)
    check.add_argument("--out", required=True, type=Path)
    check.add_argument("--browser-evidence", type=Path)
    check.add_argument("--review", type=Path)
    args = parser.parse_args()
    if args.command == "init":
        if args.project.exists() and any(args.project.iterdir()):
            parser.error("工程目录已非空；续跑应读取现有源文件，不能重新覆盖")
        source = ASSETS / {"stage3d": "starter-3d", "drive": "starter-drive", "starter": "starter"}.get(
            args.example, f"examples/{args.example}")
        shutil.copytree(source, args.project, dirs_exist_ok=True)
        if args.example in ("solar-shading", "routing"):
            shutil.copytree(ASSETS / "vendor", args.project / "vendor", dirs_exist_ok=True)
        print(json.dumps({"project": str(args.project), "example": args.example}, ensure_ascii=False))
        return 0
    if args.command == "build":
        report = build(args.project, args.out_dir, contract=args.contract, facts=args.facts, sources=args.source, reference=args.reference)
        print(json.dumps(report, ensure_ascii=False))
        return 0
    report = write_qa(args.animation, args.out, args.browser_evidence, args.review)
    print(json.dumps(report, ensure_ascii=False))
    return 0 if report["status"] == "PASS" else 1 if report["status"] == "FAIL" else 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"whole-problem: {error}", file=sys.stderr)
        raise SystemExit(1)
