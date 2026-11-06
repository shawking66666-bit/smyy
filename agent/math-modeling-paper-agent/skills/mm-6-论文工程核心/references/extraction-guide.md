# 提取为独立智能体

> 状态：`prepared-not-merged`。本文描述**未来**合并阶段的技术步骤，当前未修改脚手架。接入边界、端口契约与验收清单以 `references/scaffold-handoff.md` 为准。目标是**独立的内部团队 Agent**，不并入用户版「数学建模解答助手」，也不继承其“禁止执行代码”和 DOCX 主产物口径。

本技能按「适配层 + 核心层」组织。适配层服务 Qoder，核心层可在脚手架中独立运行。合并时不需要复制提示词、状态机或校验逻辑，只需接入端口。

## 1. 分层

| 层 | 目录 | 职责 | 脚手架处理 |
| --- | --- | --- | --- |
| 适配 | `SKILL.md`、`scripts/`、`skill.yaml` | 触发描述、CLI 薄壳、Qoder 元数据 | 删除或替换 |
| 核心 | `agent/` | 工作流、状态机、提示词、Schema、运行时、工具 | 原样保留 |
| 资产 | `assets/` | 模板、范例 | 按需保留 |
| 文档 | `references/` | 规范说明 | 可保留 |

`agent/manifest.yaml` 已声明：

```yaml
adapters:
  scaffold:
    keep: ["agent/", "assets/"]
    replace: ["runtime.llm", "runtime.cli human channel"]
    entrypoint: agent/runtime/orchestrator.py
```

## 2. 合并步骤

### 2.1 复制核心

目标 Agent 使用独立目录，不与用户版共用角色定义：

```bash
AGENT=<SCAFFOLD>/agents/数模论文工程助手/skills/mm-6-论文工程核心
cp -r skills/math-modeling-paper-agent/agent "$AGENT/agent"
cp -r skills/math-modeling-paper-agent/assets "$AGENT/assets"
cp -r skills/math-modeling-paper-agent/references "$AGENT/references"
```

保持 `agent/` 内部相对路径与目录名不变；`SKILL_ROOT` 由 `agent/runtime/config.py` 以 `parents[2]` 计算，再拼 `agent/manifest.yaml`，因此 `agent/` 必须直接位于 Skill 根目录下，不能改名，也不能再嵌套一层。

### 2.2 接入 LLM 端口

默认实现调用 `{base_url}/chat/completions`。脚手架若已有网关，传入自定义客户端：

```python
from agent.runtime.orchestrator import Orchestrator

class ScaffoldLLM:
    def chat(self, messages, *, json_mode=None):
        result = scaffold.llm.complete(
            model="planner",
            messages=messages,
            response_format="json_object" if json_mode else None,
        )
        return result.text

orch = Orchestrator(
    run_dir,
    llm_client=ScaffoldLLM(),
    allow_exec=True,  # 仅限 internal-team 档位；用户版助手必须为 False
)
orch.api_run()
```

端口契约：

- 输入：`messages: list[dict]`，元素含 `role` 与 `content`；
- 可选：`json_mode: bool`；
- 输出：`str`，即模型回复正文；
- 失败：抛出异常，编排器按 `max_repair_rounds` 处理。

### 2.3 接入人工闸门

核心层不假设具体 UI。闸门打开后，`run_state.json` 的 `gates.<n>.status` 为 `open`，`status` 为 `awaiting_gate`。脚手架有两种接法：

**方式 A：外部裁决**

```python
result = orch.api_run()          # 遇到闸门返回 awaiting_gate
if result.get("awaiting_gate"):
    number = result["awaiting_gate"]
    checklist = orch.workflow.gate(number).get("checklist", [])
    decision = await ui.ask_gate(number, checklist)
    orch.decide_gate(number, approve=decision.approved, note=decision.note,
                     decided_by=decision.user, waivers=decision.waivers)
    orch.api_run()
```

**方式 B：回调阻塞**

包装 `decide_gate`，在打开闸门时同步等待消息队列或 WebSocket 事件，再调用原方法。不要在核心层轮询状态文件。

闸门批准与驳回都必须留痕：`decided_by`、`note`、时间写入 `history`。

### 2.4 接入文件系统

默认写入运行目录。脚手架若使用对象存储：

- 实现一个与 `agent/runtime/artifacts.py` 同签名的适配器，或在运行前后做同步；
- 保留 `数据/manifest.json` 的 SHA256 语义，否则 `artifact_manifest_valid` 失效；
- 执行脚本要求本地文件，远程运行需替换 `agent/tools/run_python.py`，但必须保持 `shell=False`、超时、仅 `.py`、运行目录限制，以及写盘/网络/子进程策略。

### 2.5 接入执行端口

