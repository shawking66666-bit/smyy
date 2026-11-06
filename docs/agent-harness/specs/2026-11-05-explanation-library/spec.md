# 首批模板契约与本地运行时（P1–P2）

状态：M1 契约 SPEC_FROZEN，整体 IMPLEMENTING。协议 `explanation-v1`，schema `1.0.0`，模板版本另记。单个 spec 是一个档，scenes 为档内幕。P1b 已冻结动作、绑定、反馈、状态导出与外部输入；P2 仅实现单幕 scene-demo，完整档编排留后续阶段。

## 规则

- `scope=global|question` 使用独立 schema。`delivery=scene-demo` 允许单幕能力验证；`full` 要求全局目标、对象、问题地图、方向，或小问任务、选模及理由、交付与验证。不能把单幕冒充全档。
- 来源按 document_ref/version/locator 登记；步骤 source_refs 必须可解析；有限计算只使用登记 ID，不执行配置代码或表达式。
- 教学合成输入以 `data_status=synthetic` 明示；正式结果需要 verified_result 与 result_refs，缺结果保持 pending。入口检验结构和引用一次。
- 注册表分别列 explain/replay/compute 的条件。首批两项为 local-prototype / render_available=true，仅 scene-demo；查询成功不等于完整档可生成，replay 无候选。
- 显式协议在旧解析、facts、清洗和 enrich 前分流；explanation-v1 分派同一新生成函数，未知协议拒绝。独立 QA 核对新版文件与证据，不以旧阈值或自测放行。

## 验收条件

1. AC1：两个 schema 与两个首批模板精确版本详情可读；注册项有范围、限制、数据条件、模式、编辑字段与示例。未知 ID/版本不降级。
2. AC2：资源分配和预测偏差各有全景、小问夹具；均标合成与待运行。全局/小问互套、缺字段、错误来源/焦点引用和未知计算 ID 返回字段路径。
3. AC3：只读 list_templates 按 scope、purpose、data_shape、mode 精确筛选；无匹配返回空 candidates 与原因。get_template 返回可本地定位的 schema bundle 和最小示例。stdout 为 JSON。
4. AC4：新协议不进入旧清洗补齐；缺 --inputs 返回 MISSING_INPUT、旧自测/未知协议返回 UNSUPPORTED_CAPABILITY，均不创建输出；旧测试继续运行。新 QA 不伪通过。
5. AC5：S2、子智能体及三个 mm-2 Skills 一致说明单幕原型与分流，不提前启用新版默认完整 S2。记录源/运行态区别及前端收集条件。

P2 已实现实际 render_explanation、输入绑定预检、共享运行时与独立静态 QA。M2 必须另有真实智能体调用证据。没有未决的权限/API/数据库变更；有限计算仅限登记的一元公式，不是求解能力。

## 下一切片：P1b → P2b

用户已授权开始下一步。范围沿用 task.md，不修改前端或运行态。

- AC6：冻结 set-parameter/select-object 操作、model.x/model.y/state.step_index 绑定、parameter-sign 反馈规则与状态导出 schema。引用、范围或模式不匹配时定位字段拒绝；纯讲解不隐式推进数据时间。
- AC7：inputs 清单按 document_ref 映射实际路径、版本和 SHA-256；预检实际读取、校验哈希、解析 Markdown 标题/JSON Pointer；外部数字数组通过 data_refs 绑定，工具响应只返摘要。非教学小问按 selection_ref 对账当前所选模型。
- AC8：两个首批模板可经独立 render_explanation 生成确定性离线 HTML、质量报告及 manifest，来源输入缺失/错误时不生成。只开放 scene-demo；整档编排留待 P4–P6，不把基础结构过检冒充完整交付。
- AC9：同一状态驱动参数计算、曲线、公式、读数和动态文案。播放/暂停/跳步/回看/复位/探索共用状态；手动操作暂停、继续保留探索值；有显式动作的步骤才修改参数。计算无自由求值。
- AC10：新版独立静态 QA 核对产物哈希、内嵌配置、报告和来源元数据，不复用旧密度阈值。浏览器、理解测试和真实智能体证据分别记录，未实测不通过 M2。

动作、绑定、反馈注册表是实现能力上限；首批模板均不支持 replay 或数据时间跳转。外部数组预检仅证明来源/形态可绑定，不代表任意数组已获模板消费能力。

## P4 本地全局模板族

用户授权继续下一阶段，后端保持不改。P3交接未通过，不升级整体接入状态。

- AC11：新增global-question-map与global-route，均以精确版本可查询、获取详情、生成和独立QA；原scene-demo与小问限制保持。
- AC12：问题地图支持1–8问、显式无依赖/递进/分支，确定性按依赖分层，不按题号猜边；拒绝重复、未知依赖、自环及环，错误定位字段。选择某问展示任务、条件增量、交付与来源。
- AC13：路线为输入→分析方向→验证交付三段，逐拍突出当前阶段与连线；候选、已选、待验证状态可见，不宣称新求解。相同播放器管理幕、拍、焦点与复位，自动播放可以跨幕。
- AC14：full global包含目标、对象全景、完整问题地图与路线，三类模板各覆盖一次；scope/context与各幕引用一致。小问full仍拒绝，单幕不冒充全档。地图可配置相对当前输出目录的小问HTML入口，仅在实际文件存在时开放，入口哈希纳入manifest/QA；未提供则展示待提供状态。
- AC15：资源分配与预测偏差各一份完整三幕样例及各模板单幕样例；两种问数与依赖形态、真实播放器/QA测试、1440/768/390浏览器、键盘、低动效和离线检查。仅报告本地证据，不修改远端或已有五档成品。
