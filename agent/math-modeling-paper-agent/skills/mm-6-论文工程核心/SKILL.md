---
name: math-modeling-paper-agent
description: "项目组内部使用的数模论文工程工作台，不面向参赛用户。读取赛题 PDF 与附件，按题目解析、思路与可行性、建模求解、数据核验、论文撰写、一致性校验六步推进，在五个关键节点暂停等待成员确认；允许在运行目录内实跑求解代码，所有论文数字必须来自题面引文、附件数据或代码实算导出，可通过 trace 逐数追溯。论文步骤产出单文件网页稿，PDF 按全国大学生数学建模竞赛 2026 版式生成电子版与打印版，视宿主浏览器与 PyMuPDF 能力启用；执行前用 doctor 预检。适用于团队承接的 CUMCM、MathorCup、统计建模等需要代码、数据与论文一并归档的赛题。"
---

# 数模论文工程工作台（团队内部版）

## 用途

把赛题 PDF 与附件转换为三份互相印证的团队资产：

1. 可运行的 Python 求解代码，以及代码导出的数据表与图表；
2. 一篇所有定量结论都能追溯到代码导出物的数模论文；
3. 一套可复查的运行记录，包括状态、事件日志、数字溯源与一致性校验报告。

核心原则是「代码先行、论文引用」。论文不重算，只引用已核验的产物。

## 使用对象

本智能体服务项目组成员：建模、算法、写作与评审人员。它**不面向参赛用户**，不承担平台客服、提交入口或最终交付确认。

与脚手架用户版「数学建模解答助手」的区别、团队内使用规范与不可互相继承的规则，见 `references/team-agent.md`。一句话概括：

| 项目 | 团队版（本智能体） | 用户版（脚手架助手） |
| --- | --- | --- |
| 对象 | 项目组成员 | 参赛用户 |
| 执行 | 允许本地实跑，成员核验 | 不执行，结果由用户回传 |
| 主产物 | 单文件 HTML + PDF（有能力时）+ 代码数据 | Markdown + DOCX |
| 闸门 | CLI 显式批准 | `ui_gate` / `ui_form_advanced` |

## 何时使用

- 需要从赛题与附件开始，完整产出求解代码、数据、图表与论文。
- 已有论文草稿，需要检查数字是否都有出处。
- 需要把数模交付流程固化为可复用的智能体或脚手架节点。

不适用于：单纯润色论文、无需代码的纯文献综述、没有附件的即兴问答。

## 六步与五闸门

| 步骤 | 产物 | 闸门 |
| --- | --- | --- |
| 1 题目解析 | `解析/problem_spec.json`、附件画像、数据字典 | 1 事实底座 |
| 2 思路与可行性 | `解析/plan.json`、可行性说明 | 2 写代码前确认 |
| 3 建模求解 | `代码/*.py`、`数据/*`、`图表/*` | 无（执行需授权） |
| 4 数据核验 | `校验报告/validation.json`、核验单 | 3 写论文前确认 |
| 5 论文撰写 | `论文/paper.md`、`paper_web.md`、`paper.html`、`paper_trace.yaml`、`paper_manifest.json`；`paper.pdf`（电子版）与 `paper_print.pdf`（打印版）在宿主具备浏览器与 PyMuPDF 时生成；`校验报告/paper_depth.json`、`pdf_status.json` | 4 初稿确认 |
| 6 一致性校验 | `校验报告/audit.json`、`校验清单.md` | 5 待修正项裁定（有条件） |

闸门未批准时不能开始下一步；驳回后回到原步骤重做。闸门 5 仅在待修正项大于 0 时打开。

PDF 与 DOCX 是**按宿主能力生成**的产物：PDF 需要 Edge/Chrome 与 PyMuPDF，DOCX 需要 python-docx。缺失时 `doctor` 报 `degraded`，论文步骤仍可完成，但 `论文/paper.pdf` 与 `paper_print.pdf` 会同时标记为 `not_tested`，`export --format docx` 会明确失败而不是静默改写成 HTML。

