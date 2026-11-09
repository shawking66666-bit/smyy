# explanation-v1 调用契约与本地原型

当前可运行：目录查询、精确版本详情、结构/实际输入预检、三个全局与六类小问模板的离线渲染和独立静态QA。注册状态为local-prototype，render_available=true。全局支持三幕full、小问支持2–3幕full，各类均有scene-demo。M2真实智能体闭环和运行态接入未完成。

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

每档使用独立输出目录，含另一份根HTML时不覆盖混合档组。HTML内联CSS/ES module，无CDN；生成配置副本、质量报告及_generation_manifest.json，登记来源版本/实际哈希、模板版本和资产哈希。全局full仍仅表示全局分析档，不是完整S2档组。前端原有收集与展示方式保留，真实交接仍待P3。

## P4 全局模板族与完整档

- `global-panorama@1.0.0`：2–6对象、1–8关系。
- `global-question-map@1.0.0`：1–8问、最多12条依赖边，`content.question_ids`引用`context.question_map`，按显式depends_on排版，无依赖时不画假连线；重复、未知、自身依赖和环在入口拒绝。每问需task、conditions、deliverables、source_refs，点击/键盘选择时任务详情、讲解拍和焦点同步。
- `global-route@1.0.0`：`content.stages`按inputs/approach/verification三段排列，各段含id、label、description、items、source_refs；items明确input/candidate/selected/pending/verified。结果pending时不允许显示verified项。

`delivery=full,scope=global`恰含上述三类幕各一次，context.objects登记全景对象ID，question_map覆盖所有小问，direction登记已审核方向。生成01_全局问题分析.html，共用一个播放器；自动播放跨幕，上一拍可回前幕，复位回首幕首拍。场景切换淡入淡出、关系连线随当前问高亮、路线进度点持续移动；不把这些全局编排当作小问机制模拟。

查询新增purpose/data-shape分别为question-dependencies/question-dag、analysis-route/three-stage-route，模式均explain。示例examples/{allocation,forecast}-global-full.json及对应overview-inputs.json。示例与P4注册项由scripts/verify/build-explanation-global-examples.py维护生成；不要单独手改生成的示例。

可选`context.question_map[].entry_file`是输出目录内的相对HTML路径，例如q01/02_小问示例.html。调用者须先提供真实小问页面，生成器只测量和保留，不补造；不存在返回MISSING_INPUT且不生成全局页，路径不得跳出输出目录。manifest.entry_files_sha256及独立QA核对该页面实际字节。未提供入口时显示“该问讲解尚未提供”，不出现坏链接。打包离线完整档时必须一并保留入口文件及其依赖。

成功返回 `status=generated,protocol,schema_version,resolved_templates,html_files,quality_report,manifest,qa_path,handoff_status=pending_qa`。独立 QA 未通过不可称交付完成。失败统一 `status=error,errors=[{code,field_path,message}]`、非零退出。INVALID_SPEC 按字段修配置，MISSING_INPUT 列缺件，UNSUPPORTED_CAPABILITY 换兼容模板或报告缺口；文件访问错误保留 INPUT_ACCESS_ERROR，不能当配置错误无限重试。同类配置错误最多三轮，之后回父编排。

旧 render_animation.py 看到显式 explanation-v1 时在题面/facts/enrich 之前分派到同一新生成函数，必须传 --inputs；新任务优先直接用 render_explanation.py。--deterministic 仍拒绝新版。check_animation.py 看到新版质量报告分派独立新 QA，未知协议拒绝；不套旧幕数/四块/密度阈值。QA 检查文件/内嵌配置/报告/来源实际哈希，浏览器和真实智能体项保留 NOT_TESTED，不以退出码0声称所有验收完成。

## P5 小问模板族与配方

小问始终显示context.task、model_reason、mechanism和当前selected_model_id；不为适配模板改选模型。以下模板精确版本均1.0.0，除约束和参数可compute外均只支持explain；不提供replay、求解或自由表达式。

