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

## 第二步范围调整：读取平台 sessions

用户取消新增数据库方案，纠正文件夹为 sessions。当前以 session-history-spec.md 为准。
本轮撤销了尚未交付的工作记录表 / 接口 / 前端保存模块；agents-backend-tjdc 的 git status --short 为空，没有执行迁移或部署。
保留第一步，账号解析补充 JWT sub（与已检查平台 JwtService 一致）。其他并行工作产生的传输层改动原样保留。

已实现：App 中独立只读历史窗口，不改生成的 PrototypeShell；含归档列表、检索、最近 50 条、ID 游标前翻、手动刷新、错误和空记录提示、文本转义、账号切换清理。无运行 / 停止 / 删除请求。
本机 .env.local 智能体目标改为用户指定的 8084，业务目标保持原值；配置文件不入库，需要重启并重新登录。

| 验收 | 证据 | 结果 |
|---|---|---|
| 接口可达性 | 8084 首页 GET；会话列表未携带 token 的 GET | 200 HTML；401 JSON，未读取真实对话 |
| 账号、分页与错误 | node --test tests/session-history.test.mjs | 6/6 通过，使用真实读取模块与模拟 HTTP |
| 全量回归 | npm test | 200/200 通过，含其他当前改动的测试 |
| 类型与构建 | npm run build，TEMP/TMP 指向项目内 .tmpaudit/esbuild-temp | vue-tsc 与 Vite 均通过 |
| UI 交互 | 项目内临时 CDP 探针，真实 Vue 组件与模拟会话 HTTP | 桌面 1440、手机 390；列表、归档、读取、转义、前翻、空记录、关闭、只读均通过 |
| UI 视觉 | 查看 session-history-desktop.png / session-history-mobile.png | 白蓝布局，手机无横向溢出；顶部留白调整后底部 786px，视口高 844px |
| 差异检查 | git diff --check | 通过 |

两轮自审：复用现有 Element Plus 与认证通道，兼容原有 transcript 无参调用；检查只读请求、取消旧响应和切换账号清理。
当前可查看平台保留的会话，尚未证明直接从独立 JSONL 恢复已失效状态；不把目录镜像当作独立备份。
尚未完成真实登录后的远端读取、原会话继续、停止确认和恢复包。未修改两套后端代码、未发布部署。