### 论文版式

PDF 按全国大学生数学建模竞赛 2026 年规范排版，提供两个版本：

| 版本 | 文件 | 结构 | 页码 |
| --- | --- | --- | --- |
| 电子版 | `论文/paper.pdf` | 摘要页起，不含承诺书与编号专用页 | 摘要页为第 1 页，页脚居中阿拉伯数字 |
| 打印版 | `论文/paper_print.pdf` | 承诺书、编号专用页、摘要页、正文 | 前两页不编号，摘要页为第 1 页 |

共同规则：A4 白纸，上、下、左、右边距不小于 25 mm，左侧装订；摘要单独成页，原则上不超过 1 页，不附英文翻译；正文不设目录，不超过 30 页；附录另起一页，页数不限；参考文献采用科技文献标准格式；全文不得出现参赛者、学校或赛区信息。字体与行距由本实现统一为正文宋体 12 pt、1.5 倍行距，标题黑体。

## 快速开始（Host 模式）

在 Qoder 中加载本技能后，按以下顺序执行。`<RUN>` 为运行目录，例如 `artifacts/26C题`。

```bash
# 0. 目标机预检：依赖、PDF/DOCX 能力、写权限
python scripts/mm_agent.py doctor
python scripts/mm_agent.py doctor --run <RUN> --json

# 1. 初始化，登记题面与附件
python scripts/mm_agent.py init \
  --run <RUN> --problem-id 26C --title "题目标题" \
  --pdf "题目/C题.pdf" \
  --attachment "题目/附件/附件1.xlsx" \
  --mode host

# 2. 获取当前步骤提示词
python scripts/mm_agent.py prompt --run <RUN> --step parse

# 3. 按提示词写产物，然后提交校验
python scripts/mm_agent.py commit --run <RUN> --step parse

# 4. 裁决闸门
python scripts/mm_agent.py gate --run <RUN> --number 1 --approve --note "确认通过"

# 5. 重复 prompt → 写产物 → commit → gate，直到 audit
# 6. 导出论文
python scripts/mm_agent.py export --run <RUN> --format pdf                    # 电子版
python scripts/mm_agent.py export --run <RUN> --format pdf --variant print    # 打印版
python scripts/mm_agent.py export --run <RUN> --format docx
python scripts/mm_agent.py export --run <RUN> --format html
```

`export --format docx` 在缺少 python-docx 时直接报错，并提示改用 `--format html`；不会生成同名 HTML 冒充 DOCX。`--format pdf` 在缺少浏览器或 PyMuPDF 时同样直接报错，可先运行 `doctor` 确认。论文步骤提交时两个 PDF 版本会一并生成，`export` 用于论文修改后的单独重排。

步骤 3 的脚本执行需要显式授权：

```bash
python scripts/mm_agent.py commit --run <RUN> --step build --allow-exec
```

## 常用命令

```bash
python scripts/mm_agent.py doctor   --run <RUN> --json   # 依赖、PDF/DOCX 能力与写权限
python scripts/mm_agent.py status   --run <RUN>          # 查看步骤、闸门与文件数
python scripts/mm_agent.py validate --run <RUN>          # 数字溯源校验
python scripts/mm_agent.py check    --run <RUN>          # 产物契约检查
python scripts/mm_agent.py extract  --run <RUN>          # 重新提取题面与附件画像
python scripts/mm_agent.py audit    --run <RUN>          # 生成一致性校验报告
python scripts/mm_agent.py mock     --run <RUN> --approve-gates   # 无模型自测全流程
```

`doctor` 的 `status` 为 `ready`、`degraded` 或 `blocked`；加 `--strict` 时 `degraded` 也返回非零。报告写入 `校验报告/doctor.json`，不安装任何依赖。

## 产物契约

