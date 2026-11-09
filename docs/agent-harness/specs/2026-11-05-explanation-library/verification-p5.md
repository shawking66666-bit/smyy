# P5 本地小问模板验收

日期：2026-11-06。状态：本地实现、浏览器检查与回归完成，证据见下文。P3/M2仍为REPLAN_REQUIRED。

用户在P4本地交付后要求“开始下一步计划”，本轮执行已定P5六类小问模板。仅修改维护源、对应测试与文档，生成独立outputs/explanation-library-p5产物；没有修改Java后端、Vue工作台、旧协议实现或运行态，没有发布、重载及新远端闭环。

## 需求对照

| 条件 | 实现与证据 |
|---|---|
| AC16 六类可查询和生成 | 原参数联动加约束、对照、过程、时间线、证据五类；精确版本详情包含实际schema、模式、操作、限制、示例。每类两题材，真实生成及独立QA由explanation_question_test.py覆盖 |
| AC17 一维约束和同尺度对照 | 闭区间含上下边界，同源位置、违反量和反馈；同单位标量对照共用零点/尺度，右减左，分解总和预检；条件性指标反馈不宣称整体最优。真实runtime测试及浏览器实际操作通过 |
| AC18 过程和时间线 | 同一批SVG实体保持DOM身份并跨节点迁移；显式帧状态完整登记。时间线按reveal_index显示已知信息、按窗口冻结决策，普通拍不推进数据，seek和复位可重现。预测题材使用非等间隔时刻，浏览器核对时间窗真实比例 |
| AC19 证据和实际来源 | 无结果为pending，不出现支持结论/已验证检查/伪造结果数字；支持结论与数值须引用result_refs及实际JSON Pointer，入口逐值对账并核对实际选模。正例、数值不符、选模不符与缺件均调用真实generate，无mock |
| AC20 小问完整档 | 2–3个不同模板、至少一个机制幕、末幕证据；共同展示任务、模型理由、机制、交付与检验。四种配方parameter/bounded/comparison/flow-time，各两题材；跨幕、焦点、数据索引及导出共用一个播放器 |
| AC21 回归与浏览器 | Python51项、Node401项、构建通过；P5两题材×10种交付×3宽度共60组90幕检查；本轮用当前共享运行时重新生成P4产物，并通过两题材三宽度18幕回归，未拿旧成品代替当前实现测试 |

范围：约束仅一维区间；对照1–6指标/每项最多6项分解；过程2–6节点/1–8稳定实体/2–8帧；时间线2–12时刻/1–8信息/1–8决策；证据1–4结论/1–6检验。新增标量绝对值不超过1e12。没有通用优化器、自由公式、自动轨迹推演或真实replay。

## 验证记录

- Python：现有解释器执行`-m unittest discover -s tests -p "*_test.py"`，51/51通过。P5新增真实生成、确定性、输入/结果绑定、容量边界及拒绝测试；保留旧协议和既有全局/参数回归。既有两个测试因小问full从未来能力变为正式覆盖规则而调整：有效full增加证据幕，不完整full仍在写文件前拒绝，错误改为字段明确的MISSING_INPUT。
- Node：`npm test`，401/401通过。新增5项直接导入实际runtime，验证区间内外、差值与负值、数据索引与讲解分离、信息边界、显式seek、跨幕、暂停与全局复位。日志outputs/explanation-p5-full-tests.log。
- 构建：`npm run build`，vue-tsc和Vite通过，使用项目outputs/frontend-build-tmp作为本次进程TEMP/TMP，日志outputs/explanation-p5-build.log。
- 生成与QA：`render-explanation-p5.py`调用实际generate和check_explanation，20份交付均0 FAIL。包括12份单幕、8份完整小问档；每份QA仍保留视觉/智能体2项NOT_TESTED，汇总outputs/explanation-library-p5/verification.json。
- P5浏览器：`explanation-p5-browser.mjs`通过Edge打开实际file HTML，验证键盘滑杆/选择、字幕与状态同步、对象DOM身份、信息不提前显示、非等间隔时间尺度、差异分解、下载的状态JSON、复位和实际跨幕自动播放；1440为正常动效，768/390为低动效。60组90幕，无页面横向溢出、脚本错误、HTTP/S请求。报告.artifacts/verify/explanation-p5/report.json，12张截图覆盖资源分配六类的桌面/手机。
- 全局回归：`render-explanation-p4.py --output .artifacts/verify/explanation-p5-global-deliveries`生成当前版本，随后P4浏览器脚本用该目录验证6组18幕，含真实小问入口。报告.artifacts/verify/explanation-p5-global-browser/report.json；原P4交付目录未覆盖。
- 人工画面核对：检查手机约束、对照、时间线，桌面及手机过程，以及桌面证据。过程对象在舞台中迁移，约束与差异数字可读；缺结果的证据不空白、不填示例结果。调整长节点标签分行、对照长数值靠端点对齐，播放/暂停时保持差异分解DOM，避免反复入场闪动。

## 双重审查

代码质量：沿用Python入口、JSON契约、内联HTML/CSS/SVG与既有播放器，未引入依赖和第二计时器；入口统一校验，内部消费已验证状态。具名计算constraintState/compareState/timelineState同时驱动视觉和反馈。配方/注册项/教学示例有生成源，不手改生成文件。P4测试入口增加可选输出目录，只用于避免覆盖历史交付；P4生成器保留后续注册表版本，不降回1.1.0。

需求覆盖：六类均有实际布局和交互，不以六份相同卡片替代；两至三幕完整档与scene-demo分开验收；上下界、零/负差值、分解和状态引用、信息/执行边界、缺结果、实际选模与来源失败都有验证。旧协议默认路径及M2状态保留。没有重新求解或改变用户选定模型。

开源先查：本轮复核[Idyll组件](https://idyll-lang.org/docs/components)的交互输入与布局、[Observable Plot marks](https://observablehq.github.io/plot/features/marks)的尺度与标记组织。仅参考已有组织方式，继续复用仓库实现，没有复制第三方源码、下载资产或增加许可负担。

## 复现与当前边界

```powershell
$p5Python = 'C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
& $p5Python scripts/verify/build-explanation-question-examples.py
& $p5Python -m unittest discover -s tests -p '*_test.py'
& $p5Python scripts/verify/render-explanation-p5.py
npm test
node scripts/verify/explanation-p5-browser.mjs
& $p5Python scripts/verify/render-explanation-p4.py --output .artifacts/verify/explanation-p5-global-deliveries
node scripts/verify/explanation-p4-browser.mjs .artifacts/verify/explanation-p5-global-deliveries .artifacts/verify/explanation-p5-global-browser
npm run build
```

本机python不在PATH，解释器仅用于本地验证，平台调用说明不写入该机器路径。教学演示来源与结果均明确标记；数值来源绑定测试里的verified_result是受控测试记录，不是某赛题的正式结果。

P4+P5仅达到本地首批模板族齐备，M2远端文件归属/交接失败仍未解除。未进行用户理解测试、数学正确性验收或运行态发布；静态QA的NOT_TESTED与实际浏览器证据分别记录。本轮不能称目标智能体已接入，也不能保证任意题型都适用。后续P6负责跨模板映射、来源版本/失效及配置修改链，不在本轮扩展。
