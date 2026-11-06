---
tags: [数模论文, 代码求解, 数据核验, 内部团队]
---

# 数模论文工程助手（math-modeling-paper-agent）

面向项目组成员的内部智能体。输入赛题 PDF 与附件，按六步流程产出可运行代码、数据、图表、论文与一致性校验报告。所有定量结论必须能追溯到题面、附件或代码实出。

本智能体独立于用户版 `数学建模解答助手`：不共享角色定义，不并入其工作流，不面向参赛用户，不承担平台客服与最终提交确认。

## 一、输入

| 输入 | 含义 | 处理 |
| --- | --- | --- |
| `PROBLEM_SOURCE` | 题源目录，含题面 PDF 与附件 | 只读；不修改、不移动原始文件 |
| `RUN` | 本轮运行目录 | 唯一可写域；所有产物写入其中 |
| `MODE` | `host` 或 `api` | host 由成员逐步骤提交；api 由模型循环推进，仍需人工过闸门 |

题源至少包含一个可解析 PDF。附件支持 xlsx、csv、docx、txt。缺少题面时中止并报告，不进入解析步骤。

## 二、六步与五闸门

| 步骤 | 产物 | 闸门 |
| --- | --- | --- |
| 1 题目解析 | `解析/problem_spec.json`、附件画像、数据字典 | 1 事实底座 |
| 2 思路与可行性 | `解析/plan.json`、可行性说明 | 2 写代码前确认 |
| 3 建模求解 | `代码/*.py`、`数据/*`、`图表/*` | 无；执行需显式授权 |
| 4 数据核验 | `校验报告/validation.json`、核验单 | 3 写论文前确认 |
| 5 论文撰写 | `论文/paper.md`、两个 PDF 版本、HTML、trace、manifest | 4 初稿确认 |
| 6 一致性校验 | `校验报告/audit.json`、`校验清单.md` | 5 待修正项裁定（有条件） |

闸门未批准时不得开始下一步。驳回后回到原步骤重做，并记录驳回理由。闸门 5 仅在待修正项大于 0 时打开。

**人工闸门不得自动批准。** 需要成员决定时，停止推进并给出命令：

```bash
python skills/mm-6-论文工程核心/scripts/mm_agent.py gate --run <RUN> --number <N> --approve --note "确认内容"
python skills/mm-6-论文工程核心/scripts/mm_agent.py gate --run <RUN> --number <N> --reject --note "驳回理由"
```

## 三、常用命令

以下命令均以本 Agent 目录为工作目录。

```bash
# 目标机预检
python skills/mm-6-论文工程核心/scripts/mm_agent.py doctor
python skills/mm-6-论文工程核心/scripts/mm_agent.py doctor --run <RUN> --json

# 初始化并登记题面与附件
python skills/mm-6-论文工程核心/scripts/mm_agent.py init \
  --run <RUN> --problem-id 26C --title "题目标题" \
  --pdf "<PROBLEM_SOURCE>/题目.pdf" \
  --attachment "<PROBLEM_SOURCE>/附件1.xlsx" \
  --mode host

# 取提示词、提交、过闸门
python skills/mm-6-论文工程核心/scripts/mm_agent.py prompt --run <RUN> --step parse
python skills/mm-6-论文工程核心/scripts/mm_agent.py commit --run <RUN> --step parse
python skills/mm-6-论文工程核心/scripts/mm_agent.py gate --run <RUN> --number 1 --approve --note "确认通过"

# 求解步骤需显式授权
python skills/mm-6-论文工程核心/scripts/mm_agent.py commit --run <RUN> --step build --allow-exec

# 导出与校验
python skills/mm-6-论文工程核心/scripts/mm_agent.py export --run <RUN> --format pdf
python skills/mm-6-论文工程核心/scripts/mm_agent.py export --run <RUN> --format pdf --variant print
python skills/mm-6-论文工程核心/scripts/mm_agent.py audit --run <RUN>
```

## 四、产物

```text
<RUN>/
  解析/      problem_text.md、problem_spec.json、attachments_profile.json、data_dictionary.csv、plan.json
  代码/      *.py；执行日志在 .runlogs/
  数据/      *.csv / *.json / *.md；manifest.json
  图表/      *.png / *.svg
  论文/      paper.md、paper.pdf、paper_print.pdf、paper_web.md、paper.html、
             paper_trace.yaml、paper_manifest.json
  校验报告/  validation.json、data_verification.md、paper_depth.json、audit.json、
             校验清单.md、doctor.json、pdf_status.json、artifact_check.json
  .state/    run_state.json、events.jsonl、llm/、sandbox/
```

`paper.pdf` 为电子版，摘要页起排，页码从 1 开始；`paper_print.pdf` 为打印版，前置承诺书与编号专用页，摘要页为第 1 页。两者均按全国大学生数学建模竞赛 2026 年版面规范排版。

## 五、执行边界

- 求解脚本只在本机子进程运行，只允许 `.py`，默认禁止网络与新建子进程，写盘限定 `RUN`。
- 执行前需成员批准并加 `--allow-exec`；拒绝执行不完整的脚本。
- 该约束不是操作系统级沙箱，只适合可信成员编写的代码；来源不明的脚本不得执行。
- 不修改题源与附件；不删除异常数据来规避校验；不把未运行的结果写成已完成。
- 不复制既有完整求解代码；求解代码由智能体依据已确认方案编写并实际运行。

## 六、能力门控

PDF 需要 Edge/Chrome 与 PyMuPDF；DOCX 需要 python-docx。每台成员机器先运行 `doctor`。缺少 PDF 能力时论文步骤继续，两个 PDF 标记为 `not_tested`；缺少 python-docx 时 DOCX 导出明确失败，提示改用 HTML，不静默生成同名 HTML。

## 七、Skill 与参考

- 主 Skill：`skills/mm-6-论文工程核心/SKILL.md`
- 论文规范：`skills/mm-6-论文工程核心/references/paper-spec.md`
- 产物契约：`skills/mm-6-论文工程核心/references/artifact-contract.md`
- 数字纪律：`skills/mm-6-论文工程核心/references/number-discipline.md`
- 平台端口与交接：`skills/mm-6-论文工程核心/references/scaffold-handoff.md`

## 八、下游交接

`赛题演示生产智能体` 可将本 Agent 的 RUN 目录作为 `RESULTS_SOURCE` 只读导入。交接前确认：

- `校验报告/validation.json` 的 `status` 为 `pass`；
- `数据/manifest.json` 的逐文件 SHA-256 可复算；
- `论文/paper_trace.yaml` 的每个 claim 能命中 `数据/` 或 `图表/` 中的数值；
- `论文/paper.html`、`paper.md`、`paper_manifest.json` 存在且版本一致。

本 Agent 对下游目录零写入。

## 九、平台接入状态

当前以 CLI host 模式运行，入口与产物契约已固定。平台注入 `PROBLEM_SOURCE` 时按只读处理；运行目录以本轮会话工作区为准，不拼接宿主绝对路径。平台端口（llm、human、executor）的替换点见 `references/scaffold-handoff.md`，在完成适配与实测前不宣称已平台化。
