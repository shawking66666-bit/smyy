#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一键自检：L0 反模式审计 → L1 静态可移植性 →（可选）L2 隔离真跑 → L3 输出契约核验。

⚠ 2026-11-04 起，静态步骤使用 `--skip-run`（L0+L1）。
静态及独立质检后由总控闸门选择代跑或自行运行，已有明确授权不重复确认。
代跑单独执行：先核验输入符合题目，后验算输出并交 S4 独立核验。
L2/L3 保留作离线调试，不代替授权与题意核验。

用法：
    python run_selftest.py --package <code目录> --skip-run [--facts <facts.json>] \
        --out <selftest.json>

四层的含义：
    L0  结论口径对不对：预算量级、参数层级、约束有效性、接受判据、聚合语义、占位符
    L1  能不能装：编码/依赖/路径可移植性/契约形状
    L2  能不能跑（本流水线停用）：真跑一次，非零退出即 FAIL
    L3  跑出来对不对（本流水线停用）：产物是否满足 expected_outputs.json 的声明式断言

--skip-run 时 status = SKIP_L2_L3，表示静态自检通过、未执行代码。
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def _run(script: str, args: list[str]) -> tuple[int, dict]:
    proc = subprocess.run([sys.executable, str(HERE / script)] + args,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    text = proc.stdout.decode("utf-8", errors="replace")
    return proc.returncode, {"exit": proc.returncode, "log_tail": text.strip().splitlines()[-6:]}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="一键自检（L0+L1；解题智能体必须加 --skip-run）")
    ap.add_argument("--package", required=True)
    ap.add_argument("--data-dir", default=None)
    ap.add_argument("--python", default=sys.executable)
    ap.add_argument("--stages", default="")
    ap.add_argument("--timeout", type=float, default=900.0)
    ap.add_argument("--template-dir", default=None)
    ap.add_argument("--facts", default=None, help="S1 facts.json，用于预算年度锚点对账")
    ap.add_argument("--out", required=True)
    ap.add_argument("--skip-run", action="store_true",
                    help="只做 L0+L1。解题智能体必填；不加会执行 L2/L3；静态步骤必须跳过，授权代跑走独立执行流程。此时整体 status 记为 SKIP_L2_L3")
    args = ap.parse_args(argv)

    pkg = Path(args.package).resolve()
    out = Path(args.out).resolve()
    work = out.parent
    work.mkdir(parents=True, exist_ok=True)
    t0 = time.time()

    summary = {
        "package": str(pkg),
        "python": args.python,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "layers": {},
        "status": "FAIL",
        "boundary": "自检产物只证明可运行与契约一致；数值不是正式结果，不得写入论文。",
    }

    l0_json = work / "audit.json"
    l0_args = ["--package", str(pkg), "--out", str(l0_json)]
    if args.facts:
        l0_args += ["--facts", args.facts]
    _, log0 = _run("audit_package.py", l0_args)
    l0 = json.loads(_read(l0_json)) if l0_json.is_file() else {"status": "FAIL"}
    summary["layers"]["L0_audit"] = {
        "status": l0.get("status"),
        "report": str(l0_json),
        "counts": l0.get("counts"),
        "failed": [i.get("rule") for i in l0.get("rules", []) if i.get("status") == "FAIL"],
        "warned": [i.get("rule") for i in l0.get("rules", []) if i.get("status") == "WARN"],
        "process": log0,
    }

    l1_json = work / "check_package.json"
    _, log1 = _run("check_package.py", ["--package", str(pkg), "--out", str(l1_json)])
    l1 = json.loads(_read(l1_json)) if l1_json.is_file() else {"status": "FAIL"}
    summary["layers"]["L1_static"] = {"status": l1.get("status"), "report": str(l1_json),
                                      "failed": [i.get("item") for i in l1.get("failed", [])],
                                      "warned": [i.get("item") for i in l1.get("warned", [])],
                                      "process": log1}

    l2_status = "SKIP"
    l2_json = work / "selftest_run.json"
    run_root = None
    if not args.skip_run:
        py = args.python
        l2_args = ["--package", str(pkg), "--python", py, "--out", str(l2_json),
                   "--timeout", str(args.timeout),
                   "--work-dir", str(work / "run")]
        if args.data_dir:
            l2_args += ["--data-dir", args.data_dir]
        if args.stages:
            l2_args += ["--stages", args.stages]
        _, log2 = _run("selftest_run.py", l2_args)
        l2 = json.loads(_read(l2_json)) if l2_json.is_file() else {"status": "FAIL"}
        l2_status = l2.get("status", "FAIL")
        run_root = Path(l2.get("work_dir", "")) / "code" if l2.get("work_dir") else None
        summary["layers"]["L2_run"] = {
            "status": l2_status, "report": str(l2_json),
            "runnable": l2.get("runnable_stages"),
            "failed": l2.get("failed_stages"),
            "run_root": str(run_root) if run_root else None,
            "stages": {rec.get("stage"): {"runnable": rec.get("runnable"),
                                          "exit_code": rec.get("exit_code"),
                                          "error_type": rec.get("error_type"),
                                          "error_line": rec.get("error_line")}
                       for rec in l2.get("stages", []) if isinstance(rec, dict)},
            "process": log2}
    else:
        summary["layers"]["L2_run"] = {"status": "SKIP", "reason": "--skip-run"}

    l3_status = "SKIP"
    l3_json = work / "check_outputs.json"
    if run_root is not None and run_root.is_dir() and l2_status != "SKIP":
        l3_args = ["--expected", str(pkg / "expected_outputs.json"),
                   "--root", str(run_root), "--out", str(l3_json)]
        if args.template_dir:
            l3_args += ["--template-dir", args.template_dir]
        _, log3 = _run("check_outputs.py", l3_args)
        l3 = json.loads(_read(l3_json)) if l3_json.is_file() else {"status": "FAIL"}
        l3_status = l3.get("status", "FAIL")
        summary["layers"]["L3_outputs"] = {
            "status": l3_status, "report": str(l3_json),
            "passed": l3.get("passed"), "failed": l3.get("failed"),
            "error": l3.get("error"),
            "detail": [{"path": o.get("path"), "detail": o.get("detail")}
                       for o in l3.get("outputs", []) if o.get("status") != "PASS"],
            "process": log3}
    else:
        summary["layers"]["L3_outputs"] = {"status": "SKIP",
                                           "reason": "L2 没有可核验的运行目录"}

    statuses = [summary["layers"][k]["status"] for k in
                ("L0_audit", "L1_static", "L2_run", "L3_outputs")]
    if any(s == "FAIL" for s in statuses):
        summary["status"] = "FAIL"
    elif any(s == "SKIP" for s in statuses):
        summary["status"] = "SKIP_" + "_".join(
            k.split("_")[0] for k in ("L0_audit", "L1_static", "L2_run", "L3_outputs")
            if summary["layers"][k]["status"] == "SKIP")
    else:
        # WARN 不阻断：WARN 是「可选依赖」「写文件没显式 encoding」这类提示项
        summary["status"] = "PASS"
    summary["elapsed_s"] = round(time.time() - t0, 2)

    out.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"status": summary["status"],
                      "L0": summary["layers"]["L0_audit"]["status"],
                      "L1": summary["layers"]["L1_static"]["status"],
                      "L2": summary["layers"]["L2_run"]["status"],
                      "L3": summary["layers"]["L3_outputs"]["status"],
                      "out": str(out)}, ensure_ascii=True))
    # 静态模式（--skip-run）下 SKIP_L2_L3 就是成功：L0/L1 无 FAIL、未执行代码。
    ok = summary["status"] == "PASS" or (
        args.skip_run and summary["status"] == "SKIP_L2_L3")
    return 0 if ok else 2


def _read(path: Path) -> str:
    for enc in ("utf-8-sig", "utf-8"):
        try:
            return path.read_text(encoding=enc)
        except UnicodeDecodeError:
            continue
    return path.read_text(encoding="utf-8", errors="replace")


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    raise SystemExit(main())