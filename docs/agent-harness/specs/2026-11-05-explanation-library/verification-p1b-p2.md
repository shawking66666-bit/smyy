# P1b–P2 实施与验收 · 2026-11-05

整体状态 IMPLEMENTING。M1 契约冻结与库级检查通过，P2 两个单幕本地原型可运行。M2 的真实智能体闭环尚未执行，不进入模板族扩充或运行态部署。

## 已实现

- 冻结动作、状态绑定、动态反馈、状态导出、inputs schema 与外部数组引用；registry 逐模板声明能力，不执行自由表达式。全景对象2–6个、关系1–8条、短标签至多16字。
- 实际输入预检：显式路径/版本/SHA-256；Markdown 标题及 JSON Pointer；大数组在内部绑定、响应只返摘要；非教学小问对账实际 JSON 的当前 selected_model_id。缺文件/缺引用/版本错误/哈希错误分别回报字段路径。
- render_explanation.py：两个模板的单幕确定性离线 HTML，内联 runtime.js/layouts.css，输出配置副本、quality_report 与 manifest。仅支持 scene-demo，full 明确报能力不足；有其他 HTML 的目录不混写。来源预检失败时不生成。
- 统一播放器与组件：自动对象布局、关系箭头、键盘点选、线性/二次曲线、公式项焦点、滑杆、精确读数、动态正/零/负反馈、来源和待运行状态。手动操作暂停，继续保留探索值，复位恢复示例。讲解拍和数据时间分开，首批 time_index=0。
- check_explanation.py 独立静态验收；旧 render/check 按显式协议分派新版，保留旧闸门和旧自测，未知协议不回退。总控、子智能体及三个 mm-2 Skills 已同步说明。

无数据库/后端/API/工作台/旧样板/运行态变更，未部署。用户随后发来的“已发送提示”修改要求已明确撤回，本轮没有实施该修改。

## 可复核产物

产物根目录：`outputs/explanation-library-p2/`。

- allocation-global/animation/01_全景示例.html
- allocation-question/animation/02_小问示例.html
- forecast-global/animation/01_全景示例.html
- forecast-question/animation/02_小问示例.html
- 每套独立的配置副本、manifest、quality_report 与 qa/qa_animation.json
- browser-report.json、browser-export-state.json、verify-browser.mjs 和本地 node-test.log；8张验收截图已按用户要求清理，保留文字结果与测试记录

四套均为教学合成输入、正式结果 pending。单幕示例是库级交付，不能提交成整套 S2 动画。

## 验收追溯

| 条件 | 实际证据 | 结果与边界 |
|---|---|---|
| AC1–AC5 基础契约及新旧分流 | explanation_contract_test.py；旧动画回归；三份 Skills、S2及子智能体说明复核 | 通过；不启用默认完整 S2 |
| AC6 动作/绑定/反馈/状态导出 | 真实 validator 拒绝未知或不适用绑定/动作、越界值和缺引用；Node 直接执行 runtime.js；浏览器实际下载状态 JSON | 通过；不提供快照导入或时间 seek |
| AC7 实际输入 | explanation_inputs_test.py 读真实临时文件：哈希、版本、缺文件、JSON Pointer 转义、外部数字数组与当前选模不一致 | 通过；不代替分析语义审核 |
| AC8 两模板跨内容生成 | 两种题材×两种 scope；重复生成 HTML 字节一致；缺输入/full档拒绝；四套 QA | 每套13 PASS、0 FAIL、2 NOT_TESTED |
| AC9 播放与数值一致 | Node 直接调用真实计算器：线性、二次、正/零/负；探索→暂停→继续→回看→复位；Chrome实际拖动、自动播放到下一拍、选对象及导出状态 | 通过已测路径；无求解器能力 |
| AC10 独立 QA | 检查 HTML/配置/报告哈希、清单完整、实际来源哈希、内嵌配置、模板/协议版本、离线及证据状态；修改生成物后 QA 报 FAIL | 通过；QA仍保留视觉/真实智能体 NOT_TESTED，浏览器证据单列 |

## 执行命令与结果

本机 Python 使用现有 Codex runtime 的 dependencies/python/python.exe，以下命令前的解释器为该绝对路径；平台仍用既有 `<RUN>`。

- `-m unittest discover -s tests -p '*_test.py'`：31/31 通过，包含原动画回归、基础契约及新增输入/生成/验收测试。
- `node --test tests/explanation-runtime.test.mjs tests/animation-task-isolation.test.mjs tests/animation-slider-labels.test.mjs`：16/16 通过；运行时后续调整另运行4项定向测试通过。
- `node --test --test-reporter=spec tests/*.test.mjs`（等价 npm test 脚本）：392项，380通过、12失败，退出码1。失败仍位于上一轮记录的 achievement-library 9项、gate-resume-follow 2项、word-export 1项；未改动这些实现或顺手修复。完整输出在 outputs/explanation-library-p2/node-test.log，不宣称全量绿灯。
- 使用现有宿主 Playwright 和 Chrome headless 执行 verify-browser.mjs：资源分配的两个模板在1440/768/390px无横向溢出、无浏览器异常及外部 HTTP 请求；实际拖动4→8.00、零值反馈、继续/回看保留参数、复位2、键盘对象选择、自动播放、导出与低动效通过；预测偏差小问拖动-3→9.00。截图曾用于本地检查，现已清理，不作为当前提交附件。
- `node --check .../runtime.js` 与 `git diff --check` 通过。Git 的 LF→CRLF 提示不是错误。

未改 Vue 或 Vite 构建输入，不运行无关前端构建；对实际内联离线运行时执行语法、Node及浏览器检查。测试工具来自已有宿主运行时，没有新增项目依赖。

## 两轮审阅

代码质量：入口只校验一次；输入文件按 document_ref 缓存，来源与数组不重复读取；模板不读取固定题号或维护者路径；UI 只有一个讲解计时器，恢复播放从当前拍重新计时；CSS尊重低动效。样例哈希对应实际字节，局部 Git 属性避免 Windows/Linux 检出行尾改变导致夹具失配。

需求覆盖：单幕/full、教学/事实/结果、explain/compute/replay、结构验证/实际读取/语义审核、生成/静态QA/浏览器/真实交接均分开记录。无结果仍待运行，未知模型不求解、不改选模。前端静态收集规则兼容不当作登录态预览与交接证据。

## 下一步 P3

通过真实智能体测试环境注入当前分析、problem_contract、solution_map/当前选模、facts 与可选结果引用，让动画智能体自行 list/get、提炼有来源的配置、render、QA、登记交接；不能给验收任务最终配置。覆盖全景和小问、一次配置修改、一次能力不足反馈，保存实际工具调用和产物证据。

本轮只有人工夹具与真实库实现的本地运行，没有伪造智能体记录；未测试实际前端收集/预览/下载/回执、未做教学理解测试、未同步运行态。多个单幕示例的整题档组与QA汇总仍需在后续实际编排中验证，不能把各自独立目录当作整套交付。
