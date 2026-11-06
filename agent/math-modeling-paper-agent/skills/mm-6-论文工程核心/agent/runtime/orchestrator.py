"""六步编排器。

Host 模式：宿主负责思考与写文件，本模块负责给提示、校验产物、推进闸门。
API  模式：本模块调用 OpenAI 兼容接口，解析 FILE 产物块，执行校验与修复轮次。

两种模式共享同一套状态机、契约与确定性工具，保证行为一致。
"""

from __future__ import annotations

import json
import re
import sys
import uuid
from datetime import datetime
from pathlib import Path

from agent.runtime.artifacts import (
    EventLog,
    atomic_write_json,
    atomic_write_text,
    ensure_run_dirs,
    file_size,
    list_files,
    now_iso,
    read_json,
    safe_path,
    sha256_file,
)
from agent.runtime.config import (
    SKILL_ROOT,
    RuntimeConfig,
    artifact_dirs,
    load_yaml,
    resolve_config,
)
from agent.runtime.errors import (
    AgentError,
    ApprovalRequired,
    ConfigError,
    ContractError,
    GateError,
    StateError,
    ToolError,
)
from agent.runtime.llm import OpenAICompatibleClient, messages_for_step
from agent.runtime.prompts import (
    build_context,
    extract_file_blocks,
    read_prompt,
    render,
    strip_file_blocks,
)
from agent.runtime.state import RunState
from agent.runtime.validators import run_validators
from agent.runtime.workflow import Workflow, load_workflow
from agent.tools import check_artifacts, data_profile, paper_depth, pdf_extract, run_python
from agent.tools.validate_numbers import audit_paper, write_audit_markdown

_GATE_TITLES = {1: "事实底座确认", 2: "思路方向与可行性确认", 3: "代码数据核验确认", 4: "论文初稿确认", 5: "校验待修正项裁定"}


