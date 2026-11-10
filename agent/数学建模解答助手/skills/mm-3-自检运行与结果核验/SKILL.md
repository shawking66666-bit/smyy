---
name: mm-3-自检运行与结果核验
description: 全部小问代码生成完毕后统一做静态自检：L0 反模式审计 → L1 静态与可移植性 → 逐问覆盖核对；本流水线不运行解题代码（L2/L3 停用），静态通过即 CODE_STATIC_CHECKED。
---

# 静态自检与交付核验（S3 质量闭环，2026-11-04 改为不运行）

> 目录名沿用历史名称 `mm-3-自检运行与结果核验`（平台按目录加载，改名会牵动所有引用）；实际只做**静态自检**，不运行解题代码。

## 为什么必须有这一段

静态检查能抓住大部分「口径错误、装不上、契约不符、少交付」，但**不能证明代码跑得动、结果对不对**。两类真实事故说明分工：

| 案例 | 静态检查 | 真实情况 |
|---|---|---|
| 2026-10-24 E 题 SEM 投放 | 全部文件 PASS | q01 直接崩：`float(pd.NA)`；假日识别 0/28 天 |
| 2026-10-29 E 题四问复跑 | 四问全部跑通、退出码 0 | 年度消费当 7 天预算（52 倍）、约束形同虚设、覆盖率判据恒不可满足、竞价被求和（错 84 倍）、结果列是占位文本 |

第二类问题多数能在 L0/L1 与逐问覆盖核对阶段抓到；第一类运行期崩溃静态层抓不到，只能靠**用户本地运行**与 S4 回传发现。所以：

- 本 Skill 只做**静态自检**，负责把可提前发现的问题挡在交付前；
- **不运行解题代码**（2026-11-04 用户要求）：智能体不代跑，正式运行与结果回传交给用户；
- 交付时必须如实写「本轮未执行代码」，不得声称「已跑通」「结果已验证」。

## 自检层：两层脚本 + 一项人工核对

| 层 | 脚本/动作 | 回答的问题 | 判据 |
|---|---|---|---|
| **L0 反模式审计** | `audit_package.py` | 口径、常量、约束、判据是否自相矛盾 | 无 FAIL |
| **L1 静态与可移植性** | `check_package.py` | 能不能装、契约形状对不对、路径是否可移植 | 无 FAIL |
| **逐问覆盖核对** | 智能体逐问读分析对代码 | 每问分析要求是否真的落地 | 逐问 PASS |

L0 的规则与依据见 `references/反模式审计清单.md`（16 条，逐条对应脚本 rule id）。

**L2/L3 已停用**：`selftest_run.py`、`check_outputs.py` 与 `run_selftest.py` 的默认模式都会执行解题代码，本流水线**禁止**调用；`run_selftest.py` 只能用 `--skip-run`。

## 怎么跑（一条命令）

先按 `mm-0-路径与会话隔离` 拿到 `<RUN>` 与本会话目录，然后：

```text
<RUN> <this_skill>/scripts/run_selftest.py \
  --package artifacts/<case_id>/code \
  --facts <S1 的 facts.json 绝对路径> \
  --skip-run \
  --out artifacts/<case_id>/code/selftest/selftest.json
```

- `<this_skill>` 用 `glob_files(pattern="**/run_selftest.py")` 命中，**不要猜**；调用时用命中路径的绝对路径。
- `--skip-run` **必填**。没有它就会进入 L2，等于运行解题代码，属越界。
- `--facts` 尽量给：L0 会用 `facts.json` 的年度锚点交叉核对预算量级。
- 本命令只跑 L0+L1（秒级），不需要 `--data-dir`、`--python`、`--stages`、`--timeout`。
- 若宿主是 Windows，命令经 `run.cmd` 调用本技能脚本的绝对路径；`execute` 仍要显式 `timeout`（静态检查 120 秒足够）。

只想单独看口径审计：`<RUN> <this_skill>/scripts/audit_package.py --package <code> --out <audit.json> [--facts <facts.json>]`。

## 前置：`quality_contract.json` 必须存在

代码包根目录必须有 `quality_contract.json`，否则 L0 直接 FAIL。字段示例见 `templates/quality_contract.example.json`，台账字段的含义见 `references/反模式审计清单.md` 第一节。**没有台账就没有口径，没有口径就不许交付。**