| 模板 | 内容与范围 | 交互与反馈 |
|---|---|---|
| question-parameter-effect | 原linear-v1/quadratic-v1及variable、output | 公式、曲线、参数和读数同源 |
| question-constraint | interval-v1，variable与闭区间lower/upper，边界须在控件范围内 | 拖动一维位置，给上下界违反量；满足当前边界不代表其他约束通过 |
| question-compare | left_label/right_label、1–6个metrics，各有left/right/unit/precision/criterion与来源 | 两值共用零点与尺度，右减左；可声明1–6项components.delta并对账总和；higher/lower/neutral仅判断当前指标 |
| question-process | 2–6个nodes、1–8个稳定entities、2–8个frames及initial_index | 每帧positions完整且唯一登记entity_id/node_id；同一SVG对象迁移，阶段控件只读已声明状态，不生成算法轨迹 |
| question-timeline | 2–12个严格递增times（value/label）、1–8个events及decisions、initial_index | 信息只在reveal_index之后显示；决策按start_index/end_index分为未开始/可调整/已执行，结束时刻仍可调整 |
| question-evidence | 1–4个claims、1–6个checks及limitations | pending/limited/supported结论与pending/verified/failed检验；缺结果明确待运行，数字不以占位结果图代替 |

新增标量限制[-1e12,1e12]，具名节点/指标标签最多24字符；过程节点自动分行，长细节放讲解。证据claim.result（value/unit/precision/source_ref）只能出现在supported结论；其来源须同时列于claim.source_refs与result_refs并为实际JSON Pointer。--inputs入口实际读取后逐值对账，非教学配置还须提供当前选模引用；verified检验必须引用result_refs。模板不判断引用结论的数学正确性。

`delivery=full,scope=question`要求2–3个不同小问模板、至少一幕机制并以question-evidence收尾，context须含deliverables和verification。同一播放器管理全部幕。完整小问按 `q01` 至 `q08` 依次输出 `02_小问完整讲解.html` 至 `09_小问完整讲解.html`，与全局 `01` 一起排序，避免前端按同名合并。recipes/question/{parameter,bounded,comparison,flow-time}.json记录四种可选编排，examples/{allocation,forecast}-question-*-full.json是完整配置；配方不自动从分析猜字段。单幕示例不会被当作完整小问档。

过程/时间线新增action={type:seek,time_index}，首拍seek须与initial_index一致。普通讲解拍不会改变数据索引；手动阶段/时间操作暂停自动讲解，继续不重置索引，复位回首幕首拍和各幕初值。字幕可以绑定model.frame_label/model.time_label，因而手动探索后仍与主视觉一致。seek仅在这两类模板可用，不能混入set-parameter或select-object的字段。

