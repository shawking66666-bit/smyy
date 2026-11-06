"""命令行入口。

Host 模式的典型用法：
    mm_agent.py init ...
    mm_agent.py prompt --run DIR
    mm_agent.py commit --run DIR --step parse
    mm_agent.py gate --run DIR --number 1 --approve
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from agent.runtime.artifacts import atomic_write_text
from agent.runtime.config import SKILL_ROOT
from agent.runtime.errors import AgentError, ApprovalRequired, ConfigError
from agent.runtime.orchestrator import Orchestrator
from agent.tools.validate_numbers import audit_paper, write_audit_markdown


def _print_json(data) -> None:
    print(json.dumps(data, ensure_ascii=False, indent=2))


def _print_validators(results: list[dict]) -> None:
    for item in results:
        mark = {"pass": "OK", "warn": "WARN", "fail": "FAIL"}.get(item["status"], item["status"])
        print(f"  [{mark}] {item['name']}: {item['detail']}")


def _handle_error(exc: Exception, as_json: bool = False) -> int:
    if as_json:
        _print_json({"ok": False, "error": str(exc), "type": type(exc).__name__})
    else:
        print(f"错误: {exc}", file=sys.stderr)
    return 2


def cmd_init(args) -> int:
    orch = Orchestrator(args.run, allow_exec=False)
    result = orch.init_run(
        args.problem_id,
        title=args.title,
        pdf=args.pdf,
        attachments=args.attachment,
        mode=args.mode,
    )
    if args.json:
        _print_json(result)
    else:
        print(f"已初始化运行 {result['run_id']}")
        print(f"运行目录: {result['run_dir']}")
        for warning in result["warnings"]:
            print(f"  提示: {warning}", file=sys.stderr)
        print(f"下一步: python scripts/mm_agent.py prompt --run \"{result['run_dir']}\" --step parse")
    return 0


def cmd_status(args) -> int:
    orch = Orchestrator(args.run).load()
    if args.json:
        _print_json(orch.status())
    else:
        state = orch.require_state()
        print(state.summary_text())
        print("-" * 56)
        print(f"下一步: {orch._next_action(state)}")
        for key, info in orch.artifacts_summary().items():
            print(f"  {key:<8} {info['files']:>3} 个文件  {info['bytes']:>10} B")
    return 0


def cmd_prompt(args) -> int:
    orch = Orchestrator(args.run).load()
    pack = orch.prompt_pack(args.step)
    if args.out:
        atomic_write_text(args.out, pack)
        print(f"提示词已写入: {Path(args.out).resolve()}")
    else:
        print(pack)
    return 0


def cmd_commit(args) -> int:
    orch = Orchestrator(args.run, allow_exec=args.allow_exec).load()
    result = orch.commit(args.step, allow_exec=args.allow_exec)
    if args.json:
        _print_json(result)
    else:
        if result.get("ok"):
            print(f"[OK] {result.get('message')}")
            _print_validators(result.get("validators", []))
            gate = result.get("gate")
            if gate:
                print("-" * 56)
                print(f"闸门 {gate['number']} · {gate['title']}")
                print(gate["message"])
                for item in gate.get("checklist", []):
                    print(f"  - {item}")
                print(f"批准: {gate['approve_cmd']}")
                print(f"驳回: {gate['reject_cmd']}")
            elif result.get("completed"):
                print("运行已完成，可执行 export 导出论文。")
            else:
                print(f"下一步: {orch.status()['next_action']}")
        else:
            print(f"[FAIL] {result.get('message', '提交未通过')}")
            _print_validators(result.get("validators", []))
            for error in result.get("errors", []):
                print(f"  - {error}")
            if result.get("approval_required"):
                return 3
    return 0 if result.get("ok") else (3 if result.get("approval_required") else 1)


def cmd_gate(args) -> int:
    if not args.approve and not args.reject:
        print("错误: 必须指定 --approve 或 --reject", file=sys.stderr)
        return 2
    orch = Orchestrator(args.run).load()
    result = orch.decide_gate(
        args.number,
        approve=bool(args.approve),
        note=args.note,
        decided_by=args.by,
        waivers=args.waiver or [],
    )
    if args.json:
        _print_json(result)
    else:
        print(result["message"])
        print(f"当前状态: {result['status']['status']}，当前步骤: {result['status']['current_step']}")
        print(f"下一步: {orch.status()['next_action']}")
    return 0


def cmd_run(args) -> int:
    orch = Orchestrator(args.run, allow_exec=args.allow_exec).load()
    state = orch.require_state()
    if state.data.get("mode") == "host":
        print("当前运行是 host 模式。请使用 prompt + commit；如需 API 编排，请以 --mode api 初始化。", file=sys.stderr)
        return 2
    result = orch.api_run(until=args.until, allow_exec=args.allow_exec, max_steps=args.max_steps)
    if args.json:
        _print_json(result)
    else:
        if result.get("ok"):
            print("API 编排已暂停或完成。")
            print(orch.require_state().summary_text())
            if result.get("awaiting_gate"):
                print(f"下一步: 裁决闸门 {result['awaiting_gate']}")
            else:
                print(f"下一步: {orch.status()['next_action']}")
        else:
            print(f"[FAIL] {result.get('message') or result.get('error') or result.get('errors')}")
    return 0 if result.get("ok") else 1


def cmd_validate(args) -> int:
    result = audit_paper(args.run, args.paper)
    out = Path(args.out) if args.out else Path(args.run) / "校验报告" / "number_audit.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    markdown = Path(args.markdown) if args.markdown else Path(args.run) / "校验报告" / "number_audit.md"
    write_audit_markdown(result, markdown)
    if args.json:
        _print_json({k: result[k] for k in ("status", "totals", "channels", "registry")})
    else:
        print(f"[{result['status'].upper()}] 数字 {result['totals']['numbers']} 个，可溯源 {result['totals']['traceable']} 个，"
              f"豁免 {result['totals']['exempt']} 个，待修正 {result['totals']['issues']} 项")
        for issue in result["issues"][:20]:
            location = f"第{issue['line']}行" if "line" in issue else issue.get("claim", "")
            print(f"  {issue['id']} {location}: {issue.get('token')} — {issue.get('reason')}")
    return 0 if result["status"] == "pass" else 1


def cmd_check(args) -> int:
    orch = Orchestrator(args.run).load()
    result = orch.check(args.step)
    out = Path(args.run) / "校验报告" / "artifact_check.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.json:
        _print_json(result)
    else:
        print(f"[{result['status'].upper()}] 通过 {result['summary']['pass']} / 警告 {result['summary']['warn']} / 失败 {result['summary']['fail']}")
        for check in result["checks"]:
            if check["status"] != "pass":
                print(f"  [{check['status']}] {check['id']}: {check['detail']}")
    return 0 if result["status"] != "fail" else 1


def cmd_extract(args) -> int:
    orch = Orchestrator(args.run).load()
    result = orch.prepare_inputs(soft=False)
    if args.json:
        _print_json(result)
    else:
        print("输入预处理完成。")
        for warning in result["warnings"]:
            print(f"  提示: {warning}")
    return 0


def cmd_export(args) -> int:
    orch = Orchestrator(args.run).load()
    result = orch.export_paper(args.format, variant=getattr(args, "variant", "electronic"))
    if args.json:
        _print_json(result)
    else:
        print(f"已导出 {result['format'].upper()}: {result['output']}")
        if result.get("warning"):
            print(f"  提示: {result['warning']}", file=sys.stderr)
        for warning in result.get("warnings", []):
            print(f"  提示: {warning}", file=sys.stderr)
    return 0


def cmd_doctor(args) -> int:
    from agent.tools import env_check

    report = env_check.run_checks(args.run)
    if args.run:
        env_check.write_report(report, args.run)
    if args.json:
        _print_json(report)
    else:
        print(env_check.format_summary(report))
    if report["status"] == "blocked":
        return 1
    if args.strict and report["status"] != "ready":
        return 1
    return 0


def cmd_audit(args) -> int:
    orch = Orchestrator(args.run).load()
    result = orch.run_audit()
    if args.json:
        _print_json(result)
    else:
        print(f"校验报告已生成：状态 {result['status']}，待修正项 {result['audit_issues']} 项")
        print(f"  校验报告/audit.json")
        print(f"  校验报告/校验清单.md")
    return 0 if result["status"] != "fail" else 1


def cmd_mock(args) -> int:
    from agent.runtime.mock import run_mock
    result = run_mock(
        args.run,
        problem_id=args.problem_id,
        title=args.title,
        approve_gates=args.approve_gates,
        mode=args.mode,
    )
    if args.json:
        _print_json(result)
    else:
        print(result.get("message", ""))
        if result.get("status"):
            print(json.dumps(result["status"], ensure_ascii=False, indent=2))
    return 0 if result.get("ok") else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="mm_agent", description="数模论文代码智能体")
    parser.add_argument("--version", action="version", version="mm-agent 0.1.0")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("init", help="初始化运行目录")
    p.add_argument("--run", required=True)
    p.add_argument("--problem-id", required=True)
    p.add_argument("--title", default="")
    p.add_argument("--pdf", default=None)
    p.add_argument("--attachment", action="append", default=[])
    p.add_argument("--mode", default="host", choices=["host", "api", "mock"])
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_init)

    p = sub.add_parser("status", help="查看状态")
    p.add_argument("--run", required=True)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("prompt", help="输出当前步骤提示词（host 模式）")
    p.add_argument("--run", required=True)
    p.add_argument("--step", default=None)
    p.add_argument("--out", default=None)
    p.set_defaults(func=cmd_prompt)

    p = sub.add_parser("commit", help="提交当前步骤产物并校验")
    p.add_argument("--run", required=True)
    p.add_argument("--step", default=None)
    p.add_argument("--allow-exec", action="store_true", help="授权执行 代码/ 下的求解脚本")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_commit)

    p = sub.add_parser("gate", help="裁决人工闸门")
    p.add_argument("--run", required=True)
    p.add_argument("--number", type=int, required=True)
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--approve", action="store_true")
    group.add_argument("--reject", action="store_true")
    p.add_argument("--note", default="")
    p.add_argument("--by", default="human")
    p.add_argument("--waiver", action="append", default=[])
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_gate)

    p = sub.add_parser("run", help="API 模式自动编排")
    p.add_argument("--run", required=True)
    p.add_argument("--until", default=None)
    p.add_argument("--allow-exec", action="store_true")
    p.add_argument("--max-steps", type=int, default=20)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_run)

    p = sub.add_parser("validate", help="数字溯源校验")
    p.add_argument("--run", required=True)
    p.add_argument("--paper", default=None)
    p.add_argument("--out", default=None)
    p.add_argument("--markdown", default=None)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_validate)

    p = sub.add_parser("check", help="产物契约检查")
    p.add_argument("--run", required=True)
    p.add_argument("--step", default=None)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("extract", help="重新提取题面与附件画像")
    p.add_argument("--run", required=True)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_extract)

    p = sub.add_parser("export", help="导出论文")
    p.add_argument("--run", required=True)
    p.add_argument("--format", default="pdf", choices=["pdf", "html", "docx", "md"])
    p.add_argument("--variant", default="electronic", choices=["electronic", "print"],
                   help="PDF 版本：electronic 从摘要页起（提交用）；print 含承诺书与编号专用页")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_export)

    p = sub.add_parser("doctor", help="检查依赖、导出能力与写权限")
    p.add_argument("--run", default=None)
    p.add_argument("--json", action="store_true")
    p.add_argument("--strict", action="store_true", help="出现 WARN 也返回非零")
    p.set_defaults(func=cmd_doctor)

    p = sub.add_parser("audit", help="生成一致性校验报告")
    p.add_argument("--run", required=True)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_audit)

    p = sub.add_parser("mock", help="生成演示产物并跑通全流程（无模型调用）")
    p.add_argument("--run", required=True)
    p.add_argument("--problem-id", default="DEMO")
    p.add_argument("--title", default="流程演示")
    p.add_argument("--approve-gates", action="store_true", help="自动批准闸门，仅用于自测")
    p.add_argument("--mode", default="mock", choices=["host", "api", "mock"])
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_mock)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except ApprovalRequired as exc:
        print(f"需要授权: {exc}", file=sys.stderr)
        return 3
    except (AgentError, ConfigError) as exc:
        return _handle_error(exc, getattr(args, "json", False))


if __name__ == "__main__":
    raise SystemExit(main())