`window`、`budget` 和 `data_rules` 用当前题面及模型判断适用性。确实不涉及的区块填仅含 `not_applicable_reason` 的对象并写明理由，报告记 `NA`。如仅部分历史规则不适用，可在 `candidate_filter`、`zero_history_policy` 或 `extrapolation_guard` 分别这样声明。适用项沿用原有检查，预算约束已登记时预算不得标为不适用。

复用 `templates/validate.py` 中需要的校验函数，在每个逐问脚本的读取、求解、写出节点调用。

## 产出与读数

`run_selftest.py --skip-run` 写一个 `selftest.json`，另有 L0/L1 两份分层报告：

```text
code/selftest/
├── selftest.json          # 总表：status = SKIP_L2_L3（静态通过、未执行）/ FAIL
├── audit.json             # L0 逐条反模式审计
└── check_package.json     # L1 逐项
```

**不得出现** `selftest_run.json`、`check_outputs.json`、`selftest/run/`，交付包里也不得有 `results/`、`figures/` 或任何运行输出。出现即说明执行过解题代码：删除运行产物，重新以 `--skip-run` 复核，并在回报里如实说明。

`selftest.json.status` 的取值与含义：

| 值 | 含义 | 能交接吗 |
|---|---|---|
| `SKIP_L2_L3` 且 L0/L1 无 FAIL | 静态自检通过、**未执行代码** | 可进 `CODE_STATIC_CHECKED`，交付时必须写 `executed_problem_code: false` |
| `FAIL` | 至少一层 FAIL | 必须修，不许交接 |
| `PASS` | 四层全过，意味着执行过 L2 | 本流水线不应出现；删除运行产物并重跑 `--skip-run` |

## 声明式断言怎么写（L3 停用后仍必须写）

`expected_outputs.json` 的 `checks` 用于**用户运行后的核验**与 S4/质检复核；本阶段只由 `check_package.py` 核对契约形状和「契约声明的文件名在代码里到底写没写」，**不执行断言**。每个 output 项可用的断言类型：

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

1. **不运行解题代码**：不得执行 `main.py`、任何 `qNN` 模块、`selftest_run.py`、`check_outputs.py` 或 `run_selftest.py` 的默认模式；不产生 `results/`、`figures/`、`selftest/run/`。`execute` 只用于静态审计脚本。
2. **自检不产生结果**：`selftest/` 里只有审计报告，**没有数值结果**；不得把自检输出写进交付包的 `results/`，不得让 `run_metadata.json` 的 `external_run_verified` 变 `true`。正式结果仍然只认用户在自己机器上跑完回传的那一份。
3. **不许为了让静态审计通过而放宽断言**：断言是「正确实现必然满足」的物理/契约事实。审计不过，要么改代码，要么按证据把断言改到**更强**而不是更弱。
4. **不许静默跳过失败问**：某一问的静态检查或覆盖核对不过，就在回报里逐问写明 `question: qNN` + 失败项，不要合并成一句「基本能过」。
5. **全部生成完再自检**：生成阶段不跑审计（避免边写边改、口径漂移）；全部小问源码落盘后才进入本 Skill。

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
| 覆盖核对 `question_coverage_missing` | 某问分析要求在代码/契约里找不到 | 补实现；确实缺数据/交付物写 `DEFERRED` 原因，不许静默少交 |
| 覆盖核对 `model_route_mismatch` | 代码实现与 `selected_model_id` / 分析路线不符 | 按该问选定模型改实现，或回报冲突交总控 |

同类失败连续修 3 次仍不过 → 停止，写 `REPLAN_REQUIRED` + 证据，交总控找用户拍板，**不许无限重试烧预算**。

## 与上下游的接口

- **上游**：S1 的 `problem_contract.json`（题面要求、模板列、日期窗、约束）、S1b 每一问的分析与 `selected_model_id`。
- **本段产出**：`quality_contract.json`、`selftest/selftest.json` + `audit.json` + `check_package.json`，路径逐条登记进 `【TASK_RESULT】artifacts`。
- **下游**：S4 的回传核验只认用户真跑的 `return_manifest.json`；`selftest.json` 只是 **S3 静态质量证据**，不能替代用户回传。S3 独立质检会读 `audit.json`、`check_package.json` 与 `selftest.json`。
- **状态机**：`CODE_DRAFT` →（L0 过）`CODE_AUDITED` →（L1 + 覆盖核对过）`CODE_STATIC_CHECKED` → 交付 → `WAIT_USER_RUN`。任一层不过就停在原地；不再有 `CODE_SELFTEST_RUN` / `CODE_SELFTEST_PASSED`。
