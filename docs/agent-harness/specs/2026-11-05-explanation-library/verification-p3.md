# P3 真实智能体验收 · 2026-11-06

状态：REPLAN_REQUIRED（真实运行部分通过，M2 未通过）。用户确认运行态已经更新，并授权开始下一步。验收运行已结束，未重复发起后续修改/能力测试。

本轮沿用 Feature 范围；只建立隔离验收会话和教学输入，不改既有任务、前端、数据库或部署。开源/复用决策沿用 ADR 001；测试驱动复用仓库 paper-acceptance-live/run-paper-acceptance 的已登录浏览器、正式附件上传、AG-UI事件及会话产物接口，不新增客户端依赖。

## 前置核对

- 测试站点为本地5181，智能体目标来自当前 .env.local 的192.168.1.245:8084。未经登录的接口返回401；复用项目已有独立验收浏览器profile后，file-definition返回200，未读取或导出登录令牌。
- 当前 agentId 为14ef7e16-06c8-34ff-8845-c19866cb2689。补齐README与包装器后共43个文件按规范化行尾的SHA-256一致；初始证据为 outputs/explanation-library-p3/readiness-initial.json。但规范化比较会掩盖shell行尾问题，后续增加独立LF检查，当前readiness.json正确报告run.sh格式未通过，其他42项通过。
- 这证明文件定义可见，不单独证明智能体已加载并执行新版；需后续工具事件和产物补证。

## 真实任务

会话 main-5ffc9bbd-ead7-49a9-a484-3e8695d0fe85，run 1b1414b7-ef2e-4893-88ff-c29c1082781c。

以正式附件接口注入当前门诊容量教学分析、problem_contract、solution_map、facts和analysis_result。仅提供分析与输入，不提供最终spec。由总控S2派发动画智能体自行查询/get精确版本、映射配置、读取实际输入及哈希、生成两个单幕、独立QA、结构化交接。教学机制为y=3x+5，正式结果pending；不是正式排班求解。

实际请求、附件映射、合成输入和精简工具调用记录保存在 outputs/explanation-library-p3/；该目录不包含账号令牌。tool-call-summary.json记录57次实际调用，read_file等大段输出保留摘要，关键交接错误另存handoff-error-events.json。不得将本地手工执行当作智能体工具调用。

## 完成判据（待核验）

- 全景与小问均有真实查询、详情、配置、render和独立QA工具记录。
- 文件实际存在，按现有交接协议登记；前端真实收集、预览、下载另查，不以manifest代替可见交付。
- 一次用户修改只改配置，不改模板源码或重求解。
- 一次不支持能力的反馈不改已选模型、不写自由HTML。
- 当前输入来源与模板版本可追溯，缺结果保持pending；未执行教学理解测试如实记录。

## 实际结果

1. 已有真实总控 agent_spawn 到“分析动画智能体”的工具记录。初期子转录为0且父流结束，总控自动取消/重试并自行兜底生成；稍后子转录落库（total=64），子报告由PARTIAL变COMPLETED。因此不能把早期消息数0当成从未执行的证据，也不能把父任务的“子任务无推进”自述当作最终事实。
2. 总控实际自行查询、读取精确版本、生成配置并执行render与独立QA；输出全景、小问各一份HTML，根QA汇总为32 PASS、0 FAIL、4 NOT_TESTED（单幕原始QA分别13及19 PASS）。源分析、事实、选择和结果状态保持synthetic/pending。文件和配置已从实际会话产物接口读取保存，capture.json列出16件文本产物及SHA-256。
3. 使用现有前端collectAnimations实际收集到两份HTML和根QA；经鉴权下载API下载，字节摘要与产物一致。隔离blob iframe预览390px宽度，无横向溢出；全景键盘选择通过，小问容量4时读数17.00。delivery-report.json记录实际路径、下载文件与摘要；两张本地截图已按用户要求清理。此项是收集器/下载API/隔离预览验证，不冒充完整工作台任务状态、用户理解或结构化回执通过。

## 阻断与已做修复

- **POSIX包装器行尾**：本地run.sh及远端包装器均含CRLF；本地实测113行CRLF。真实运行使用临时run_lf.sh绕过，不能算原包装器直接可用。维护源已转成ASCII+LF，在scripts/.gitattributes限定run.sh为LF、run.cmd为CRLF，并新增实际字节回归。Python `-m unittest discover -s tests -p '*_test.py'` **32/32通过**；git diff --check通过。Git原blob本来按LF存储，新增属性用于避免Windows工作区再次检出成CRLF。运行态尚未同步此修复，readiness仍为shellLfValid=false。
- **结构化回执上下文**：事件中连续3个TOOL_CALL_RESULT返回“缺少智能体或会话标识”（两次submit_result、一次report_progress），已独立保存handoff-error-events.json。不再重复调用同类失败工具。外部Java源码的SubmitResultTool与ReportProgressTool在读取runtimeContext中的agentId/sessionId为空时返回该错误；这是定位线索，不代表已确定上下文在哪一层丢失。未修改后台或绕过会话权限。
- **子产物路径归属**：最终子报告虽为COMPLETED，15条声明产物仍全部exists=false、missing非空；父会话产物树可读到生成文件。这提示shared输出位置与子会话交接基准有待核实，不能以COMPLETED状态认定子交接成功。

原计划禁止以手工配置或仅生成文件替代真实闭环；本轮也不能以总控兜底代替动画子智能体完整、可验证的交接。M2保持未通过，不开始P4/P5。

## 接续边界

先将修正行尾的run.sh同步到测试运行态并确认LF，再单独定位/修复工具上下文和shared产物路径归属，随后用新隔离会话重跑P3。后台上下文属于原计划默认不改的后端维护面，本轮仅提供可复核错误与源码定位，未扩展实施或部署。followup.md已准备配置修改及能力不足请求，但**未执行**，避免在同类交接错误上反复消耗。未做教学理解测试。

本轮仅测试驱动与包装器行尾回归有变更；保留前端及其他任务的现有修改。当前没有授权之外的运行态同步、后端部署或权限改动。

## 当前保留材料

保留错误证据、配置、原始QA、教学输入、实际HTML及精简工具记录。重复下载HTML已核对与generated/内副本SHA-256一致，delivery-report.json指向保留副本；子报告为subagent-report.json，工具记录为tool-call-summary.json。截图、暂存整理记录和临时事件快照已按用户要求清理，不影响本节记载的验收结论。
