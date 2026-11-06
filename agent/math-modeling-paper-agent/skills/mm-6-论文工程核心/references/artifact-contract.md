# 产物契约

## 1. 目录

运行目录 `<RUN>` 固定包含：

```
解析/        题面、规格、画像、数据字典、方案
代码/        求解脚本与 .runlogs/
数据/        代码导出的表格与 manifest.json
图表/        代码导出的图
论文/        paper.md、paper.pdf（电子版，可选）、paper_print.pdf（打印版，可选）、
             paper_web.md、paper.html、paper_trace.yaml、paper_manifest.json
校验报告/    validation.json、data_verification.md、paper_depth.json、audit.json、校验清单.md、
             doctor.json、pdf_status.json、artifact_check.json
.state/      run_state.json、events.jsonl、llm/、sandbox/
```

目录由 `init` 创建；工具只写入这些目录，拒绝路径穿越。

## 2. 核心 JSON 契约

| 文件 | Schema | 必需字段 |
| --- | --- | --- |
| `解析/problem_spec.json` | `problem_spec.schema.json` | questions, constants, assumptions, symbols, attachments |
| `解析/plan.json` | `plan.schema.json` | questions（含 feasibility、risks、outputs）, paper_outline |
| `校验报告/validation.json` | `validation.schema.json` | status, checks, summary(pass/warn/fail/waived) |
| `论文/paper_manifest.json` | `paper_manifest.schema.json` | sections, figures, tables, claims；pdf / pdf_print 由后处理回填 |
| `校验报告/doctor.json` | 无（工具报告） | status, checks, capabilities(pdf/docx), model, recommendations |
| `校验报告/pdf_status.json` | 无（工具报告） | status(pass/not_tested/fail), variant, pages, abstract_pages, body_pages, footer_ok, bytes, warnings, print |
| `.state/run_state.json` | `run_state.schema.json` | status, current_step, steps, gates, inputs, history |

Schema 使用 JSON Schema 2020-12 的常用关键字；运行时用轻量校验器实现，不依赖 `jsonschema`。

## 3. 数据与图表清单

`build` 成功后生成 `数据/manifest.json`：

```json
{
  "schema_version": "1.0",
  "generated_at": "2026-11-06T12:00:00+08:00",
  "count": 3,
  "total_bytes": 12345,
  "files": [
    {"path": "数据/结果.csv", "bytes": 456, "sha256": "...", "modified_at": "..."}
  ]
}
```

清单覆盖 `数据/` 与 `图表/` 下的全部非隐藏文件，不包含 `manifest.json` 自身。`verify`、`audit` 会重新计算哈希，发现文件被手改或丢失时判失败。

## 4. 执行日志

`代码/.runlogs/<脚本名>-<时间戳>.json` 记录：

- `script`：相对运行目录的脚本路径
- `script_sha256`：脚本哈希，用于判断日志是否过期
- `exit_code`、`ok`、`timed_out`、`duration_s`
- `stdout`、`stderr`：尾部各 20000 字符
- `command`：实际执行命令（列表形式，无 shell）
- `blocked`、`violations`、`guard_status`：约束执行器的拦截结果
- `containment`：写盘范围、网络与子进程开关、被清除的环境变量、资源上限、报告路径

每次执行另写 `代码/.runlogs/guard-<脚本名>-<时间戳>.json`，记录 `status`、`exit_code`、`violations`。拦截时退出码为 97；超时退出码为 124。

脚本修改后，旧日志视为过期；`build` 会重新执行。扫描日志时忽略没有 `script` 字段的 guard 报告，避免把报告本身当成脚本。

## 5. 论文 trace

`论文/paper_trace.yaml`：

```yaml
schema_version: "1.0"
problem_id: "26C"
claims:
  - id: C001
    text: "总成本为 12,345.67 元"
    value: 12345.67
    unit: "元"
    channel: derived
    source: "数据/结果.csv"
    locator: "列=总成本; 行=合计"
    paper_anchor: "六、结果分析"
```

校验规则：

