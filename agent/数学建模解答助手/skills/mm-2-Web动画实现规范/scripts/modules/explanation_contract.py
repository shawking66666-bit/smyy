"""Local explanation-v1 catalog and entry validation; no network access."""
from __future__ import annotations

import json
import math
import re
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2] / "templates" / "explanation-v1"
PROTOCOL = "explanation-v1"


class ContractError(Exception):
    def __init__(self, code, field_path, message):
        self.error = {"code": code, "field_path": field_path, "message": message}
        super().__init__(message)


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def get_template(template_id, version):
    entries = load_json(ROOT / "registry.json")["templates"]
    for entry in entries:
        if entry["id"] == template_id and entry["version"] == version:
            return entry
    raise ContractError("UNSUPPORTED_CAPABILITY", "$.template_id", "Unknown template ID/version; exact version required")


def list_templates(scope=None, purpose=None, data_shape=None, mode=None):
    entries = load_json(ROOT / "registry.json")["templates"]
    candidates = [entry for entry in entries
                  if (scope is None or entry["scope"] == scope)
                  and (purpose is None or purpose in entry["purposes"])
                  and (data_shape is None or data_shape in entry["data_shapes"])
                  and (mode is None or mode in entry["modes"])]
    return {"status": "ok", "candidates": candidates,
            "reason": None if candidates else "No compatible registered template for these filters"}


def template_detail(template_id, version):
    entry = get_template(template_id, version)
    schemas = {path.name: load_json(path) for path in sorted((ROOT / "schemas").glob("*.json"))}
    return {"status": "ok", "template": entry, "schemas": schemas,
            "example": load_json(ROOT / entry["examples"][0])}


