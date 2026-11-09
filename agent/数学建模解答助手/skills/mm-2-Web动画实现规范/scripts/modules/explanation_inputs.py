"""Resolve injected documents once at the entry boundary; never search for inputs."""
from __future__ import annotations

import hashlib
import json
import math
import re
from pathlib import Path

from .explanation_contract import ContractError, ROOT, _validate_schema, load_json


def _load_input_manifest(inputs_path):
    try:
        manifest = load_json(inputs_path)
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise ContractError("INVALID_SPEC" if isinstance(exc, json.JSONDecodeError) else "INPUT_ACCESS_ERROR", "$.inputs", str(exc)) from exc
    _validate_schema(manifest, load_json(ROOT / "schemas/inputs.schema.json"), "$.inputs")
    return manifest["documents"]


def _read_documents(refs, injected, inputs_path):
    documents = {}
    for ref in refs:
        path = f"$.inputs.documents.{ref}"
        if ref not in injected:
            raise ContractError("MISSING_INPUT", path, "Referenced document is not injected")
        item = injected[ref]
        file = Path(inputs_path).resolve().parent / item["path"]
        try:
            raw = file.read_bytes()
            text = raw.decode("utf-8-sig")
        except (OSError, UnicodeError) as exc:
            raise ContractError("INPUT_ACCESS_ERROR", path + ".path", str(exc)) from exc
        digest = hashlib.sha256(raw).hexdigest()
        if digest != item["sha256"]:
            raise ContractError("INVALID_SPEC", path + ".sha256", "Actual input hash differs from the injected digest")
        documents[ref] = {"path": str(file.resolve()), "version": item["version"], "sha256": digest, "text": text}
    return documents


def _source_changes(previous, current):
    return [{"document_ref": ref, "previous_version": old["version"], "current_version": current[ref]["version"],
             "sha256_changed": old["sha256"] != current[ref]["sha256"]}
            for ref, old in previous.items()
            if old["version"] != current[ref]["version"] or old["sha256"] != current[ref]["sha256"]]


def check_sources(animation_dir, inputs_path):
    manifest = load_json(Path(animation_dir) / "_generation_manifest.json")
    try:
        previous = manifest["source_documents"]
        current = _read_documents(previous, _load_input_manifest(inputs_path), inputs_path)
        changes = _source_changes(previous, current)
    except (KeyError, TypeError, AttributeError) as exc:
        raise ContractError("INVALID_SPEC", "$.animation", "Delivery manifest is missing valid source metadata") from exc
    return {"status": "STALE" if changes else "CURRENT", "changed_sources": changes}


def resolve_inputs(spec, inputs_path, previous_documents=None):
    injected = _load_input_manifest(inputs_path)
    refs = dict.fromkeys(source["document_ref"] for source in spec["source_map"].values())
    if previous_documents is None:
        for source in spec["source_map"].values():
            ref = source["document_ref"]
            if ref in injected and injected[ref]["version"] != source["version"]:
                raise ContractError("INVALID_SPEC", f"$.inputs.documents.{ref}.version", "Injected version differs from the source reference")
    documents = _read_documents(refs, injected, inputs_path)
    if previous_documents is not None:
        changes = _source_changes(previous_documents, documents)
        if changes:
            changed_refs = ", ".join(change["document_ref"] for change in changes)
            raise ContractError("STALE_SOURCE", "$.inputs.documents", f"Upstream sources changed: {changed_refs}; remap the affected delivery from current analysis")
    resolved = {}
    for source_id, source in spec["source_map"].items():
        ref = source["document_ref"]
        path = f"$.inputs.documents.{ref}"
        document = documents[ref]
        field_path = f"$.source_map.{source_id}.locator"
        if source.get("format", "markdown-heading") == "json-pointer":
            if "json" not in document:
                try:
                    document["json"] = json.loads(document["text"])
                except json.JSONDecodeError as exc:
                    raise ContractError("INVALID_SPEC", path + ".path", f"Expected JSON: {exc}") from exc
            resolved[source_id] = _pointer(document["json"], source["locator"], field_path)
        else:
            headings = [match.group(1).strip().rstrip("#").strip() for match in re.finditer(r"^#{1,6}\s+(.+)$", document["text"], re.MULTILINE)]
            if source["locator"] not in headings:
                raise ContractError("MISSING_INPUT", field_path, "Markdown heading not found in the actual document")
            resolved[source_id] = source["locator"]
    arrays = {}
    for name, binding in spec.get("data_refs", {}).items():
        values = resolved[binding["source_ref"]]
        if not isinstance(values, list) or len(values) < 2 or any(type(v) not in (int, float) or not math.isfinite(v) for v in values):
            raise ContractError("INVALID_SPEC", f"$.data_refs.{name}", "Expected at least two finite numeric samples")
        arrays[name] = values
    selection = spec["context"].get("selection_ref")
    if selection and resolved[selection] != spec["context"]["selected_model_id"]:
        raise ContractError("INVALID_SPEC", "$.context.selected_model_id", "Model differs from the injected current selection; do not change it to fit a template")
    for si, scene in enumerate(spec["scenes"]):
        if scene["template_id"] != "question-evidence":
            continue
        for ci, claim in enumerate(scene["content"]["claims"]):
            if "result" in claim:
                result = claim["result"]
                actual = resolved[result["source_ref"]]
                if type(actual) not in (int, float) or actual != result["value"]:
                    raise ContractError("INVALID_SPEC", f"$.scenes[{si}].content.claims[{ci}].result.value", "Evidence value differs from the actual injected result")
    metadata = {ref: {key: item[key] for key in ("path", "version", "sha256")} for ref, item in documents.items()}
    return {"documents": metadata, "arrays": arrays,
            "data_summary": {name: {"count": len(values), "unit": spec["data_refs"][name]["unit"], "dimension": spec["data_refs"][name]["dimension"]} for name, values in arrays.items()}}


def _pointer(value, pointer, path):
    if pointer == "":
        return value
    if not pointer.startswith("/") or re.search(r"~(?![01])", pointer):
        raise ContractError("INVALID_SPEC", path, "Expected JSON Pointer with / prefix and only ~0/~1 escapes")
    for token in pointer[1:].split("/"):
        key = token.replace("~1", "/").replace("~0", "~")
        try:
            if isinstance(value, list):
                if not re.fullmatch(r"0|[1-9][0-9]*", key):
                    raise ValueError("Array pointer requires a nonnegative index")
                value = value[int(key)]
            elif isinstance(value, dict):
                value = value[key]
            else:
                raise TypeError("Pointer traverses a scalar")
        except (KeyError, IndexError, ValueError, TypeError) as exc:
            raise ContractError("MISSING_INPUT", path, f"JSON Pointer not found: {pointer}") from exc
    return value
