"""Deterministic offline renderer for explanation demos and global overviews."""
from __future__ import annotations

import hashlib
import html
import json
import math
import re
from pathlib import Path

from .explanation_contract import ContractError, ROOT, load_json, validate_spec
from .explanation_inputs import resolve_inputs


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def generate(spec_path, inputs_path, out_dir, previous_dir=None):
    try:
        spec = load_json(spec_path)
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise ContractError("INVALID_SPEC" if isinstance(exc, json.JSONDecodeError) else "INPUT_ACCESS_ERROR", "$.spec", str(exc)) from exc
    validate_spec(spec)
    if not (spec["delivery"] == "scene-demo" and len(spec["scenes"]) == 1 or spec["delivery"] == "full"):
        raise ContractError("UNSUPPORTED_CAPABILITY", "$.delivery", "Supported deliveries are one scene-demo or a validated full overview/question")
    if not inputs_path:
        raise ContractError("MISSING_INPUT", "$.inputs", "An explicit readable input manifest is required")
    out = Path(out_dir)
    previous = None
    if previous_dir is not None:
        if out.exists() and (not out.is_dir() or any(not path.is_dir() for path in out.iterdir())):
            raise ContractError("INVALID_SPEC", "$.out_dir", "A revision requires a new delivery directory with no root files")
        previous = _check_revision(spec, Path(previous_dir))
    resolved = resolve_inputs(spec, inputs_path, previous["source_documents"] if previous else None)
    _check_numeric_output(spec)
    name = _delivery_filename(spec)
    entries = {}
    for question in spec["context"].get("question_map", []):
        if "entry_file" not in question:
            continue
        entry = question["entry_file"]
        target = (out / entry).resolve()
        if out.resolve() not in target.parents or not target.is_file():
            raise ContractError("MISSING_INPUT", "$.context.question_map", f"Question entry HTML is missing from the output directory: {entry}")
        entries[entry] = sha256(target)
    if previous and entries != previous.get("entry_files_sha256", {}):
        raise ContractError("INVALID_SPEC", "$.context.question_map", "Linked question pages changed; regenerate the overview with current links and QA")
    if out.is_dir() and any(path.name != name for path in out.glob("*.html")):
        raise ContractError("INVALID_SPEC", "$.out_dir", "Output directory contains another HTML delivery; use a separate directory per demo")
    css = (ROOT / "layouts.css").read_text(encoding="utf-8")
    runtime = (ROOT / "runtime.js").read_text(encoding="utf-8")
    renderer_assets = {asset: sha256(ROOT / asset) for asset in ("runtime.js", "layouts.css", "registry.json")}
    if previous and renderer_assets != previous["renderer_assets_sha256"]:
        raise ContractError("INVALID_SPEC", "$.previous", "Renderer assets changed; use a new generation and QA, not a presentation-only revision")
    encoded = json.dumps(spec, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    page = (f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1"><title>{html.escape(spec["title"])}</title>'
            f'<style>{css}</style></head><body><main id="app"></main>'
            f'<script type="application/json" id="EXPLANATION_DATA">{encoded}</script>'
            f'<script type="module">{runtime}</script></body></html>')
    quality = {"protocol": spec["protocol"], "schema_version": spec["schema_version"], "delivery": spec["delivery"],
               "html_files": [name], "scenes": len(spec["scenes"]), "steps": sum(len(s["steps"]) for s in spec["scenes"]),
               "result_status": spec["result_status"], "data_status": spec["data_status"],
               "source_count": len(spec["source_map"]), "data_summary": resolved["data_summary"],
               "warnings": (["Single-scene library demonstration, not a complete S2 delivery"] if spec["delivery"] == "scene-demo" else ["Full " + spec["scope"] + " lecture only; complete S2 handoff requires separate acceptance"]) + ["Visual interaction and real-agent handoff require separate acceptance"],
               "qa_status": "pending"}
    out.mkdir(parents=True, exist_ok=True)
    (out / name).write_text(page, encoding="utf-8")
    (out / "_explanation_spec.json").write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "quality_report.json").write_text(json.dumps(quality, ensure_ascii=False, indent=2), encoding="utf-8")
    versions = [{"id": s["template_id"], "version": s["template_version"]} for s in spec["scenes"]]
    manifest = {"protocol": spec["protocol"], "schema_version": spec["schema_version"], "delivery": spec["delivery"],
                "resolved_templates": versions, "source_documents": resolved["documents"], "source_map": spec["source_map"],
                "spec_sha256": sha256(spec_path), "inputs_sha256": sha256(inputs_path),
                "renderer_assets_sha256": renderer_assets,
                "output_sha256": {asset: sha256(out / asset) for asset in (name, "_explanation_spec.json", "quality_report.json")},
                "entry_files_sha256": entries}
    if previous:
        manifest["revision"] = {"number": previous.get("revision", {}).get("number", 1) + 1,
                                "previous_spec_sha256": previous["output_sha256"]["_explanation_spec.json"]}
    (out / "_generation_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"status": "generated", "protocol": spec["protocol"], "schema_version": spec["schema_version"],
            "resolved_templates": versions, "html_files": [str(out / name)], "quality_report": str(out / "quality_report.json"),
            "manifest": str(out / "_generation_manifest.json"), "qa_path": str(out.parent / "qa/qa_animation.json"),
            "handoff_status": "pending_qa"}