def validate_spec(spec):
    scope = spec.get("scope") if isinstance(spec, dict) else None
    if scope not in ("global", "question"):
        raise ContractError("INVALID_SPEC", "$.scope", "Expected global or question")
    _validate_schema(spec, load_json(ROOT / "schemas" / f"{scope}.schema.json"), "$")
    sources = set(spec["source_map"])
    if scope == "global":
        _validate_question_map(spec["context"], sources)
    for name, data in spec.get("data_refs", {}).items():
        _reference(data["source_ref"], sources, f"$.data_refs.{name}.source_ref")
        if spec["source_map"][data["source_ref"]].get("format") != "json-pointer":
            raise ContractError("INVALID_SPEC", f"$.data_refs.{name}.source_ref", "External arrays require a JSON Pointer source")
    if scope == "question":
        selection = spec["context"].get("selection_ref")
        if selection is not None:
            _reference(selection, sources, "$.context.selection_ref")
            if spec["source_map"][selection].get("format") != "json-pointer":
                raise ContractError("INVALID_SPEC", "$.context.selection_ref", "Current model selection must reference a JSON value")
        elif spec["data_status"] != "synthetic":
            raise ContractError("MISSING_INPUT", "$.context.selection_ref", "Non-teaching question requires the current model selection reference")
    if spec["result_status"] == "verified":
        if spec["data_status"] != "verified_result" or not spec.get("result_refs"):
            raise ContractError("MISSING_INPUT", "$.result_refs", "Verified results require verified_result data and result references")
    elif spec["data_status"] == "verified_result":
        raise ContractError("INVALID_SPEC", "$.result_status", "verified_result data must declare verified result status")
    for index, ref in enumerate(spec.get("result_refs", [])):
        _reference(ref, sources, f"$.result_refs[{index}]")
    _unique([scene["id"] for scene in spec["scenes"]], "$.scenes")
    for index, scene in enumerate(spec["scenes"]):
        path = f"$.scenes[{index}]"
        entry = get_template(scene["template_id"], scene["template_version"])
        if entry["scope"] != scope:
            raise ContractError("INVALID_SPEC", path + ".template_id", "Template scope differs from document scope")
        if scene["mode"] not in entry["modes"]:
            raise ContractError("UNSUPPORTED_CAPABILITY", path + ".mode", "Mode is not declared for this template")
        content = scene["content"]
        if "compute_id" in content and content["compute_id"] not in entry["compute_ids"]:
            raise ContractError("UNSUPPORTED_CAPABILITY", path + ".content.compute_id", "Unregistered finite calculation")
        _validate_schema(content, load_json(ROOT / entry["content_schema"]), path + ".content")
        if scene["template_id"] == "global-panorama":
            ids = [obj["id"] for obj in content["objects"]]
            _unique(ids, path + ".content.objects")
            focus = set(ids)
            for ri, rel in enumerate(content["relations"]):
                for key in ("from", "to"):
                    _reference(rel[key], focus, f"{path}.content.relations[{ri}].{key}")
        elif scene["template_id"] == "global-question-map":
            questions = {q["question_id"]: q for q in spec["context"].get("question_map", [])}
            focus = set(content["question_ids"])
            for qi, question_id in enumerate(content["question_ids"]):
                _reference(question_id, questions, f"{path}.content.question_ids[{qi}]")
                question = questions[question_id]
                for field in ("conditions", "deliverables", "source_refs"):
                    if field not in question:
                        raise ContractError("MISSING_INPUT", f"$.context.question_map[{list(questions).index(question_id)}].{field}", "Question map requires task details and provenance")
                for dep in question["depends_on"]:
                    _reference(dep, focus, path + ".content.question_ids")
        elif scene["template_id"] == "global-route":
            if "direction" not in spec["context"]:
                raise ContractError("MISSING_INPUT", "$.context.direction", "Route requires the reviewed global analysis direction")
            stages = content["stages"]
            _unique([stage["id"] for stage in stages], path + ".content.stages")
            if [stage["kind"] for stage in stages] != ["inputs", "approach", "verification"]:
                raise ContractError("INVALID_SPEC", path + ".content.stages", "Route order is inputs, approach, verification")
            focus = {stage["id"] for stage in stages}
            if spec["result_status"] == "pending" and any(item["status"] == "verified" for stage in stages for item in stage["items"]):
                raise ContractError("INVALID_SPEC", path + ".content.stages", "Pending results cannot be presented as verified")
        elif scene["template_id"] == "question-parameter-effect":
            focus = {"x", "y", "formula"}
            var = content["variable"]
            if not var["min"] <= var["initial"] <= var["max"] or var["min"] == var["max"]:
                raise ContractError("INVALID_SPEC", path + ".content.variable", "Require min < max and initial within range")
        else:
            focus = _validate_question_content(scene, spec, path)
        _source_refs(content, sources, path + ".content")
        _unique([step["id"] for step in scene["steps"]], path + ".steps")
        for si, step in enumerate(scene["steps"]):
            step_path = f"{path}.steps[{si}]"
            _source_refs(step, sources, step_path)
            _validate_step(step, entry, content, focus, step_path)
            for fi, ref in enumerate(step["focus_ids"]):
                _reference(ref, focus, f"{path}.steps[{si}].focus_ids[{fi}]")
    if scope == "global" and spec["delivery"] == "full":
        expected = {"global-panorama", "global-question-map", "global-route"}
        if len(spec["scenes"]) != 3 or {s["template_id"] for s in spec["scenes"]} != expected:
            raise ContractError("MISSING_INPUT", "$.scenes", "Full global delivery requires panorama, question map and route once each")
        panorama = next(s for s in spec["scenes"] if s["template_id"] == "global-panorama")
        mapping = next(s for s in spec["scenes"] if s["template_id"] == "global-question-map")
        if set(spec["context"]["objects"]) != {obj["id"] for obj in panorama["content"]["objects"]}:
            raise ContractError("INVALID_SPEC", "$.context.objects", "Full global object IDs must match the panorama")
        if set(mapping["content"]["question_ids"]) != {q["question_id"] for q in spec["context"]["question_map"]}:
            raise ContractError("INVALID_SPEC", "$.context.question_map", "Full global map must cover every question")
    if scope == "question" and spec["delivery"] == "full":
        ids = [s["template_id"] for s in spec["scenes"]]
        if len(ids) not in (2, 3) or len(set(ids)) != len(ids) or ids[-1] != "question-evidence":
            raise ContractError("MISSING_INPUT", "$.scenes", "Full question requires two or three distinct scenes ending with evidence")
    return {"status": "valid", "protocol": PROTOCOL, "schema_version": spec["schema_version"],
            "delivery": spec["delivery"], "render_available": (spec["delivery"] == "full" or len(spec["scenes"]) == 1) and all(get_template(s["template_id"], s["template_version"])["render_available"] for s in spec["scenes"]),
            "notice": "Contract validation only; source readability, semantic provenance and rendering are not verified"}


