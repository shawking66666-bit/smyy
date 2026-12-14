# SMYY 项目长期上下文

核对日期：2026-11-25。这里提供稳定约束与源码入口；具体行为以当前实现和任务规格为准。环境地址、服务状态、测试数量只放当次验证记录。

## 产品与技术

数模演易前端提供题库浏览、建模对话、分问分析、动画/代码/论文产物展示、沙箱运行、成果与会员管理。用户可把代码和运行指令带入沙箱，再返回原对话。

| 层 | 当前实现与入口 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite、Pinia、Vue Router hash 路由；[package.json](../../package.json) |
| UI / 编辑 | Element Plus 及其 SVG 图标、SCSS、CodeMirror |
| 智能体通信 | AG-UI SSE、会话转录、事件分页、通知流；[agui.ts](../../src/api/agui.ts)、[session.ts](../../src/api/session.ts)、[aguiEvents.ts](../../src/api/aguiEvents.ts) |
| 执行 | [sandbox store](../../src/stores/sandbox.ts) 与 [engine](../../src/engine/)；本地执行与模型工具执行是不同通道 |
| 后端与数据库 | 由外部后端项目维护；前端接口不代表数据库权威定义，启动入口见根 [README](../../README.md) |

## 路由与模块地图

[router/index.ts](../../src/router/index.ts) 定义路由和准入，[App.vue](../../src/App.vue) 选择布局。

- 首页、题目详情、工作台、我的成果共用 [PrototypeShell.vue](../../src/views/PrototypeShell.vue)，四个原型 section 需要同时在 DOM 中；URL 与原型内部视图必须同步。
- /sandbox/work/:problemId、/sandbox/artifacts/:problemId、/sandbox/editor/:problemId 使用沙箱外壳。主站和沙箱导航不是同一个组件，往返会经历卸载与重新挂载。
- 会员、团队、管理与登录为独立页面；前端按登录状态和权限码准入，接口权限仍由后端执行。

| 位置 | 职责 |
| --- | --- |
| [src/views](../../src/views/) | 页面、主站壳、沙箱专用布局 |
| [hooks/caseManagement](../../src/hooks/caseManagement/)、[上传规则](../../src/config/caseManagement.ts)、[文件类型](../../src/types/caseManagement.ts) | 案例管理列表状态、代码分组和原有文件编辑规则；表单提交仍在 CaseManagementView.vue，原样式以 scoped CSS 加载 |
| [components/workbench](../../src/components/workbench/)、[components/sandbox](../../src/components/sandbox/) | 主站输入队列/任务/历史，与沙箱对话/编辑/执行/产物 |
| [legacy/prototype](../../src/legacy/prototype/)、[legacy/bridge](../../src/legacy/bridge/) | 原型运行分片及 Vue/store 桥接，部分由生成器维护 |
| [stores/analysis.ts](../../src/stores/analysis.ts) | 开题、追问、闸门、后台跟随与当前运行状态 |
| [stores/analysis](../../src/stores/analysis/) | 题目与附件暂存、会话绑定、已消费确认卡记录；各自为模块单例，不反向依赖入口仓 |
| [stores/tasks.ts](../../src/stores/tasks.ts)、[taskScope.ts](../../src/stores/taskScope.ts) | 本地任务、账号分区和身份撤销 |
| [stores/taskDirectory.ts](../../src/stores/taskDirectory.ts) | 成果、历史对话和工作台切换器的共用目录；按会话身份关联本机任务和独立成果，不按题名去重 |
| [src/api](../../src/api/) | HTTP、鉴权、会话、AG-UI、产物和上传 |
| [utils/analysis/live](../../src/utils/analysis/live/) | 事件归约、显示过滤、实时渲染和历史对账 |
| [src/engine](../../src/engine/) | Python/文件工作区和执行引擎，不是分析状态机 |
| [data/runHandoff.ts](../../src/data/runHandoff.ts) | 主站与沙箱交接单、回执及对话快照 |
| [src/styles](../../src/styles/) | 令牌、全局样式、主站覆盖与动效 |
| [agent](../../agent/) | 智能体定义和技能源码；本地变更不代表已同步到平台 |
| [scripts/port](../../scripts/port/) | 原型生成源和迁移脚本，优先局部生成 |
| [tests](../../tests/)、[scripts/verify](../../scripts/verify/) | Node 回归、单独执行的浏览器和人工验收 |

完整目录与清理边界见 [项目结构说明](../project-structure.md)，脚本职责见 [脚本导航](../../scripts/README.md)。没有引用不等于可以删除。

## 身份与核心流程

| 名称 | 含义 |
| --- | --- |
| taskId | 工作台任务记录，不是案例或一次模型运行 |
| caseId / problemId | 前端题目与沙箱交接标识；前端 caseId 不保证等于智能体产物目录的 case_id |
| threadId / sessionId | 不同接口使用的会话字段，按接口定义对接，不要因此另建会话 |
| runId | 一次运行/续跑协议的身份，按现有协议处理重试与续跑 |
| TaskHandle / TaskScope | 账号与任务身份；任务仍存在不代表它还是当前页面运行 |
| 本地运行有效期 | analysis store 合并本地与账号取消信号；重置、暂停、取消后，旧响应和旧 finally 不得覆盖新状态 |

### 建模对话与分析结果

