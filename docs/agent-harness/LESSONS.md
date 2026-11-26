# Lessons

Record repeated failure patterns, misleading assumptions, and rules that prevent
the same mistake. Keep entries short and actionable.

## 2026-11-25: 切回空白先查外壳恢复与 DOM 身份

从独立路由返回时可能是外壳重新挂载后任务容器未恢复，而非接口没有数据；慢详情还可能回写已卸载 DOM。先查挂载、路由落点与迟到回调，不以动画结束作为内容显示前提。证据见 [导航任务](tasks/2026-11-25-ui-navigation/tasks.md) 与 [恢复测试](../../tests/navigation-restore.test.mjs)。

## 2026-11-25: 本地等待结束不等于后台结束

SSE 关闭后后台子任务可能仍执行。结合 running、pendingWork、台账和产物判断；旧响应/旧 finally 必须受启动时的取消信号约束。任务仍存在不代表它仍是当前运行，不靠重复发 run 接回输出。见 [analysis store](../../src/stores/analysis.ts)。

## 2026-11-25: 焦点横线需要替代反馈

textarea 的内部 outline 可能被圆角容器裁成横线。用完整输入区 focus-within 替代，按钮仍保留 focus-visible；颜色断言等过渡结束后再检查，同时覆盖减少动态效果模式。见 [共享样式](../../src/styles/chatComposer.scss)。

## 2026-11-25: 回执与实际交付分别验收

沙箱回执只说明产物元信息已返回；发送给智能体要核对真实消息请求与用户确认。DOM 恢复、fixture 检查、真实后端执行、数学正确性不能互相代替。见 [runHandoff](../../src/data/runHandoff.ts)。

## Template

### <date or period>: <lesson title>

**Symptom:** What went wrong.

**Root cause:** Why it happened.

**Rule:** What an agent should do next time.

**Example check:** How to detect this earlier.