`agent/tools/run_python.py` 使用本机 `subprocess`。容器化时替换为任务提交：

```python
def run_script(script, run_dir, args=None, timeout=600, log_dir=None,
               allow_network=False, allow_subprocess=False, memory_mb=None):
    # 上传 run_dir，提交任务，等待，拉回产物
    # 返回值保持 {"ok": bool, "exit_code": int, "blocked": bool,
    #             "containment": dict, "violations": list, "log_path": str, ...}
    ...
```

无论实现如何，必须满足：

1. 只执行本次运行目录内的 `.py`；
2. 不经过 shell 拼接；
3. 有超时与输出上限；
4. 日志落盘，失败可诊断；拦截报告与执行日志分开；
5. 默认禁止网络与新建进程，写盘限定运行目录，清除密钥类环境变量；
6. 执行前获得人工或策略授权。

本机实现用 `sys.addaudithook` 做约束，不是操作系统级沙箱；容器化实现应使用只读挂载、网络策略与独立用户。

## 3. 入口与调用面

`Orchestrator` 的公开方法：

| 方法 | 用途 |
| --- | --- |
| `init_run(...)` | 建立运行目录与初始状态 |
| `load()` | 从磁盘恢复状态 |
| `prepare_inputs(soft=False)` | 提取 PDF、画像附件（init 已自动调用） |
| `prompt_pack(step_id)` | 生成 Host 模式提示词 |
| `commit(step_id, allow_exec=...)` | 提交产物、后处理、校验、开闸或推进 |
| `decide_gate(number, approve=..., ...)` | 闸门裁决 |
| `api_run(until=None, allow_exec=False, max_steps=20)` | API 模式自动编排 |
| `run_audit()` | 生成一致性校验报告 |
| `export_paper(fmt="docx")` | 导出论文，`fmt` 支持 pdf / html / docx / md |
| `check(step_id=None)` | 产物契约检查 |
| `status()` | 结构化状态 |

CLI 只是这些方法的参数解析与打印，删除 CLI 不影响核心能力。

## 4. 状态与并发

- 一个运行目录对应一个 `run_state.json`，不支持同一目录并发写；
- 脚手架可用 `run_id` 做分布式锁；
- 中断后调用 `load()` 恢复，`current_step` 决定从哪继续；
- `.state/events.jsonl` 是追加日志，可用于审计与断点回放；
- 不要手工编辑状态文件；需要修复时通过 `fail_step` + `start_step` 或重新初始化。

## 5. 数据契约

核心层依赖以下文件，脚手架迁移存储时必须保留相对路径：

```
<RUN>/.state/run_state.json
<RUN>/.state/events.jsonl
<RUN>/解析/problem_spec.json
<RUN>/解析/plan.json
<RUN>/数据/manifest.json
<RUN>/校验报告/validation.json
<RUN>/校验报告/paper_depth.json
<RUN>/论文/paper.md
<RUN>/论文/paper.pdf
<RUN>/论文/paper_print.pdf
<RUN>/论文/paper_web.md
<RUN>/论文/paper.html
<RUN>/论文/paper_trace.yaml
<RUN>/论文/paper_manifest.json
<RUN>/校验报告/audit.json
```

JSON Schema 位于 `agent/schemas/`，可用于脚手架侧校验与表单生成。

## 6. 最小化裁剪

若脚手架只需要「解析 → 计划 → 代码」：

1. 修改 `agent/workflow.yaml`，删除 `verify`、`paper`、`audit` 步骤及其闸门；
2. 保留 `agent/prompts/step1_parse.md`、`step2_plan.md`、`step3_build.md`；
3. `step_ids` 与 `gate_map` 会自动按工作流生成，无需改代码；
4. 数字审计与论文导出可保留，作为后续扩展。

若只做「论文数字审计」：直接调用 `agent/tools/validate_numbers.py` 的 `audit_paper(run_dir)`，不启动编排器。

## 7. 版本与兼容

- `agent/manifest.yaml` 的 `api_version: mm-agent/1` 标识契约版本；
- Schema 字段只增不改，新增字段必须可选；
- 状态机事件类型变更需升 `api_version`；
- 脚手架应记录所用核心版本，便于复现。

## 8. 验收清单

- [ ] 核心目录可独立导入，无 Qoder 专有依赖；
- [ ] `llm_client` 注入后 `api_run` 可完成至少一个步骤；
- [ ] 闸门由外部裁决，批准与驳回都能推进/回退；
- [ ] 脚本执行仍受目录、扩展名、超时限制，并保留写盘/网络/子进程策略；
- [ ] 产物 manifest 的 SHA256 可验证；
- [ ] 中断后 `load()` 能恢复到正确步骤；
- [ ] `mock` 在脚手架环境中跑通全流程。
