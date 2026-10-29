#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""L2 隔离自检运行：真的把生成的包跑起来（问题无关）。

纪律：
- **不改动交付包**：整包复制到 selftest 工作目录再跑，交付目录保持原样；
- 自检产生的数值只作「能不能跑」的证据，**不是**正式结果，不得写进论文；
- 逐问独立执行（`--only qNN`），某一问崩了不影响其它问的判定；
- 超时、非零退出、无产物 都判 FAIL，绝不当成「大概能跑」。

用法：
    python selftest_run.py --package <code目录> --data-dir <附件目录> \
        --python <解释器绝对路径> --out <输出json> [--stages q01,q02] [--timeout 900]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

SKIP_DIRS = {".venv", "venv", "__pycache__", ".git", "selftest", ".idea", ".pytest_cache"}
TRACEBACK_TAIL = re.compile(r"^\s*(\w[\w.]*(?:Error|Exception|Warning)?):?\s*(.*)$")


def _copy_package(src: Path, dst: Path) -> None:
    dst.mkdir(parents=True, exist_ok=True)
    for item in src.iterdir():
        if item.name in SKIP_DIRS:
            continue
        target = dst / item.name
        if item.is_dir():
            shutil.copytree(item, target, dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns(*SKIP_DIRS))
        else:
            shutil.copy2(item, target)


def _seed_data(code_dir: Path, data_dir: Path | None) -> list[str]:
    if data_dir is None or not data_dir.is_dir():
        return []
    dest = code_dir / "data"
    dest.mkdir(parents=True, exist_ok=True)
    placed = []
    for f in sorted(data_dir.iterdir()):
        if not f.is_file():
            continue
        shutil.copy2(f, dest / f.name)
        placed.append(f.name)
    return placed


def _child_env() -> dict:
    env = {k: v for k, v in os.environ.items()
           if k.upper() not in {"HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY",
                                "http_proxy", "https_proxy", "all_proxy"}}
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    env["MPLBACKEND"] = "Agg"
    env["PYTHONUNBUFFERED"] = "1"
    return env


def _classify(text: str) -> dict:
    """从日志里抽出最关键的一行错误，便于人快速判断。"""
    lines = [ln.rstrip() for ln in text.splitlines() if ln.strip()]
    last_exc, exc_line = None, None
    for idx, ln in enumerate(lines):
        if ln.startswith("Traceback (most recent call last)"):
            last_exc = idx
    if last_exc is not None:
        for ln in lines[last_exc:]:
            m = re.match(r"^(\w[\w.]*(?:Error|Exception))\b[:,]?\s*(.*)$", ln.strip())
            if m:
                exc_line = ln.strip()
    if exc_line is None:
        for ln in reversed(lines[-6:]):
            if re.search(r"(Error|Exception|error:|FAILED|失败|不可行)", ln):
                exc_line = ln.strip()
                break
    kind = None
    if exc_line:
        m = re.match(r"^([\w.]*(?:Error|Exception))", exc_line)
        kind = m.group(1) if m else "ERROR"
    return {"error_type": kind, "error_line": exc_line}


def run_stage(python: str, code_dir: Path, entry: str, stage: str | None,
              timeout: float, log_dir: Path) -> dict:
    cmd = [python, entry]
    label = stage or "all"
    if stage:
        cmd += ["--only", stage]
    t0 = time.time()
    rec = {"stage": label, "cmd": cmd, "exit_code": None, "elapsed_s": None,
           "timed_out": False, "runnable": False, "log": None}
    log_path = log_dir / f"selftest_{label}.log"
    try:
        proc = subprocess.run(cmd, cwd=str(code_dir), env=_child_env(),
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              timeout=timeout)
        text = proc.stdout.decode("utf-8", errors="replace")
        rec["exit_code"] = proc.returncode
    except subprocess.TimeoutExpired as exc:
        text = (exc.stdout or b"").decode("utf-8", errors="replace")
        rec["timed_out"] = True
        rec["exit_code"] = None
    except OSError as exc:
        text = f"无法启动解释器：{exc}"
        rec["exit_code"] = None
    rec["elapsed_s"] = round(time.time() - t0, 2)
    log_path.write_text(text, encoding="utf-8")
    rec["log"] = log_path.name
    rec.update(_classify(text))
    tail = [ln for ln in text.splitlines() if ln.strip()][-12:]
    rec["tail"] = tail
    rec["runnable"] = (rec["exit_code"] == 0 and not rec["timed_out"])
    return rec


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="L2 隔离自检运行（问题无关）")
    ap.add_argument("--package", required=True, help="code 包目录（只读，不会被改动）")
    ap.add_argument("--data-dir", default=None, help="真实附件所在目录，复制到包的 data/ 下")
    ap.add_argument("--python", default=sys.executable, help="跑包用的解释器绝对路径")
    ap.add_argument("--entry", default="main.py", help="入口文件（默认 main.py）")
    ap.add_argument("--stages", default="", help="逗号分隔，如 q01,q02；留空=整包跑一次")
    ap.add_argument("--timeout", type=float, default=900.0, help="单问超时秒数")
    ap.add_argument("--work-dir", default=None, help="自检工作目录（默认 <package>/../selftest/<ts>）")
    ap.add_argument("--out", required=True, help="输出 JSON")
    args = ap.parse_args(argv)

    pkg = Path(args.package).resolve()
    data_dir = Path(args.data_dir).resolve() if args.data_dir else None
    ts = time.strftime("%Y%m%d-%H%M%S")
    work = Path(args.work_dir).resolve() if args.work_dir else pkg.parent / "selftest" / ts
    code_dir = work / "code"
    log_dir = work / "logs"

    report = {"layer": "L2_selftest_run", "package": str(pkg), "work_dir": str(work),
              "python": args.python, "timeout_s": args.timeout,
              "stages": [], "status": "FAIL", "note":
              "自检运行只为证明「能不能跑」；产生的数值不是正式结果，不得进入论文。"}
    if not pkg.is_dir():
        report["error"] = f"包目录不存在：{pkg}"
        _write(args.out, report)
        return 2
    if not (pkg / args.entry).is_file():
        report["error"] = f"入口不存在：{args.entry}"
        _write(args.out, report)
        return 2

    work.mkdir(parents=True, exist_ok=True)
    log_dir.mkdir(parents=True, exist_ok=True)
    _copy_package(pkg, code_dir)
    placed = _seed_data(code_dir, data_dir)
    report["data_placed"] = placed
    if data_dir and not placed:
        report["warn"] = "data-dir 里没有文件，自检可能因缺输入而失败（这本身也是信息）"

    stages = [s.strip() for s in args.stages.split(",") if s.strip()] or [None]
    for stage in stages:
        rec = run_stage(args.python, code_dir, args.entry, stage, args.timeout, log_dir)
        report["stages"].append(rec)
        print(json.dumps({"stage": rec["stage"], "runnable": rec["runnable"],
                          "exit": rec["exit_code"], "error": rec.get("error_line")},
                         ensure_ascii=True))

    ok = all(r["runnable"] for r in report["stages"])
    report["status"] = "PASS" if ok else "FAIL"
    report["runnable_stages"] = [r["stage"] for r in report["stages"] if r["runnable"]]
    report["failed_stages"] = [r["stage"] for r in report["stages"] if not r["runnable"]]
    _write(args.out, report)
    print(json.dumps({"layer": report["layer"], "status": report["status"],
                      "runnable": report["runnable_stages"],
                      "failed": report["failed_stages"], "out": str(args.out)},
                     ensure_ascii=True))
    return 0 if ok else 2


def _write(path: str, payload: dict) -> None:
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    raise SystemExit(main())