def _reference(value, available, path):
    if value not in available:
        raise ContractError("INVALID_SPEC", path, f"Unresolved reference: {value}")


def _validate_question_map(context, sources):
    questions = context.get("question_map", [])
    if sum(len(q["depends_on"]) for q in questions) > 12:
        raise ContractError("UNSUPPORTED_CAPABILITY", "$.context.question_map", "Question map supports at most 12 dependency edges")
    ids = [q["question_id"] for q in questions]
    _unique(ids, "$.context.question_map")
    _source_refs(context, sources, "$.context")
    for qi, question in enumerate(questions):
        for di, ref in enumerate(question["depends_on"]):
            _reference(ref, set(ids) - {question["question_id"]}, f"$.context.question_map[{qi}].depends_on[{di}]")
        entry = question.get("entry_file")
        if entry and (PurePosixPath(entry).is_absolute() or ".." in entry.split("/") or any(c in entry for c in "\\:?#%") or not entry.lower().endswith((".html", ".htm"))):
            raise ContractError("INVALID_SPEC", f"$.context.question_map[{qi}].entry_file", "Question entry must be a relative local HTML file within the output directory")
    remaining = {q["question_id"]: set(q["depends_on"]) for q in questions}
    while remaining:
        ready = {key for key, deps in remaining.items() if not deps}
        if not ready:
            index = ids.index(next(iter(remaining)))
            raise ContractError("INVALID_SPEC", f"$.context.question_map[{index}].depends_on", "Question dependencies contain a cycle")
        remaining = {key: deps - ready for key, deps in remaining.items() if key not in ready}


def _validate_step(step, entry, content, focus, path):
    bindings = step.get("state_bindings", {})
    for alias, binding in bindings.items():
        if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]*", alias):
            raise ContractError("INVALID_SPEC", path + ".state_bindings." + alias, "Binding alias must be a simple identifier")
        if binding not in entry["state_bindings"]:
            raise ContractError("UNSUPPORTED_CAPABILITY", path + ".state_bindings." + alias, "Binding not exported by this template")
    for field in ("caption", "explanation"):
        for alias in re.findall(r"\{\{(.*?)\}\}", step[field]):
            _reference(alias, bindings, path + "." + field)
    if "feedback_rule_id" in step:
        _reference(step["feedback_rule_id"], entry["feedback_rules"], path + ".feedback_rule_id")
    action = step.get("action")
    if action is None:
        return
    if action["type"] not in entry["actions"]:
        raise ContractError("UNSUPPORTED_CAPABILITY", path + ".action.type", "Action not supported by this template")
    allowed = {"seek": {"type", "time_index"}, "select-object": {"type", "object_id"}, "set-parameter": {"type", "parameter_id", "value"}}[action["type"]]
    if set(action) - allowed:
        raise ContractError("INVALID_SPEC", path + ".action", "Action fields do not match the selected operation")
    if action["type"] == "seek":
        if action["time_index"] >= len(content.get("frames", content.get("times", []))):
            raise ContractError("INVALID_SPEC", path + ".action.time_index", "Seek requires an index within the declared frames or times")
        if step["intent"] == "explore":
            raise ContractError("INVALID_SPEC", path + ".action", "Exploration must preserve the current data index")
        return
    if action["type"] == "select-object":
        _reference(action["object_id"], focus, path + ".action.object_id")
    else:
        variable = content["variable"]
        if not variable["min"] <= action["value"] <= variable["max"]:
            raise ContractError("INVALID_SPEC", path + ".action.value", "Action value outside variable range")
        if step["intent"] == "explore":
            raise ContractError("INVALID_SPEC", path + ".action", "Exploration must preserve the user's parameter; use an explicit explanation step for baseline actions")


