---
name: mm-0-产物交接协议
description: 数学建模解答助手汇报与交接的唯一权威来源。定义【TASK_RESULT】YAML 块的字段与状态取值、artifacts 会话组相对路径（旧版 YAML）的登记口径、缺件与可续跑语义、[HITL_REQUIRED] 与 [进度] 行的机器契约、以及逐问级台账（`questions/qNN/state.json`）与重做（版本递增 + STALE 打标）口径。所有子智能体（题目解析／分析动画／解题代码／结果接收／论文生成／质检）在 return 前必须遵循本规范。
---

# mm-0-产物交接协议

交接口径的**唯一权威来源**。平台有代码在解析这些字段，**措辞即契约**：改字面值前必须先改平台代码。

## 一、【TASK_RESULT】（return 前必须输出，且只输出一个）

```yaml
【TASK_RESULT】
status: COMPLETED            # COMPLETED | PARTIAL | BLOCKED | FAILED
stage: ANIMATION_READY       # 当前阶段标识：INPUT_PARSED | SCENE_MAPPED | ANIMATION_READY | QA_CHECKED
case_id: <父任务注入的 case_id>
completed: ["输入盘点", "场景映射", "渲染"]
in_progress: []
remaining: ["人工预览确认"]
artifacts:                   # 逐文件登记会话组相对路径（旧版 YAML），见第二节
  - sub-1a2b3c4d/artifacts/<case_id>/animation/01_全局问题分析.html
  - sub-1a2b3c4d/artifacts/<case_id>/animation/quality_report.json
missing_artifacts: []        # 应有而未产出的文件（含原因）
next_action: 用户打开 artifacts/<case_id>/animation/ 首档页面确认交互与移动端显示
summary: 已产出 N 档分档动画，静态验收 0 FAIL，视觉待人工确认
resumable: true
```

- `status` 语义：`COMPLETED` 全部要求达成；`PARTIAL` 有非关键缺项但仍可用（如某档没有真实图表数据，已标示意）；`BLOCKED` 缺关键输入或脚本路径探测失败，无法继续；`FAILED` 试过并放弃（附 `next_action` 说明下一步找谁）。
- **父编排只信 `artifacts`**：平台 `SubagentReportService` 会逐条核对文件是否真实存在（见第二节写法），写错路径等于没交付。
- 禁止把「计划要做」写成 `completed`，禁止把 `NOT_TESTED` 写成通过。

## 二、artifacts 的写法（最易错的一条）

旧版 `【TASK_RESULT】` 的字符串条目使用**会话组相对路径** = **`<自身会话目录>/<会话内相对路径>`**。这里「自身会话目录」指 sessionId；平台先去除这段前缀，再在产出方会话桶内核对。它不是 agent 运行根相对路径，也不是消费方可直接读取的路径：

```yaml
artifacts:
  - sub-1a2b3c4d/artifacts/<case_id>/animation/01_全局问题分析.html  ✅ 自身会话目录打头
  - sub-1a2b3c4d/artifacts/<case_id>/qa/qa_animation.json           ✅
  - animation/01_全局问题分析.html                   ❌ 缺会话目录前缀，平台核不到
  - E:/somewhere/01_全局问题分析.html                 ❌ 绝对路径、且不在运行态根内
```

- 自身会话目录的取法见 `mm-0-路径与会话隔离`（system prompt 的 `AgentStateStore ID:` 行）。
- `<case_id>` 是占位符，回报前必须替换为父任务注入的真实值；写入文件时只用会话内相对路径 `artifacts/<case_id>/...`。历史会话根目录下的旧文件只能按原路径读取，不要在汇报中把它们虚报成新路径。
- 只登记**本次真实产出**；只供自己排查的临时件放 `private`（可省略），不登记交付件。
- 下游不得把此交接标识拼到 agent 运行根，也不得作为自己会话内的路径直接读取。跨会话输入按 `mm-0-路径与会话隔离` 使用平台注入的可读路径或产物引用。

### 当前平台的结构化交付

本轮提供 `submit_result` 时，在结束前调用它，`artifacts` 传对象数组，`path` 使用**本会话内相对路径**，例如 `[{"path":"artifacts/<真实case_id>/analysis/analysis_v1.0.md"}]`；不要带自身会话 ID 前缀。文件必须已经实际写出，工具失败则如实修正，不以一段 YAML 代替成功回执。只有本阶段全部交付完成才设 `complete=true`，否则为 false；只在确无文件交付时传空数组。

