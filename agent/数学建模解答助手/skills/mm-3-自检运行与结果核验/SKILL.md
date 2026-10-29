---
name: mm-3-自检运行与结果核验
description: 在交付用户之前，先审口径、再真跑、再核产物：L0 反模式审计 → L1 静态可移植性 → L2 隔离自检运行 → L3 输出契约核验；四层全过才是 CODE_SELFTEST_PASSED。
---

# 自检运行与结果核验（S3 质量闭环）

## 为什么必须有这一段

只做静态检查时，`py_compile` 通过、JSON 齐全、哈希对得上，**但包可能根本跑不起来，或者跑起来答案是错的**。已被真实案例证实：

| 案例 | 静态检查 | 真实情况 |
|---|---|---|
| 2026-10-24 E 题 SEM 投放 | 全部文件 PASS | q01 直接崩：`float(pd.NA)`；假日识别 0/28 天 |
| 2026-10-29 E 题四问复跑 | 四问全部跑通、退出码 0 | 年度消费当 7 天预算（52 倍）、约束形同虚设、覆盖率判据恒不可满足、竞价被求和（错 84 倍）、结果列是占位文本 |

第二类事故**跑得通，但结论不可用**。所以 S3 必须过四层，缺一层都不算测过。

## 四层，缺一层都不算测过

| 层 | 脚本 | 回答的问题 | 判据 |
|---|---|---|---|
| **L0 反模式审计** | `audit_package.py` | 口径、常量、约束、判据是否自相矛盾 | 无 FAIL |
| **L1 静态与可移植性** | `check_package.py` | 能不能装、契约形状对不对、路径是否可移植 | 无 FAIL |
| **L2 隔离自检运行** | `selftest_run.py` | 到底能不能跑 | 每问 exit code = 0 且不超时 |
| **L3 输出契约核验** | `check_outputs.py` | 跑出来的东西对不对、符不符合题目要求 | 声明式断言全 PASS |

L0 的规则与依据见 `references/反模式审计清单.md`（16 条，逐条对应脚本 rule id）。

## 怎么跑（一条命令）

先按 `mm-0-路径与会话隔离` 拿到 `<RUN>` 与本会话目录，然后：

```text
<RUN> <this_skill>/scripts/run_selftest.py \
  --package <本会话>/artifacts/<case_id>/code \
  --data-dir <题目附件所在目录的绝对路径> \
  --python <解释器绝对路径> \
  --stages q01,q02,q03,q04 \
  --timeout 900 \
  --facts <S1 的 facts.json 绝对路径> \
  --template-dir <题目模板所在目录> \
  --out <本会话>/artifacts/<case_id>/code/selftest/selftest.json
```

- `<this_skill>` 用 `glob_files(pattern="**/run_selftest.py")` 命中，**不要猜**；调用时用命中路径的绝对路径。
- `--python` 必须给**绝对路径**（`execute` 的 `PATH` 里没有 python）。
- `--data-dir` 必须是**真实附件**所在目录；不要用自己造的假数据冒充。
- `--facts` 尽量给：L0 会用 `facts.json` 的年度锚点交叉核对预算量级。
- 一次跑不完就**逐问分开跑**（`--stages q01`），每问单独出结论；不要因为 q03 慢就把 q01/q02 也标成 FAIL。
- **调用 `execute` 时必须显式传 `timeout`**（建议 ≥ `--timeout` + 60 秒，如 960）：平台 execute 默认只给 30 秒，长自检会被直接杀掉，日志里只剩一行超时。若宿主是 Windows，命令经 `<MM2_SCRIPTS>\run.cmd` 调用本技能脚本的绝对路径（`run.cmd` 支持绝对脚本路径）。
- 只想先看口径审计：`<RUN> <this_skill>/scripts/audit_package.py --package <code> --out <audit.json> [--facts <facts.json>]`。

## 前置：`quality_contract.json` 必须存在

