# 读取平台会话记录

类型：Bounded；状态：READY_TO_SHIP（本机验证完成，远端登录验收待执行，未部署）。用户将来源纠正为 sessions，取消新增数据库。

## 已核实的边界

- 192.168.1.245:8084 首页 HTTP 200；未登录访问知识库 API HTTP 401，尚未获得登录后真实会话响应。
- 本地平台源码中 knowledge_bases 存知识文档。会话目录由 SessionWorkspaceManager 解析，现代布局为智能体工作区 sessions 下的工作目录和 JSONL 镜像；旧布局也存在 runtimes 下。
- 本地实际可见 workspace/agents/数学建模解答助手/{会话}/agents/{智能体}/sessions，以及 workspace/runtimes/{agentId}/.../agents/{智能体}/sessions；不能据此推断远端服务器使用相同绝对路径。
- 既有 GET /api/agents/{agentId}/sessions?includeArchived=true 按 JWT 用户列出会话。
- GET /api/agents/{agentId}/sessions/{sessionId}/transcript 支持 limit / before / after，返回 messages / total / stale / running。
- SessionTranscriptService 先读取 agent_state；仅检测到压缩摘要才尝试合并归档 JSONL。该接口不保证状态丢失后独立读取剩余 JSONL。
- 清会话会删除状态与相关文件；不把 sessions 作为独立备份，也不向浏览器公开磁盘目录。

## 本轮范围

复用项目已有 Vue、Element Plus、HTTP 客户端和双 token 通道；开源参考 https://github.com/element-plus/element-plus。
新增历史对话入口与只读列表/详情，保留运行中的工作台，支持归档会话、检索、分批加载和手动刷新。
不新增依赖、存储表、本地数据库或后端接口，不自动迁移旧记录，不发送 run / stop / clear。
不修改生成的 PrototypeShell.vue；入口挂在手写 App.vue。

## 验收

1. 登录当前账号可拉取当前配置智能体的全部会话（含归档），选择后读取最近 50 条；向前加载以消息 ID 为游标。
2. 切换会话撤下上一条消息；注销/换账号清空列表和详情，过期响应不回填；HTTP 使用智能体 token。
3. 空列表、读取错误、空转录与游标失效均有明确展示；正文通过 Vue 文本插值显示，保留换行。
4. 只读交互不改变任务选择与运行状态；不调用运行、停止、删除或新建会话接口。
5. 类型检查、现有测试与新增真实读取逻辑回归通过；构建通过。未取得登录态则保留远端验收未完成标记。

## 连接配置

沿用 VITE_BACKEND_TARGET_AGENT 与 /agent-auth、/api/agents 代理。本机 .env.local 的智能体目标已从 8081 调整为用户指定的 8084，业务目标保持原值；不更改智能体名称。
需重启开发服务并重新登录该平台。不同部署的账号 ID 与 token 不保证通用，旧 8081 的本地任务也不会自动认领到 8084。