```
<RUN>/
  解析/      problem_text.md, problem_spec.json, attachments_profile.json,
             data_dictionary.csv, plan.json
  代码/      *.py；执行日志在 .runlogs/
  数据/      *.csv / *.json / *.md；manifest.json 由工具生成
  图表/      *.png / *.svg
  论文/      paper.md, paper.pdf（电子版，可选）, paper_print.pdf（打印版，可选）,
             paper_web.md, paper.html, paper_trace.yaml, paper_manifest.json
  校验报告/  validation.json, data_verification.md, audit.json, 校验清单.md,
             doctor.json, pdf_status.json, artifact_check.json
  .state/    run_state.json, events.jsonl, llm/, sandbox/
```

数据结构以 `agent/schemas/` 下的 JSON Schema 为准。产物不完整或类型不符时，commit 会拒绝推进。可复制的空白模板位于 `assets/templates/`。

## 数字纪律

| 通道 | 来源 | 要求 |
| --- | --- | --- |
| 引文 | 题面常数与约束 | 在 `problem_spec.constants` 标注出处 |
| 数据 | 附件原始数据 | 由代码读取，注明附件与字段 |
| 推导 | 代码实算导出 | 在 `paper_trace.yaml` 声明 source 与 locator |

校验器会扫描论文正文，排除年份、日期、章节号、表图号、列表编号与参考文献编号；其余数字必须命中注册表。未命中的数字列为待修正项，不得通过删数字规避。

## 接入模型（API 模式）

本技能默认使用 Host 模式，由当前对话模型按提示词工作，不需要 API Key。若要脱离 Qoder 自动编排，可配置任意 OpenAI 兼容服务：

```bash
export MM_AGENT_BASE_URL="https://api.deepseek.com/v1"
export MM_AGENT_API_KEY="sk-..."
export MM_AGENT_MODEL="deepseek-chat"

python scripts/mm_agent.py init --run <RUN> --problem-id 26C --mode api ...
python scripts/mm_agent.py run --run <RUN> --allow-exec
```

兼容 DeepSeek、通义千问、Kimi、vLLM、Ollama 等提供 `/chat/completions` 的服务。优先级为显式参数 > 环境变量 > 运行目录 `config.json` > `agent/manifest.yaml` 默认值。API Key 不写入日志。

## 接入准备（未合并）

本包分两层：

- **适配层**：`SKILL.md`、`scripts/`、`skill.yaml`，面向 Qoder。
- **核心层**：`agent/`，包含工作流、状态机、提示词、Schema、运行时与工具。

未来进入脚手架时，本智能体作为**独立的内部团队 Agent** 运行，不并入用户版「数学建模解答助手」，也不继承其“禁止执行”策略与 DOCX 主产物口径。当前状态是 `prepared-not-merged`：只准备了端口契约、字段映射与交接模板，没有新增或修改脚手架文件。

核心层保留 `agent/`，接入时实现六个端口：

1. `llm`：调用 `/chat/completions`，或替换为脚手架模型网关；
2. `filesystem`：把运行目录映射到 `artifacts/<case_id>/`；
3. `executor`：本机 subprocess，或平台 `execute` / 外部 runner；
4. `human`：CLI 闸门，或 `ui_gate` / `ui_form_advanced`；
5. `progress`：`[进度]` 与 `[TASK_RESULT]`；
6. `artifact_sink`：平台产物登记，保留路径与哈希。

入口为 `agent/runtime/orchestrator.py` 的 `Orchestrator`，CLI 仅是可选的适配层。详细接口、字段映射、产物映射、闸门映射与验收清单见 `references/scaffold-handoff.md`；交接模板在 `assets/scaffold/`。

## 安全边界

求解脚本由 `agent/tools/run_python.py` 启动，子进程内由 `agent/tools/_guard.py` 安装审计钩子：

