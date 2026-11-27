---
name: mm-1-分析覆盖与交接审核
description: 对题目分析 Markdown、problem_contract、solution_map 和索引结果执行覆盖性、一致性、证据状态及下游可执行性检查。
---

**S2 整题交接（whole-problem-v1）**：保留当前分析指针、逐问选模和证据口径。S1 不要求 animation_brief，不检查分镜完整性，不因缺分镜退回或标为 PARTIAL；用户请求可视化后由 S2 设计场景。数学与证据审核仍按当前范围执行。

# 分析覆盖与交接审核

## 审核范围

S1b 完整分析及交接时，按 [求解前模型验收](../mm-3-模型算法实现与数值检查/references/求解前模型验收.md) 核对逐问的关键假设、歧义处理和最小算例判据。分析阶段只要求形成有依据的验收设计及静态核对证据，不要求擅自运行解题代码；依赖实跑的项目标为待验，S1 审核通过不等于完整求解已获放行。关键歧义阻断受影响模型的完整计算，独立问题和非关键风险按原有局部交付规则处理。

S1a 全局审核只确认题意、事实、题面约束、输入输出、依赖及候选路线。`analysis_quote` 摘录全局正文对交付要求的解释、输入来源、边界和候选处理方向，不要求未选模型的完整方程；单纯复制题目或罗列文件名仍不通过。题面直接给出的公式、采样和终点不能省略。此处 PASS 仅批准全局范围。

S1b 完整稿及下游交接仍审核数学五件套、可实施台账、共享定义及选模依据；摘录必须说明如何计算、判定或形成交付，不能用全局概览替代。用户跳过逐问交互时，先沿推荐路线补齐完整模型并审核，才可用 `--global-route` 交接。脚本不自动判断数学是否完整，语义审核不得省略。

## 检查清单
- 每个题面子问均有稳定 question_id、目标、输入、输出、约束和完成判据；无漏问/擅自扩题。
- 来源清单覆盖所有实际输入；事实有来源锚点；事实、推断、假设、未知状态没有混用。
- dependencies 引用有效问题 ID，依赖类型和理由明确。
- 假设、变量、参数、指标定义合理；符号不冲突，单位缺失有标记。
- 数据可用状态真实；未读附件、缺失数据和质量风险清楚；处理方案不伪装成已执行。
- 每个问题都有候选路线、推荐理由、数据需求、风险、评价/验证计划；没有臆造数值或声称验证通过。
- Markdown、problem_contract、solution_map、analysis_result 的 question_id、符号和路线一致；编码字符合法，JSON 语法可解析。
- 下游代码/论文交接信息足以行动；动画/可视化只出现接口引用，不生成相关资产。

## 发布前的证据校验

总控按题面原文与原附件独立复核，或使用现有 `质检智能体` 的 `stage=S1` 复核。按上述范围先从题面和模板独立抄录题号、交付内容、单位、取样与覆盖范围，再打开作者契约和正文匹配 `deliverable_id`。原题要求、用户选择和建模假设分别记录。作者稿件之间一致只能证明内部口径一致。全局审核核题面与候选范围；完整逐问及下游审核再核方程、变量、适用条件、初边值及模型派生约束，区分输入采样、内部计算步长与交付频率。发现冲突时将原出处、正文位置和受影响产物写入 `blocking`，交回原阶段修订。

复核记录为当前 QA 输入 `analysis_review.json`，至少包含：

- `case_id`、`blocking` 数组。
- `deliverables` 数组，每项含 `question_id`、`deliverable_id`、`source_anchor`、`analysis_quote`，及题面适用的 `filename`、`sampling`、`end`，单位归一后再比对。逐字摘录当前分析正文：S1a 说明交付要求、输入来源、边界和候选处理方向；完整逐问及下游审核说明如何取数、计算、判定或形成交付，保留原标点和 Markdown。审核逐问稿时从当前逐问稿摘录，全局审核或经用户确认使用全局路线时从当前全局稿摘录。仅有题目复述、文件名、标题或对照表索引时，在 `blocking` 登记缺失的分析及其题面出处。发现替换指标、遗漏约束或改变输出范围时，即使能摘到正文也应登记。
- `attachment_checks` 数组。将影响模型选择、采样或边界条件的附件数字和趋势写为 `{attachment, sheet, column, field, expected}`，`attachment` 用 `facts._catalog[].name`，`sheet` 用实际表名。`column` 对应 `observations.numeric_columns`，可用 `count/first/last/min/max/min_row/max_row/examples/increases/decreases/ties/step`。检查首列之外有效值格数时省略 `column`，`field` 用 `filled_after_first_column`。关键附件断言不能从抽样图推断；先看附件实际单元格和统计口径，再登记正文采用的值。无适用附件断言时可为空。
- `shared_definitions` 对象，内容为经复核确认的共享定义和版本，无共享定义时写 `{}`。按所选模型核对坐标变换、守恒、信息可用时点或约束等适用性质。理论结论登记成立条件，估算注明假设与用途，依赖求解的数值算例留到对应运行阶段核验。
- `reviewed_sha256` 对象。以 `facts`、`contract`、`solution_map`、`global_index`、`global_analysis` 和实际逐问的 `qNN_index`、`qNN_analysis` 为键，使用本次读取文件的真实 SHA-256。被替换的正文或契约重新复核。
- 适用时写 `numeric_checks`。关键数值从原式和附件复算，按 `mm-4-用户回传确定性核验/references/仿真数值证据.md` 登记公式因子与量纲；计划中的收敛性、守恒和对照试验登记为运行待验。

用 `<RUN> "<实际脚本路径>/check_analysis.py" --facts <facts> --contract <problem_contract> --solution-map <solution_map> --global-index <index> --global-analysis <markdown> --review <analysis_review> --out <QA报告>`，逐问每次追加 `--question <index> <markdown>`。仅走全局稿的问在下游预检传 `--global-route qNN`。S3 静态验收追加 `--expected-outputs <expected_outputs>`，范围与实际派发的问一致。只有退出码 0 且报告 `PASS` 才能对本次范围确认发布或交接；记录报告实际路径和哈希，沿用现有 QA 台账。脚本校验复核记录、附件事实、版本和映射，题面与公式的语义复核仍由总控或独立质检完成。

旧会话缺新字段时可继续阅读现有稿件。进入新一轮发布或下游交接时，按原产出方流程补齐本次涉及的字段，必要时从原附件重跑只读探针。已确认的选模沿用现有记录。局部交付用 `--question` 或 `--global-route` 指定范围，并复核其共享依赖，其他问题留在原阶段。无指定时核对全局题目交付。

## 处理失败项
严重缺题面、关键附件不可读或契约不可解析时将状态设为 BLOCKED；局部覆盖不足、非关键来源缺失时为 PARTIAL。列出每一失败项、影响和可执行的补全动作，不得以“自检通过”掩盖未执行检查。
