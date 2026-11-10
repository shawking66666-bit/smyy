"""Seal individual S2 scene parts and resume against the current inputs."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

import render_animation as renderer
from analysis_motion import scene_brief_errors, validate_storyboards
from data_facts import resolve_chart_data
from deck_enricher import chinese_number, normalize_chart_specs
from deck_render import TutorialGenerationError, _validate_reference_structure


SCHEMA = 1


def read_object(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ValueError(f"读取 {path} 失败：{exc}") from exc
    if not isinstance(value, dict):
        raise ValueError(f"{path} 须为 JSON 对象")
    return value


def digest(value):
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def write_json(path, value):
    contents = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, suffix=".tmp", delete=False) as handle:
            temp = Path(handle.name)
            handle.write(contents)
        os.replace(temp, path)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


def read_inputs(args):
    contract = read_object(args.contract)
    facts = read_object(args.facts)
    solution = read_object(args.solution_map)
    case_id, tasks = contract.get("case_id"), contract.get("tasks")
    if not isinstance(case_id, str) or not case_id.strip() or not isinstance(tasks, list) or not tasks:
        raise ValueError("题目契约须登记 case_id 与实际 tasks")
    ids = [f"q{i:02d}" for i in range(1, len(tasks) + 1)]
    if [task.get("question_id") if isinstance(task, dict) else None for task in tasks] != ids:
        raise ValueError("题目契约 tasks 须按 q01 起的题序登记")
    routes = solution.get("routes", {})
    if solution.get("case_id", case_id) != case_id or not isinstance(routes, dict):
        raise ValueError("solution_map 的案例或 routes 与当前契约不一致")
    shared = {
        "case_id": case_id,
        "contract_sha256": renderer._sha256(args.contract),
        "facts_sha256": renderer._sha256(args.facts),
    }
    records, sources = [], {}
    for result_path, analysis_path in args.source:
        record = read_object(result_path)
        brief = record.get("animation_brief")
        question = brief.get("question_id") if isinstance(brief, dict) else None
        if question not in ["global", *ids] or question in sources:
            raise ValueError(f"{result_path}：分镜题号缺失、未知或重复")
        if record.get("case_id", case_id) != case_id:
            raise ValueError(f"{question}：分析结果属于其他案例")
        ref = brief.get("analysis_ref")
        primary = record.get("primary_artifacts")
        if not isinstance(ref, str) or not isinstance(primary, list) or not primary or ref != primary[0]:
            raise ValueError(f"{question}：分镜不是当前分析版本")
        if analysis_path.name != ref.replace("\\", "/").rsplit("/", 1)[-1]:
            raise ValueError(f"{question}：注入的分析文件名与当前指针不一致")
        try:
            data = analysis_path.read_bytes()
            text = data.decode("utf-8")
        except (OSError, UnicodeError) as exc:
            raise ValueError(f"{question}：无法读取当前分析 {analysis_path}：{exc}") from exc
        if not text.strip():
            raise ValueError(f"{question}：当前分析为空")
        route = routes.get(question, {})
        model = record.get("selected_model_id") if question != "global" else None
        if not isinstance(route, dict) or (question != "global" and (
            not isinstance(model, str) or not model.strip() or model != brief.get("selected_model_id")
            or (route.get("selected_model_id") and route["selected_model_id"] != model)
        )):
            raise ValueError(f"{question}：当前分析、分镜或生效路线的选模不一致")
        records.append((result_path, record))
        sources[question] = {
            "analysis_ref": ref,
            "analysis_sha256": hashlib.sha256(data).hexdigest(),
            "selected_model_id": model,
            "brief_sha256": digest(brief),
            "route_sha256": digest(solution if question == "global" else route),
        }
    return ["global", *ids], shared, sources, records, facts


def check_part(question, draft, storyboard, facts):
    index = 0 if question == "global" else int(question[1:])
    expected = "全局问题分析" if not index else f"问题{chinese_number(index)}分析"
    parts = renderer._normalize_parts({"parts": [draft]})
    if not parts or parts[0]["name"] != expected:
        raise ValueError(f"{question}：场景档名须为 {expected}，且包含有效幕")
    part = parts[0]
    errors = scene_brief_errors(question, part, storyboard)
    if errors:
        raise ValueError("\n".join(errors))
    deck = {"parts": parts}
    resolve_chart_data(facts, deck)
    normalize_chart_specs(deck)
    try:
        _validate_reference_structure(parts, analysis_only=True, part_index=index)
    except TutorialGenerationError as exc:
        errors = (exc.debug_info or {}).get("structure_errors") or [str(exc)]
        raise ValueError("\n".join(errors)) from exc


def check_checkpoint(record, question, shared, source):
    if (record.get("schema"), record.get("question_id"), record.get("shared"), record.get("source")) != (
        SCHEMA, question, shared, source,
    ):
        raise ValueError("档位或输入来源已失效")
    part = record.get("part")
    if not isinstance(part, dict) or record.get("part_sha256") != digest(part):
        raise ValueError("场景片段校验和不一致")
    return record


def inventory(folder, order, shared, sources):
    ready, pending = {}, {}
    for question in order:
        path = folder / f"{question}.json"
        if not path.exists():
            pending[question] = "缺检查点"
            continue
        try:
            ready[question] = check_checkpoint(read_object(path), question, shared, sources[question])
        except ValueError as exc:
            pending[question] = str(exc)
    return ready, pending


def run(args):
    order, shared, sources, records, facts = read_inputs(args)
    if args.command == "seal":
        question = args.only
        plan = read_object(args.plan)
        planned = plan.get("sources")
        if (set(sources) != {question} or plan.get("schema") != SCHEMA or plan.get("shared") != shared
                or not isinstance(planned, dict) or planned.get(question) != sources[question]):
            raise ValueError(f"{question}：注入的来源与派发计划不一致，重新核对当前输入")
        draft = renderer._load_scene_map(args.draft)
        check_part(question, draft, records[0][1]["animation_brief"], facts)
        write_json(args.out, {
            "schema": SCHEMA, "question_id": question, "shared": shared, "source": sources[question],
            "part_sha256": digest(draft), "part": draft,
        })
        print(json.dumps({"sealed": question, "path": str(args.out)}, ensure_ascii=False))
        return 0

    storyboards, errors = validate_storyboards(len(order) - 1, records)
    if errors:
        raise ValueError("\n".join(errors))
    rejected = {}
    for path in args.accept:
        try:
            record = read_object(path)
            question = record.get("question_id")
            if not isinstance(question, str) or question not in sources:
                raise ValueError("无法接收未知档位")
            check_checkpoint(record, question, shared, sources[question])
            check_part(question, record["part"], storyboards[question], facts)
        except ValueError as exc:
            rejected[str(path)] = str(exc)
        else:
            write_json(args.parts_dir / f"{question}.json", record)
    ready, pending = inventory(args.parts_dir, order, shared, sources)
    if args.command == "plan":
        plan_path = args.parts_dir / "plan.json"
        status = {
            "plan": str(plan_path), "ready": {q: str(args.parts_dir / f"{q}.json") for q in ready},
            "pending": pending, "rejected": rejected,
        }
        write_json(plan_path, {"schema": SCHEMA, "shared": shared, "sources": sources, **status})
        print(json.dumps(status, ensure_ascii=False))
        return 0

    if rejected:
        print(json.dumps({"rejected": rejected}, ensure_ascii=False), file=sys.stderr)
    if pending:
        raise ValueError("尚不能合并：" + "；".join(f"{q} {reason}" for q, reason in pending.items()))
    write_json(args.scene_map, {
        "title": args.title,
        "parts": [ready[q]["part"] for q in order],
        "s2_checkpoints": {
            "schema": SCHEMA, "shared": shared,
            "parts": {q: {"checkpoint": str(args.parts_dir / f"{q}.json"),
                          "source": sources[q], "part_sha256": ready[q]["part_sha256"]} for q in order},
        },
    })
    argv = [
        "--analysis-only", "--scene-map", str(args.scene_map), "--problem", str(args.problem),
        "--facts", str(args.facts), "--out-dir", str(args.out_dir),
    ]
    for path, _ in records:
        argv.extend(["--analysis-brief", str(path)])
    return renderer.main(argv)


def main():
    renderer._fix_stdout_encoding()
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("plan", "seal", "merge"):
        child = commands.add_parser(command)
        child.add_argument("--contract", type=Path, required=True)
        child.add_argument("--facts", type=Path, required=True)
        child.add_argument("--solution-map", type=Path, required=True)
        child.add_argument("--source", type=Path, nargs=2, action="append", required=True,
                           metavar=("ANALYSIS_RESULT", "ANALYSIS_FILE"))
        if command != "seal":
            child.add_argument("--parts-dir", type=Path, required=True)
            child.add_argument("--accept", type=Path, action="append", default=[])
        if command == "seal":
            child.add_argument("--plan", type=Path, required=True)
            child.add_argument("--only", required=True)
            child.add_argument("--draft", type=Path, required=True)
            child.add_argument("--out", type=Path, required=True)
        if command == "merge":
            child.add_argument("--title", required=True)
            child.add_argument("--scene-map", type=Path, required=True)
            child.add_argument("--problem", type=Path, required=True)
            child.add_argument("--out-dir", type=Path, required=True)
    try:
        return run(parser.parse_args())
    except (OSError, ValueError) as exc:
        print(f"S2 分档失败：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
