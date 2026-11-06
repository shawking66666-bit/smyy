# 共用智能体后端重试耗尽调查

状态：Investigation，用户提供的 18081 服务日志已确认模型网关无可用通道；尚未修改模型配置或恢复通道。

## 日志确认的直接原因（补充于 14:56 日志）

来源：用户提供的 `agent-platform-18081-last10min-20261029-145615.log`。

- 第 265 行，14:53:18：JdkHttpTransport 调用 `https://kuaipao.ai/v1/chat/completions` 返回 HTTP 503。
- 错误码 `model_not_found`，原文 `No available channel for model deepseek-v4.1-flash-1017-特价 under group auto (distributor)`。
- 第 266、319 行：ModelUtils 第 1/2、2/2 次重试仍是上述 503。
- 第 373–374 行，14:53:30：第三次同类 503 后，数学建模解答助手记录 `RetryExhaustedException: Retries exhausted: 2/2`。
- 第 411–490 行又重复出现同一链路，排除仅一次前端页面显示错误的解释。

处理应在模型网关/模型配置层进行：恢复当前凭据分组中该模型的通道，或由用户确定可用替代模型后更改当前会话使用的模型。日志不能进一步区分供应商通道下线、分组路由不匹配或临时不可用。

本地后端源码 `PlatformAguiRuntimeContextResolver.resolveRunModelSelection` 会优先采用会话已固定模型。因此只改平台默认模型不保证旧会话立即切换，需核对原会话的模型选择；该行为尚未对远端当前部署做切换实测。

日志另有 `/interrupts`、`/preview-image` 接口不存在告警，属于需另行核对的前后端接口兼容问题，不是上述模型调用 503 的直接原因。日志也能看到转录与 archive 合并成功，不能将本次错误归为完全读不到历史记录。

## 已核实

- 用户报告 localhost:5181 和 192.168.1.245:8081 均显示 `Retries exhausted: 2/2`，共用 8084 智能体后端。
- 测试站首页 HTTP 200、nginx/1.26.1；已部署入口 index-C8asFvXv.js。
- 测试站入口脚本包含前几轮的“没有确认受理”“智能体还有一项确认未处理”“本轮回复已结束”字符串，不能将本次故障简单归因于漏部署这些修复。
- 未登录的 /api/agents、/api/agui-events、/agent-auth/me、/api/notify/stream 均返回结构化 HTTP 401。这仅证明路由到达鉴权层，不证明模型正常或登录后的全部接口正常。
- 本地两份历史配置对应 smyy、agent_platform 的 agui_events 最晚仅到 10 月 21 日。本次只读找到 agent_platform_server 中当天的事件。
- 当天该后端在北京时间 14:31:05 记录 SERVER_RUN 错误：`HTTP transport error during streaming: SSE/NDJSON stream failed: java.io.IOException: RST_STREAM received`。
- 相同后台会话在 14:32:35、14:37:13 记录 SERVER_RUN 错误：`Retries exhausted: 2/2`；14:41:37 记录自动恢复提示，提及等待 240 秒与本会话第 3/5 次自动恢复。
- 这些错误事件属于 admin 会话。截图所示 Dyer1111 在当日同一查询窗口内有事件，但没有落库 RUN_ERROR。因此不能把 admin 会话的错误直接当成截图请求的异常堆栈，也不能从零 RUN_ERROR 推断用户请求正常。
- 平台默认模型配置指向 kuaipao.ai 网关。本机对该网关 /v1/models 的只读访问出现 SSL UNEXPECTED_EOF_WHILE_READING；这只是本机到网关的探测结果，不等同于 245 后端到网关的诊断结论。

## 早期排查的推断及限制

在用户提供日志之前，仅凭 `Retries exhausted` 无法区分模型不可用、限流、请求内容错误、TLS/HTTP2 中断或其它异常。现已由上方的真实服务日志收敛为网关返回“无可用模型通道”；早期 RST_STREAM 记录不能替代本次 503 的直接证据。

未运行模型生成探针，未更换模型、凭据或配置，未停止或重启后台服务，未删除会话，未修改数据库，未发布部署。全部数据库连接均启用 default_transaction_read_only 和 statement_timeout。

## 后续恢复验证

由模型网关维护方恢复通道，或确定替代模型并同步核对当前会话的模型绑定；随后验证原会话能收到正常回复且日志不再返回该 503。此次仅分析日志和记录结论，没有擅自更换模型、密钥、网关或启动付费生成测试。

## 停止任务的入口

聊天输入框的“先停止任务”是用户消息，会走新的模型请求；实际停止应使用前端任务的暂停/取消入口。自动恢复仍可能发生，不能用前端气泡的失败状态代替后端已经停止的证据。
