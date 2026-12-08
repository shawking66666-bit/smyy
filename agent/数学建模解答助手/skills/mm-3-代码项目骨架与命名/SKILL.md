---
name: mm-3-代码项目骨架与命名
description: 为数学建模代码阶段建立可审计的 Python 源码包骨架、规格文件、版本信息和命名隔离规则。
---

# 代码项目骨架与命名

## 目标

把已审核的题目契约和模型路线转化为结构清晰、可静态检查、可交给用户本地运行的源码包。生成源码与运行契约时不执行题目程序，不生成正式数值结果。

## 输入前提

准备代码及运行交付前，按 [环境与交付链路预检](references/环境与交付链路预检.md) 核对本次必要能力。开工先查已知运行器和交付工具，模型确定后补查实际依赖；只生成代码时不擅自试跑或安装。各能力独立记录，复用未变化的预检证据。

必须已有并版本一致：

- 原题与附件真实路径、hash、来源说明
- `problem_contract.json`
- `solution_map.json`
- 已审核分析与模型/算法选择
- 用户确认的关键假设、单位、输入字段、验收标准

缺任一关键项或版本冲突时停止，返回 `BLOCKED` 和缺口清单。

## 标准包结构

路径均为案例产物目录 `artifacts/<case_id>/` 内相对路径，禁止 `..`、绝对磁盘路径和覆盖原始输入；实际写入从会话目录起算，须带 `artifacts/<case_id>/` 前缀。

```text
code/
├── spec.json             # case/revision/hash/问题规格
├── quality_contract.json # 质量台账：窗口/预算/参数/约束/指标/检验/算法/数据规则/交付矩阵
├── requirements.txt      # 用户运行所需的直接依赖
├── README_RUN.md         # 用户安装、运行和回传说明
├── expected_outputs.json # 结果/图表/指标/单位/聚合语义契约
├── config/
│   └── params.json       # 仅在需要独立配置时提供
├── src/
│   ├── code1_data_prep.py # 全题公共数据整理与路径适配，不是求解调度器
│   ├── run_q01_<第1问任务名>.py
│   └── run_q02_<第2问任务名>.py
├── selftest/             # 静态自检报告
└── run_metadata.json     # 版本、hash、状态和未验证边界
```

交付中禁止生成全局入口、调度脚本和空的运行目录。


## 产物信息归属与交付

保持现有文件名和字段接口，不新增第二套产物清单。权威信息分工如下：

| 信息 | 维护位置 | 其他文件的处理 |
| --- | --- | --- |
| 案例与源码版本、各问入口及依赖 | spec.json | 其他契约保留检查器所需的 case_id/code_revision 镜像，生成时统一填充，不独立推断 |
| 参数值、来源及约束/校验依据 | quality_contract.json | spec 记录索引或摘要，不重复编写整套参数和公式；可选 params.json 只保存显式可调覆盖及对应参数名 |
| 结果路径、字段、单位、粒度与输出检查 | expected_outputs.json | spec 保留兼容检查所需的映射，README 引用同批契约，不另造命名 |
| 实测源码/输入哈希和逐问运行证据 | 现有 run_metadata.json 及已登记快照 | 使用 hashlib 对实际文件计算，不手写哈希，不改既有运行记录结构 |
| 静态检查汇总和细项 | selftest/selftest.json、audit.json、check_package.json | 复用脚本报告，不再生成相同内容的额外总结文件 |

README_RUN.md 保留依赖、公共路径配置、附件放置、逐问命令、输出位置、回传步骤及真实限制，不复述完整质量台账。默认可见交付消息列公共数据模块、各问入口、运行说明及实际检查结论，契约和明细报告作为可展开的文件链接。此处规定生成内容，不改变工作台现有文件浏览界面。

下载运行包必须保留源码实际读取的契约、可选配置、公共模块、依赖清单和运行说明，不能只交付分问脚本。静态报告继续留作内部证据。design_review.json 仅在真实设计冲突时生成；已解决的问题在原记录更新，不为普通运行报错增加平行文档。

代码路径稳定及运行记录分离沿用现有「修订保持路径稳定」和「结果复用与按依赖重跑」，不迁移历史产物。

## 结果输出节制