代码包根目录必须有 `quality_contract.json`，否则 L0 直接 FAIL。字段示例见 `templates/quality_contract.example.json`，台账字段的含义见 `references/反模式审计清单.md` 第一节。**没有台账就没有口径，没有口径就不许交付。**

同时把 `templates/validate.py` 复制为 `src/common/validate.py`，在每个问题模块的读取、求解、写出节点调用。

## 产出与读数

`run_selftest.py` 写一个 `selftest.json`，另有四份分层报告：

```text
code/selftest/
├── selftest.json          # 总表：status = PASS / FAIL / SKIP_xx
├── audit.json             # L0 逐条反模式审计
├── check_package.json     # L1 逐项
├── selftest_run.json      # L2 每问 exit_code / elapsed / error_line
├── check_outputs.json     # L3 每个产物的断言结果
└── run/                   # 自检运行目录（代码运行在这里，不污染交付包）
```

`selftest.json.status` 的取值与含义：

| 值 | 含义 | 能交接吗 |
|---|---|---|
| `PASS` | 四层全过（无 FAIL；WARN 需在 known_risks 登记） | 可进 `CODE_SELFTEST_PASSED` |
| `FAIL` | 至少一层 FAIL | 必须修，不许交接 |
| `SKIP_L2_...` | 少跑了某一层（如用户禁止执行） | 只能标 `CODE_READY_UNVERIFIED`，并写明哪层没跑 |

## 声明式断言怎么写（L3 只认这些）

在 `expected_outputs.json` 的每个 output 项里加 `checks: [...]`，只允许：

| type | 字段 | 用途 |
|---|---|---|
| `row_count` | `value` | 行数（模板类结果必须精确） |
| `col_count` | `value` | 列数 |
| `header_equals` | `value: [...]` | 表头逐字一致（模板不许改表头） |
| `range` | `col`,`min`,`max` | 数值范围（物理可行域） |
| `monotonic` | `col`,`direction` | 单调性 |
| `equals` | `row`,`col`,`value`,`tol` | 指定单元格 |
| `unique` | `col` | 主键唯一 |
| `no_null` | `col` | 关键列不许空 |
| `count_where` | `col`,`equals`,`min` | 类别计数 |
| `distinct_count` | `col`,`value` | 去重个数 |
| `sum_range` | `col`,`min`,`max` | 列合计范围 |
| `sum_equals` | `col`,`value`,`tol` | 列合计等于定值（守恒） |
| `rows_per_key` | `col`,`value` | 每个键固定行数（如每天 12 个单元） |
| `date_coverage` | `col`,`start`,`end`,`allow_missing`；多窗口用 `windows:[{start,end,allow_missing}]` | 窗口内每一天都出现 |
| `placeholder_free` | `col`（可选） | 无占位文本（表格默认全表扫描） |
| `json_path` | `path`,`min`/`equals` | 嵌套 JSON 取值断言 |

写断言的四条纪律：

1. 只写**从题面或物理/数学必然成立**的事实（初值、边界、单调性、守恒、模板行数、单位范围），不写「我这次跑出来是多少」；
2. 每条断言要能一句话说出依据（题面第几问 / 附录第几个公式 / 守恒关系）；
3. 数值型输出的 `fields[]` 必须给 `unit`、`aggregation`，日度输出必须有 `date_coverage`；
4. 比率判据必须给 `basis.n_items`，让 L0 能验证 `k/n` 是否可达。

## 边界（硬约束，别越线）

