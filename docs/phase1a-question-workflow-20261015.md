# Phase 1a 逐问工作流基础层

日期：2026-10-15

本批次接续已有 Phase 0 工程盘点，进入 Phase 1 的 P0 后端基础层。不代表 Phase 0 真实质量评测完成，也不代表 Phase 1 已端到端完成。

## 已实现

- V75 新增逐问快照表、持久化命令回执及待派发记录
- JWT 身份解析与已有 SessionOwnerService 归属校验，禁止读取或修改其他用户的会话
- 按 agent/session/case/question 定位状态，编号不硬编码
- 状态行锁、expectedRevision 冲突检测、幂等键结果重放，同键不同命令拒绝
- 状态、回执、事件水位、待派发记录同事务写入；快照和水位存于同一行
- 取消或跳过时撤销尚未消费的派发意图
- 默认关闭的 API 与服务，不影响现有逐问读取和用户运行代码约束

接口基址：

    /api/agents/{agentId}/sessions/{sessionId}/smyy/cases/{caseId}/questions/{questionId}

- PUT：幂等初始化，不重置已有快照
- GET：读取权威快照
- POST /commands：action、expectedRevision、idempotencyKey
- action 目前仅支持 START_INITIAL、CANCEL、SKIP
- schemaVersion、revision、eventSequence、workflowStatus、validity、verificationStatus、dispatchStatus 采用 API 的 camelCase 边界

本批次 revision 是快照并发版本，不是模型或产物的不可变 revision。后续必须显式新增模型/产物版本字段，不能把一次排队造成的版本增长误认为模型变更。

## 开源与复用

沿用 Phase 0 锁定的 AG-UI / Microsoft RD-Agent 方法参考以及项目既有 Spring JDBC、事务和认证服务，未复制外部源码、未下载运行栈、未增加依赖。LLM-MM-Agent 地址仍未锁定，不作为已采用组件或效果证据。此次离线检查只能证明工程行为，不证明数学正确。

## 安全边界与未完成项

- SMYY_QUESTION_WORKFLOW_ENABLED 默认 false。当前没有派发消费者，禁止用于生产逐问流程
- START_INITIAL 只保存 PENDING 派发意图，workflowStatus 仍为 PENDING_S1B，verificationStatus 保持 NOT_RUN；不声称 Agent 已运行
- 初始化目前只校验身份和标识，不验证问题确实来自已确认的 S1a solution_map；正式启用前必须增加来源校验
- 尚未接通候选模型、选模闸门、两次真实调用、模型契约检查、事件发布与增量查询
- 尚未接通依赖失效、产物版本交接、历史迁移和 S4/S5
- 功能开关只隔离服务和 API，不控制 Flyway；部署该代码后即使开关关闭，正常启动仍会尝试应用 V75 新增表迁移。关闭开关不删除表或历史记录。
- 回执是该命令提交时的历史快照。旧回执不得回退较新界面，刷新应使用 GET 权威快照
- 后续消费者必须与相同行锁/租约协调派发、取消、恢复，不能仅扫描 PENDING 后直接调用 Agent
- 不新增自动执行用户生成代码的路径

## 本轮验证

| 项目 | 结果 | 边界 |
|---|---|---|
| npm test | PASS：106 项 | 既有前端与离线契约回归 |
| npm run build | PASS | 前端构建 |
| Checkstyle | PASS：0 error | 仍有仓库既有 warning |
| 新策略/服务/测试的隔离 javac 编译 | PASS | 真实本地依赖，不代表整仓编译 |
| 新增服务测试 | PASS：13 项，独立 JUnit 执行 | Mock JDBC，不是 PostgreSQL 并发和回滚验证 |
| 整仓 Maven test | BLOCKED | 基线源码缺失与已有签名不匹配 |
| Flyway / PostgreSQL 事务与并发 | NOT_RUN | 未连接或修改数据库 |
| Spring 后端运行 / 认证端到端 | NOT_RUN | 未修改外置后端或重启服务 |
| 真实实验 / 质量对照 / 文档视觉检查 | NOT_RUN | 本批次无对应交付 |

整仓编译错误涉及未修改的 AgentAssemblyService、SessionArtifactController 和 WakeupInterruptRegistrar，包括缺失 DocumentPreviewTool、LibraryRefHintMiddleware、DownloadTicketService 及 registerPlatformFormInterrupt 参数数量不一致。完整日志在 backend/phase1-maven.log（本地忽略产物）。本批次不顺手同步外置后端，避免覆盖其他未提交工作。

## 下一批顺序