def _validate_question_content(scene, spec, path):
    content, kind = scene["content"], scene["template_id"]
    field = path + ".content"
    if kind == "question-constraint":
        var = content["variable"]
        if not -1e12 <= var["min"] < var["max"] <= 1e12 or not var["min"] <= var["initial"] <= var["max"]:
            raise ContractError("INVALID_SPEC", field + ".variable", "Require bounded min < max and initial inside range")
        if not var["min"] <= content["lower"] <= content["upper"] <= var["max"]:
            raise ContractError("INVALID_SPEC", field + ".lower", "Closed interval boundaries must lie inside the control range")
        return {"x", "lower", "upper"}
    if kind == "question-compare":
        _unique([m["id"] for m in content["metrics"]], field + ".metrics")
        for i, metric in enumerate(content["metrics"]):
            parts = metric.get("components")
            if parts and not math.isclose(sum(p["delta"] for p in parts), metric["right"] - metric["left"], rel_tol=0, abs_tol=10 ** (-metric["precision"]) / 2):
                raise ContractError("INVALID_SPEC", f"{field}.metrics[{i}].components", "Components must sum to right minus left in the same unit")
        return {m["id"] for m in content["metrics"]}
    if kind == "question-process":
        nodes = [n["id"] for n in content["nodes"]]
        entities = [e["id"] for e in content["entities"]]
        _unique(nodes, field + ".nodes")
        _unique(entities, field + ".entities")
        if set(nodes) & set(entities):
            raise ContractError("INVALID_SPEC", field + ".entities", "Node and entity IDs must be distinct")
        for i, frame in enumerate(content["frames"]):
            entity_ids = [p["entity_id"] for p in frame["positions"]]
            if len(entity_ids) != len(set(entity_ids)) or set(entity_ids) != set(entities):
                raise ContractError("INVALID_SPEC", f"{field}.frames[{i}].positions", "Each stable entity must have exactly one position in every frame")
            for j, pos in enumerate(frame["positions"]):
                _reference(pos["node_id"], nodes, f"{field}.frames[{i}].positions[{j}].node_id")
        count = len(content["frames"])
        focus = set(nodes + entities)
    elif kind == "question-timeline":
        times = content["times"]
        if any(a["value"] >= b["value"] for a, b in zip(times, times[1:])):
            raise ContractError("INVALID_SPEC", field + ".times", "Time values must strictly increase")
        count = len(times)
        ids = [e["id"] for e in content["events"] + content["decisions"]]
        _unique(ids, field + ".events")
        for i, event in enumerate(content["events"]):
            if event["reveal_index"] >= count:
                raise ContractError("INVALID_SPEC", f"{field}.events[{i}].reveal_index", "Information reveal is outside the time axis")
        for i, decision in enumerate(content["decisions"]):
            if not decision["start_index"] <= decision["end_index"] < count:
                raise ContractError("INVALID_SPEC", f"{field}.decisions[{i}].end_index", "Decision window must be ordered and inside the time axis")
        focus = set(ids)
    elif kind == "question-evidence":
        _unique([c["id"] for c in content["claims"]], field + ".claims")
        verified = spec["result_status"] == "verified"
        for i, claim in enumerate(content["claims"]):
            claim_path = f"{field}.claims[{i}]"
            if claim["status"] == "supported" and (not verified or not set(claim["source_refs"]) & set(spec.get("result_refs", []))):
                raise ContractError("MISSING_INPUT", claim_path + ".source_refs", "Supported claim requires a verified result reference")
            if "result" in claim:
                result = claim["result"]
                if claim["status"] != "supported" or result["source_ref"] not in claim["source_refs"] or result["source_ref"] not in spec.get("result_refs", []) or spec["source_map"].get(result["source_ref"], {}).get("format") != "json-pointer":
                    raise ContractError("MISSING_INPUT", claim_path + ".result.source_ref", "Numeric evidence requires a supported claim and an actual result JSON Pointer")
        if not verified and any(c["status"] == "verified" for c in content["checks"]):
            raise ContractError("INVALID_SPEC", field + ".checks", "Pending results cannot have verified result checks")
        for i, check in enumerate(content["checks"]):
            if check["status"] == "verified" and not set(check["source_refs"]) & set(spec.get("result_refs", [])):
                raise ContractError("MISSING_INPUT", f"{field}.checks[{i}].source_refs", "Verified check requires a result reference")
        return {c["id"] for c in content["claims"]}
    if content["initial_index"] >= count:
        raise ContractError("INVALID_SPEC", field + ".initial_index", "Initial data index is outside the sequence")
    first_action = scene["steps"][0].get("action", {})
    if first_action.get("type") == "seek" and first_action.get("time_index") != content["initial_index"]:
        raise ContractError("INVALID_SPEC", path + ".steps[0].action.time_index", "First seek must agree with the declared initial data index")
    return focus