成功返回的 `artifact://<versionId>` 是跨会话交接引用，原样放入消费者 task；不得手工生成引用、从前端脱敏文本恢复路径，或把引用直接当文件名。新版结构化提交与旧版 YAML 是两种入口，不能混用对象数组和字符串数组的路径基准。本轮无该工具时仍按上述旧版 YAML 回报，并明确没有结构化交付回执。

## 三、进度行（每轮结束输出一行）

进度行不能代替用户可见的收尾。总控在结束本轮前，先用简短中文说明本轮实际完成内容、当前等待对象及下一步操作。需要对话确认时明确写出待确认的问题号/版本、确认后做什么，以及可直接回复的示例；只有真实存在的待答表单才引导去右栏。不新增收尾专用闸门，不改变下面的状态取值与判定语义。后台子任务仍在执行时说明暂不需要用户操作；缺件则列出需要补充的内容。

```
[进度] 阶段=S3 完成=[输入盘点,场景映射] 进行中=[渲染] 剩余=[验收] 下步=跑 render_animation.py 状态=执行中
```

- 六个字段名固定：`阶段`、`完成`、`进行中`、`剩余`、`下步`、`状态`。
- `状态` 只能取这五个字面值：`执行中` / `部分完成` / `等待人工` / `已完成` / `已阻塞`。平台的停滞看护按这些值判断该不该补醒；改了措辞会导致「该补醒时静默不补醒」。

**`等待人工` 只在「已经渲染出闸门/表单、球真的在用户手里」时才用**（2026-09-29 实测踩坑）：平台把 `状态=等待人工` 字面映射为 `WAIT_HITL`，语义是「等主编闸门」，**永不自动补醒**，并会向用户推送「智能体在等你输入（表单/确认待处理）」。

| 你实际的处境 | 该写 |
|---|---|
| 已输出 `[HITL_REQUIRED]`／已渲染闸门，正在等用户拍板 | `等待人工` |
| 正在等子智能体回报、等脚本跑完、等下一轮模型输出 | **`执行中`**（球在你这，不在用户手里） |
| 阶段性收尾但有非关键缺项 | `部分完成` |

写错成 `等待人工` 的后果：用户会收到一条**指向不存在的表单**的提示（他去会话里找不到任何表单），而平台又判定"球在用户手里"、不再补醒，会话可能就此停住。等子智能体时的正确写法：`下步=等题目解析智能体回报 状态=执行中`。
- 长流程每轮都要给，不要只在最后给一次。

## 四、需要用户决策：`[HITL_REQUIRED]`

子智能体没有 `ui_gate`，遇到需要用户拍板的事（问数无法判定、附件缺失影响图表、脚本路径探测失败、同类错误 3 轮不过）时：

```
[HITL_REQUIRED] 问题=附件3 缺失，问题三的图表没有真实数据 选项=[用示意值并标注, 等你补附件] 影响=问题三整档的图表可信度
```

输出后**结束本轮**，由父编排渲染闸门。不要自己替用户选，也不要在同一条消息里既上报又开始按某个选项推进。

## 五、逐问级台账与重做口径（S1b，2026-10-14 加）

逐问闭环里，**每一问除交付自己的分析产物外，还要写一份问题级台账** `artifacts/<case_id>/questions/qNN/state.json`：

| 字段 | 含义 |
|---|---|
| `question_id` | `q01`、`q02`… |
| `stage` | `QB`（逐问阶段） |
| `status` | `ANALYSIS_INITIAL` / `MODEL_PICKED` / `ANALYSIS_DONE` / `STALE` |
| `question_status` | `PENDING` / `SATISFIED` / `SKIPPED` |
| `revision` | 从 1 起，**每次重做 +1** |
| `selected_model_id` / `selected_model_name` / `selection_source` / `selected_at` | 用户选定模型（P0-3 契约，**下游与站点前端只认这里与 `solution_map` 的对应字段**） |
| `primary_artifacts` | 本问当前版本文件（数组） |
| `supersedes` | 被本版本替代的旧文件（重做时填） |
| `stale_at` / `stale_reason` | 被标 `STALE` 的时间与原因（**记用户原话**） |
| `updated_at` | ISO 时间戳 |

**重做口径（硬）**：平台**没有撤销 API**，所以重做 ＝ **追加新版本 + 旧版在台账里标 `STALE`**。新版本验收前保留旧文件，不原地覆盖。新版本验收通过后，仅当旧文件不再被后续任务引用时，按第七节的明确清单清理；清理收据保留旧文件的路径和哈希，不保留其内容副本。

## 六、禁止事项