1. 修复并证明整仓后端编译基线，再验证 V75 迁移、事务回滚、并发重复提交、取消和进程重启
2. 绑定已确认 S1a 的实际问题与依赖，将派发意图接入运行租约和服务端回执
3. 落地初析→选模→完整分析的两次调用与持久化闸门，再接前端
4. 全部验收通过前保持开关关闭，不宣称真实逐问 MVP 可演示


## 同日补充：外置实际后端同步

用户明确：smyy 实际使用外置后端，项目内后端仅为备份。后续后端升级以外置后端为实际实现、编译和集成验证目标，备份后端保持对应同步；不可仅修改备份后端就宣称升级已应用。上文“未修改外置后端”是首批实施的历史记录，已由本节补充更新。

- 实际后端：`E:\象数演易\agent-platform-java\agent-platform-java\backend`
- 已同步五个新增文件：SmyyQuestionPolicy、SmyyQuestionWorkflowService、SmyyQuestionWorkflowController、V75 迁移及 SmyyQuestionWorkflowServiceTest，SHA-256 与备份源码一致
- application.yml 保留已有全部内容，仅追加默认关闭的工作流开关；不覆盖外置后端其他既有未提交改动
- 同步清单与哈希：`E:\数模演易\smyy\docs\upgrade\external-phase1a-sync-20261015.json`
- 原配置备份仅存于被 Git 忽略的 `E:\数模演易\smyy\agent-platform-java\backend\target\external-phase1a-sync\application-before-20261015.yml`，不提交配置原文
- 测试脚本新增可选 BackendPath 参数，默认仍兼容备份后端；传入上述实际后端路径即可在其真实依赖下验证

本次外置验证：

| 项目 | 结果 | 边界 |
|---|---|---|
| 五个新增文件哈希一致 | PASS | 源码同步，不代表运行生效 |
| 外置既有配置前缀保留 | PASS | 只追加工作流开关 |
| Checkstyle | PASS：0 error | 既有 warning 保留 |
| 策略/服务隔离 javac 与 JUnit | PASS：13/13 | Mock JDBC，不证明真实事务、并发或 HTTP 可用 |
| 整仓 Maven 定向 test | BLOCKED | 既有 WakeupInterruptRegistrar.java:223 要求 9 个参数、实际传 8 个；尚未进入测试阶段 |
| 控制器隔离编译 | BLOCKED | 其依赖链也触及上述既有编译错误；不把服务隔离通过当作控制器通过 |
| 服务重启 / Flyway / PostgreSQL / 认证 E2E | NOT_RUN | 未连接数据库、未执行迁移、未重启、未启用功能 |

构建与隔离测试日志存于 `E:\数模演易\smyy\agent-platform-java\backend\target\external-phase1a-sync`，属于本地忽略产物。外置新增源码与配置尚未提交或推送。本次不改动已有 WakeupInterruptRegistrar 工作区改动，不宣称外置后端已可构建部署。正常部署启动仍可能应用 V75，即使功能开关为 false；部署前应先处理编译阻塞并审批数据库变更。

## 同日补充：数据库目标与代码目录分离

用户明确：使用外置后端代码，不意味着使用外置后端的独立数据库。实际数据源必须是 smyy 使用的远程 PostgreSQL，后续数据库验证及 V75 迁移均以该目标为准，不切换到本地或其他 agent_platform 库。

2026-10-15 静态核对结果（不是运行中连接证明）：

- `E:\数模演易\smyy\.env`：DB_HOST=192.168.1.245、DB_PORT=5432、DB_NAME=smyy
- 外置后端 `E:\象数演易\agent-platform-java\agent-platform-java\backend\src\main\resources\application.yml` 默认 URL：`jdbc:postgresql://${DB_HOST:192.168.1.245}:${DB_PORT:5432}/${DB_NAME:smyy}`，与上述 smyy 远程库一致，因此本轮不需要改写数据源 URL
- 备份后端 application.yml 的默认 URL 同样一致
- `backend.env.example` 仍示例 DB_NAME=agent_platform，不能用该模板的旧值覆盖当前 smyy 数据源；本轮未更改模板
- 当前工具 shell 中 DB_HOST、DB_PORT、DB_NAME、SPRING_DATASOURCE_URL、SPRING_PROFILES_ACTIVE 及 Spring 配置位置覆盖项均未设置；这不证明运行中 Java 进程或 IDEA 启动配置没有覆盖
- 未发现外置 application.yml 声明导入 smyy 根目录 .env，不能假设跨目录自动加载；启动时应使用已确认的环境变量/运行配置，并核实最终生效 URL

本次仅检查配置，不读取或输出密码，不连接远程数据库，不执行迁移，不重启服务。源码同步、默认配置匹配和真实进程连接是三种不同验证状态。后续迁移前须先确认实际生效数据源与 Flyway 历史，避免误操作其他库。