P5注册项、配方及示例由scripts/verify/build-explanation-question-examples.py生成，不手改生成文件。两题材来源清单为examples/*-question-family-inputs.json，全部标教学合成与待运行；真实来源及当前选模必须在实际调用时注入。

## P6 配置改版与来源核验

读取当前分析版本后检查旧档和当前来源。输入仍是父任务注入的权威清单。

```
<RUN> explanation_catalog.py check_sources --animation "artifacts/<case_id>/animation/q01/v1" --inputs "artifacts/<case_id>/analysis/q01-current-inputs.json"
<RUN> render_explanation.py --spec "artifacts/<case_id>/analysis/q01-v2-spec.json" --inputs "artifacts/<case_id>/analysis/q01-current-inputs.json" --previous "artifacts/<case_id>/animation/q01/v1" --out-dir "artifacts/<case_id>/animation/q01/v2"
<RUN> "<MM2_ACCEPT>/check_explanation.py" --animation "artifacts/<case_id>/animation/q01/v2" --out "artifacts/<case_id>/qa/q01-v2.json"
```

`check_sources` 读取旧档清单和当前引用文件，校验注入摘要后返回 `CURRENT` 或 `STALE`，并列出变化文档。版本标签和文件内容任一变化即过期，平台换了注入路径但版本和字节一致时仍为当前。注入缺件或摘要不符按错误报告。命令只检查本档引用文档，不直接改台账。

`--previous` 允许改标题、各拍的字幕和说明，以及参数或区间控件的初值。新版引用、选模、公式、证据、模板及渲染资产保持原样。新版清单记录 `revision.number` 和上一份交付配置的 SHA-256。根目录已有文件、来源变化、关联小问页面变更或超出可编辑字段时，在写产物前拒绝。来源变化时由总控按问标记 `STALE`，按已确认的新分析重新映射受影响档。各档独立 QA 后再交接。全局离线导航引用现有相对路径，若关联小问页面换版，重新生成并验收全局页的链接清单。

## 内容边界

scope schema 管整档；每幕 content_schema 只管该幕。scene-demo 是局部能力样例，full 才要求整档的全部公共内容。即使 full 结构通过，也不表示内容覆盖与真实来源已审核。

source_map 的 document_ref/version/locator 三项必需；format 缺省 markdown-heading（locator 为实际标题），或 json-pointer（例如 /routes/q01/selected_model_id，支持 ~0/~1）。每拍及对象/关系/变量/输出逐项 source_refs。非 synthetic 小问必须给 context.selection_ref，指向实际 JSON 中当前 selected_model_id；预检对账，不允许为适配模板改选模型。

data_refs 按别名声明 source_ref/unit/dimension，source_ref 必须指向 JSON Pointer 的数字数组。入口解析至少两个有限数字；响应仅返回 count/unit/dimension 摘要，内部绑定保留完整数组。首批模板不消费外部轨迹、不支持 replay，数组不会自动画成求解曲线；只登记已读来源，不冒充结果。示例的公式曲线明确来自登记的一元模型。

linear-v1 实现 y=a*x+b；quadratic-v1 实现 y=a*x*x+b*x+c。只执行登记公式，不运行文本求值。x 范围、步长、单位、精度由 variable 声明，y 单位/精度由 output 声明。explain 仅显示机制、禁用参数探索；compute 可在声明范围内探索，不调用求解器。公式/曲线/读数/反馈共享 computeModel 和同一播放器状态。

## 动作、绑定与状态（P1b 冻结）

- 全景支持 action={type:select-object,object_id}；焦点只能引用该幕对象。标签最多16字，更多内容放 description，构图支持2–6对象、1–8关系。
- 参数模板支持 action={type:set-parameter,parameter_id:x,value}；只允许界内值，不可放在 explore 拍里偷偷重置探索。普通拍不改变参数，明确含动作的拍在跳入/回看时重放动作。
- state_bindings为简单别名映射，caption/explanation用{{别名}}插值，不执行表达式。各模板只导出注册表声明的绑定；除原model.x/model.y/state.step_number外，P5约束导出model.lower_violation/model.upper_violation，序列导出state.time_index及对应帧/时刻标签。parameter-sign反馈按当前y状态，interval-status反馈按当前违反量。
- 状态导出符合schemas/state.schema.json：scene_id、step_id、time_index、parameters、focus_ids、playing。只有过程/时间线使用数据索引及seek，其他模板time_index恒为0。一个播放器控制全部状态与定时器；手动拖动/选择暂停，继续保留探索值，复位恢复初值。此版只导出，不提供未实现的快照导入。

registry 的 actions/state_bindings/feedback_rules/compute_ids 是能力上限；未知操作、绑定、反馈或模型按字段报错，不回退自由 HTML。契约字段与模板版本分开记录，未实现的 replay 无候选。

examples 中的有效配置均为教学合成、待运行；invalid-focus.json 预期 INVALID_SPEC，路径为 `$.scenes[0].steps[0].focus_ids[0]`。示例不是给真实智能体验收的最终配置。
