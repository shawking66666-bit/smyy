"""六步状态机与闸门裁决。

状态只通过本模块变更，保证：
- 未批准闸门时下一步不能开始；
- 驳回闸门后回到原步骤重做；
- 每次变更都写入 history，可恢复、可审计。
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .artifacts import now_iso, read_json, atomic_write_json
from .errors import StateError


class RunState:
    def __init__(
        self,
        data: dict,
        path: str | Path | None,
        step_ids: list[str],
        gate_map: dict[str, int | None],
    ):
        self.data = data
        self.path = Path(path) if path else None
        self.step_ids = list(step_ids)
        self.gate_map = dict(gate_map)
        self._normalize()

    # ---------- 构造与加载 ----------

    @classmethod
    def create(
        cls,
        *,
        run_id: str,
        problem_id: str,
        title: str,
        run_dir: str | Path,
        mode: str,
        step_ids: list[str],
        gate_map: dict[str, int | None],
        inputs: dict,
        config: dict | None = None,
        max_repair_rounds: int = 2,
        path: str | Path | None = None,
    ) -> "RunState":
        if not step_ids:
            raise StateError("工作流未定义步骤")
        stamp = now_iso()
        data = {
            "schema_version": "1.0",
            "run_id": run_id,
            "problem_id": problem_id,
            "title": title,
            "run_dir": str(Path(run_dir).resolve()),
            "mode": mode,
            "status": "created",
            "current_step": step_ids[0],
            "inputs": inputs,
            "steps": {
                sid: {
                    "status": "pending",
                    "attempts": 0,
                    "started_at": None,
                    "finished_at": None,
                    "notes": "",
                    "last_errors": [],
                }
                for sid in step_ids
            },
            "gates": {
                str(n): {"status": "closed", "opened_at": None, "decided_at": None, "note": "", "decided_by": "", "waivers": []}
                for n in sorted({g for g in gate_map.values() if g is not None})
            },
            "repair": {"round": 0, "max_rounds": max_repair_rounds},
            "config": config or {},
            "history": [{"at": stamp, "event": "created", "step": step_ids[0], "detail": f"problem_id={problem_id}"}],
            "created_at": stamp,
            "updated_at": stamp,
        }
        state = cls(data, path, step_ids, gate_map)
        state.save()
        return state

    @classmethod
    def load(
        cls,
        path: str | Path,
        step_ids: list[str],
        gate_map: dict[str, int | None],
    ) -> "RunState":
        data = read_json(path)
        return cls(data, path, step_ids, gate_map)

    def _normalize(self) -> None:
        """兼容旧状态：补齐缺失步骤与闸门，校正非法 current_step。"""
        for sid in self.step_ids:
            self.data.setdefault("steps", {}).setdefault(
                sid,
                {"status": "pending", "attempts": 0, "started_at": None, "finished_at": None, "notes": "", "last_errors": []},
            )
        for n in {g for g in self.gate_map.values() if g is not None}:
            self.data.setdefault("gates", {}).setdefault(
                str(n), {"status": "closed", "opened_at": None, "decided_at": None, "note": "", "decided_by": "", "waivers": []}
            )
        self.data.setdefault("repair", {"round": 0, "max_rounds": 2})
        self.data.setdefault("history", [])
        if self.data.get("current_step") not in self.step_ids and self.data.get("status") != "completed":
            self.data["current_step"] = self._first_unfinished()

    # ---------- 查询 ----------

    def step(self, step_id: str) -> dict:
        if step_id not in self.data["steps"]:
            raise StateError(f"未知步骤: {step_id}")
        return self.data["steps"][step_id]

    def gate(self, number: int) -> dict:
        key = str(number)
        if key not in self.data["gates"]:
            raise StateError(f"未定义闸门: {number}")
        return self.data["gates"][key]

    def open_gate_number(self) -> int | None:
        for number, gate in self.data["gates"].items():
            if gate.get("status") == "open":
                return int(number)
        return None

    def _first_unfinished(self) -> str | None:
        for sid in self.step_ids:
            if self.step(sid).get("status") not in ("done", "skipped"):
                return sid
        return None

    def _next_step(self, step_id: str) -> str | None:
        idx = self.step_ids.index(step_id)
        return self.step_ids[idx + 1] if idx + 1 < len(self.step_ids) else None

    def _is_last(self, step_id: str) -> bool:
        return step_id == self.step_ids[-1]

    # ---------- 变更 ----------

    def start_step(self, step_id: str) -> None:
        if self.data.get("status") in ("completed", "blocked"):
            raise StateError(f"运行状态为 {self.data['status']}，不能开始新步骤")
        if self.open_gate_number() is not None:
            raise StateError(f"闸门 {self.open_gate_number()} 尚未裁决，不能开始 {step_id}")
        if self.data.get("current_step") != step_id:
            raise StateError(f"当前步骤是 {self.data.get('current_step')}，不能开始 {step_id}")
        step = self.step(step_id)
        if step.get("status") not in ("pending", "in_progress", "failed", "awaiting_gate"):
            raise StateError(f"步骤 {step_id} 状态为 {step.get('status')}，不能开始")
        if step.get("status") == "awaiting_gate":
            raise StateError(f"步骤 {step_id} 正在等待闸门裁决")
        step["status"] = "in_progress"
        step["attempts"] = int(step.get("attempts", 0)) + 1
        step["started_at"] = step.get("started_at") or now_iso()
        step["finished_at"] = None
        step["last_errors"] = []
        self.data["status"] = "active"
        self._record("step_started", step_id, f"attempt={step['attempts']}")
        self.save()

    def complete_step(
        self,
        step_id: str,
        *,
        gate_number: int | None = None,
        final: bool = False,
        notes: str = "",
    ) -> None:
        step = self.step(step_id)
        if step.get("status") != "in_progress":
            raise StateError(f"步骤 {step_id} 不在进行中，不能完成")
        step["finished_at"] = now_iso()
        if notes:
            step["notes"] = notes

        if gate_number is not None:
            step["status"] = "awaiting_gate"
            gate = self.gate(gate_number)
            if gate.get("status") == "open":
                raise StateError(f"闸门 {gate_number} 已经打开")
            gate.update({"status": "open", "opened_at": now_iso(), "decided_at": None, "note": "", "decided_by": "", "waivers": []})
            self.data["status"] = "awaiting_gate"
            self._record("gate_opened", step_id, f"gate={gate_number}")
        else:
            step["status"] = "done"
            if final or self._is_last(step_id):
                self.data["status"] = "completed"
                self.data["current_step"] = None
                self._record("run_completed", step_id, notes or "all steps done")
            else:
                nxt = self._next_step(step_id)
                self.data["current_step"] = nxt
                self.data["status"] = "active"
                self._record("step_done", step_id, f"next={nxt}")
        self.save()

    def fail_step(self, step_id: str, errors: list[str], *, block: bool = False) -> None:
        step = self.step(step_id)
        if step.get("status") != "in_progress":
            raise StateError(f"步骤 {step_id} 不在进行中，不能标记失败")
        step["status"] = "failed"
        step["finished_at"] = now_iso()
        step["last_errors"] = list(errors)[:50]
        if block:
            self.data["status"] = "blocked"
        else:
            self.data["status"] = "active"
            self.data["current_step"] = step_id
        self._record("step_failed", step_id, f"errors={len(errors)}")
        self.save()

    def decide_gate(self, number: int, *, approve: bool, note: str = "", decided_by: str = "", waivers: list[str] | None = None) -> None:
        gate = self.gate(number)
        if gate.get("status") != "open":
            raise StateError(f"闸门 {number} 未打开，不能裁决")
        step_id = self._step_for_gate(number)
        step = self.step(step_id)
        gate["decided_at"] = now_iso()
        gate["note"] = note
        gate["decided_by"] = decided_by
        gate["waivers"] = waivers or []
        if approve:
            gate["status"] = "approved"
            step["status"] = "done"
            step["finished_at"] = step.get("finished_at") or now_iso()
            if self._is_last(step_id):
                self.data["status"] = "completed"
                self.data["current_step"] = None
                self._record("gate_approved", step_id, f"gate={number}; run completed")
            else:
                nxt = self._next_step(step_id)
                self.data["current_step"] = nxt
                self.data["status"] = "active"
                self._record("gate_approved", step_id, f"gate={number}; next={nxt}")
        else:
            gate["status"] = "rejected"
            step["status"] = "in_progress"
            step["finished_at"] = None
            self.data["current_step"] = step_id
            self.data["status"] = "active"
            self._record("gate_rejected", step_id, f"gate={number}; note={note}")
        self.save()

    def _step_for_gate(self, number: int) -> str:
        for sid, gate_number in self.gate_map.items():
            if gate_number == number:
                return sid
        raise StateError(f"闸门 {number} 未绑定步骤")

    def set_repair_round(self, value: int) -> None:
        self.data.setdefault("repair", {})["round"] = max(0, int(value))
        self.save()

    def bump_repair_round(self) -> int:
        repair = self.data.setdefault("repair", {"round": 0, "max_rounds": 2})
        repair["round"] = int(repair.get("round", 0)) + 1
        self.save()
        return repair["round"]

    def _record(self, event: str, step_id: str | None, detail: str = "") -> None:
        self.data.setdefault("history", []).append({
            "at": now_iso(),
            "event": event,
            "step": step_id,
            "detail": detail,
        })
        self.data["history"] = self.data["history"][-500:]

    def save(self) -> None:
        self.data["updated_at"] = now_iso()
        if self.path:
            atomic_write_json(self.path, self.data)

    # ---------- 展示 ----------

    def summary(self) -> dict:
        return {
            "run_id": self.data.get("run_id"),
            "problem_id": self.data.get("problem_id"),
            "title": self.data.get("title"),
            "mode": self.data.get("mode"),
            "status": self.data.get("status"),
            "current_step": self.data.get("current_step"),
            "open_gate": self.open_gate_number(),
            "steps": {
                sid: {
                    "status": self.step(sid).get("status"),
                    "attempts": self.step(sid).get("attempts"),
                    "gate": self.gate_map.get(sid),
                }
                for sid in self.step_ids
            },
            "repair": self.data.get("repair"),
        }

    def summary_text(self) -> str:
        labels = {
            "pending": "待开始",
            "in_progress": "进行中",
            "awaiting_gate": "待闸门",
            "done": "已完成",
            "failed": "失败",
            "skipped": "跳过",
        }
        icons = {"completed": "已完成", "awaiting_gate": "等待闸门", "active": "进行中", "blocked": "阻塞", "created": "已创建", "failed": "失败"}
        lines = [
            f"运行 {self.data.get('run_id')} · {self.data.get('problem_id')} · {self.data.get('title', '')}",
            f"状态: {icons.get(self.data.get('status'), self.data.get('status'))}    当前步骤: {self.data.get('current_step')}",
            "-" * 56,
        ]
        for sid in self.step_ids:
            step = self.step(sid)
            gate = self.gate_map.get(sid)
            gate_text = f"  [闸门{gate}]" if gate else ""
            lines.append(f"  {sid:<8} {labels.get(step.get('status'), step.get('status')):<6} 尝试 {step.get('attempts')} 次{gate_text}")
        open_gate = self.open_gate_number()
        if open_gate is not None:
            gate = self.gate(open_gate)
            lines.append("-" * 56)
            lines.append(f"待裁决闸门 {open_gate}: {gate.get('note', '') or '等待人工确认'}")
        return "\n".join(lines)