1. 输入、附件和排队经 [workChat bridge](../../src/legacy/bridge/workChat.ts) 与 [messageOutbox](../../src/utils/analysis/messageOutbox.ts)，不要绕过队列另发 run。
2. analysis store 编排运行，[analysisRun.ts](../../src/api/analysisRun.ts) 负责运行与产物读取。收集和历史恢复复用 readAnalysisSnapshot，保留本轮 since 与历史恢复资格的差异。
3. 原始事件和转录保留。过滤集中在 [live/filter.ts](../../src/utils/analysis/live/filter.ts) 和 [display.ts](../../src/utils/analysis/live/display.ts)；可见正文分隔过程，工具/思考结束不等于整轮完成。
4. [workbenchTranscript.ts](../../src/utils/analysis/live/workbenchTranscript.ts) 统一文本提取与消息 ID 对账。后台跟随接当前及后续回复，重连可补历史气泡，多 text 块保留段落间隔。
5. SSE 关闭不代表后台子任务完成，继续读 run-status、台账、产物和事件；running 与 pendingWork 的含义见 session.ts。事件恢复保持游标，不靠重新发送用户消息接回内容。
6. 闸门只在右栏展示；离开页面不等于取消后端审批。本地取消与后端 interrupt 的分工见 [DECISIONS](DECISIONS.md)。

### 主站与沙箱交接

runHandoff 的 request/receipt 使用按身份分区的 sessionStorage，服务同一标签页往返；对话 DOM 快照只在内存中存活。刷新后应按任务/会话恢复，不能只贴旧 HTML 冒充已恢复。

[WorkbenchView.vue](../../src/views/WorkbenchView.vue) 消费交接单并写回清单、退出码等回执。**回执、下载和返回对话不能证明结果已经发送给智能体**；新增发送功能须保留用户确认，并验证实际消息请求。

## 修改前必须知道

- 保留 [tokens.scss](../../src/styles/tokens.scss) 的青绿主色、浅青背景和白色面板。输入反馈共用 [chatComposer.scss](../../src/styles/chatComposer.scss)，键盘规则共用 [chatEnter.ts](../../src/utils/chatEnter.ts)：普通 Enter 发送、Shift+Enter 换行、IME/229 不发送。
- 输入区用外框焦点，不能重加被裁成横线的内部 outline；按钮保留键盘焦点、按压和禁用反馈，减少动态效果时关闭运动。
- [prototypeCss.ts](../../src/styles/prototypeCss.ts) 按主站生命周期挂载/卸载样式，不能全局铺开原型通用类污染沙箱。改生成文件先定位 [build-port.mjs](../../scripts/port/build-port.mjs) 的生成源与局部参数，不能无条件全量重生成。
- 原型输入快照在 `scripts/port/source/`，分片默认落本仓库 `.artifacts/port/split/`；入口按脚本位置定位仓库。局部维护与历史全量输出的边界见[原型维护入口](../../scripts/port/README.md)，当前 core.ts 不能由旧原型完整再生。
- 代理以 [vite.config.ts](../../vite.config.ts) 为准；智能体专用路径必须排在 /api 兜底之前。独立 SMYY 业务后端是否分流取决于实际配置。
- 鉴权以 [http.ts](../../src/api/http.ts) 和 [auth.ts](../../src/api/auth.ts) 为准；环境模板和旧注释可能滞后。认证、沙箱、分析的 mock 开关各自独立。不得把 .env.local、token 或用户数据抄入文档。
- agentId 通常由智能体目录名推导，入口在 [config/index.ts](../../src/config/index.ts)；不要硬编码 UUID 或为动画虚构独立智能体。
- S5 已采用 LaTeX/PDF；旧 Word 导出代码仍存在不代表用户版论文流程可以退回 Word。详见 DECISIONS 的 S5 条目。

## 验证入口

命令从前端仓库根目录执行。启动说明只在根 README 维护，不复制后端手册。

| 改动 | 相关验证 |
| --- | --- |
| 导航、原型恢复 | node --test tests/navigation-restore.test.mjs；浏览器看 scripts/port/probe-ui-navigation.mjs，需要已有开发服务器 |
| 分析、续跑、生命周期 | node --test tests/gate-resume-follow.test.mjs tests/live-channel.test.mjs tests/gate-rebuild.test.mjs |
| 输入和队列 | node --test tests/chat-enter.test.mjs tests/message-outbox.test.mjs tests/replay-sandbox.test.mjs |
| 输入区浏览器 | node scripts/verify/workspace-composer-browser.mjs；自行启动隔离 Vite/Edge，检查桌面、手机和减少动态效果；替代发送执行边界 |
| 历史气泡 DOM | node scripts/verify/transcript-reconcile-browser.mjs；自行启动隔离浏览器，不等于真实认证智能体验收 |
| 身份与 Python 工作区 | node --test tests/task-identity.test.mjs tests/python-workspace.test.mjs tests/python-file-effects.test.mjs |
| 全量和构建 | pnpm test 只跑 tests/*.test.mjs；pnpm build 包括 Python 资源检查、vue-tsc、Vite |

浏览器脚本可能需要宿主权限及本机 Edge，执行前读脚本，不要机械运行运维/数据写入脚本。临时目录受限时，把该进程 TEMP/TMP 指向项目 .artifacts/ 的独立子目录，不改系统环境。单测与 fixture 浏览器检查不能代替真实登录、计费、智能体执行和数学结果验收。

## 持续维护

入口：[AGENTS.md](../../AGENTS.md) → 本文件 → [GATES.md](GATES.md) → 当前任务规格。稳定决策见 [DECISIONS.md](DECISIONS.md)，已证实误区见 [LESSONS.md](LESSONS.md)。

新增或移动模块时同步地图与链接；改变稳定行为时同步决策和验收。临时日志、测试数量、当次完成状态放任务证据，不写成长久事实；未验证内容明确标注，不把计划写成已完成。