1. `source` 必须在 `数据/` 或 `图表/` 下；`channel` 为 `quote` 时可使用 `解析/`。
2. `value` 必须能在 `source` 的数值集合中找到。
3. claim 的 `value` 必须出现在 `paper.md` 正文中。
4. `paper_manifest.claims` 的 id 必须覆盖 trace 的全部 id。
5. `channel` 为 `derived` 的声明通过后，其 value 加入推导通道注册表。

## 5.1 网页稿

`论文/paper_web.md` 是精简网页稿的内容源，`论文/paper.html` 由 `agent/tools/build_web_paper.py` 生成：

- 模板固定为 `assets/templates/paper_web.html`，样式、页眉、摘要框、公式块与表图规范不随赛题变化；
- SVG 直接内联，PNG/JPG 转为 base64，HTML 为单文件，不引用任何外部地址；
- 表格自动包 `thead`，打印时表头重复、整表不跨页；
- `paper_web.md` 的数字必须已出现在 `paper.md`，或来自校验报告的统计总数；校验器 `paper_web_traceable` 不要求每条 trace 声明都出现在网页稿中；
- `paper_html_present` 检查文件大小、模板标记、结构完整性与离线自包含；
- 构建告警（缺图、外部链接、占位符残留）视为步骤失败，不允许带病提交。

## 5.2 PDF 版本

论文步骤按官方格式生成两个 PDF，均以 `论文/paper.md` 为唯一内容源：

| 文件 | 版本 | 首屏 | 页码 |
| --- | --- | --- | --- |
| `论文/paper.pdf` | 电子版 | 摘要页 | 摘要页为 1 |
| `论文/paper_print.pdf` | 打印版 | 承诺书 | 前两页不编号，摘要页为 1 |

两者共用 A4 版式、三线表、附录分页与页脚居中数字。PDF 生成不改变 `paper.md`，不重新计算数字。`export --format pdf --variant print` 只重排打印版。

## 6. 校验报告

`validation.json` 是步骤 4 的机器可读结论，`data_verification.md` 是面向人的核验单。两者内容必须一致。

`paper_depth.json` 是步骤 5 的深度评分，记录总分、逐项状态与待补要素；缺失核心要素会阻止提交。

`doctor.json` 由 `doctor` 生成，记录核心依赖、PDF/DOCX 能力、写权限与模型配置。状态为 `ready`、`degraded` 或 `blocked`；`degraded` 表示缺少可选能力，不阻止开始，但导出对应格式会失败。

`pdf_status.json` 由论文步骤生成，描述电子版 `paper.pdf`：

- `pass`：已生成并通过页数、页脚编号、字节数与文件头检查；
- `not_tested`：宿主缺少浏览器或 PyMuPDF，本次未尝试生成；`missing` 列出缺项；
- `fail`：宿主具备能力但生成或校验失败，步骤不通过。

字段 `variant` 固定为 `electronic`；`pages` 为总页数，`abstract_pages` 为摘要页数（应为 1），`body_pages` 为正文页数（附录前，应不超过 30），`footer_ok` 表示页脚阿拉伯数字与物理页连续对应，`warnings` 记录摘要超页、正文超页等版面告警。`print` 子对象记录打印版 `paper_print.pdf` 的 `status`、`path`、`pages`、`front_pages`、`footer_ok`；打印版前两页为承诺书与编号专用页，不编号。

`not_tested` 不得在对外材料中写成已生成；`paper_manifest.json` 的 `pdf.status` 与 `pdf_print.status` 必须与之一致。

`audit.json` 是步骤 6 的最终报告，包含：

- 数字审计 totals、channels、registry
- 产物契约检查摘要与逐项结果
- 论文深度评分摘要
- 待修正项列表

`校验清单.md` 由工具生成，列出统计、溯源渠道、豁免类型与待修正项。不得手工删除待修正项。

## 7. 文件命名

- 表格与图使用能表达内容的名称，避免 `output1.csv`、`图.png`。
- 同一指标在不同文件中的名称与单位保持一致。
- 论文引用路径必须与实际文件一致；移动文件后需重新生成 manifest 并复跑校验。
