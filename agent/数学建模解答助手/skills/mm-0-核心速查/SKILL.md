---
name: mm-0-核心速查
description: 数学建模助手所有角色读写、执行脚本和交接前的公共速查；按任务读取路径、状态、运行代码路径或清理细节。
---

# 核心速查

## 路径与执行

首步按 [机械事务](references/机械事务.md) 调用 `scripts/stage_bootstrap.py`，复用路径与版本。作者按模式收尾，汇总者调用 `scripts/stage_finalize.py`；选模用 `scripts/merge_selection.py`，不手抄机械台账。

- 只处理本轮 `case_id` 和显式注入材料；定义区只读，子智能体不派发、不发闸门。自然语言用中文。
- 读本轮可读路径；跨会话原样传 `artifact://<versionId>`，读平台展开的 `inputs/...`。引用不是文件路径；`[MISSING: ...]` 或读取失败即报缺件，不猜路径、不扫其他会话。
- 写自身会话 `artifacts/<case_id>/...`，不带 sessionId、宿主根或重复 artifacts。文件工具与 execute 的 cwd 同属自身工作区。既有文件用 edit_file，新文件用 write_file；无 edit_file 时交原产出方修订，不换目录绕过。
- 用文件工具定位本轮 `whole_demo.py` 所在 `MM2_SCRIPTS` 及目标脚本；环境和路径确认一次后复用，不假定环境变量存在，不改 HOME/USERPROFILE。所有尖括号占位符替换为实值。
- `<RUN>`：Windows 为 `<MM2_SCRIPTS>\run.cmd`，POSIX 为 `sh <MM2_SCRIPTS>/run.sh`；外部 Skill 脚本以实际绝对路径作首参数。失败保留原错，不能用内联 Python 重写已有检查绕过失败。依赖只按既有受控权限处理，不擅自安装。
- 禁止对二进制文件调用 read_file：PDF/xlsx/docx 用 probe_inputs.py 的 facts/input_digest，页图用 read_image；其他二进制经脚本定向读取。只读确知的文本，不向上下文返回整份 base64。
- 定位脚本、解释器或跨会话输入失败时查 [路径与执行](references/路径与执行.md)；生成/审核用户运行代码的路径时查 [用户代码路径](references/用户代码路径.md)。facts 路径取实际登记，不能假定在 truth 下。

## 最小输出与交付

- 只生成题面、用户、下游运行和现有验收所需文件；未发布且未被引用的工作件固定路径复用，临时件不登记。不新增重复清单，不统一限制文件数，不删除必需证据或未知存量。
- 旧 YAML 的 artifacts 为逐文件字符串 `<自身会话目录>/artifacts/<case_id>/...`；自身会话目录取实际 AgentStateStore ID，不能作为消费方本地路径。
- 有 submit_result 时，传对象数组 `artifacts=[{"path":"artifacts/<case_id>/实际文件"}]`，path 不带会话前缀；文件须已存在，核对成功回执。全部完成才 complete=true，只有确无交付才传 []。无工具时用旧 YAML 并注明无结构化回执。
- submit_result 只表示 DELIVERED。QA 通过后由合格父会话用真实路径/哈希 verify_artifact（提供时），再 `accept_artifact(refs=[原样引用])`；核对 accepted/total 与逐项 results。作者不自采纳，不能重提产物冒充采纳，缺工具或引用保留待采纳，不虚报 ACCEPTED。
- 只交路径与必要摘要，不粘贴 HTML/JSON 全文。历史文件按原路径读取，不虚报为新路径。

## 回报格式

每轮结束只输出一个块，角色专属附加字段沿用其原契约，不改 stage 枚举：

```yaml
【TASK_RESULT】
status: COMPLETED
stage: INPUT_PARSED
case_id: <父任务注入值>
completed: []
in_progress: []
remaining: []
artifacts: []
missing_artifacts: []
next_action: <具体下一步>
summary: <实际完成与缺项>
resumable: true
```

status 仅 `COMPLETED|PARTIAL|BLOCKED|FAILED`；全部要求达成才 COMPLETED，非关键缺项 PARTIAL，关键缺件或脚本不可用 BLOCKED，失败放弃 FAILED。resumable 用布尔值。计划不写 completed，NOT_TESTED 不算通过。

```text
[进度] 阶段=S1 完成=[输入盘点] 进行中=[模型路线] 剩余=[动画,代码] 下步=等题目解析智能体回报 状态=执行中
[HITL_REQUIRED] 问题=… 选项=… 影响=…
```

进度六字段固定；状态仅 `执行中/部分完成/等待人工/已完成/已阻塞`。只有总控已实际渲染待答表单才写等待人工；等子任务或脚本仍写执行中。子智能体上报 HITL 后结束本轮，等总控决定，不自行选项推进。

总控收尾先用中文讲清实际完成、版本、缺件、等待对象和下一步；纯对话确认给可直接回复的示例，不为收尾增设闸门。后台执行时说明暂不需要用户操作。

遇到逐问状态/重做或交接字段疑问查 [交接与状态](references/交接与状态.md)。阶段 PASS 后先交付，清理不阻塞推进；有清理任务时才查 [交付后清理](references/交付后清理.md)，保护 QA、truth、selftest 和引用证据。