生成源码时按 `expected_outputs.json` 为每个输出确定题面要求或实际消费者。同一张数据表默认只写一种主格式，不无用途同时导出 CSV、Excel、JSON 或再截成图片；题面指定格式、程序读取格式、论文图表或现有回传协议确有不同需求时保留并在原契约说明。图表仅保存必要交付格式，不默认增加缩略图、备份图或同内容改名副本。实际授权运行时按现有版本与运行证据规则保留记录，不为节省空间覆盖已核验结果；生成 S3 包不预造结果或为了展示而擅自运行求解代码。

工作文件的路径复用与临时件登记遵循 mm-0“最小必要输出”；源码包仅包含既有运行交付所需文件，不把缓存、调试截图、既有 ZIP 再递归打包进去。

## 修订保持路径稳定

首次生成后，当前包根与各问入口路径固定。S3 代码质检、S4 结果质检或运行报错退回时，修改当前文件，不通过 _fix/_v2/final 后缀、改任务名或新目录生成替代入口。源码变化递增 code_revision 并重算哈希，更新相关契约、运行说明及交付引用；按实际依赖使受影响结果和 QA 失效，未受影响结果保留原运行来源。新增小问或用户明确要求另一套解法时才新增源码。当前包出现重复入口时不可交付，先按有效引用定位；不擅自删除存量文件。

## 共享环境受控依赖工具约定

- 平台使用同一个工具提供只读核查和缺失包补齐。目标环境由服务端固定为 `new_tipdm`，工具在该环境所在的运行服务执行。调用方只能提交结构化的包名、必要的版本约束和用途，不能指定环境、源地址、路径、命令或安装参数。
- 服务端按管理员维护的允许清单解析包名、版本范围与可信来源。安装前检查计划，只允许新增获准的包及其获准的传递依赖。如果需要升级、降级、替换或移除已有包，返回冲突，由环境维护者处理。已有版本满足时返回已满足。
- 回执至少包含目标环境、请求包、处理结果、实际版本或失败原因。服务端保存调用与变更记录，成功后重新查询实际安装版本。工具核查只证明依赖状态。
- 工具未注册或不可用时，交付依赖清单与具体缺项，由总控转交环境维护者。子智能体的 `execute` 仍只用于静态审计。

## 配置与常量纪律（2026-10-29 加，P0）

1. **业务常量从契约读取**：公共模块从 `quality_contract.json` 或 `config/params.json` 统一读取日期、预算、阈值、样本门槛、随机种子等，分问通过公共接口使用；避免写死、重复读取或复制同一数据。
2. **每个常量必须登记**：`quality_contract.json` 的 `parameters[]` 逐项记录 `name/value/unit/level/source_anchor/estimator/dispersion`。模块级大写数值常量只要没登记，L0 审计判 FAIL。
3. **窗口唯一来源**：`quality_contract.window.start/end/days` 是唯一窗口定义；代码通过配置读取，禁止在问题模块里写第二份日期。
4. **预算唯一来源**：`quality_contract.budget.amount/time_basis/derivation` 是唯一预算定义；年度上限放 `annual_cap`，窗口额度放 `amount`，不得混用。
5. **配置读取失败要报错**：缺字段时抛 `ValidationError` 并以非零码退出，不许用默认值兜底——默认值会把口径错误藏起来。

参数和值由当前案例已确认的题面、附件和分析确定。示例契约只用于核对字段结构。

## 校验模块（必需）

复用 `mm-3-自检运行与结果核验/templates/validate.py` 中本问需要的校验函数，放在本问脚本中。按本问已确认的输入条件、关键硬约束及输出要求登记 validation_plan 的依据和实现位置；公共输入在公共模块入口校验一次，分问只检查本问特有条件。允许一个有清楚职责的校验函数覆盖多项要求，也允许直接断言；不以调用次数代替覆盖核对。用户运行时写 `output/logs/qNN/运行校验报告.json`。

## 规格文件要求

`spec.json` 至少包含：

- `case_id`、`problem_id`、`title`、`code_revision`
- `language: python`
- `code_architecture: shared-data-per-question-v1`、公共数据模块路径、附件角色映射与返回结构
- `model.family`、`model.name`、`model.selection`
- `data.input_files`、字段、时间范围/步长、单位、缺失值策略
- 决策变量、目标、约束、求解器或算法库
- 输出文件、指标、验收检查
- `input_manifest`、`depends_on`、`stale_when_changed`