def _delivery_filename(spec):
    if spec["delivery"] == "full":
        if spec["scope"] == "global":
            return "01_全局问题分析.html"
        question = spec["context"]["question_id"]
        number = int(question[1:]) + 1 if re.fullmatch(r"q0[1-8]", question) else 2
        return f"{number:02d}_小问完整讲解.html"
    return {
        "global-panorama": "01_全景示例.html", "global-question-map": "01_问题地图示例.html",
        "global-route": "01_分析路线示例.html", "question-parameter-effect": "02_小问示例.html",
        "question-constraint": "02_约束示例.html", "question-compare": "02_对照示例.html", "question-process": "02_过程示例.html",
        "question-timeline": "02_时间线示例.html", "question-evidence": "02_证据示例.html",
    }[spec["scenes"][0]["template_id"]]


def _check_revision(spec, previous_dir):
    previous = load_json(previous_dir / "_generation_manifest.json")
    previous_spec_path = previous_dir / "_explanation_spec.json"
    try:
        previous_spec_hash = previous["output_sha256"]["_explanation_spec.json"]
        previous["renderer_assets_sha256"]
        source_documents = previous["source_documents"]
    except (KeyError, TypeError) as exc:
        raise ContractError("INVALID_SPEC", "$.previous", "Previous delivery manifest is incomplete") from exc
    if sha256(previous_spec_path) != previous_spec_hash:
        raise ContractError("INVALID_SPEC", "$.previous", "Previous spec differs from the delivered manifest")
    allowed = load_json(previous_spec_path)
    validate_spec(allowed)
    if set(source_documents) != {source["document_ref"] for source in allowed["source_map"].values()}:
        raise ContractError("INVALID_SPEC", "$.previous", "Previous manifest does not account for every spec source document")
    allowed["title"] = spec["title"]
    for old, new in zip(allowed["scenes"], spec["scenes"]):
        if old["template_id"] == new["template_id"] and old["template_id"] in ("question-parameter-effect", "question-constraint"):
            old["content"]["variable"]["initial"] = new["content"]["variable"]["initial"]
        for old_step, new_step in zip(old["steps"], new["steps"]):
            old_step["caption"] = new_step["caption"]
            old_step["explanation"] = new_step["explanation"]
    if allowed != spec:
        raise ContractError("INVALID_SPEC", "$.spec", "A presentation revision may change only the title, step captions/explanations, and initial scalar controls")
    return previous


def _check_numeric_output(spec):
    for index, scene in enumerate(spec["scenes"]):
        if scene["template_id"] != "question-parameter-effect":
            continue
        content = scene["content"]
        variable = content["variable"]
        a, b, c = content["coefficients"]["a"], content["coefficients"]["b"], content["coefficients"].get("c", 0)
        points = [variable["min"], variable["max"]]
        if content["compute_id"] == "quadratic-v1" and a != 0:
            vertex = -b / (2 * a)
            if variable["min"] <= vertex <= variable["max"]:
                points.append(vertex)
        try:
            values = [a * x + b if content["compute_id"] == "linear-v1" else a * x * x + b * x + c for x in points]
        except OverflowError:
            values = [float("inf")]
        if not all(math.isfinite(value) for value in values):
            raise ContractError("INVALID_SPEC", f"$.scenes[{index}].content", "Registered calculation produces a nonfinite output in the declared range")
