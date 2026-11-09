"""工作流定义加载与查询。"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from .config import load_yaml
from .errors import ConfigError


@dataclass
class StepSpec:
    id: str
    index: int
    name: str
    goal: str = ""
    gate: int | None = None
    prompt: str = ""
    outputs: list = field(default_factory=list)
    validators: list = field(default_factory=list)
    tools: list = field(default_factory=list)
    inputs: list = field(default_factory=list)
    execution: dict = field(default_factory=dict)

    def output_paths(self) -> list[str]:
        return [o.get("path", "") for o in self.outputs if o.get("path")]


@dataclass
class Workflow:
    id: str
    name: str
    version: str
    steps: list[StepSpec]
    gates: list[dict]
    artifact_dirs: dict
    principles: list[str]
    raw: dict

    @property
    def step_ids(self) -> list[str]:
        return [s.id for s in self.steps]

    @property
    def gate_map(self) -> dict[str, int | None]:
        return {s.id: s.gate for s in self.steps}

    def step(self, step_id: str) -> StepSpec:
        for item in self.steps:
            if item.id == step_id:
                return item
        raise ConfigError(f"工作流中不存在步骤: {step_id}")

    def gate(self, number: int) -> dict:
        for item in self.gates:
            if int(item.get("number", -1)) == int(number):
                return item
        raise ConfigError(f"工作流中不存在闸门: {number}")


def load_workflow(skill_root: str | Path) -> Workflow:
    skill_root = Path(skill_root)
    data = load_yaml(skill_root / "agent" / "workflow.yaml")
    steps = [
        StepSpec(
            id=item["id"],
            index=int(item.get("index", idx + 1)),
            name=item.get("name", item["id"]),
            goal=item.get("goal", ""),
            gate=item.get("gate"),
            prompt=item.get("prompt", ""),
            outputs=item.get("outputs", []) or [],
            validators=item.get("validators", []) or [],
            tools=item.get("tools", []) or [],
            inputs=item.get("inputs", []) or [],
            execution=item.get("execution", {}) or {},
        )
        for idx, item in enumerate(data.get("steps", []))
    ]
    if not steps:
        raise ConfigError("workflow.yaml 未定义任何步骤")
    return Workflow(
        id=data.get("id", "mm-six-step"),
        name=data.get("name", "数模论文代码六步工作流"),
        version=data.get("version", "0.1.0"),
        steps=steps,
        gates=data.get("gates", []) or [],
        artifact_dirs=data.get("artifact_dirs", {}) or {},
        principles=data.get("principles", []) or [],
        raw=data,
    )
