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

## 2026-11-06 接续：不修改智能体后端

用户本轮明确限制“不能修改智能体后端”。本轮只修改对应 tests 和本任务记录，不修改后端、智能体定义、Skill 实现、前端或运行态，也未部署、暂存、提交或推送。

只读核对进一步区分两个问题：

- 当前 `subagents/分析动画智能体.md` 明确配置 `workspace.mode: shared`；`WorkspaceGenerator.java` 的说明将其定义为子智能体与父共享工作区。`SubagentReportService.reportsFor` 则将 `resolveSessionDir(agentId, sub.sessionId())` 传入逐文件核验。结合已有子报告15条 `exists=false` 和父会话文件可读的证据，共享输出目录与子会话核验基准不一致是具体定位线索。尚未在运行态修改配置验证，不能宣布根因已修复。
- `PlatformAguiRuntimeContextResolver.resolve` 从请求路径/头读取 agentId，并把它和会话信息写入服务端 RuntimeContext；`SubmitResultTool` / `ReportProgressTool` 从该上下文读取标识。已有错误不能通过模板的 spec、字幕或浏览器正文补齐。本地源码证明的是这条读取链，不证明远端构建版本一致，也没有确定标识在哪一层丢失。

本轮补上可在现有边界内完成的库级回归：

| 检查 | 实际验证 | 结果 |
|---|---|---|
| 只改配置重新生成 | 资源分配样例初值2改3、首拍字幕修改，分别生成v1/v2并独立QA；对比来源、输入清单、模板版本和运行时资产哈希；原spec及v1 HTML不变 | 通过 |
| 修改后真实计算与复位 | Node直接调用实际createPlayer；v2初始读数6，探索后读数8，复位回初值3/读数6；v1仍为2/4 | 通过；不复制业务公式进测试 |
| 拒绝整数优化能力 | 实际render_explanation CLI收到未注册compute_id，非零退出，返回UNSUPPORTED_CAPABILITY及字段路径；未创建输出，原配置、选模与pending状态不变 | 通过 |

执行命令与结果：

- 系统 `python` 不在 PATH，首次测试命令未执行；随后使用现有 `C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe -m unittest discover -s tests -p '*_test.py'`：34/34通过。
- `node --test tests/explanation-runtime.test.mjs`：5/5通过。
- `npm test`：退出1，12项失败仍集中于achievement-library、gate-resume-follow、word-export，与前次记录的失败位置相同；未扩大范围修复。
- 不涉及Vue或构建资源，未执行构建；本轮未执行浏览器/教学理解测试和新的真实智能体调用。

M2依旧REPLAN_REQUIRED。库级测试证明现有配置修改与能力拒绝可用，不能代替动画子智能体的真实配置修改、能力反馈和成功交接。当前禁止修改后端的边界下，保留阻断证据，不通过伪造回执、把总控兜底当子交付或跳过P3来推进P4。

## 后续前端回归修复

用户随后授权继续测试修复并寻找前端适配。本轮已消除前述12项全量失败：修复Word分段函数伸缩大括号、保存成功后的旧错误残留，并按最新合入契约修正成果页和闸门测试；全量Node测试394/394、前端TypeScript/Vite构建通过。共享工作区产物经父会话真实路径接回的回归通过；服务端缺上下文和子报告归属核验仍未修复，M2状态不变。具体问题表、命令、构建临时目录及未测边界见[前端回归修复记录](../../tasks/20261106-frontend-regression-repair.md)。本轮未修改智能体后端或运行态。

## 显示修复与新一轮远端诊断

用户随后要求先修复实际五档HTML，再处理P3/M2并重跑远端。teaching_motion.css增加`.formula .math-display math{color:inherit}`，基础模板保持原样；由真实_render_htmls读取原件DATA重建整档，严格结构检查通过，没有手改生成页。原件未修改，修正版位于outputs/animation-visibility-fixed，regeneration.json记录原件与输出SHA-256，source-deck.json保存实际内嵌配置供复现。