`quality_contract.json` 至少包含（字段示例见 `mm-3-自检运行与结果核验/templates/quality_contract.example.json`）：

- `window`（start/end/days/time_basis/source_anchor）
- `data_anchors`（annual_spend/annual_regs/window_history）
- `budget`（amount/time_basis/derivation/annual_cap/is_exogenous）
- `parameters[]`（name/value/unit/level/dispersion/source_anchor）
- `constraints[]`（id/type/expression/implementation/bound_source/binding_check；机会约束加 chance；Big-M 加 upper_bound_proof）
- `metrics[]`（source_granularity/time_basis/time_varying_driver/population）
- `tests[]`（statistic/grouping_variable/statistic_uses_grouping）
- `algorithms[]`（declared_method/implementation_method/dominance_check/truncation_check）
- `data_rules`（candidate_filter/shrinkage/zero_history_policy/extrapolation_guard）
- `estimators[]`（metric_id/estimator；多口径加 reconciliation）
- `deliverables[]`（requirement_anchor/output_path/status）
- `validation_plan[]`（check/implementation）

不确定信息写入 `assumptions` 或待确认清单。按当前题面与选定模型判断适用性。没有日期窗口、预算或历史外推规则时，对应的 `window`、`budget`、`data_rules` 可填 `{"not_applicable_reason": "本题为何不涉及该项"}`，L0 会记录 `NA`。适用的条目须提供实际字段和值。无法确认是否适用时先核对题面和已确认分析。

## 命名规则

- 标准组成是一个 `src/code1_data_prep.py` 加每问唯一的 `src/run_qNN_具体任务.py`，问题号至少两位。公共模块按数据Skill集中实现全题数据整理；分问在主函数调用公共加载接口，组织本问求解、校验和写出。任务名来自当前题面和已确认分析，示意中的尖括号须替换为实际名称。`README_RUN.md` 给出真实入口和命令。
- 公共模块不受可选辅助模块限制；其他模块仅在确有复用或独立依赖时拆出，写明用途与原因。入口在导入本包模块前设置 `sys.dont_write_bytecode = True`，避免写入导入缓存；所有模块导入不读附件、不求解、不写盘，实际工作放在函数内并用主入口保护。模型和算法编号登记在契约内。
- 路径解析仅由公共模块按 `mm-0-核心速查/references/用户代码路径.md`处理，代码包契约与运行工作区分开定位；各问使用统一返回的路径，不复制环境探测。依赖前问时读取公共输出根下已登记的真实文件，不能在导入阶段触发读取。
- 正式文件的路径和命名以「输出契约、图表代码与用户运行包」为准。
- 每次重生成使用新目录或新 revision，不覆盖已经交给用户或用于回传的旧包。

## 版本与失效

`run_metadata.json` 或总控清单至少登记：

- `case_id`、`question_id`、`model_id`、`algorithm_id`
- `code_revision`
- `source_code_sha256`
- `input_manifest` 或输入来源 hash
- `spec_sha256`
- 生成时间、状态、依赖关系
- `external_run_verified: false`
- `stale_when_changed`

源码、输入、模型路线、单位或输出契约变化后，按 [结果复用与按依赖重跑](../mm-3-输出契约图表代码与用户运行包/references/结果复用与按依赖重跑.md) 确定失效范围。运行记录补充逐问实际参数、计算依赖与上游结果哈希、结果文件及核验来源；旧回传仍属于原版本，不改写其哈希或 QA。计算依赖未变的结果可经当前适用性核对后继续引用。

## 脚手架边界

可以用通用脚手架生成结构，但骨架中的 `NotImplementedError` 表示待实现，不是可交付解题代码。带未实现占位的包只能是 `CODE_DRAFT`，不能标记为 `CODE_STATIC_CHECKED`。

**交付前必须过静态自检**（L0 反模式审计 → L1 静态与可移植性 → 逐问覆盖核对，入口为 `run_selftest.py --skip-run`），命令与判据见 `mm-3-自检运行与结果核验`。**不运行解题代码**；没有 `selftest/selftest.json` 与 `selftest/audit.json` 的包不得交接。
