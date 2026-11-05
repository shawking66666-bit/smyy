# 首批模板的基础契约（P1 切片）

状态：本切片 SPEC_FROZEN，整体 IMPLEMENTING。协议 `explanation-v1`，schema `1.0.0`，模板版本另记。单个 spec 是一个档，scenes 为档内幕。当前覆盖基础内容与来源引用；完整 M1 尚需冻结动作、状态绑定、反馈和外部数组的细节，不把该切片视为整体协议全部完成。

## 规则

- `scope=global|question` 使用独立 schema。`delivery=scene-demo` 允许单幕能力验证；`full` 要求全局目标、对象、问题地图、方向，或小问任务、选模及理由、交付与验证。不能把单幕冒充全档。
- 来源按 document_ref/version/locator 登记；步骤 source_refs 必须可解析；有限计算只使用登记 ID，不执行配置代码或表达式。
- 教学合成输入以 `data_status=synthetic` 明示；正式结果需要 verified_result 与 result_refs，缺结果保持 pending。入口检验结构和引用一次。
- 注册表分别列 explain/replay/compute 的条件。planned 注册项可被查询，但 `render_available=false`；查询成功不等于可渲染。
- 新协议或未知显式协议在旧解析、facts 计算、清洗和 enrich 前分流。当前新运行时未实现时以 JSON 错误非零退出，不回退旧生成器。验收遇新协议质量报告时明确 FAIL，不以旧阈值或自测放行。

## 验收条件

1. AC1：两个 schema 与两个首批模板精确版本详情可读；注册项有范围、限制、数据条件、模式、编辑字段与示例。未知 ID/版本不降级。
2. AC2：资源分配和预测偏差各有全景、小问夹具；均标合成与待运行。全局/小问互套、缺字段、错误来源/焦点引用和未知计算 ID 返回字段路径。
3. AC3：只读 list_templates 按 scope、purpose、data_shape、mode 精确筛选；无匹配返回空 candidates 与原因。get_template 返回可本地定位的 schema bundle 和最小示例。stdout 为 JSON。
4. AC4：新协议不会进入旧清洗补齐；生成未实现时返回 UNSUPPORTED_CAPABILITY，不创建输出；旧测试继续运行。新 QA 不伪通过。
5. AC5：S2、子智能体及三个 mm-2 Skills 一致说明阶段与分流，不提前启用新版默认生成。记录源/运行态区别及前端收集条件。

P2 剩余工作为实际 render_explanation、数据绑定、运行时、独立 QA；M2 必须另有真实智能体调用证据。没有未决的权限/API/数据库变更。本切片不承诺有限计算已受测试支持。