浏览器scripts/verify/animation-visibility-browser.mjs检查1440/768/390宽度，15次页面加载、33幕、60次公式颜色/几何检查通过，页签/滑杆、五档本地链接与页面横向溢出检查通过；无JS异常。已打开formula-desktop.png核对。Python unittest34/34、Node394/394通过。本修复解决公式不可见，不声称旧版已具备完整连续机制讲解。

远端新检查：登录鉴权可用，file-definition200、初始无草稿；run.sh仍CRLF。先用未发布file-draft把动画子智能体workspace改isolated，在新会话main-e2ee1edf-3cfd-40b4-9c18-e89d0f6d410e运行真实小型交接探针。总控只派发一次；其report_progress本轮返回OK，说明不能再笼统将先前缺上下文错误视为当前全部工具的固定状态。

isolated候选失败：子智能体无法加载注册Skill，文件工具与execute基准不一致，submit_result不在其工具面；文件虽写出，子报告仍exists=false。未修改维护源为isolated，已丢弃该候选草稿（204），保留实际探针转录和结果。不复制游离文件到父目录、不扫描或改写任何其他会话。

第二候选保持原shared，只在未发布草稿的动画子工具清单补入submit_result/report_progress，再用新隔离会话做同一小型探针。未发布、未reload、未修改后端代码；该探针不算M2通过。证据位于.artifacts/verify/explanation-p3-retest/。

第二候选实测已结束：主会话main-e2bce79c-1db5-4d3d-8503-720c534f0726，动画子会话sub-7a5d1fc0-09a5-4d0f-88f4-5fcab250e2b7。工具清单补入后，子智能体实际调用submit_result，已消除“子工具未暴露”这一配置问题；维护源subagents/分析动画智能体.md据此补入两个工具，保留shared，不改其余子智能体。

结构化交接回执仍为FAIL，原因已由真实转录交叉核对：

- write_file相对路径实际落在本轮主会话campaign下的子会话桶，51字节，SHA-256为d8fd7b168ea90b61dab4544a530c03015b30c72d7def3bd4c162a5a9019a3099。
- execute的cwd仍是主会话桶；它与文件工具的当前子会话桶不一致。子智能体读取已知同组目录验证了原文件，没有补写到另一基准。
- submit_result将同一相对路径解析为`campaigns/<subSessionId>/<subSessionId>/artifacts/p3_context_probe/probe.json`，与实际`campaigns/<mainSessionId>/<subSessionId>/artifacts/...`不同，返回文件不存在。
- 父、子会话产物树接口均返回200+空数组，子报告exists=false。该状态下前端没有可合法接回的真实接口路径，不能通过猜宿主路径或复制文件来绕过。
- load_skill_through_path未识别裸Skill名称，子任务改用read_file读取现有Skill全文；注册名问题另列，但不是本次提交路径FAIL的替代解释。

本轮不是“未执行远端测试”：已执行两个隔离真实探针，验证并否定isolated候选，验证工具清单修复，然后定位到服务器文件、执行、交接三套路径基准不一致。尚未重新执行完整两模板生成、配置修改与能力不足验收，因交接前置仍失败，M2保持REPLAN_REQUIRED。

两个测试会话保留作证据，两次未发布草稿均已丢弃，最终file-definition.hasDraft=false；没有file-publish、reload、服务重启或数据库操作。远端run.sh与CSS未同步，仍不宣称线上动画已修复。修正版zip已放outputs/animation-visibility-fixed/可视化演示-显示修正版.zip。

后端后续范围建议：先核对远端构建版本，检查SessionOwnerService.resolveCampaignRoot的子父归属与agentId键、SessionWorkspaceManager.resolveSessionDir、SandboxHostPathResolver和execute运行上下文是否使用同一当前会话。不可通过放宽产物域校验来修复。最小验收为同一子会话write→execute读→submit_result实测PASS→父级产物接口同哈希可读，然后才重跑完整P3。用户当前禁止修改智能体后端，本轮未在这些源码上做任何编辑；需要用户解除该维护边界才能实施后端修复。
