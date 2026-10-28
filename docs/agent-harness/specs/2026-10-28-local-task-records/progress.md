# 进度与证据

状态：READY_TO_SHIP（第一步，未部署）

初始检查：git status --short 为空。
已读仓库 AGENTS.md、CONTEXT.md、GATES.md 和任务模板。
既有 DECISIONS.md 包含历史冲突标记；本轮使用本目录记录决定，不修改无关历史文件。
真实平台登录测试尚未执行。

## 已实现

- taskScope 统一平台、agentId 与智能体账号，保留独立 mock 空间；支持同标签页通知和跨标签页 storage 身份变化。
- 账号分区任务索引 v2，旧共享任务键及旧会话映射原样保留、不自动认领。
- viewedTaskId 与 taskExecutions / runningTaskId 分离；绑定记录刷新后为 unknown。
- running 与 pendingWork 合并判断在途工作；探针失败为 unknown，早发探针不覆盖后来运行状态。
- 同题两条任务各有 threadId；会话落地回写捕获 taskId 与身份代次。
- hydrate、状态核实、同步、停止、清会话增加身份检查；失败同步重新登记待同步。
- 认证刷新结果不覆盖后来登录的账号；智能体登录回退明确更新账号 ID。
- 撤下旧账号 DOM、分析状态与订阅；沙箱交接单和内存对话快照也按账号分区，快照增加 taskId 校验。

## 验证证据

| 验收 | 方法 | 结果 |
|---|---|---|
| 账号分区与原选择保留 | task-identity.test.mjs：A→B→A | 通过 |
| 查看与运行分离 | 运行 A、选择并更新 B 快照 | 通过 |
| 同题独立绑定 | 真实 threadIdOf 分配、重复绑定拒绝、切回原任务 | 通过 |
| 匿名与旧记录 | 未登录不可建任务、共享旧键逐字保留 | 通过 |
| 异步身份与状态竞态 | 旧 hydrate/status 晚到、A→B→A、旧探针覆盖检查 | 通过 |
| 远端元数据 | v1 快照不能改 scope / threadId | 通过 |
| 同步与认证 | 失败重试、换账号后不续发、旧 refresh 不覆盖新账号、登录回退 | 通过 |
| 沙箱往返 | 交接单按账号隔离、快照按任务校验 | 通过 |
| 类型检查 | npx vue-tsc -b --pretty false | 通过 |
| 全量测试 | npm test | 192/192 通过，新增 14 项身份回归 |
| 构建 | npm run build，进程 TEMP/TMP 指向 .tmpaudit/esbuild-temp | 通过，Vite 11.03 秒 |
| 差异检查 | git diff --check | 通过 |
| 后端边界 | git diff --name-only | 后端与智能体定义目录无修改 |

常规系统临时目录下的两次构建均在 esbuild 删除临时文件时遇到 Access is denied，
类型检查已完成。第三次将本次构建进程的 TEMP/TMP 指向项目内临时目录后成功；
没有为此修改 Vite、依赖版本或系统设置。Sass legacy API 等依赖告警仍存在。

## 两轮自审

1. 代码与维护性：身份逻辑集中在 taskScope；兼容 currentId 与后端 v1；不新增依赖。
   复查补充了状态响应次序、刷新凭据竞态及组件卸载期间的旧 DOM / 沙箱快照隔离。
2. 需求覆盖：本轮只落实第一步；未实现 IndexedDB、旧缓存认领 UI、完整重连、停止确认和恢复包。
   未把本地 paused 标记当作后端已停止的证明；完整停止确认仍在第四步。

## 后续约束

- 第二步必须提供旧共享任务归属确认与迁移入口；当前旧任务不会自动显示在账号分区里。
- 会话旋转时保留旧会话历史和结构化备份在后续步骤实现；本轮沿用既有旋转语义。
- 现有 12 条任务和 HTML 截断上限仍在，第二步迁移存储时处理。
- 真实 SSE、子任务停止与跨设备单任务约束未通过本轮离线测试证明。
- 若代理后端在同一站点地址后被替换且构建环境未标识平台，使用 VITE_WORKBENCH_PLATFORM_ID 区分本地空间。
