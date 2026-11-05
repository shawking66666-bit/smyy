"""Independent static acceptance; never treats static checks as visual acceptance."""
import json
import re
from pathlib import Path

from .explanation_contract import ContractError, load_json, validate_spec
from .explanation_render import sha256


def check_explanation(animation_dir):
    out = Path(animation_dir)
    items = []
    def record(item, ok, detail):
        items.append({"item_id": item, "status": "PASS" if ok else "FAIL", "severity": "P0", "detail": detail})
    try:
        manifest = load_json(out / "_generation_manifest.json")
        quality = load_json(out / "quality_report.json")
        spec = load_json(out / "_explanation_spec.json")
        validate_spec(spec)
        record("EX1-协议", manifest["protocol"] == quality["protocol"] == spec["protocol"] == "explanation-v1" and manifest["schema_version"] == quality["schema_version"] == spec["schema_version"], "Manifest, quality and spec protocol/version must agree")
        files = quality["html_files"]
        expected_html = sorted(name for name in manifest["output_sha256"] if name.endswith(".html"))
        record("EX2-文件", sorted(files) == expected_html == sorted(path.name for path in out.glob("*.html")) and len(files) == 1, "Exactly the declared single-scene HTML must exist")
        record("EX2-清单完整", set(manifest["output_sha256"]) == set(files) | {"_explanation_spec.json", "quality_report.json"}, "Manifest must cover every required artifact")
        for name, digest in manifest["output_sha256"].items():
            if Path(name).name != name:
                raise ValueError("Output artifact must be a filename")
            record("EX3-哈希-" + name, sha256(out / name) == digest, "Actual artifact hash must match manifest")
        for name in files:
            if Path(name).name != name:
                raise ValueError("HTML artifact must be a filename")
            page = (out / name).read_text(encoding="utf-8")
            match = re.search(r'<script type="application/json" id="EXPLANATION_DATA">(.*?)</script>', page, re.DOTALL)
            embedded = json.loads(match.group(1)) if match else None
            record("EX4-内嵌配置", embedded == spec, "Embedded spec must equal the audited spec artifact")
            record("EX5-离线", not re.search(r'<(?:script|link|img|iframe)\b[^>]*(?:src|href)\s*=\s*["\']', page, re.I) and 'import ' not in page, "Runtime and styles are inlined with no external resource imports")
        record("EX6-证据状态", quality["result_status"] == spec["result_status"] and quality["data_status"] == spec["data_status"] and manifest["source_map"] == spec["source_map"], "Evidence status and source references must agree")
        record("EX7-范围", spec["delivery"] == manifest["delivery"] == quality["delivery"] == "scene-demo" and len(spec["scenes"]) == quality["scenes"] == 1, "Single-scene demonstration only, not full S2 delivery")
        versions = [{"id": scene["template_id"], "version": scene["template_version"]} for scene in spec["scenes"]]
        record("EX8-模板版本", manifest["resolved_templates"] == versions, "Resolved template versions must match spec")
        for source in spec["source_map"].values():
            document = manifest["source_documents"][source["document_ref"]]
            record("EX9-来源元数据", document["version"] == source["version"] and bool(re.fullmatch(r"[0-9a-f]{64}", document["sha256"])), "Version and actual input digest must be recorded; QA does not reinterpret analysis semantics")
        for ref, document in manifest["source_documents"].items():
            record("EX9-实际来源-" + ref, sha256(document["path"]) == document["sha256"], "Actual source file must still match the rendered version")
    except (OSError, ValueError, KeyError, TypeError, AttributeError, ContractError) as exc:
        record("EX1-协议分流", False, f"Explanation acceptance input incomplete or invalid: {exc}")
    for item, detail in [("EX10-视觉交互", "Browser sizes, keyboard, reduced motion and interaction require actual browser testing"),
                         ("EX11-智能体交接", "Real-agent generation, collection, preview/download and receipt have not been verified by static QA")]:
        items.append({"item_id": item, "status": "NOT_TESTED", "severity": "P1", "detail": detail})
    return items
