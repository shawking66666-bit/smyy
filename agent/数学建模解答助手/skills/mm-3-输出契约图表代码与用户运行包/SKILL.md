---
name: mm-3-输出契约图表代码与用户运行包
description: 定义数学建模代码的结果、图表、指标和单位契约，生成用户运行说明及可核验回传清单。
---

# 输出契约、图表代码与用户运行包

## 结果保存与复用

生成结果读写、修订交付件或准备重跑时，读取 [结果复用与按依赖重跑](references/结果复用与按依赖重跑.md)。每问保存参数、计算依赖、实际结果与核验来源；展示与导出读取已有数值，不隐式重新求解。沿用现有运行记录与逐问依赖，不增加缓存框架；历史结果始终保留原运行版本，不能改写成新版本执行证据。

## 输出契约

按 `mm-4-用户回传确定性核验/references/P0逐问核验.md` 在 `expected_outputs.json` 增加 `p0_contract`：逐问逐项映射 `problem_contract.tasks[].deliverables[]` 到同问输出，声明有题面或已确认模型依据的可执行范围/线性检查及单位、容差。其他类型的验证记录为未执行，不能用无依据的断言凑通过。缺少稳定交付项 ID 或无法关联输出时回到分析阶段处理，不虚构映射。

`spec.json` 和 `expected_outputs.json` 必须逐项一致，登记：

- 结果文件、图表文件和相对路径
- `question_id`、`model_id`、`algorithm_id`
- 字段、主键、行数/覆盖检查和单位
- **每个数值字段的 `aggregation`**（sum/mean/weighted_mean/ratio/quantile/count/level/min/max）与 `estimator`（deterministic/mc_mean/mc_observed/...）
- **`population`**（该字段/指标的定义域：哪些日期、哪些单元、哪个过滤后的表）
- 指标定义、方向、计算窗口和精度要求
- `acceptance_checks`
- `external_run_verified: false`

**聚合语义是硬契约**：按本题定义与量纲声明可加量、均值及比率，明确权重、分母和统计对象；名称扫描只能提示复核，不能代替语义判定。复用 require_aggregation 时，对已确定不可直接求和的均值/比率传入 quantity_kind=intensive/ratio。

**日度输出必须有 `date_coverage` 断言**：窗口内每一天都要在结果里出现；不投的日期用 0 行或“停投”备注。

**比率判据必须可满足**：写 `hits >= ceil(threshold * n)`，并在 `checks[].basis.n_items` 声明 n；L0 会枚举 `k/n` 验证区间是否可达。`0.85 ≤ coverage ≤ 0.95` 配 2 个回测项是恒不可满足的反例。

路径禁止绝对路径和 `..`。在代码中把运行产物写到工作区 `output/`，在契约和回传清单中登记相对 `output/` 的路径。回传时把 `output/` 作为回传根。跨问读取沿用已登记路径。

当前题面指定的文件名、扩展名和模板结构原样保留。题面未指定时，从本问交付要求确定输出内容和格式，再以实际数据、指标或决策命名。模型、算法和版本信息登记在契约中。同名文件由问题目录区分。在 `README_RUN.md` 按小问列出实际路径、内容和用途，并标明题面要求提交的文件。仅供后续问题使用的中间数据写入 `output/intermediate/qNN/`，同样按内容命名。

```text
output/
├── results/qNN/<本问实际结果文件名>
├── figures/qNN/<本问所需图表文件名>
└── logs/qNN/运行校验报告.json
```

目录示意中的题号和文件名按当前小问填写。只生成该问要求的结果和实际需要的辅助文件。

图表代码必须从运行生成的数据读取，明确标题、坐标轴、单位、图例、时间/样本索引和数据来源。保存后关闭图形，避免沙箱再次导出。正式图表必须来自真实输入和计算结果。

## Matplotlib 中文字体初始化

生成的每个绘图入口在创建图形前执行以下初始化。默认使用 smyy 沙箱预装的 NotoSansSC-Regular.otf；本地运行可在 FONT_PATH_OVERRIDE 显式填写同一开源字体文件的真实路径，不猜系统字体或自动下载。每个 Python 进程调用 addfont 注册；后续样式不覆盖该设置。

```python
from pathlib import Path

import matplotlib
from matplotlib import font_manager

FONT_PATH_OVERRIDE = ""
font_path = Path(FONT_PATH_OVERRIDE or "/var/lib/smyy-jupyter/.fonts/NotoSansSC-Regular.otf")
font_manager.fontManager.addfont(str(font_path))
font_name = font_manager.FontProperties(fname=str(font_path)).get_name()
matplotlib.rcParams.update({
    "font.family": "sans-serif",
    "font.sans-serif": [font_name],
    "axes.unicode_minus": False,
})
```

字体使用 Google Fonts Noto CJK 开源项目，由沙箱预装；本地使用同一字体并显式配置路径。默认服务器路径仅用于该绘图资源，不改变附件与产物路径规则。不生成字体下载、临时文件或字体目录写入逻辑；字体缺失或注册失败直接报告，不静默回退。生成和静态检查阶段不运行初始化。README_RUN.md 说明沙箱默认路径、本地覆盖位置及所需字体；交付前静态核对各绘图入口的初始化顺序。

## 用户运行包

必须提供：

