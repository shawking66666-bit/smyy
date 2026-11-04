"""Finalize an accepted stage by removing explicitly declared process files."""

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case-dir", required=True)
    parser.add_argument("--plan", required=True, help="Path relative to case-dir")
    parser.add_argument("--qa", required=True, help="Actual stage QA path, possibly in a reviewer session")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    root = Path(args.case_dir).resolve()
    plan_path = local_path(root, args.plan)
    plan = read_json(plan_path)
    qa_path = Path(args.qa).resolve()
    qa = read_json(qa_path)
    artifacts, _dependencies, remove = validate_plan(root, plan, plan_path, qa_path)
    verify_acceptance(root, plan, qa, artifacts)
    result = finalize(root, plan, qa, remove, args.dry_run)
    print(json.dumps(result, ensure_ascii=True))
    return 1 if result.get("errors") else 0


def read_json(path):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(data, dict):
        raise ValueError(f"Expected a JSON object: {path}")
    return data


def local_path(root, value):
    if not isinstance(value, str) or not value or Path(value).is_absolute() or ".." in Path(value).parts:
        raise ValueError(f"Expected a case-relative file path: {value}")
    path = (root / value).resolve()
    if path == root or not path.is_relative_to(root):
        raise ValueError(f"Path escapes case directory: {value}")
    return path


def validate_plan(root, plan, plan_path, qa_path):
    if not root.is_dir() or not root.is_relative_to(Path.cwd().resolve()) or root == Path.cwd().resolve():
        raise ValueError("case-dir must be inside the current session directory")
    if plan.get("case_id") != root.name:
        raise ValueError("case_id does not match case-dir")
    if not re.fullmatch(r"(?:S1[ab]|S[234]|S5[ab])(?:_q\d{2})?", str(plan.get("stage", ""))):
        raise ValueError("Invalid stage")
    if type(plan.get("revision")) is not int or plan["revision"] < 1:
        raise ValueError("revision must be a positive integer")
    groups = []
    for key in ("artifacts", "dependencies", "remove"):
        values = plan.get(key)
        if not isinstance(values, list) or (key == "artifacts" and not values):
            raise ValueError(f"{key} must be a list; artifacts must not be empty")
        paths = [local_path(root, value) for value in values]
        if len(set(paths)) != len(paths):
            raise ValueError(f"Duplicate path in {key}")
        groups.append(paths)
    artifacts, dependencies, remove = groups
    if any(not path.is_file() for path in artifacts) or any(not path.exists() for path in dependencies):
        raise ValueError("A key artifact or dependency is missing")
    protected = artifacts + dependencies + [plan_path, qa_path]
    # These are live pipeline inputs/evidence, even though the main UI hides them.
    protected_dirs = {"truth", "input", "uploads", "qa", "selftest", "_lifecycle"}
    protected_names = {"state.json", "analysis_result.json", "selection.json", "candidate_models.json",
                       "expected_outputs.json", "spec.json", "requirements.txt", "readme_run.md",
                       "quality_contract.json", "draft_spec.json", "supporting_files.json",
                       "layout_review.json", "results_manifest.json", "claims.json", "return_manifest.json",
                       "scene_map.json", "facts.json", "problem_contract.json", "solution_map.json"}
    for path in remove:
        relative = path.relative_to(root)
        if any(part.lower() in protected_dirs for part in relative.parts) or path.name.lower() in protected_names:
            raise ValueError(f"Pipeline input/evidence cannot be removed: {relative}")
        if any(path == keep or keep in path.parents for keep in protected):
            raise ValueError(f"Retained artifact/dependency cannot be removed: {relative}")
        if path.exists() and not path.is_file():
            raise ValueError(f"Only individual files can be removed: {relative}")
    return artifacts, dependencies, remove


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_acceptance(root, plan, qa, artifacts):
    if qa.get("status") != "PASS" or qa.get("blocking") != []:
        raise ValueError("Cleanup requires QA PASS with an explicit empty blocking list")
    checks = qa.get("checks", [])
    if not isinstance(checks, list) or any(not isinstance(item, dict) or item.get("status") in
                                         {"FAIL", "NOT_TESTED", "BLOCKED"} for item in checks):
        raise ValueError("QA contains failed or unverified checks")
    if any(qa.get(key) != plan[key] for key in ("case_id", "stage", "revision")):
        raise ValueError("QA case/stage/revision does not match this cleanup plan")
    reviewed = qa.get("reviewed_artifacts")
    if not isinstance(reviewed, list) or not reviewed:
        raise ValueError("QA must bind reviewed_artifacts to SHA-256 fingerprints")
    hashes = {}
    for item in reviewed:
        if not isinstance(item, dict) or not isinstance(item.get("path"), str) or not re.fullmatch(r"[a-fA-F0-9]{64}", str(item.get("sha256", ""))):
            raise ValueError("Invalid reviewed_artifacts entry")
        path = Path(item["path"])
        path = path.resolve() if path.is_absolute() else local_path(root, item["path"])
        if path in hashes:
            raise ValueError("Duplicate reviewed artifact")
        hashes[path] = item["sha256"].lower()
    for path in artifacts:
        if hashes.get(path) != sha256(path):
            raise ValueError(f"Missing/stale QA fingerprint: {path.relative_to(root)}")


def finalize(root, plan, qa, remove, dry_run=False):
    result = {"case_id": plan["case_id"], "stage": plan["stage"], "revision": plan["revision"],
              "status": "DRY_RUN" if dry_run else "COMPLETED", "files": [], "errors": [],
              "checked_at": datetime.now(timezone.utc).isoformat()}
    for path in remove:
        exists = path.is_file()
        result["files"].append({"path": path.relative_to(root).as_posix(),
                                "sha256": sha256(path) if exists else None,
                                "status": "PLANNED" if exists else "ALREADY_MISSING"})
    if dry_run:
        return result
    audit = root / "_lifecycle" / f"{plan['stage']}_r{plan['revision']}"
    audit.mkdir(parents=True, exist_ok=True)
    receipt = audit / "receipt.json"
    history = read_json(receipt) if receipt.exists() else {"runs": []}
    run = len(history["runs"]) + 1
    write_json(audit / f"plan_{run}.json", plan)
    write_json(audit / f"qa_{run}.json", qa)
    history["runs"].append(result)
    write_json(receipt, history)
    try:
        for path, item in zip(remove, result["files"]):
            if item["status"] == "ALREADY_MISSING":
                continue
            try:
                path.unlink()
                item["status"] = "DELETED"
            except OSError as error:
                item["status"] = "ERROR"
                result["errors"].append({"path": item["path"], "error": str(error)})
        if result["errors"]:
            result["status"] = "PARTIAL"
    finally:
        write_json(receipt, history)
    return result


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, OSError) as error:
        print(json.dumps({"status": "BLOCKED", "error": str(error)}, ensure_ascii=True), file=sys.stderr)
        raise SystemExit(2)
