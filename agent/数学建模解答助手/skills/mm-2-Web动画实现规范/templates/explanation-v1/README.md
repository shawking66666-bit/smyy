# explanation-v1 初始契约与目录

当前可运行：目录查询、精确版本详情、配置结构及引用预检。两个注册项均为 planned，**不能生成 HTML**。此目录不代表 M2 或运行态接入完成。

资源通过 Skill scripts 的 `__file__` 定位；不要复制到会话目录再靠 cwd 找资源。以下 `<RUN>` 沿用 mm-0 的包装器。

```
<RUN> explanation_catalog.py list_templates --scope global --purpose objects-and-relations --data-shape object-graph --mode explain
<RUN> explanation_catalog.py get_template --template-id global-panorama --version 1.0.0
<RUN> explanation_catalog.py list_templates --scope question --purpose parameter-effect --data-shape scalar-function --mode compute
<RUN> explanation_catalog.py get_template --template-id question-parameter-effect --version 1.0.0
<RUN> explanation_catalog.py validate_spec --spec "artifacts/<case_id>/analysis/explanation_spec.json"
```

list/get 是计划中的两个逻辑操作，validate_spec 是本地预检辅助操作。scope/purpose/data-shape/mode 精确筛选，不从自然语言猜测；可用值见 registry.json。候选可包含 planned，调用方必须读取 render_available，不能以“查到”作为“可生成”。无匹配返回 `status=ok,candidates=[],reason`，不降级选型。get 返回 template、按文件名组织的 schemas bundle、example；其中 `$ref` 按 bundle 文件名离线解析。

## P2b 已确定的生成入口（尚未实现，不要调用）

```
<RUN> render_explanation.py --spec "artifacts/<case_id>/analysis/explanation_spec.json" --inputs "artifacts/<case_id>/analysis/explanation_inputs.json" --out-dir "artifacts/<case_id>/animation"
```

inputs 为 document_ref → 本轮实际可读文件路径、version 的映射；引用大数组时通过 source_map 定位，禁止把数组塞进调用响应。生成应校验实际文件、版本和字段，记录 SHA-256，不能用 spec 声称的来源代替实读；此部分属于下一切片。输出路径仅可为平台允许的本会话产物目录，沿用现有文件权限，不在库内另造沙箱。

成功返回 `status=generated,protocol,schema_version,resolved_templates,html_files,quality_report,manifest,qa_path,handoff_status=pending_qa`。独立 QA 未通过不可称交付完成。失败统一 `status=error,errors=[{code,field_path,message}]`、非零退出。INVALID_SPEC 按字段修配置，MISSING_INPUT 列缺件，UNSUPPORTED_CAPABILITY 换兼容模板或报告缺口；文件访问错误保留 INPUT_ACCESS_ERROR，不能当配置错误无限重试。同类配置错误最多三轮，之后回父编排。

当前若把显式新协议交给旧 render_animation.py，会在题面解析、facts 回退和 enrich 之前非零拒绝；`--deterministic` 也不能绕过。旧验收看到显式协议质量报告会 FAIL，等待新版独立 QA 实现，不套旧固定幕数/四块/密度阈值。

## 内容边界

scope schema 管整档；每幕 content_schema 只管该幕。scene-demo 是局部能力样例，full 才要求整档的全部公共内容。即使 full 结构通过，也不表示内容覆盖与真实来源已审核。

source_map 的 document_ref/version/locator 三项必需；每拍及对象/关系/变量/输出逐项 source_refs，focus_ids 只引用本幕对象（全景）或 x/y/formula（参数）。模板选择不能改变 context.selected_model_id；validator 不代替上游 solution_map 对账，后续 renderer/映射仍需核实实际输入。

linear-v1 规划公式 y=a*x+b；quadratic-v1 为 y=a*x*x+b*x+c。公式是注册语义，不执行文本求值。x 范围、步长、单位与精度由 variable 声明，y 单位/精度由 output 声明。当前仅校验配置，没有实现或声称验证计算逻辑。

planned 模式条件在 registry 中分别声明，replay 当前无候选。运行时的 action、state_bindings、feedback_rule_id、时间/参数状态导出和大数组绑定细节留在 P1 剩余项完成后冻结；当前 schema 拒绝这些未定义字段，避免静默忽略。

examples 中四个有效配置均为教学合成、待运行；invalid-focus.json 预期 INVALID_SPEC，路径为 `$.scenes[0].steps[0].focus_ids[0]`。示例不是给真实智能体验收的最终配置。
