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

