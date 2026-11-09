# explanation-v1 配置草稿与来源账本（教学合成 · 单幕 scene-demo）

版本 1.0，case_id 20261106_clinic_p3_bb0a4d，协议 explanation-v1，交付范围 scene-demo（不是完整 S2）。

## 一、来源指针

当前分析版本指针由 `analysis_result.json` 的 `primary_artifacts` 给出，值为 `analysis_current.md`，版本标签 `1.0`，状态 `confirmed-teaching-fixture`。本文件不复制其正文，只登记指针。

| 来源别名 | 文档 | 版本 | 定位方式 |
|---|---|---|---|
| analysis | analysis_current.md | 1.0 | Markdown 标题 |
| selection | solution_map.json | 1.0 | JSON Pointer /routes/q01/selected_model_id |
| parameter_a | facts.json | 1.0 | JSON Pointer /parameters/a |
| parameter_b | facts.json | 1.0 | JSON Pointer /parameters/b |

## 二、口径账本

| 项 | 内容 |
|---|---|
| 机制 | 一元仿射 y = a*x + b，a=3，b=5 |
| 输入 x | 容量，单位「容量单位」，范围 0 到 8，初值 2，步长 0.5，精度 1 位 |
| 输出 y | 教学服务量，单位「人次」，精度 2 位 |
| 数据状态 | synthetic（教学合成） |
| 结果状态 | pending（无正式结果） |
| 选模 | teaching-clinic-affine，选择来源 acceptance_fixture，本轮不改 |

## 三、候选查询记录

全局查询：scope=global，purpose=objects-and-relations，data-shape=object-graph，mode=explain，返回候选 global-panorama@1.0.0，render_available=true。
小问查询：scope=question，purpose=parameter-effect，data-shape=scalar-function，mode=compute，返回候选 question-parameter-effect@1.0.0，render_available=true。
两个候选均精确命中，无降级选型，无 planned 候选。

## 四、边界

不重新求解，不宣称最优，不新增题面未给数据；教学合成与待运行状态必须在配置中显式声明。
