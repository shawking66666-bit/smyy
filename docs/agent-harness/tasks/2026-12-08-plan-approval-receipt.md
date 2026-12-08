# 计划审批受理回执

本次任务为 Bounded 修复。范围是数模演易前端的计划审批回执核对。

## 已确认现象

同一审批已经在服务端产生 approved=true 和 Plan approved 工具结果，页面仍因 20 秒内未收到 SSE 受理事件提示失败。

## 验收

- 对当前提交的 runId、中断 ID、审批值和工具结果核对受理。
- SSE 延迟时通过提交前事件水位之后的持久事件确认，受理后取消回执超时。
- 契约拒绝、其他轮次和历史结果不能确认本次审批。
- 页面切换或取消时终止恢复读取，事件读取不重放正文。

## 验证

`node --test tests/interrupt-release.test.mjs tests/gate-resume-follow.test.mjs` 共 110 项通过，覆盖 SSE 超过回执期限、受理后网络断开、契约拒绝、其他轮次、历史水位和取消后的延迟结果。

`node --test tests/*.test.mjs` 全量检查为 665 项通过、1 项跳过、0 项失败。`npm run build` 通过。更新包根目录包含 index.html 与 assets，适配现有前端增量更新流程。

当前状态为 READY_TO_SHIP。线上部署与公网验收待执行，SSH 登录被目标服务器拒绝。