def _unique(values, path):
    if len(values) != len(set(values)):
        raise ContractError("INVALID_SPEC", path, "IDs must be unique")


def _source_refs(value, sources, path):
    if isinstance(value, dict):
        for key, child in value.items():
            if key == "source_refs":
                for index, ref in enumerate(child):
                    _reference(ref, sources, f"{path}.{key}[{index}]")
            else:
                _source_refs(child, sources, path + "." + key)
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _source_refs(child, sources, f"{path}[{index}]")


def _validate_schema(value, schema, path):
    """Evaluate only the JSON Schema vocabulary used by the bundled contracts.

    References resolve within schemas/; this is not a general JSON Schema service.
    """
    if "$ref" in schema:
        filename, _, fragment = schema["$ref"].partition("#")
        target = load_json(ROOT / "schemas" / filename)
        for part in fragment.strip("/").split("/") if fragment else []:
            target = target[part]
        _validate_schema(value, target, path)
    for branch in schema.get("allOf", []):
        _validate_schema(value, branch, path)
    if "if" in schema:
        try:
            _validate_schema(value, schema["if"], path)
        except ContractError:
            pass
        else:
            _validate_schema(value, schema["then"], path)
    kind = schema.get("type")
    valid_type = {"object": isinstance(value, dict), "array": isinstance(value, list),
                  "string": isinstance(value, str), "number": type(value) in (int, float),
                  "integer": type(value) is int, "boolean": type(value) is bool}
    if kind and not valid_type[kind]:
        raise ContractError("INVALID_SPEC", path, f"Expected {kind}")
    if "const" in schema and (value != schema["const"] or isinstance(value, bool) != isinstance(schema["const"], bool)):
        raise ContractError("INVALID_SPEC", path, f"Expected {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        raise ContractError("INVALID_SPEC", path, f"Expected one of {schema['enum']}")
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                raise ContractError("INVALID_SPEC", path + "." + key, "Required field missing")
        if len(value) < schema.get("minProperties", 0):
            raise ContractError("INVALID_SPEC", path, "Object has too few properties")
        properties = schema.get("properties", {})
        for key, child in value.items():
            if key in properties:
                _validate_schema(child, properties[key], path + "." + key)
            elif schema.get("additionalProperties") is False:
                raise ContractError("INVALID_SPEC", path + "." + key, "Unknown field")
            elif isinstance(schema.get("additionalProperties"), dict):
                _validate_schema(child, schema["additionalProperties"], path + "." + key)
    elif isinstance(value, list):
        if len(value) < schema.get("minItems", 0) or len(value) > schema.get("maxItems", math.inf):
            raise ContractError("INVALID_SPEC", path, "Array capacity exceeded or required items missing")
        if schema.get("uniqueItems") and len({json.dumps(item, sort_keys=True) for item in value}) != len(value):
            raise ContractError("INVALID_SPEC", path, "Array items must be unique")
        for index, child in enumerate(value):
            _validate_schema(child, schema.get("items", {}), f"{path}[{index}]")
    elif isinstance(value, str) and len(value.strip()) < schema.get("minLength", 0):
        raise ContractError("INVALID_SPEC", path, "Nonempty text required")
    elif isinstance(value, str) and len(value) > schema.get("maxLength", math.inf):
        raise ContractError("INVALID_SPEC", path, "Text exceeds maximum length")
    elif type(value) in (int, float):
        if not math.isfinite(value) or value < schema.get("minimum", -math.inf) or value > schema.get("maximum", math.inf) or value <= schema.get("exclusiveMinimum", -math.inf):
            raise ContractError("INVALID_SPEC", path, "Number outside allowed range or nonfinite")
