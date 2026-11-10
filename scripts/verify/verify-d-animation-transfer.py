"""Replay S2 with the archived D analysis and a reproducible local storyboard."""
import argparse
from collections import Counter
from dataclasses import dataclass, replace
from itertools import combinations
import json
from pathlib import Path
import re
import subprocess
import sys

from openpyxl import load_workbook

REPO = Path(__file__).resolve().parents[2]
SKILLS = REPO / "agent/数学建模解答助手/skills"
S2 = SKILLS / "mm-2-Web动画实现规范/scripts/scene_parts.py"
QA = SKILLS / "mm-2-动画一致性与可用性验收/scripts/check_animation.py"
IDS = ("global", "q01", "q02", "q03", "q04")
SOURCE = "D 题附件1 Sheet1；D 题题面第 1–2 页；S1 分析 v1.0"


@dataclass(frozen=True)
class Plan:
    name: str
    low: int
    high: int
    start: int
    duration: int
    gap: int
    repeat: int

    def windows(self, first=False):
        return [(start, start + self.duration) for i in range(1 if first else self.repeat)
                for start in [self.start + i * (self.duration + self.gap)]]

    def footprint(self):
        return {(f, t) for a, b in self.windows() for f in range(self.low, self.high) for t in range(a, b)}


def read_plans(path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        result = []
        for name, band, time, gap, repeat in workbook.active.iter_rows(min_row=2, values_only=True):
            f0, f1 = map(int, re.fullmatch(r"\[(\d+),(\d+)\)", band.strip()).groups())
            t0, t1 = map(int, re.fullmatch(r"\[(\d+),(\d+)\)", time.strip()).groups())
            result.append(Plan(name, f0, f1, t0, t1 - t0, int(gap), int(repeat)))
        return result
    finally:
        workbook.close()


def overlap(a, b, first=False):
    if max(a.low, b.low) >= min(a.high, b.high):
        return None
    return next(((u, v) for u in a.windows(first) for v in b.windows(first)
                 if max(u[0], v[0]) < min(u[1], v[1])), None)


def bar(label, summary, readings):
    return {"label": label, "summary": summary, "rows": [{"label": name, "value": n} for name, n in readings]}


def interval(plan, window, layer):
    a, b = window
    return {"x0": a, "x1": b, "y0": plan.low, "y1": plan.high, "layer": layer,
            "detail": f"{plan.name} · 时间 [{a},{b}) Δt · 频段 [{plan.low},{plan.high}) Δf"}


def matrix(rows):
    return {"type": "matrix", "cols": ["怎样判断", "交付与边界"],
            "rows": [{"label": label, "cells": cells} for label, *cells in rows]}


def scene(heading, lead, anchor, graphic, takeaway, check):
    return {"title": heading, "h1": heading, "lead": lead, "source_anchor": anchor,
            "blocks": [graphic, {"type": "html", "html": f'<p class="note">{check}</p>'}],
            "takeaway": {"syllabus": anchor, "conclusion": takeaway}}


def chart(key, heading, *notes):
    return {"type": "evidence", "dataset": key, "title": heading,
            "notes": [{"heading": title, "text": text} for title, text in notes]}


def author(plans):
    sets = {p.name: p.footprint() for p in plans}
    occupied = set().union(*sets.values())
    horizon = max(b for p in plans for _, b in p.windows())
    pair_list = list(combinations(plans, 2))
    first = [(a, b) for a, b in pair_list if overlap(a, b, True)]
    all_rounds = [(a, b) for a, b in pair_list if overlap(a, b)]
    assert {(a.name, b.name) for a, b in all_rounds} == {
        (a.name, b.name) for a, b in pair_list if sets[a.name] & sets[b.name]}
    buckets = ("AA", "AB", "AC", "BB", "BC", "CC")
    detection = []
    for label, pairs in (("仅首次使用", first), ("展开全部轮次", all_rounds)):
        counts = Counter("".join(sorted((a.name[0], b.name[0]))) for a, b in pairs)
        detection.append(bar(label, f"{len(pairs)} 对。每个装备组合只计一次。", [(k, counts[k]) for k in buckets]))
    a, b = next((a, b) for a, b in all_rounds if not overlap(a, b, True) and abs(a.start - b.start) <= 80)
    ta, tb = overlap(a, b)
    common = replace(a, name="交叠", low=max(a.low, b.low), high=min(a.high, b.high))
    intersection = (max(ta[0], tb[0]), min(ta[1], tb[1]))
    first_windows = [interval(a, a.windows()[0], 0), interval(b, b.windows()[0], 1)]
    later = [{**row, "layer": 3, "detail": "首轮参照 · " + row["detail"]} for row in first_windows]
    later.extend([interval(a, ta, 0), interval(b, tb, 1), interval(common, intersection, 2)])

    degrees = Counter(p.name for pair in all_rounds for p in pair)
    original_pair_count = len(all_rounds)
    change = next((p, replace(p, start=p.start + shift), n) for p in plans if degrees[p.name]
                  for shift in (-1, 1, -2, 2, -3, 3, -4, 4, -5, 5)
                  if 0 <= p.start + shift and p.windows()[-1][1] + shift <= horizon
                  for n in [sum(bool(overlap(replace(p, start=p.start + shift), q)) for q in plans if q != p)]
                  if n < degrees[p.name])
    target, moved, after = change
    remaining = original_pair_count - degrees[target.name] + after

    c = next(p for p in plans if p.name.startswith("C"))
    obstructed = replace(c, start=c.start + 1)
    sample = next(replace(c, start=t) for t in range(horizon - c.windows()[-1][1] + c.start + 1)
                  if not replace(c, start=t).footprint() & occupied)
    placements = []
    for label, candidate in (("试放在部分被占的位置", obstructed), ("试放在空闲位置", sample)):
        blocked = len(candidate.footprint() & occupied)
        placements.append(bar(label, f"频段 [{candidate.low},{candidate.high})，首次起点 {candidate.start}Δt。"
                              f"全部 {candidate.repeat} 轮中有 {blocked} 格碰到原占用。",
                              [("撞占用", blocked), ("空闲", len(candidate.footprint()) - blocked)]))

    delayed = replace(c, gap=c.gap + 1)
    groups = Counter(p.name[0] for p in plans)
    gross = sum(len(s) for s in sets.values())
    datasets = {
        "coverage": {"kind": "bars", "unit": "格", "source": SOURCE + " §3",
                     "groups": [bar("按设备累计", f"累计 {gross:,} 格，重叠重复计入。", [("累计占用", gross)]),
                                bar("按格点去重", f"实际覆盖 {len(occupied):,} 格，按本地复算口径。",
                                    [("并集占用", len(occupied))])]},
        "detection": {"kind": "bars", "unit": "对", "source": SOURCE + " §9 q01",
                      "groups": detection},
        "pair": {"kind": "intervals", "x_label": "时间 Δt", "y_label": "频段 Δf", "source": SOURCE + " §5",
                 "layers": [{"label": label} for label in (a.name, b.name, "交叠", "首轮参照")], "groups": [
                     {"label": "仅看首轮", "summary": "首轮未同时占用同一时频区域。",
                      "rows": first_windows},
                     {"label": "定位后续交叠", "summary": f"共同占用时间 [{intersection[0]},{intersection[1]})，"
                      f"频段 [{common.low},{common.high})。这一设备组合记一对。",
                      "rows": later},
                 ]},
        "shift": {"kind": "bars", "unit": "对", "source": SOURCE + " §9 q02，单计划反事实试算",
                  "groups": [bar("原始计划", f"{target.name} 涉及 {degrees[target.name]} 对冲突。", [("该设备", degrees[target.name]), ("全体", original_pair_count)]),
                             bar("只平移一次", f"{target.name} 平移 {moved.start-target.start:+d}Δt。该设备剩 {after} 对，全体剩 {remaining} 对。",
                                 [("该设备", after), ("全体", remaining)])]},
        "placement": {"kind": "bars", "unit": "格", "source": SOURCE + " §9 q03，以原输入快照示意单候选检查",
                      "groups": placements},
        "gap": {"kind": "intervals", "x_label": "时间 Δt", "y_label": "频段 Δf", "source": SOURCE + " §9 q04，仅改间隔",
                "layers": [{"label": "原计划"}, {"label": "试算间隔"}], "groups": [
                    {"label": f"间隔 {c.gap}Δt", "summary": f"{c.name} 周期 {c.duration+c.gap}Δt，最后一轮起点 {c.windows()[-1][0]}Δt。",
                     "rows": [interval(c, window, 0) for window in c.windows()]},
                    {"label": f"间隔 {delayed.gap}Δt", "summary": f"首轮不动，最后一轮起点移到 {delayed.windows()[-1][0]}Δt。",
                     "rows": [interval(delayed, window, 1) for window in delayed.windows()]},
                ]},
    }
    frame = lambda key, title, a, b: chart(key, title, ("怎么读", a), ("结论边界", b))
    parts = [
        ("全局问题分析", [
            scene("同一片资源怎样被多轮占用", "先明确相同频段只有在同一时刻被占用才构成冲突。", SOURCE + " §3–§5",
                  frame("coverage", "累计用量与实际覆盖", "切换累计与去重。频段乘每轮时长，再按轮次展开。", "覆盖格数按附录间隔口径复算。"),
                  "累计与并集的差来自重复占用，具体冲突还要追到设备对。",
                  f"附件实有 {len(plans)} 个计划，A/B/C 分别为 {groups['A']}、{groups['B']}、{groups['C']}。"),
            scene("四问共享同一个判交逻辑", "每问改变的是候选操作和交付。", SOURCE + " §6",
                  matrix([("检测", "展开全部使用轮次", "冲突设备对"), ("消解", "一次只改一个参数或撤销", "调整方案"),
                          ("装载", "候选全部格点必须空闲", "可同时新增的数量"), ("扩展", "只给 C 类增加间隔档", "同口径重验")]),
                  "先确定占用集合，再比较局部检测、消解和装载。", "题面给出 100 个频段。复算时间域从 0 延至原计划最后结束点。"),
            scene("首轮检测会遗漏什么", "同一个频段可在后续某轮才出现同时占用。", SOURCE + " §9 q01",
                  frame("detection", "比较不同检测范围", "切换首次与全部轮次，观察各类别对计数。", "两个统计共用同一批附件记录。"),
                  "只看首次区间会遗漏后续碰撞。", f"切换后净增 {len(all_rounds)-len(first)} 对，单位为设备组合。"),
        ]),
        ("问题一分析", [
            scene("频段与时间同时交叠才计冲突", "用实际附件中的一个设备对追踪后续交叠。", SOURCE + " §5、§9 q01",
                  frame("pair", f"{a.name} 与 {b.name} 何时才真正冲突", "时间横轴、频段纵轴。灰色是首轮位置，红色是后续共同占用。", "仅定位一对及其一处交叠。"),
                  "半开区间边界相接时没有共同格点。",
                  f"这处共同区域包含 {(intersection[1]-intersection[0])*(common.high-common.low)} 个时频格。"),
            scene("按设备对去重后再分类统计", "同一设备对可在多轮碰撞，结果只登记一次。", SOURCE + " §10 q01",
                  frame("detection", "各类别漏判会怎样变化", "先看首轮，再展开全部轮次。", "本地用逐对格点集合求交交叉核对。"),
                  "类别计数之和等于冲突对总数。", "核对 result1 时，每行只保留一个有序化编号对。"),
        ]),
        ("问题二分析", [
            scene("移动一台设备能减少多少冲突", "在题设幅度内只平移一个计划的时间，逐对重算。", SOURCE + " §9 q02",
                  frame("shift", "一次局部调整的前后差异", "同时看该设备和全体冲突数。", "局部试算保留其他原计划，正式消解仍要全体复检。"),
                  "一次调整能改善局部，不能据此推定全体已无冲突。", f"试算只改 {target.name} 的首次开始时刻，其余参数保留。"),
            scene("正式消解交付前怎么复核", "按题面核对每个计划、每个类别及全局可行性。", SOURCE + " §6、§10 q02",
                  matrix([("单计划", "频段或时间至多改一项", "频段 ±10Δf，时间 ±5Δt"),
                          ("类别", "按 A/B/C 核对保留与操作", "保留、调整、撤销合计守恒"),
                          ("全体", "展开全部轮次重新判交", "复检零冲突后交付")]),
                  "优化结果及分类调整数量待求解。", "题面优先级依次为 A、B、C，高优先级计划应尽量保持。"),
        ]),
        ("问题三分析", [
            scene("单个候选能否放下，得逐轮验空闲", "借用附件 C 类的尺寸和周期，在原始快照上对照两个位置。", SOURCE + " §9 q03",
                  frame("placement", "同样的 72 格，换个起点会怎样", "只要一个格点撞上占用，就拒绝整个候选。", "原始快照试放示范，不是 q02 结果上的新增方案。"),
                  "合格候选之后还要检查候选之间是否互斥。", "示例每轮 3 频段 × 2 时间槽，共 12 轮，合计 72 格。"),
            scene("从单候选检查到最大装载", "正式装载使用 q02 无冲突方案的空闲格。", SOURCE + " §6、§9 q03",
                  matrix([("可放", "单条计划全部轮次落在空闲格", "生成候选列表"),
                          ("可同放", "任意两个入选计划不共享格点", "集合包装约束"),
                          ("最大", "目标为最大化入选数量", "待 q02 输入与求解")]),
                  "不能用原始占用快照直接计算问题三的最优新增数。", "候选之间有共同格点时，最多只能保留其中一条。"),
        ]),
        ("问题四分析", [
            scene("只改间隔，哪一轮会移动最多", "选一条真实 C 类记录，把间隔增大 1Δt，观察后续窗口。", SOURCE + " §9 q04",
                  frame("gap", "同一 C 类计划的两种时间展开", "两组共用坐标。首轮不动，第 k 轮偏移 (k−1)Δt。", "这是一项合法幅度内的单计划试算，整批消解待求解。"),
                  "间隔改变逐轮累积，所以只检查相邻两轮不够。", f"试算中频段、每轮时长和使用次数均沿用 {c.name} 原计划。"),
            scene("新增间隔档也受原约束", "沿用问题二的复检，再核对适用对象和间隔变化幅度。", SOURCE + " §6、§9 q04",
                  matrix([("对象", "只给 C 类增加间隔选择", "A/B 不填间隔变更"),
                          ("范围", "相对于原间隔最多 ±10Δt", "展开后核对资源边界"),
                          ("操作", "间隔、调频、调时、撤销按单项限制", "重新检查全体冲突")]),
                  "调整后的冲突和撤销数量需要实际求解与复验。", "result4 新增调整后间隔列，仍需与题面表 1 对账。"),
        ]),
    ]
    report = {"plans": len(plans), "classes": groups, "horizon": horizon, "gross_cells": gross,
              "occupied_cells": len(occupied), "first_round_pairs": len(first), "all_round_pairs": len(all_rounds),
              "pair_example": [a.name, b.name], "single_shift": [target.name, moved.start-target.start, remaining],
              "candidate_starts": [obstructed.start, sample.start], "gap_example": c.name}
    return datasets, [{"name": name, "scenes": scenes} for name, scenes in parts], report


def write(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def run(script, *args):
    result = subprocess.run([sys.executable, "-B", str(script), *map(str, args)], capture_output=True, encoding="utf-8")
    if result.returncode:
        raise SystemExit(result.stdout + result.stderr)
    return result.stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case-source", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    source, out = args.case_source.resolve(), args.out.resolve()
    problem = source / "input/D题/D题.pdf"
    workbook = next((problem.parent / "附件").glob("*-1.xlsx"))
    analysis = source / "analysis/analysis_v1.0.md"
    contract = source / "truth/problem_contract.json"
    case = json.loads(contract.read_text(encoding="utf-8"))["case_id"]
    datasets, parts, report = author(read_plans(workbook))
    chosen = dict(zip(IDS[1:], ("m01", "m03", "m05", "m07")))
    route = write(out / "inputs/solution_map.json", {"case_id": case, "routes": {
        q: {"selected_model_id": model, "selection_source": "local_replay_only"}
        for q, model in chosen.items()
    }})
    facts = write(out / "inputs/facts.json", {"_evidence": datasets})
    common = ["--contract", contract, "--facts", facts, "--solution-map", route]
    drafts, records = {}, {}
    for q, part in zip(IDS, parts):
        model = chosen.get(q)
        briefs = [{"viewer_question": scene["h1"], "claim": scene["h1"], "visual_kind": "条件对照",
                   "visual_change": "数据或范围随条件切换", "interaction": "查看对照", "expected_feedback": "显示边界与读数",
                   "entities": ["用频计划"], "states": ["初始", "对照"], "source_anchors": [scene["source_anchor"]]}
                  for scene in part["scenes"]]
        result = write(out / "inputs" / q / "analysis_result.json", {"case_id": case, "primary_artifacts": [analysis.name],
                       "selected_model_id": model, "animation_brief": {"question_id": q, "analysis_ref": analysis.name,
                       "selected_model_id": model, "scenes": briefs}})
        drafts[q] = write(out / "inputs" / q / "draft.json", part)
        records[q] = ["--source", result, analysis]
    sources = [arg for q in IDS for arg in records[q]]
    plan = json.loads(run(S2, "plan", *common, *sources, "--parts-dir", out / "plan"))
    checkpoints = []
    for q in IDS:
        checkpoint = out / "workers" / q / f"{q}.json"
        run(S2, "seal", *common, *records[q], "--plan", plan["plan"], "--only", q, "--draft", drafts[q], "--out", checkpoint)
        checkpoints.extend(["--accept", checkpoint])
    log = run(S2, "merge", *common, *sources, *checkpoints, "--parts-dir", out / "analysis/s2_parts",
              "--title", "D 题｜时频冲突检测与消解", "--scene-map", out / "analysis/scene_map.json",
              "--problem", problem, "--out-dir", out / "animation")
    (out / "render.log").write_text(log, encoding="utf-8")
    run(QA, "--analysis-only", "--animation", out / "animation")
    report.update(qa=json.loads((out / "qa/qa_animation.json").read_text(encoding="utf-8"))["summary"],
                  sources=[str(problem), str(workbook), str(analysis)],
                  scope="真实题面、附件、归档分析；本地测试分镜和建议选模记录")
    write(out / "transfer-report.json", report)
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
