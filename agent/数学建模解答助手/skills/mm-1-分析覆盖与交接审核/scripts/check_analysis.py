"""Check S1 evidence and current analysis handoffs without running solver code."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath

from numeric_claims import check_claims


DELIVERY_FIELDS = ("source_anchor", "filename", "sampling", "end")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def deliveries(contract):
    items = {}
    for task in contract["tasks"]:
        for item in task["deliverables"]:
            key = (task["question_id"], item["deliverable_id"])
            if key in items:
                raise ValueError(f"重复交付项 {key}")
            items[key] = item
    return items


def check_contract(contract, solution, facts, review, question_ids, analysis_sources, *, partial=False):
    if not isinstance(review["blocking"], list):
        raise ValueError("复核记录的 blocking 必须为数组")
    issues = review["blocking"].copy()
    question_ids = set(question_ids)
    reviewed_deliveries = [item for item in review["deliverables"] if not partial or item["question_id"] in question_ids]
    expected = {(item["question_id"], item["deliverable_id"]): item for item in reviewed_deliveries}
    actual = {key: item for key, item in deliveries(contract).items() if not partial or key[0] in question_ids}
    missing_questions = question_ids - {qid for qid, _ in expected}
    if missing_questions:
        issues.append(f"缺少题面交付复核的问 {sorted(missing_questions)}")
    if not expected or expected.keys() != actual.keys() or len(expected) != len(reviewed_deliveries):
        issues.append(f"题面交付项不一致，缺少 {sorted(expected.keys() - actual.keys())}，多出 {sorted(actual.keys() - expected.keys())}")

    definitions = solution.get("shared_definitions", {})
    if definitions != review["shared_definitions"]:
        issues.append("共享定义与独立复核不一致，请核对坐标、方程、初边值及达标事件")
    for key, target in expected.items():
        item = actual.get(key, {})
        if not target["source_anchor"].strip():
            issues.append(f"{key} 缺少题面定位")
        path, analysis = analysis_sources.get(key[0], analysis_sources["global"])
        quote = target.get("analysis_quote")
        if not isinstance(quote, str) or not quote.strip():
            issues.append(f"{key} 缺少正文覆盖摘录，请核对 {path.name}")
        elif quote.replace("\r\n", "\n").strip() not in analysis:
            issues.append(f"{key} 正文覆盖摘录未出现在当前 {path.name}")
        for field in DELIVERY_FIELDS:
            if item.get(field) != target.get(field):
                issues.append(f"{key} {field} 应为 {target.get(field)!r}，实际 {item.get(field)!r}")
        end = item.get("end") or {}
        event = end.get("event_ref")
        if end.get("kind") == "event" and (
            definitions.get(event, {}).get("kind") != "event"
            or event not in solution["routes"][key[0]].get("shared_refs", {})
        ):
            issues.append(f"{key} 的结束事件 {event!r} 缺少共享定义或本问引用")

    for check in review["attachment_checks"]:
        location = (check["attachment"], check["sheet"])
        sheets = [sheet for entry in facts["_catalog"] if entry["name"] == location[0]
                  for sheet in entry["sheets"] if sheet["name"] == location[1]]
        if len(sheets) != 1 or not sheets[0].get("observations"):
            issues.append(f"附件事实不可用 {location}")
            continue
        values = sheets[0]["observations"]
        if "column" in check:
            values = values["numeric_columns"].get(check["column"], {})
        field = check["field"]
        if field not in values or values[field] != check["expected"]:
            issues.append(f"{location} {check.get('column', '')} {field} 实测 {values.get(field)!r}，引用 {check['expected']!r}")

    for qid in question_ids:
        route = solution["routes"][qid]
        for key, revision in route.get("shared_refs", {}).items():
            if not isinstance(revision, int) or revision < 1 or definitions.get(key, {}).get("revision") != revision:
                issues.append(f"{qid} 共享定义 {key} 版本 {revision!r} 已失效或不存在")
    return issues


def check_index(index, markdown, refs, route=None):
    qid = index.get("question_id", "全局")
    issues = []
    primary = index["primary_artifacts"]
    if len(primary) != 1 or PurePosixPath(primary[0].replace("\\", "/")).name != markdown.name:
        issues.append(f"{qid} 正文与当前 primary_artifacts 不匹配")
    if index.get("status") not in {"COMPLETE", "COMPLETED", "PASS", "APPROVED", "READY_FOR_CONFIRMATION"}:
        issues.append(f"{qid} 分析状态 {index.get('status')} 尚不可发布")
    if index.get("shared_refs", {}) != refs:
        issues.append(f"{qid} 正文引用的共享定义版本与 solution_map 不一致")
    if route is not None:
        if index.get("selected_model_id") != route.get("selected_model_id"):
            issues.append(f"{qid} 当前选模与 solution_map 不一致")
    return issues


def check_outputs(contract, expected, question_ids, contract_hash):
    issues = []
    paths = {item["path"]: item for item in expected["outputs"]}
    required = {key: item for key, item in deliveries(contract).items() if key[0] in question_ids and item.get("filename")}
    runtime = {(task["question_id"], rule["id"]): rule for task in contract["tasks"]
               if task["question_id"] in question_ids for rule in task.get("runtime_checks", [])}
    if not required and not runtime:
        return issues
    p0 = expected["p0_contract"]
    if p0["problem_contract_sha256"] != contract_hash:
        issues.append("expected_outputs 引用的题目契约已过期")
    mappings = {(item["question_id"], item["deliverable_id"]): item for item in p0["requirements"]}
    for key, requirement in required.items():
        matches = [paths[path] for path in mappings.get(key, {}).get("output_paths", [])
                   if path in paths and paths[path].get("question_id") == key[0]
                   and PurePosixPath(path).name == requirement["filename"]]
        if len(matches) != 1 or any(matches[0].get(field) != requirement.get(field) for field in ("sampling", "end")):
            issues.append(f"{key} 结果文件、采样或结束规则未继承 S1 契约")
    checks = {(item["question_id"], item["id"]): item for item in p0.get("checks", [])}
    for key, requirement in runtime.items():
        check = checks.get(key, {})
        if (check.get("required", True) != requirement.get("required", True)
                or any(check.get(field) != value for field, value in requirement.items() if field != "required")):
            issues.append(f"{key} 运行检查缺失或未继承 S1 判据")
    return issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("facts", "contract", "solution-map", "global-index", "global-analysis", "review", "out"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--question", nargs=2, type=Path, action="append", default=[], metavar=("INDEX", "MARKDOWN"))
    parser.add_argument("--global-route", action="append", default=[], metavar="QUESTION_ID",
                        help="使用全局稿的问，例如用户明确跳过逐问分析")
    parser.add_argument("--expected-outputs", type=Path)
    args = parser.parse_args()
    reviewed = []
    issues = []
    case_id = None
    question_ids = set(args.global_route)
    scoped_questions = question_ids
    numeric_checks = []
    try:
        inputs = {"facts": args.facts, "contract": args.contract, "solution_map": args.solution_map,
                  "global_index": args.global_index, "global_analysis": args.global_analysis}
        analysis_roles = {"global_analysis": "global"}
        contract, solution, review = map(read_json, (args.contract, args.solution_map, args.review))
        case_id = contract["case_id"]
        if case_id != solution["case_id"] or case_id != review["case_id"]:
            raise ValueError("案例 ID 不一致")
        global_refs = {key: item["revision"] for key, item in solution.get("shared_definitions", {}).items()}
        global_index = read_json(args.global_index)
        if global_index.get("case_id", case_id) != case_id:
            raise ValueError("全局分析案例 ID 不一致")
        issues.extend(check_index(global_index, args.global_analysis, global_refs))
        for index_path, markdown in args.question:
            index = read_json(index_path)
            qid = index["question_id"]
            if qid in question_ids or index.get("case_id", case_id) != case_id:
                raise ValueError(f"重复或跨案例逐问分析 {qid}")
            inputs[f"{qid}_index"], inputs[f"{qid}_analysis"] = index_path, markdown
            analysis_roles[f"{qid}_analysis"] = qid
            question_ids.add(qid)
            route = solution["routes"][qid]
            issues.extend(check_index(index, markdown, route.get("shared_refs", {}), route))
        scoped_questions = question_ids or set(solution["routes"])
        hashes = {}
        analysis_sources = {}
        for role, path in inputs.items():
            data = path.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            hashes[role] = digest
            if role in analysis_roles:
                analysis_sources[analysis_roles[role]] = path, data.decode("utf-8-sig").replace("\r\n", "\n")
            reviewed.append({"path": str(path.resolve()), "sha256": digest})
            if review["reviewed_sha256"].get(role) != digest:
                issues.append(f"{role} 与独立复核记录的版本不同")
        reviewed.append({"path": str(args.review.resolve()), "sha256": hashlib.sha256(args.review.read_bytes()).hexdigest()})
        issues.extend(check_contract(contract, solution, read_json(args.facts), review, scoped_questions,
                                     analysis_sources, partial=bool(question_ids)))
        numeric_checks = check_claims(contract, review, scoped_questions)
        issues.extend(f"{check['question_id']}/{check['id']}: {check['detail']}"
                      for check in numeric_checks if check["status"] != "PASS")
        if args.expected_outputs:
            expected = read_json(args.expected_outputs)
            if expected["case_id"] != case_id:
                raise ValueError("expected_outputs 案例 ID 不一致")
            if not question_ids or {item["question_id"] for item in expected["outputs"]} - question_ids:
                issues.append("expected_outputs 含未纳入本次审核的问，或未声明审核范围")
            issues.extend(check_outputs(contract, expected, question_ids, hashes["contract"]))
            reviewed.append({"path": str(args.expected_outputs.resolve()),
                             "sha256": hashlib.sha256(args.expected_outputs.read_bytes()).hexdigest()})
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        issues.append(f"无法完成检查：{error}")
    report = {"case_id": case_id, "question_ids": sorted(scoped_questions), "status": "FAIL" if issues else "PASS",
              "blocking": issues, "numeric_checks": numeric_checks, "reviewed_artifacts": reviewed}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{report['status']} | {args.out}")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