| 边界 | 默认行为 | 说明 |
| --- | --- | --- |
| 执行范围 | 只运行运行目录内的 `.py` | 不经 shell，`shell=False` |
| 写盘 | 只允许运行目录内 | 运行目录之外的打开、删除、改名、拷贝会被拒绝，退出码 97 |
| 网络 | 禁止 | `socket.connect/bind/getaddrinfo` 等事件被拒绝 |
| 子进程 | 禁止 | `subprocess.Popen`、`os.system`、`os.exec`、`os.fork` 被拒绝；字体探测 `fc-list/fc-cache/fc-match` 例外 |
| 环境 | 清除密钥类变量 | 含 `API_KEY`、`TOKEN`、`SECRET`、`PASSWORD` 等标记的变量与 `PYTHONPATH` 不传入子进程 |
| 临时目录 | 重定向到运行目录 | `HOME`、`TEMP`、`XDG_CACHE_HOME` 指向 `.state/sandbox/` |
| 资源 | POSIX 限制 CPU、文件大小、文件描述符 | 超时后终止整个进程组；Windows 使用无窗口子进程 |

单脚本调试时可显式放开某一项：

```bash
python agent/tools/run_python.py --run <RUN> --script 代码/main.py --allow-network
python agent/tools/run_python.py --run <RUN> --script 代码/main.py --allow-subprocess
```

**这不是操作系统级沙箱。** 审计钩子无法阻止通过 `ctypes` 直接调用系统接口，也无法约束已授权的子进程；它只把误写、误删、联网、起进程这类常见风险拦在运行目录边界内，并写入 `代码/.runlogs/guard-*.json`。因此只适合执行可信成员编写的代码，不执行来源不明的脚本。

其他约束：

- 执行前必须人工确认，或使用 `commit --allow-exec` 显式授权。
- 工具只写入运行目录，不修改输入附件。
- 不自动安装依赖；缺少库时在计划风险中说明替代方案。

## 参考文档

- `references/team-agent.md`：团队版定位、与用户版的区别、不可继承的规则。
- `references/scaffold-handoff.md`：接入准备、端口契约、字段与产物映射、验收清单。
- `references/workflow.md`：状态机、闸门、修复轮次。
- `references/artifact-contract.md`：目录、Schema、清单与哈希。
- `references/number-discipline.md`：三通道、匹配规则、豁免与处置。
- `references/paper-spec.md`：论文结构、写作规范、PDF 与网页稿导出。
- `references/paper-exemplar.md`：26C 论文的章节配比、深度标记与退化写法对照。
- `references/model-provider.md`：模型配置与兼容性。
- `references/extraction-guide.md`：合并步骤的技术细节（未来执行）。
- `references/qoder-integration.md`：在 Qoder 中使用本技能的流程。
- `assets/scaffold/`：`[TASK_RESULT]`、闸门请求与产物映射模板。
- `assets/examples/26C题/`：C 题范例的产物形态与执行清单。
- `assets/examples/26c/`：26C 论文与网页稿范例，配套 `paper-exemplar.md` 使用。

## 自检

- 闸门 2 批准前，是否确实没有写求解代码？
- 求解脚本是否由本智能体自主编写，并至少成功运行过一次？
- 论文中的每个数字是否在 `数据/`、`图表/` 或 `解析/` 中找到同源值？
- 网页稿是否仍为单文件，且数字都能在 `paper.md` 中找到？
- 论文深度评分是否达到 85%，待补项是否已处理？
- `audit.json` 的待修正项是否为 0？
- 是否出现无出处的数字、套话或口语化表达？
- 是否在目标机运行过 `doctor`，并确认 `校验报告/doctor.json` 的状态？
- `pdf_status.json` 是 `pass` 还是 `not_tested`；若为 `not_tested`，是否已向需要 PDF 的接收方说明？
- 对外交付前，是否删除了 `.state/llm/`、`.state/sandbox/`、API Key 与本机绝对路径？
- 本次运行是否只写入自己的运行目录，没有修改输入附件？
