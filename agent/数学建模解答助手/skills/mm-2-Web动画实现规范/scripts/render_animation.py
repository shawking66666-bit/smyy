"""Render approved puzzle-v1 scene maps as independent offline S2 files."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

sys.path.insert(0, str(Path(__file__).resolve().parent / "modules"))

from deck_render import _clean_scene  # noqa: E402
from analysis_motion import validate_storyboards  # noqa: E402
from puzzle_render import PROTOCOL, generate  # noqa: E402
from doc_parser import _scan_one_problem, build_problem_input  # noqa: E402


def _fix_stdout_encoding() -> None:
    for stream in (sys.stdout, sys.stderr):
        if stream and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _load_scene_map(path: Path) -> Dict[str, Any]:
    """读取模型产出的 scene_map.json；容忍 ```json 包裹与结尾的注释/标记。"""
    text = path.read_text(encoding="utf-8").strip()
    fence = re.match(r"^```(?:json)?\s*(.*?)```\s*$", text, flags=re.DOTALL)
    if fence:
        text = fence.group(1).strip()
    text = text.replace("<!--STEPS_END-->", "").strip()
    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        raise SystemExit(f"scene_map.json 不是合法 JSON：{exc}\n提示：不要写注释、不要留尾逗号。") from exc
    if not isinstance(payload, dict):
        raise SystemExit("scene_map.json 顶层必须是 JSON 对象（含 title / summary / parts）。")
    return payload


def _normalize_parts(payload: Dict[str, Any]) -> List[dict]:
    """与上游 _generate_analysis 相同的清洗口径：逐幕 _clean_scene，丢掉空档。"""
    parts: List[dict] = []
    raw_parts = payload.get("parts")
    if not isinstance(raw_parts, list):
        return parts
    for pi, part in enumerate(raw_parts):
        if not isinstance(part, dict):
            continue
        name = str(part.get("name") or "").strip() or f"档{pi + 1}"
        scenes = []
        for si, scene in enumerate(part.get("scenes") or []):
            cleaned = _clean_scene(scene, si)
            if cleaned:
                scenes.append(cleaned)
        if scenes:
            parts.append({"name": name, "scenes": scenes})
    return parts


def _resolve_problem_question(problem_arg: str) -> tuple[str, dict]:
    target = Path(problem_arg).resolve()
    if target.is_file():
        problem = _scan_one_problem(target.parent, problem_pdf=target)
    else:
        problem = _scan_one_problem(target)
    if problem is None:
        raise SystemExit(f"无法解析题目：{target}")
    return build_problem_input(problem), problem


def _read_briefs(paths):
    records = []
    for path in paths:
        try:
            records.append((path, json.loads(path.read_text(encoding="utf-8"))))
        except (OSError, ValueError) as exc:
            raise SystemExit(f"读取分析分镜失败：{path}：{exc}") from exc
    return records


def main(argv=None) -> int:
    _fix_stdout_encoding()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scene-map")
    parser.add_argument("--problem")
    parser.add_argument("--out-dir")
    parser.add_argument("--facts", required=True)
    parser.add_argument("--title")
    parser.add_argument("--analysis-only", action="store_true")
    parser.add_argument("--preflight", type=int)
    parser.add_argument("--analysis-brief", action="append", type=Path, required=True)
    args = parser.parse_args(argv)

    if args.preflight is not None:
        if args.preflight < 1 or not Path(args.facts).is_file():
            parser.error("--preflight 需要实际问数和可读的 --facts")
        _, errors = validate_storyboards(args.preflight, _read_briefs(args.analysis_brief),
                                        check_files=True, protocol=PROTOCOL)
        if errors:
            raise SystemExit("S2 分镜预检失败：\n  - " + "\n  - ".join(errors))
        return 0
    if not args.scene_map or not args.problem or not args.out_dir:
        parser.error("渲染需要 --scene-map、--problem 和 --out-dir")
    scene_map = Path(args.scene_map)
    payload = _load_scene_map(scene_map)
    if payload.get("protocol") != PROTOCOL:
        parser.error("旧动画模板已退役，请用 puzzle-v1 重新封存分档")
    try:
        _, problem = _resolve_problem_question(args.problem)
        names = generate(
            payload, scene_map, Path(args.facts), _read_briefs(args.analysis_brief),
            Path(args.out_dir), title=args.title, problem=problem.get("problem_pdf") or args.problem,
        )
    except (OSError, ValueError) as exc:
        print(f"puzzle-v1 渲染失败：{exc}", file=sys.stderr)
        return 1
    print("分档动画：" + "、".join(names))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