- `README_RUN.md`：隔离环境、依赖安装、公共数据模块、输入映射与路径配置、只读诊断、各问运行命令、输出位置、验收检查和回传方式
- `requirements.txt`：仅列直接依赖和兼容版本/范围，不执行安装
- `spec.json`
- `quality_contract.json`：质量台账（字段见 `mm-3-自检运行与结果核验/templates/quality_contract.example.json`）
- `expected_outputs.json`
- `run_metadata.json`
- `src/code1_data_prep.py`：全题公共数据整理、附件映射与路径适配，包含只读 `--diagnose` 入口
- `src/run_qNN_具体任务.py`：每问一个完整解题脚本，调用公共加载接口并包含本问校验
- `config/params.json`：仅在需要独立配置时提供

运行说明按 `mm-0-核心速查/references/用户代码路径.md`介绍自动定位与顶部显式覆盖，列出本题已登记的附件名/别名、需填写的实际目录、只读诊断的用法及适用范围。普通解包运行不要求用户先手工执行数据模块；各问调用公共接口完成自身需要的读取和整理。若使用持久化的公共中间数据，明确生成方式、依赖顺序、版本/hash及失效条件，不能依赖上次会话内存。修改源码时公共模块也进入源码快照和哈希清单。

默认交付运行命令供用户执行，未运行的结果标为待运行。总控传入本轮 `authorized_run` 时，代码智能体按授权范围运行并单独交接实际输出。源码交付包 `code/` 下不得出现 `results/`、`figures/` 或 `selftest/run/`。

## 交付信息复用

沿用代码骨架 Skill 的「产物信息归属与交付」。README 引用当前有效输入、入口与输出契约，不重写整套质量台账；默认交付消息给出源码、运行说明、静态结论和明细链接，不另造一份汇总 JSON。下载包保留源码实际依赖的契约和配置。运行记录与原位修复继续使用已有结构。

## 结果文件硬约束

- **禁止占位文本**：结果单元格不得出现 `【待…】`、`TODO`、`XXX`、`占位`；确实缺数据用 `null` + `limit_note`，并在 `deliverables` 标 `DEFERRED`（需用户确认）。
- **禁止占位列**：跨问依赖（如问题四用问题三的词表）必须真实读取上游结果，不能写一句“由问题三带入”。
- **模板表头逐字一致**：xlsx 结果必须写模板副本、只填数值区，`checks` 里加 `header_equals`。
- **全窗口覆盖**：日度结果必须有 `date_coverage`；缺天要输出 0 行或备注，不能静默缺失。

## 交付覆盖矩阵

`quality_contract.deliverables[]` 必须把分析里的每条验收要求映射到输出：

```json
{"id":"<交付项ID>","requirement_anchor":"<当前题目中的要求出处>","output_path":"results/qNN/<实际结果文件名>","status":"DELIVERED"}
{"id":"<交付项ID>","requirement_anchor":"<当前题目中的要求出处>","output_path":null,"status":"DEFERRED","reason":"<用户确认的原因>","approved_by_user":true}
```

`status=MISSING` 直接 FAIL；`DEFERRED` 必须写原因且经用户确认。不得用“时间不够”静默少交。

## 静态检查与交接

交付前必须过静态自检（**不运行解题代码**）：

1. **L0 反模式审计**：`audit_package.py`，查预算口径/参数层级/约束有效性/接受判据/聚合语义/占位符/交付矩阵；
2. **L1 静态与可移植性**：`check_package.py`；
3. **逐问覆盖核对**：每一问的分析要求与 `selected_model_id` 是否在代码和 `expected_outputs.json` 中落地。

入口与断言写法见 `mm-3-自检运行与结果核验`（`run_selftest.py --skip-run`）。静态检查通过也不证明依赖可用、代码能跑或结果可信。

静态源码交接明确已写文件、revision/hash、自检状态、未测试项、缺项，以及 `executed_problem_code:false`、`execution_scope:none`、`selftest_numbers_are_official:false`、`user_executed_verified:false`。用户授权执行另行交接实际执行范围、来源与结果，不把静态报告改成运行报告，也不把实际代跑写成未执行；正式结果仍走 S4。

## 回传清单

用户运行后至少回传：

```text
return_manifest.json
run_log.txt
results/
figures/
source_snapshot/       # 运行前修改过源码时必须提供
```

`return_manifest.json` 至少包含：

- `case_id`、`code_revision`
- `source_code_sha256`、`input_data_sha256`
- `run_timestamp`
- Python/依赖/求解器环境
- 执行命令、退出码、seed
- `files[]` 中每个文件的相对 `output/` 路径、`sha256`、`question_id`、`kind`；CSV/JSON/XLSX 另写 `units` 对象，键为全部契约字段名、值逐项与 expected_outputs.outputs[].fields[].unit 一致，无量纲写 `1`。其他格式不伪造数值字段单位。

生成回传清单的逻辑随运行包提供，直接使用本次冻结输出契约的字段单位，不让用户手工补单位。示例结构（实际字段与单位来自本题）：`{"path":"results/q01/指标.csv","sha256":"<实测哈希>","question_id":"q01","kind":"csv","units":{"<契约字段名>":"<契约单位>"}}`。

只有版本、hash、结构、单位和范围均核验通过，才能登记 `user_executed_verified`；用户口述数字或截图只能标记 `user_reported_unverified`。用户明确确认前不得进入论文阶段。

## 失败与重生成

- 环境失败：先修依赖或运行说明。
- 输入失败：修字段、单位、清洗规则或要求用户修数据。
- 实现失败：升 revision 修源码。
- 模型失败：保留证据，修约束/路线并重新确认模型。
- 版本、输入或模型变化：保留原运行证据，按上述复用规则核对实际影响；受影响结果与下游标 `STALE`，未受影响的问保留原版本来源。仅更新展示不使数值结果失效。