1. **自检 ≠ 正式结果**：自检跑出来的数字只能写进 `selftest/`，**不得**写进交付包的 `results/`，不得作为论文结论，不得让 `run_metadata.json` 的 `external_run_verified` 变 `true`。正式结果仍然只认用户在自己机器上跑完回传的那一份。
2. **不许改交付包**：L2 是复制到 `selftest/run/code` 里跑的，交付目录一个字节都不能被自检改动。自检中若发现必须改代码，就升 `code_revision`、重新生成、重新自检。
3. **不许为了让自检过而放宽断言**：断言是「正确实现必然满足」的物理/契约事实。自检不过，要么改代码，要么按证据把断言改到**更强**而不是更弱。
4. **不许静默跳过失败问**：某一问跑不动，就在回报里逐问写明 `runnable: false` + `error_line`，不要合并成一句「基本能跑」。

## 失败分类与处理

| L 层 | 典型信号 | 处理 |
|---|---|---|
| L0 `P01_budget_scale` FAIL | 年度总量当窗口预算 | 改 `quality_contract.budget` 与推导；窗口额度重算 |
| L0 `P02_vacuous_constraint` FAIL | 约束活动度证明缺失 | 补 `binding_check`；Big-M 改为 `min(历史最大×3, 当日预算×30%)` |
| L0 `P03_acceptance_satisfiable` FAIL | 比率判据恒不可满足 | 改成 `hits >= ceil(threshold*n)`，声明 n |
| L0 `P06_price_sum` FAIL | 价格字段被求和 | 拆累计量/价格组，价格用加权均值 |
| L0 `P08_parameter_level` FAIL | 全局常数抹平异质性 | 改单元级或写 `pooling_reason` |
| L0 `P10_placeholder` FAIL | 结果含【待…】 | 真实读取上游结果；确实缺数据用 null + DEFERRED |
| L0 `V01_validation_calls` FAIL | 零校验 | 复制 `templates/validate.py`，每个模块至少 2 处调用 |
| L1 `encoding:requirements.txt` FAIL | 中文注释 + 无 coding 声明 | 注释改英文或首行加 `# -*- coding: utf-8 -*-` |
| L1 `deps:undeclared` FAIL | import 了没声明的包 | 补进 `requirements.txt`（带版本范围） |
| L1 `contract:outputs` FAIL | 没有顶层 `outputs` 数组 | 按 S4 契约重写，见 `mm-4-用户回传确定性核验` |
| L2 `ModuleNotFoundError` | 依赖没装 | 修 `requirements.txt`；**不许** try-import 后静默降级 |
| L2 `KeyError/TypeError/ValueError` | 实现 bug | 修实现，升 `code_revision`；**不许**包 `except` 吞掉 |
| L2 `不可行 / infeasible` | 模型与数据矛盾 | 题面约束不能松：先修模型口径；确属敏感性才降级 |
| L3 `check:date_coverage` FAIL | 窗口缺天 | 补零历史日权重/保底预算；输出全窗口 |
| L3 `check:placeholder_free` FAIL | 结果含占位文本 | 同 L0 P10 |
| L3 `template_header` FAIL | 表头被改 | 必须写模板副本、只填数值区 |

同类失败连续修 3 次仍不过 → 停止，写 `REPLAN_REQUIRED` + 证据，交总控找用户拍板，**不许无限重试烧预算**。

## 与上下游的接口

- **上游**：S1 的 `problem_contract.json`（题面要求、模板列、日期窗、约束）与 S1b 的 `selected_model_id`。
- **本段产出**：`quality_contract.json`、`selftest/selftest.json` + 四份分层报告，路径逐条登记进 `【TASK_RESULT】artifacts`。
- **下游**：S4 的回传核验只认用户真跑的 `return_manifest.json`；`selftest.json` 只是 **S3 质量证据**，不能替代用户回传。S3 独立质检会读 `audit.json` 与 `selftest.json`。
- **状态机**：`CODE_DRAFT` →（L0 过）`CODE_AUDITED` →（L1 过）`CODE_STATIC_CHECKED` →（L2 过）`CODE_SELFTEST_RUN` →（L3 过）`CODE_SELFTEST_PASSED` → 交付 → `WAIT_USER_RUN`。任一层不过就停在原地。