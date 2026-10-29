# 实施计划

1. 复用现有 Vue 响应式任务仓，提取 taskScope 统一身份和账号变更通知。
2. tasks 保存带 scope 的任务，区分 viewedTaskId 与后端核实的 execution 状态。
3. analysis 会话访问器优先使用明确任务绑定；回写捕获任务身份。
4. 登录、退出和 token 刷新同步身份；任务栏采用独立运行状态，账号切换清理旧展示。
5. 测试账号来回切换、同题绑定、过期异步结果、匿名与旧缓存保留；执行构建。

开源核对：Vue/Pinia 官方状态重置指导 https://pinia.vuejs.org/core-concepts/state.html 。
当前任务仓同时服务 legacy hooks，保留现有 Vue ref 架构，不增加状态框架依赖。
第二步方案已按用户新要求调整为读取智能体平台 sessions，取消 Dexie 和新增业务库方案。
具体范围与验收见 session-history-spec.md；UI 复用已有 Element Plus，不增加依赖。

回退：恢复本次前端文件即可；旧共享键和已有后端快照均保持原格式和原内容。