class Orchestrator:
    def __init__(
        self,
        run_dir: str | Path,
        *,
        skill_root: str | Path = SKILL_ROOT,
        config: RuntimeConfig | None = None,
        allow_exec: bool | None = None,
        llm_client=None,
    ):
        self.skill_root = Path(skill_root).resolve()
        self.workflow: Workflow = load_workflow(self.skill_root)
        self.config = config or resolve_config(
            skill_root=self.skill_root,
            run_dir=run_dir,
            allow_exec=allow_exec,
        )
        self.run_dir = self.config.ensure_run_dir().resolve()
        self.llm_client = llm_client
        manifest = self.config.raw.get("manifest", {})
        paths = manifest.get("paths", {}) or {}
        self.state_path = self.run_dir / paths.get("state_file", ".state/run_state.json")
        self.event_log = EventLog(self.run_dir / paths.get("event_log", ".state/events.jsonl"))
        self.state: RunState | None = None

    # ---------- 初始化与加载 ----------

    @property
    def dirs(self) -> dict:
        return artifact_dirs(self.config)

    def init_run(
        self,
        problem_id: str,
        *,
        title: str = "",
        pdf: str | Path | None = None,
        attachments: list[str | Path] | None = None,
        mode: str | None = None,
    ) -> dict:
        ensure_run_dirs(self.run_dir, self.dirs.values())
        mode = mode or self.config.mode
        run_id = f"{problem_id}-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
        init_path = self.run_dir / ".state" / "init.json"
        if init_path.exists():
            try:
                previous = read_json(init_path)
                run_id = previous.get("run_id") or run_id
            except Exception:
                pass

        inputs = {
            "problem_pdf": str(Path(pdf).resolve()) if pdf else None,
            "attachments": [str(Path(p).resolve()) for p in (attachments or [])],
            "extras": [],
        }
        self.state = RunState.create(
            run_id=run_id,
            problem_id=problem_id,
            title=title or problem_id,
            run_dir=self.run_dir,
            mode=mode,
            step_ids=self.workflow.step_ids,
            gate_map=self.workflow.gate_map,
            inputs=inputs,
            config={
                "mode": mode,
                "model": self.config.model.public_dict(),
                "max_repair_rounds": self.config.max_repair_rounds,
            },
            max_repair_rounds=self.config.max_repair_rounds,
            path=self.state_path,
        )
        atomic_write_json(init_path, {
            "run_id": run_id,
            "created_at": now_iso(),
            "run_dir": self.run_dir.as_posix(),
            "mode": mode,
        })
        atomic_write_json(self.run_dir / "config.json", {
            "schema_version": "1.0",
            "problem_id": problem_id,
            "title": title or problem_id,
            "mode": mode,
            "model": {
                "base_url": self.config.model.base_url,
                "api_key": "",
                "model": self.config.model.model,
                "temperature": self.config.model.temperature,
                "max_tokens": self.config.model.max_tokens,
            },
            "max_repair_rounds": self.config.max_repair_rounds,
        })
        warnings = self.prepare_inputs(soft=True)["warnings"]
        self.event_log.append({"event": "run_initialized", "problem_id": problem_id, "run_id": run_id})
        return {"run_id": run_id, "run_dir": self.run_dir.as_posix(), "warnings": warnings, "status": self.state.summary()}

    def load(self) -> "Orchestrator":
        if not self.state_path.exists():
            raise StateError(f"运行状态不存在: {self.state_path}。请先执行 init。")
        self.state = RunState.load(self.state_path, self.workflow.step_ids, self.workflow.gate_map)
        return self

    def require_state(self) -> RunState:
        if self.state is None:
            self.load()
        assert self.state is not None
        return self.state

    # ---------- 输入预处理 ----------

    def prepare_inputs(self, soft: bool = False) -> dict:
        state = self.require_state()
        warnings: list[str] = []
        pdf = state.data.get("inputs", {}).get("problem_pdf")
        attachments = state.data.get("inputs", {}).get("attachments", []) or []
        parse_dir = self.run_dir / self.dirs["parse"]
        parse_dir.mkdir(parents=True, exist_ok=True)

        if pdf:
            target = parse_dir / "problem_text.md"
            if not target.exists() or file_size(target) < 200:
                try:
                    result = pdf_extract.extract_pdf(pdf)
                    atomic_write_text(target, result["markdown"])
                    atomic_write_json(parse_dir / "pdf_extract.json", {k: v for k, v in result.items() if k != "markdown"})
                except ToolError as exc:
                    message = f"PDF 提取失败: {exc}"
                    warnings.append(message)
                    if not soft:
                        raise ToolError(message) from exc

        if attachments:
            profile_path = parse_dir / "attachments_profile.json"
            dictionary_path = parse_dir / "data_dictionary.csv"
            if not profile_path.exists() or not dictionary_path.exists():
                try:
                    summary = data_profile.profile_attachments(
                        attachments, profile_path, dictionary_path
                    )
                    if summary.get("errors"):
                        warnings.append(f"{len(summary['errors'])} 个附件解析失败")
                except ToolError as exc:
                    message = f"附件画像失败: {exc}"
                    warnings.append(message)
                    if not soft:
                        raise ToolError(message) from exc
        else:
            # 无附件时也写入空画像，保证 parse 产物契约完整
            profile_path = parse_dir / "attachments_profile.json"
            if not profile_path.exists():
                atomic_write_json(profile_path, {
                    "schema_version": "1.0",
                    "generated_at": now_iso(),
                    "files": [],
                    "errors": [],
                    "totals": {"files": 0, "sheets": 0, "tables": 0, "rows": 0, "cells": 0},
                })
                atomic_write_text(parse_dir / "data_dictionary.csv",
                                  "file,sheet,column,position,inferred_type,non_empty,missing_rate,unique,min,max,mean,sum,zeros,sample,note\n")

        for warning in warnings:
            self.event_log.append({"event": "input_warning", "detail": warning})
        return {"warnings": warnings}

    # ---------- 提示词 ----------

    def prompt_pack(self, step_id: str | None = None) -> str:
        state = self.require_state()
        sid = step_id or state.data.get("current_step")
        if sid is None:
            return "运行已完成，无待执行步骤。"
        step = self.workflow.step(sid)
        system_text = read_prompt(self.skill_root, "agent/prompts/system.md")
        step_text = read_prompt(self.skill_root, step.prompt)
        context = build_context(
            step_id=sid,
            run_dir=self.run_dir,
            problem_id=state.data.get("problem_id", ""),
            mode=state.data.get("mode", "host"),
            artifact_dirs=self.dirs,
            state_summary=state.summary(),
            extra=self._context_extra(sid),
        )
        commit_cmd = f"python scripts/mm_agent.py commit --run \"{self.run_dir}\" --step {sid}"
        pack = [
            system_text.strip(),
            "",
            "=" * 72,
            f"# 当前步骤 {step.index} · {step.name}",
            step.goal,
            "",
            step_text.strip(),
            "",
            "=" * 72,
            context,
            "",
            "# 完成条件",
            "所有产物写入指定路径后，执行：",
            f"    {commit_cmd}",
            "commit 会按 workflow.yaml 的校验器逐项检查。未通过时按提示修复后再次 commit；通过后进入人工闸门。",
        ]
        return "\n".join(pack)

    def _context_extra(self, step_id: str) -> str:
        state = self.require_state()
        lines: list[str] = []
        if step_id == "parse":
            inputs = state.data.get("inputs", {})
            lines += ["## 输入", f"- 题面: {inputs.get('problem_pdf') or '(未登记)'}"]
            for item in inputs.get("attachments", []) or []:
                lines.append(f"- 附件: {item}")
            profile_path = self.run_dir / "解析" / "attachments_profile.json"
            if profile_path.exists():
                try:
                    profile = read_json(profile_path)
                    lines += ["", f"## 附件画像（{profile['totals'].get('files', 0)} 文件 / {profile['totals'].get('sheets', 0)} 表）"]
                    for file_info in profile.get("files", [])[:8]:
                        for sheet in file_info.get("sheets", [])[:6]:
                            headers = "、".join(sheet.get("headers", [])[:12])
                            lines.append(f"- {file_info['name']} / {sheet['name']}: {sheet.get('rows')} 行 × {sheet.get('cols')} 列；字段：{headers}")
                except Exception:
                    pass
        elif step_id == "plan":
            spec = self._read_optional_json(self.run_dir / "解析" / "problem_spec.json")
            if spec:
                lines += ["## 已确认的问题拆解"]
                for q in spec.get("questions", []):
                    lines.append(f"- {q.get('id')} {q.get('title')}：{str(q.get('statement', ''))[:120]}")
                if spec.get("constants"):
                    lines.append("## 题面常数")
                    for c in spec["constants"][:30]:
                        lines.append(f"- {c.get('name')} = {c.get('value')} {c.get('unit', '')}（{c.get('source')}）")
        elif step_id == "build":
            plan = self._read_optional_json(self.run_dir / "解析" / "plan.json")
            if plan:
                lines += ["## 已批准方案摘要"]
                for q in plan.get("questions", []):
                    lines.append(f"- {q.get('id')} [{q.get('model_type')}] {q.get('method')}；输出：{', '.join(o.get('path', '') for o in q.get('outputs', []))}")
            lines += ["## 运行约束", f"- 运行目录: {self.run_dir.as_posix()}", "- 脚本必须从附件原路径或运行目录相对路径读取数据", "- 所有图表写入 图表/，表格写入 数据/"]
        elif step_id == "verify":
            lines += ["## 待核验产物", f"- 数据目录: {(self.run_dir / '数据').as_posix()}", f"- 图表目录: {(self.run_dir / '图表').as_posix()}"]
            for path in list_files(self.run_dir / "数据")[:40]:
                lines.append(f"- {path.relative_to(self.run_dir).as_posix()} ({path.stat().st_size} B)")
        elif step_id == "paper":
            validation = self._read_optional_json(self.run_dir / "校验报告" / "validation.json")
            if validation:
                lines += ["## 已核验数据状态", f"- 状态: {validation.get('status')}；通过 {validation.get('summary', {}).get('pass', 0)} 项"]
            lines += ["## 可引用产物"]
            for path in list_files(self.run_dir / "数据")[:40]:
                lines.append(f"- 数据: {path.relative_to(self.run_dir).as_posix()}")
            for path in list_files(self.run_dir / "图表")[:40]:
                lines.append(f"- 图表: {path.relative_to(self.run_dir).as_posix()}")
        elif step_id == "audit":
            numbers_path = self.run_dir / "校验报告" / "number_audit.json"
            if numbers_path.exists():
                try:
                    numbers = read_json(numbers_path)
                    lines += ["## 最近一次数字校验", f"- 状态: {numbers.get('status')}；待修正 {numbers.get('totals', {}).get('issues', 0)} 项"]
                    for issue in numbers.get("issues", [])[:10]:
                        lines.append(f"- {issue.get('id')} 第{issue.get('line')}行 {issue.get('token')}: {issue.get('reason')}")
                except Exception:
                    pass
        return "\n".join(lines)

    @staticmethod
    def _read_optional_json(path: Path):
        if not path.exists():
            return None
        try:
            return read_json(path)
        except Exception:
            return None

    # ---------- 提交与闸门 ----------

    def commit(self, step_id: str | None = None, *, allow_exec: bool | None = None) -> dict:
        state = self.require_state()
        sid = step_id or state.data.get("current_step")
        if sid is None:
            return {"ok": True, "completed": True, "message": "运行已完成"}
        if state.open_gate_number() is not None:
            gate = state.open_gate_number()
            return {"ok": False, "awaiting_gate": gate, "message": f"闸门 {gate} 尚未裁决"}
        if sid != state.data.get("current_step"):
            raise StateError(f"当前步骤为 {state.data.get('current_step')}，不能提交 {sid}")

        step = self.workflow.step(sid)
        current = state.step(sid)
        if current.get("status") == "awaiting_gate":
            gate = state.open_gate_number()
            return {"ok": False, "awaiting_gate": gate, "message": f"闸门 {gate} 尚未裁决"}
        if current.get("status") in ("pending", "failed"):
            state.start_step(sid)
        elif current.get("status") == "done":
            return {"ok": True, "message": f"步骤 {sid} 已完成", "status": state.summary()}

        if allow_exec is not None:
            self.config.allow_exec = bool(allow_exec)

        try:
            post = self._post_process(sid)
        except ApprovalRequired as exc:
            self.event_log.append({"event": "approval_required", "step": sid, "detail": str(exc)})
            return {"ok": False, "approval_required": True, "step": sid, "message": str(exc)}
        except AgentError as exc:
            state.fail_step(sid, [str(exc)], block=False)
            self.event_log.append({"event": "post_process_failed", "step": sid, "detail": str(exc)[:1000]})
            return {"ok": False, "step": sid, "errors": [str(exc)], "message": str(exc)}

        results = run_validators(step.validators, self.run_dir, self.skill_root)
        failures = [r for r in results if r["status"] == "fail"]
        audit_issues = post.get("audit_issues")
        if sid == "audit":
            failures = [r for r in failures if r["name"] != "audit_clean"]
            if audit_issues is None:
                audit_issues = 0

        if failures:
            errors = [f"{r['name']}: {r['detail']}" for r in failures]
            state.fail_step(sid, errors, block=False)
            self.event_log.append({"event": "step_validation_failed", "step": sid, "detail": "; ".join(errors)[:1000]})
            return {
                "ok": False,
                "step": sid,
                "errors": errors,
                "validators": results,
                "message": f"{len(failures)} 项校验未通过，修复后重新提交",
            }

        gate_number = step.gate
        final = False
        if sid == "audit":
            if audit_issues and int(audit_issues) > 0:
                gate_number = 5
            else:
                gate_number = None
                final = True
        elif gate_number is None and state._is_last(sid):
            final = True

        state.complete_step(sid, gate_number=gate_number, final=final)
        state.set_repair_round(0)
        self.event_log.append({
            "event": "step_completed",
            "step": sid,
            "detail": f"gate={gate_number}; status={state.data.get('status')}",
        })
        response = {
            "ok": True,
            "step": sid,
            "validators": results,
            "status": state.summary(),
            "gate": None,
            "completed": state.data.get("status") == "completed",
        }
        if gate_number is not None:
            gate_spec = self.workflow.gate(gate_number)
            response["gate"] = {
                "number": gate_number,
                "title": _GATE_TITLES.get(gate_number, gate_spec.get("title", "")),
                "message": gate_spec.get("message", ""),
                "checklist": gate_spec.get("checklist", []),
                "approve_cmd": f"python scripts/mm_agent.py gate --run \"{self.run_dir}\" --number {gate_number} --approve --note \"确认通过\"",
                "reject_cmd": f"python scripts/mm_agent.py gate --run \"{self.run_dir}\" --number {gate_number} --reject --note \"说明问题\"",
            }
            response["message"] = f"步骤 {sid} 校验通过，闸门 {gate_number} 已打开，等待人工确认"
        elif response["completed"]:
            response["message"] = "六步流程完成，校验待修正项为 0"
        else:
            response["message"] = f"步骤 {sid} 完成，下一步 {state.data.get('current_step')}"
        return response

    def decide_gate(self, number: int, *, approve: bool, note: str = "", decided_by: str = "human", waivers: list[str] | None = None) -> dict:
        state = self.require_state()
        if state.open_gate_number() != number:
            raise GateError(f"闸门 {number} 未打开")
        state.decide_gate(number, approve=approve, note=note, decided_by=decided_by, waivers=waivers)
        if approve and waivers:
            atomic_write_json(self.run_dir / "校验报告" / "waivers.json", {
                "gate": number,
                "approved_at": now_iso(),
                "decided_by": decided_by,
                "note": note,
                "waivers": waivers,
            })
        self.event_log.append({
            "event": "gate_approved" if approve else "gate_rejected",
            "step": state.data.get("current_step"),
            "detail": f"gate={number}; note={note}",
        })
        return {"ok": True, "status": state.summary(), "message": f"闸门 {number} {'已批准' if approve else '已驳回'}"}

    # ---------- 确定性后处理 ----------

    def _post_process(self, sid: str, *, force_exec: bool | None = None) -> dict:
        if sid == "parse":
            self.prepare_inputs(soft=False)
            return {}
        if sid == "build":
            return self._post_build(force_exec)
        if sid == "verify":
            result = check_artifacts.check_run(self.run_dir, self.skill_root, step_id="verify")
            atomic_write_json(self.run_dir / "校验报告" / "artifact_check.json", result)
            return {"artifact_status": result["status"]}
        if sid == "paper":
            return self._post_paper()
        if sid == "audit":
            return self._post_audit()
        return {}

    def _post_build(self, force_exec: bool | None = None) -> dict:
        code_dir = self.run_dir / "代码"
        scripts = [p for p in list_files(code_dir, suffixes=(".py",))]
        if not scripts:
            return {}
        allow = self.config.allow_exec if force_exec is None else bool(force_exec)
        latest: dict[str, dict] = {}
        log_dir = code_dir / ".runlogs"
        if log_dir.exists():
            for path in sorted(log_dir.glob("*.json")):
                try:
                    log = read_json(path)
                except Exception:
                    continue
                rel = log.get("script")
                if not rel:
                    continue
                if rel not in latest or str(log.get("at", "")) > str(latest[rel].get("at", "")):
                    latest[rel] = log

        pending = []
        for script in scripts:
            rel = script.relative_to(self.run_dir).as_posix()
            log = latest.get(rel)
            if not log or log.get("script_sha256") != sha256_file(script) or not log.get("ok"):
                pending.append(script)

        if pending and not allow:
            raise ApprovalRequired(
                "以下脚本尚未成功运行或运行后已修改，需要执行授权：\n"
                + "\n".join(f"  - {p.relative_to(self.run_dir).as_posix()}" for p in pending)
                + "\n确认代码安全后，使用 commit --allow-exec 重新提交。"
            )

        results = []
        for script in pending:
            result = run_python.run_script(
                script,
                run_dir=self.run_dir,
                timeout=self.config.step_timeout,
                log_dir=code_dir / ".runlogs",
            )
            results.append(result)
            if not result["ok"]:
                tail = (result.get("stderr") or result.get("stdout") or "")[-1500:]
                raise ContractError(
                    f"脚本 {result['script']} 执行失败（退出码 {result['exit_code']}）：\n{tail}"
                )
        manifest = check_artifacts.write_artifact_manifest(self.run_dir)
        return {"executed": [r["script"] for r in results], "manifest_count": manifest.get("count", 0)}

    def _post_paper(self) -> dict:
        paper = self.run_dir / "论文" / "paper.md"
        if not paper.exists():
            return {}
        result = audit_paper(self.run_dir)
        atomic_write_json(self.run_dir / "校验报告" / "paper_number_audit.json", result)
        write_audit_markdown(result, self.run_dir / "校验报告" / "paper_number_audit.md")
        from agent.tools import build_web_paper, env_check, md_to_pdf

        pdf = None
        print_pdf = None
        print_error = None
        pdf_capability = env_check.pdf_capability()
        if pdf_capability["available"]:
            try:
                pdf = md_to_pdf.convert(
                    paper, self.run_dir / "论文" / "paper.pdf",
                    variant="electronic",
                )
            except Exception as exc:
                atomic_write_json(self.run_dir / "校验报告" / "pdf_status.json", {
                    "schema_version": "1.0",
                    "status": "fail",
                    "checked_at": now_iso(),
                    "reason": str(exc),
                })
                raise ContractError(f"论文 PDF 生成失败：{exc}") from exc
            try:
                print_pdf = md_to_pdf.convert(
                    paper, self.run_dir / "论文" / "paper_print.pdf",
                    variant="print",
                )
            except Exception as exc:
                print_error = str(exc)
            status = {
                "schema_version": "1.0",
                "status": "pass",
                "checked_at": now_iso(),
                "variant": "electronic",
                "pages": pdf["pages"],
                "body_pages": pdf["body_pages"],
                "abstract_pages": pdf["abstract_pages"],
                "footer_ok": pdf["footer_ok"],
                "bytes": pdf["bytes"],
                "warnings": pdf["warnings"],
                "print": (
                    {
                        "status": "pass",
                        "path": "论文/paper_print.pdf",
                        "pages": print_pdf["pages"],
                        "front_pages": print_pdf["front_pages"],
                        "footer_ok": print_pdf["footer_ok"],
                        "warnings": print_pdf["warnings"],
                    }
                    if print_pdf
                    else {"status": "fail", "reason": print_error}
                ),
            }
            atomic_write_json(self.run_dir / "校验报告" / "pdf_status.json", status)
        else:
            stale_notes = []
            stamp = datetime.now().strftime("%Y%m%d%H%M%S")
            for name in ("paper.pdf", "paper_print.pdf"):
                existing = self.run_dir / "论文" / name
                if existing.exists():
                    stale = existing.with_name(f"{existing.stem}.stale-{stamp}.pdf")
                    existing.replace(stale)
                    stale_notes.append(stale.name)
            stale_note = f"；旧 PDF 已改名为 {', '.join(stale_notes)}" if stale_notes else ""
            reason = "宿主缺少 " + "、".join(pdf_capability["missing"])
            atomic_write_json(self.run_dir / "校验报告" / "pdf_status.json", {
                "schema_version": "1.0",
                "status": "not_tested",
                "checked_at": now_iso(),
                "reason": reason + stale_note,
                "missing": pdf_capability["missing"],
            })

        web_md = self.run_dir / "论文" / "paper_web.md"
        if not web_md.exists():
            raise ContractError("论文/paper_web.md 不存在，无法构建网页稿")
        try:
            web = build_web_paper.convert(web_md, self.run_dir / "论文" / "paper.html")
        except Exception as exc:
            raise ContractError(f"网页稿构建失败：{exc}") from exc
        if web["warnings"]:
            raise ContractError("网页稿构建告警：" + "；".join(web["warnings"]))

        depth = paper_depth.evaluate(paper)
        atomic_write_json(self.run_dir / "校验报告" / "paper_depth.json", depth)

        manifest_path = self.run_dir / "论文" / "paper_manifest.json"
        if manifest_path.exists():
            try:
                manifest = read_json(manifest_path)
                manifest["number_audit"] = {
                    "total_numbers": result["totals"]["numbers"],
                    "traceable": result["totals"]["traceable"],
                    "issues": result["totals"]["issues"],
                }
                manifest["depth"] = {
                    "status": depth["status"],
                    "score": depth["score"],
                    "total": depth["total"],
                    "percent": depth["percent"],
                }
                manifest["pdf"] = (
                    {
                        "path": "论文/paper.pdf",
                        "status": "pass",
                        "variant": "electronic",
                        "pages": pdf["pages"],
                        "body_pages": pdf["body_pages"],
                        "abstract_pages": pdf["abstract_pages"],
                        "footer_ok": pdf["footer_ok"],
                        "bytes": pdf["bytes"],
                        "generated_at": pdf["generated_at"],
                    }
                    if pdf
                    else {
                        "path": None,
                        "status": "not_tested",
                        "reason": "宿主缺少 " + "、".join(pdf_capability["missing"]),
                        "missing": pdf_capability["missing"],
                    }
                )
                manifest["pdf_print"] = (
                    {
                        "path": "论文/paper_print.pdf",
                        "status": "pass",
                        "variant": "print",
                        "pages": print_pdf["pages"],
                        "front_pages": print_pdf["front_pages"],
                        "footer_ok": print_pdf["footer_ok"],
                        "bytes": print_pdf["bytes"],
                        "generated_at": print_pdf["generated_at"],
                    }
                    if print_pdf
                    else {
                        "path": None,
                        "status": "fail" if print_error else "not_tested",
                        "reason": print_error or "宿主缺少 " + "、".join(pdf_capability["missing"]),
                    }
                )
                manifest["html"] = {
                    "path": "论文/paper.html",
                    "sections": web["sections"],
                    "tables": web["tables"],
                    "figures": web["figures"],
                    "bytes": web["bytes"],
                    "generated_at": web["generated_at"],
                }
                atomic_write_json(manifest_path, manifest)
            except Exception:
                pass
        return {
            "number_issues": result["totals"]["issues"],
            "pdf_pages": pdf["pages"] if pdf else None,
            "pdf_print_pages": print_pdf["pages"] if print_pdf else None,
            "pdf_status": "pass" if pdf else "not_tested",
            "html_bytes": web["bytes"],
            "html_figures": web["figures"],
            "depth_status": depth["status"],
            "depth_percent": depth["percent"],
        }

    def _post_audit(self) -> dict:
        numbers = audit_paper(self.run_dir)
        artifacts = check_artifacts.check_run(self.run_dir, self.skill_root, step_id=None)
        depth = None
        paper = self.run_dir / "论文" / "paper.md"
        if paper.exists():
            depth = paper_depth.evaluate(paper)
            atomic_write_json(self.run_dir / "校验报告" / "paper_depth.json", depth)
        status = "pass"
        if numbers["issues"] or artifacts["status"] == "fail" or (depth and depth["status"] == "fail"):
            status = "fail"
        elif artifacts["status"] == "warn" or (depth and depth["status"] == "warn"):
            status = "warn"
        audit = {
            "schema_version": "1.0",
            "generated_at": now_iso(),
            "status": status,
            "totals": numbers["totals"],
            "channels": numbers["channels"],
            "registry": numbers["registry"],
            "artifact_summary": artifacts["summary"],
            "issues": numbers["issues"],
            "artifact_checks": artifacts["checks"],
        }
        if depth is not None:
            audit["paper_depth"] = {
                "status": depth["status"],
                "score": depth["score"],
                "total": depth["total"],
                "percent": depth["percent"],
                "missing": depth["missing"],
            }
        audit_dir = self.run_dir / "校验报告"
        atomic_write_json(audit_dir / "audit.json", audit)
        markdown_path = audit_dir / "校验清单.md"
        write_audit_markdown(numbers, markdown_path)
        self._append_artifact_section(markdown_path, artifacts)
        if depth is not None:
            self._append_depth_section(markdown_path, depth)
        return {"audit_issues": len(numbers["issues"]), "artifact_status": artifacts["status"], "status": status}

    @staticmethod
    def _append_depth_section(path: Path, depth: dict) -> None:
        lines = [
            "",
            "## 论文深度评分",
            "",
            f"- 状态 {depth['status']}，得分 {depth['score']}/{depth['total']}（{depth['percent']}%）",
            f"- 正文 {depth['stats']['chars']} 字符 / {depth['stats']['sections']} 章 / "
            f"{depth['stats']['tables']} 表 / {depth['stats']['figures']} 图 / {depth['stats']['equations']} 个公式",
            "",
            "| 要素 | 状态 | 说明 |",
            "| --- | --- | --- |",
        ]
        for item in depth["items"]:
            detail = str(item["detail"]).replace("|", "\\|")[:100]
            lines.append(f"| {item['label']} | {item['status']} | {detail} |")
        with path.open("a", encoding="utf-8", newline="\n") as fh:
            fh.write("\n".join(lines) + "\n")

    @staticmethod
    def _append_artifact_section(path: Path, artifacts: dict) -> None:
        lines = [
            "",
            "## 产物契约检查",
            "",
            f"- 通过 {artifacts['summary']['pass']} 项 / 警告 {artifacts['summary']['warn']} 项 / 失败 {artifacts['summary']['fail']} 项",
            "",
            "| 检查项 | 状态 | 说明 |",
            "| --- | --- | --- |",
        ]
        failed = [c for c in artifacts["checks"] if c["status"] != "pass"]
        if not failed:
            lines.append(
                f"| 全部检查项 | pass | {artifacts['summary']['pass']} 项通过，无警告或失败 |"
            )
        for check in failed:
            detail = str(check.get("detail", "")).replace("|", "\\|")[:120]
            lines.append(f"| {check['id']} | {check['status']} | {detail} |")
        with path.open("a", encoding="utf-8", newline="\n") as fh:
            fh.write("\n".join(lines) + "\n")

    # ---------- API 模式 ----------

    def api_run(self, *, until: str | None = None, allow_exec: bool = False, max_steps: int = 20) -> dict:
        state = self.require_state()
        if state.data.get("mode") not in ("api", "mock"):
            raise ConfigError("当前运行不是 api 模式；host 模式请使用 prompt + commit")
        if until and until not in self.workflow.step_ids:
            raise ConfigError(f"未知步骤: {until}")
        client = self.llm_client or OpenAICompatibleClient(self.config.model, log_dir=self.run_dir / ".state" / "llm")
        executed = 0

        while executed < max_steps:
            if state.data.get("status") == "completed":
                break
            if state.data.get("status") == "blocked":
                break
            if state.open_gate_number() is not None:
                break
            sid = state.data.get("current_step")
            if sid is None:
                break
            if until and self.workflow.step_ids.index(sid) > self.workflow.step_ids.index(until):
                break

            step = self.workflow.step(sid)
            state.start_step(sid)
            state.set_repair_round(0)
            errors: list[str] = []
            succeeded = False

            for attempt in range(self.config.max_repair_rounds + 1):
                messages = self._api_messages(sid, errors if attempt else None)
                try:
                    response = client.chat(messages)
                except AgentError as exc:
                    state.fail_step(sid, [str(exc)], block=True)
                    self.event_log.append({"event": "llm_failed", "step": sid, "detail": str(exc)})
                    return {"ok": False, "step": sid, "error": str(exc), "status": state.summary()}

                blocks = extract_file_blocks(response)
                if not blocks and step.outputs and sid != "audit":
                    errors = ["模型响应未包含 FILE 产物块，请按协议返回全部文件"]
                    continue
                try:
                    written = self._write_blocks(blocks)
                    self.event_log.append({"event": "artifacts_written", "step": sid, "detail": ", ".join(written)})
                    post = self._post_process(sid, force_exec=allow_exec)
                except ApprovalRequired as exc:
                    state.fail_step(sid, [str(exc)], block=True)
                    return {"ok": False, "step": sid, "approval_required": True, "message": str(exc)}
                except AgentError as exc:
                    errors = [str(exc)]
                    continue

                results = run_validators(step.validators, self.run_dir, self.skill_root)
                failures = [r for r in results if r["status"] == "fail"]
                audit_issues = post.get("audit_issues")
                if sid == "audit":
                    failures = [r for r in failures if r["name"] != "audit_clean"]
                    if audit_issues is None:
                        audit_issues = 0
                if not failures:
                    gate_number = step.gate
                    final = False
                    if sid == "audit":
                        gate_number = 5 if (audit_issues or 0) > 0 else None
                        final = gate_number is None
                    state.complete_step(sid, gate_number=gate_number, final=final)
                    state.set_repair_round(0)
                    self.event_log.append({"event": "step_completed", "step": sid, "detail": f"attempt={attempt + 1}"})
                    succeeded = True
                    executed += 1
                    break
                errors = [f"{r['name']}: {r['detail']}" for r in failures]
                state.bump_repair_round()

            if not succeeded:
                state.fail_step(sid, errors or ["模型未产出合格产物"], block=True)
                self.event_log.append({"event": "repair_exhausted", "step": sid, "detail": "; ".join(errors)[:1000]})
                return {"ok": False, "step": sid, "errors": errors, "blocked": True, "status": state.summary()}

            if state.open_gate_number() is not None:
                break

        return {"ok": True, "status": state.summary(), "awaiting_gate": state.open_gate_number()}

    def _api_messages(self, sid: str, errors: list[str] | None) -> list[dict]:
        state = self.require_state()
        system_text = read_prompt(self.skill_root, "agent/prompts/system.md")
        step_text = read_prompt(self.skill_root, self.workflow.step(sid).prompt)
        context = build_context(
            step_id=sid,
            run_dir=self.run_dir,
            problem_id=state.data.get("problem_id", ""),
            mode=state.data.get("mode", "api"),
            artifact_dirs=self.dirs,
            state_summary=state.summary(),
            extra=self._context_extra(sid),
        )
        user = step_text + "\n\n" + context
        if errors:
            repair_prompt = read_prompt(self.skill_root, "agent/prompts/repair.md")
            user += "\n\n" + render(repair_prompt, {"errors": "\n".join(f"- {e}" for e in errors)})
        return messages_for_step(system_text, user, "")

    def _write_blocks(self, blocks: list[tuple[str, str]]) -> list[str]:
        written = []
        for rel, body in blocks:
            rel = rel.strip().lstrip("/\\")
            if rel.startswith(".state") or rel.startswith("../"):
                raise ContractError(f"禁止写入受保护路径: {rel}")
            path = safe_path(self.run_dir, rel)
            atomic_write_text(path, body.rstrip("\n") + "\n")
            written.append(rel)
        return written

    # ---------- 其他操作 ----------

    def run_audit(self) -> dict:
        return self._post_audit()

    def export_paper(self, fmt: str = "docx", variant: str = "electronic") -> dict:
        from agent.tools import build_web_paper, env_check, md_to_docx, md_to_pdf

        paper = self.run_dir / "论文" / "paper.md"
        if not paper.exists():
            raise ToolError("论文/paper.md 不存在，无法导出")
        if fmt == "md":
            return {"format": "md", "output": paper.as_posix()}
        if fmt == "pdf":
            env_check.require_pdf()
            name = "paper_print.pdf" if variant == "print" else "paper.pdf"
            return md_to_pdf.convert(
                paper, self.run_dir / "论文" / name, variant=variant
            )
        if fmt == "html":
            web_md = self.run_dir / "论文" / "paper_web.md"
            if not web_md.exists():
                raise ToolError("论文/paper_web.md 不存在，无法导出网页稿")
            return build_web_paper.convert(web_md, self.run_dir / "论文" / "paper.html")
        env_check.require_docx()
        return md_to_docx.convert(paper, self.run_dir / "论文" / "paper.docx", fallback=False)

    def check(self, step_id: str | None = None) -> dict:
        return check_artifacts.check_run(self.run_dir, self.skill_root, step_id=step_id)

    def status(self) -> dict:
        state = self.require_state()
        data = state.summary()
        data["run_dir"] = self.run_dir.as_posix()
        data["next_action"] = self._next_action(state)
        return data

    def _next_action(self, state: RunState) -> str:
        if state.data.get("status") == "completed":
            return "运行已完成，可执行 export 导出论文。"
        if state.data.get("status") == "blocked":
            return "运行已阻塞，请查看事件日志与步骤错误后人工介入。"
        gate = state.open_gate_number()
        if gate is not None:
            return f"执行 gate --number {gate} --approve 或 --reject 裁决闸门。"
        sid = state.data.get("current_step")
        if sid:
            return f"执行 prompt --step {sid} 获取提示，完成后 commit --step {sid}。"
        return "无待执行步骤。"

    def artifacts_summary(self) -> dict:
        dirs = self.dirs
        summary = {}
        for key, name in dirs.items():
            root = self.run_dir / name
            files = [p for p in root.rglob("*") if p.is_file()] if root.exists() else []
            summary[key] = {
                "dir": root.as_posix(),
                "files": len(files),
                "bytes": sum(p.stat().st_size for p in files),
            }
        return summary
