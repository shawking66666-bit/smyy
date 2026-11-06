# 工作流与状态机

## 1. 步骤定义

工作流由 `agent/workflow.yaml` 定义，运行时按 `index` 顺序执行：

| id | 名称 | 闸门 | 核心产物 |
| --- | --- | --- | --- |
| `parse` | 题目解析 | 1 | problem_spec.json、附件画像、数据字典 |
| `plan` | 思路与可行性 | 2 | plan.json、可行性说明 |
| `build` | 建模求解 | 无 | 代码、数据、图表、执行日志 |
| `verify` | 数据核验 | 3 | validation.json、核验单 |
| `paper` | 论文撰写 | 4 | paper.md、paper_web.md、HTML、PDF 电子版与打印版（宿主能力允许时）、paper_depth.json、pdf_status.json、trace、manifest |
| `audit` | 一致性校验 | 5（有条件） | audit.json、校验清单 |

## 2. 状态

运行状态保存在 `<RUN>/.state/run_state.json`，主要字段：

- `status`：`created` / `active` / `awaiting_gate` / `blocked` / `completed` / `failed`
- `current_step`：当前允许提交的步骤
- `steps.<id>.status`：`pending` / `in_progress` / `awaiting_gate` / `done` / `failed` / `skipped`
- `gates.<n>.status`：`closed` / `open` / `approved` / `rejected`
- `history`：每次状态变更的时间、事件、步骤与说明

所有变更由 `agent/runtime/state.py` 执行，禁止手工编辑状态文件。

## 3. 转移规则

```
pending ──start──> in_progress ──validate pass──> awaiting_gate ──approve──> done
                        │                              │
                        │                              └──reject──> in_progress
                        └──validate fail──> failed ──start──> in_progress

无闸门步骤：in_progress ──validate pass──> done
最后一步且无待修正项：done ──> completed
```

约束：

1. `start_step` 要求 `current_step == step_id` 且没有打开的闸门。
2. `complete_step` 只接受 `in_progress`；有闸门时置为 `awaiting_gate`。
3. 闸门批准后步骤置 `done`，`current_step` 推进到下一步。
4. 闸门驳回后步骤回到 `in_progress`，`current_step` 不变，记录驳回理由。
5. 校验失败时步骤置 `failed`，修复后可重新 `start`；API 模式在修复轮次耗尽后置 `blocked`。
6. 闸门 5 只在 `audit` 的待修正项大于 0 时打开；为 0 时直接 `completed`。

## 4. 闸门语义

| 闸门 | 位置 | 人工确认内容 | 批准后 |
| --- | --- | --- | --- |
| 1 | parse 后 | 问题拆解、常数出处、附件映射、假设符号 | 允许进入 plan |
| 2 | plan 后 | 建模框架、方法选型、可行性、风险、论文结构 | 允许写代码 |
| 3 | verify 后 | 数据量纲、守恒、边界、完整性 | 允许写论文 |
| 4 | paper 后 | 章节结构、来源标注、表图一致性、文风 | 进入 audit |
| 5 | audit 后 | 待修正项的处置决定 | 允许交付 |

批准与驳回都写入 `history` 与 `gates.<n>`；闸门 5 的豁免记录写入 `校验报告/waivers.json`。

## 5. 修复轮次

- Host 模式：commit 失败后步骤为 `failed`，人工修复后再次 commit，不设硬上限。
- API 模式：每个步骤最多 `max_repair_rounds` 次修复；耗尽后置 `blocked`，等待人工介入。
- 修复提示词为 `agent/prompts/repair.md`，附带校验器错误列表。
- 修复只针对当前步骤，不得跳步或提前写后续步骤产物。

## 6. 恢复

- `status` 读取状态文件并给出下一步动作。
- 进程中断不会丢失已完成的步骤；重新执行 `prompt` 或 `run` 从 `current_step` 继续。
- `.state/events.jsonl` 记录所有事件，可用于复盘与外部系统接管。

## 7. 确定性后处理

以下产物由运行时生成，避免模型自由发挥：

| 步骤 | 后处理 |
| --- | --- |
| parse | 提取 PDF、生成附件画像与空画像兜底 |
| build | 校验脚本哈希、执行待运行脚本、生成数据/图表清单 |
| verify | 生成产物契约检查报告 |
| paper | 运行数字审计与深度评分、生成单文件网页稿；具备浏览器与 PyMuPDF 时按官方格式生成 `paper.pdf` 与 `paper_print.pdf`，否则两者都标记为 `not_tested` 并写 `pdf_status.json`；回填 manifest 的 number_audit/depth/pdf/pdf_print/html |
| audit | 生成 audit.json 与校验清单，合并产物检查与深度评分 |

模型负责需要判断的产物（spec、plan、代码、核验单、论文），工具负责可机械验证的部分。
