# explanation-v1 调用契约与本地原型

当前可运行：目录查询、精确版本详情、结构/实际输入预检、两个模板的单幕离线渲染与独立静态 QA。注册状态为 local-prototype，render_available=true，仅支持单幕 scene-demo；full 编排、M2 真实智能体闭环和运行态接入未完成。

资源通过 Skill scripts 的 `__file__` 定位；不要复制到会话目录再靠 cwd 找资源。以下 `<RUN>` 沿用 mm-0 的包装器。

```
<RUN> explanation_catalog.py list_templates --scope global --purpose objects-and-relations --data-shape object-graph --mode explain
<RUN> explanation_catalog.py get_template --template-id global-panorama --version 1.0.0
<RUN> explanation_catalog.py list_templates --scope question --purpose parameter-effect --data-shape scalar-function --mode compute
<RUN> explanation_catalog.py get_template --template-id question-parameter-effect --version 1.0.0
<RUN> explanation_catalog.py validate_spec --spec "artifacts/<case_id>/analysis/explanation_spec.json"
<RUN> explanation_catalog.py validate_spec --spec "artifacts/<case_id>/analysis/explanation_spec.json" --inputs "artifacts/<case_id>/analysis/explanation_inputs.json"
```

list/get 是计划中的两个逻辑操作，validate_spec 是本地预检辅助操作。scope/purpose/data-shape/mode 精确筛选，不从自然语言猜测；可用值见 registry.json。候选可包含 planned，调用方必须读取 render_available，不能以“查到”作为“可生成”。无匹配返回 `status=ok,candidates=[],reason`，不降级选型。get 返回 template、按文件名组织的 schemas bundle、example；其中 `$ref` 按 bundle 文件名离线解析。

## 生成与独立验收

```
<RUN> render_explanation.py --spec "artifacts/<case_id>/analysis/explanation_spec.json" --inputs "artifacts/<case_id>/analysis/explanation_inputs.json" --out-dir "artifacts/<case_id>/animation"
<RUN> "<MM2_ACCEPT>/check_explanation.py" --animation "artifacts/<case_id>/animation" --out "artifacts/<case_id>/qa/qa_animation.json"
```

inputs 符合 schemas/inputs.schema.json，documents 按 document_ref 映射 path/version/sha256。相对 path 以 inputs 文件所在目录为基准。SHA-256 必须是实际 UTF-8 输入字节的十六进制摘要，版本与 source_map 一致；该版本标签由父任务权威指针提供，哈希/标签一致不等于库审核了分析正确性。生成前读取并核对实际文件、Markdown 标题或 JSON Pointer，不扫描目录、不回退现算。样例见 examples/*-inputs.json。输出仅写平台允许的本会话产物目录，沿用现有文件权限，不另造沙箱。

单幕使用独立输出目录，含另一份 HTML 时不覆盖混合档组。HTML 内联 CSS/ES module，无 CDN；生成配置副本、质量报告及 _generation_manifest.json，登记来源版本/实际哈希、模板版本和资产哈希。前端按原 animation/*.html 与 qa/qa_animation.json 收集，但单幕样例不可当完整 S2 提交；前端真实预览/下载/交接仍待 P3。

成功返回 `status=generated,protocol,schema_version,resolved_templates,html_files,quality_report,manifest,qa_path,handoff_status=pending_qa`。独立 QA 未通过不可称交付完成。失败统一 `status=error,errors=[{code,field_path,message}]`、非零退出。INVALID_SPEC 按字段修配置，MISSING_INPUT 列缺件，UNSUPPORTED_CAPABILITY 换兼容模板或报告缺口；文件访问错误保留 INPUT_ACCESS_ERROR，不能当配置错误无限重试。同类配置错误最多三轮，之后回父编排。

旧 render_animation.py 看到显式 explanation-v1 时在题面/facts/enrich 之前分派到同一新生成函数，必须传 --inputs；新任务优先直接用 render_explanation.py。--deterministic 仍拒绝新版。check_animation.py 看到新版质量报告分派独立新 QA，未知协议拒绝；不套旧幕数/四块/密度阈值。QA 检查文件/内嵌配置/报告/来源实际哈希，浏览器和真实智能体项保留 NOT_TESTED，不以退出码0声称所有验收完成。

## 内容边界

scope schema 管整档；每幕 content_schema 只管该幕。scene-demo 是局部能力样例，full 才要求整档的全部公共内容。即使 full 结构通过，也不表示内容覆盖与真实来源已审核。

source_map 的 document_ref/version/locator 三项必需；format 缺省 markdown-heading（locator 为实际标题），或 json-pointer（例如 /routes/q01/selected_model_id，支持 ~0/~1）。每拍及对象/关系/变量/输出逐项 source_refs。非 synthetic 小问必须给 context.selection_ref，指向实际 JSON 中当前 selected_model_id；预检对账，不允许为适配模板改选模型。

data_refs 按别名声明 source_ref/unit/dimension，source_ref 必须指向 JSON Pointer 的数字数组。入口解析至少两个有限数字；响应仅返回 count/unit/dimension 摘要，内部绑定保留完整数组。首批模板不消费外部轨迹、不支持 replay，数组不会自动画成求解曲线；只登记已读来源，不冒充结果。示例的公式曲线明确来自登记的一元模型。

linear-v1 实现 y=a*x+b；quadratic-v1 实现 y=a*x*x+b*x+c。只执行登记公式，不运行文本求值。x 范围、步长、单位、精度由 variable 声明，y 单位/精度由 output 声明。explain 仅显示机制、禁用参数探索；compute 可在声明范围内探索，不调用求解器。公式/曲线/读数/反馈共享 computeModel 和同一播放器状态。

## 动作、绑定与状态（P1b 冻结）

- 全景支持 action={type:select-object,object_id}；焦点只能引用该幕对象。标签最多16字，更多内容放 description，构图支持2–6对象、1–8关系。
- 参数模板支持 action={type:set-parameter,parameter_id:x,value}；只允许界内值，不可放在 explore 拍里偷偷重置探索。普通拍不改变参数，明确含动作的拍在跳入/回看时重放动作。
- state_bindings 是简单别名 → model.x/model.y/state.step_number 的映射，caption/explanation 用 {{别名}} 插值，不执行表达式；全景仅导出 state.step_number。参数 feedback_rule_id=parameter-sign 按同一 y 状态显示正/零/负反馈，不推断哪个方案更优。
- 状态导出符合 schemas/state.schema.json：scene_id、step_id、time_index、parameters、focus_ids、playing。time_index 与讲解拍分开，首批模板无时间维度，恒为0；不支持 seek。一个播放器控制播放和焦点，一个讲解定时器；手动拖动/选对象暂停，继续保留探索值，复位明确恢复初值。此版只导出，不提供未实现的快照导入。

registry 的 actions/state_bindings/feedback_rules/compute_ids 是能力上限；未知操作、绑定、反馈或模型按字段报错，不回退自由 HTML。契约字段与模板版本分开记录，未实现的 replay 无候选。

examples 中四个有效配置均为教学合成、待运行；invalid-focus.json 预期 INVALID_SPEC，路径为 `$.scenes[0].steps[0].focus_ids[0]`。示例不是给真实智能体验收的最终配置。