- 不伪造结果、不把 `NOT_TESTED` 说成已验证、不把示意数字写成实测结论。
- 不在交接文本里粘贴大段产物内容（HTML/JSON 正文）；只给路径与摘要。
- 不修改已交付的他人产物；重做时生成新版本并把受影响旧产物标 `STALE`。

## 七、阶段通过后自动清理过程产物

已发布产物修订时，保留原文件和版本记录。可独立交付的文件沿用名称主干并递增 `_v<版本>`。论文实际采用润色稿时在版本后追加 `_polished`，同版 Markdown、LaTeX、PDF 使用同一主名。题面指定文件名、源码入口和互相引用的附件沿用契约命名，版本通过所在目录或台账表达。

此步骤是阶段收尾的一部分，不等用户再发清理指令。只清理自身会话本案例的文件，不在浏览器刷新列表时清理、不删除会话、不用递归删目录。

1. **先交付并验收，后清理**：阶段自检/独立质检完成且 QA `status=PASS`、`blocking=[]` 后，总控核对当前交付和所有后续阶段仍引用的文件，向**原产出方会话**发送一次清理任务（复用已有 `agent_send`，不新建清理智能体）。没有独立质检的 S1a/S1b，由总控按现有覆盖与交接审核规范出阶段 QA；不能只凭任务终态写 PASS。QA 失败、缺项、等待人工确认或 PARTIAL 时不清理。
2. QA 需包含真实 `case_id`、`stage`、`revision`，及 `reviewed_artifacts: [{path, sha256}]`。path 用当前关键产物的实际绝对路径，哈希实测；不要为通过清理伪造或补写审核结论。`stage` 使用 `S1a/S1b/S2/S3/S4/S5a/S5b`，逐问可用 `S1b_q01`。现有 QA 无本次版本/哈希时，先复核再生成相应字段，不能拿旧 PASS 清理新文件。
3. 原产出方在案例目录写 `cleanup_<stage>.json`，格式如下（均为**相对案例目录**的路径，下面只是结构示例，文件名按实际填写）：

```json
{
  "case_id": "本题实际case_id",
  "stage": "S3",
  "revision": 2,
  "artifacts": ["code/src/run_qNN_<本问任务名>.py"],
  "dependencies": ["code/lib", "code/requirements.txt", "code/expected_outputs.json"],
  "remove": ["code/process/draft_notes.txt", "code/process/probe.py"]
}
```

`artifacts` 是本阶段当前关键交付，必须被 QA 的实测哈希覆盖；`dependencies` 列全运行/预览/导出依赖、已发布的历史版本及**其它阶段仍引用的文件**（可列依赖目录）。分析保留当前稿和事实/契约/台账；动画保留当前 HTML、引用的脚本/CSS/图片/数据与 scene_map；代码保留入口、所有 import 模块、配置/依赖/运行说明；结果保留核验后的实际数据、图表和证据；论文保留当前框架、MD/LaTeX/PDF、源码 ZIP、引用图表、支撑台账。`remove` 逐文件列出已确认无引用的临时稿、探针、缓存及未发布且不再使用的旧稿；不得笼统按扩展名或目录年龄删。未明确归类的存量文件保留，不把所有未知文件算成垃圾。

4. 按 `mm-0-路径与会话隔离` 探测物化后的 `finalize_stage.py`，在原产出方会话经同一 `<RUN>` 调用：

```text
<RUN> "<脚本实际绝对路径>/finalize_stage.py" --case-dir "artifacts/<真实case_id>" --plan "cleanup_S3.json" --qa "<真实QA绝对路径>"
```

命令在核对通过后**直接清理**，无需第二次确认；可先加 `--dry-run` 检查。QA 不匹配、关键文件哈希变化、保留/删除冲突、路径越界、缺依赖时退出码 2，**不删除任何文件**。执行中磁盘删除失败会返回 PARTIAL 和逐文件错误，可在修复后重试；收据追加每次尝试，不覆盖历史。

5. `_lifecycle/<stage>_r<revision>/` 保留 plan、QA 快照与 `receipt.json`（删除路径、实测哈希和执行状态）。这些是追溯证据，不在主要产物栏展示。`truth/input/uploads/qa/selftest`、核心状态/契约台账始终受保护。仅收据证明实际删除；过滤隐藏不等于磁盘清理。清理失败如实汇报，仍保留已完成的交付，不伪称清理成功。后续 `【TASK_RESULT】artifacts` 只登记保留下来的实际交付及必要证据，不再登记已删除过程文件。
