# Task: 交接协议转为用户可读输出

Kind: Bounded

Status: IMPLEMENTED_WITH_VERIFICATION_LIMITS

## Scope and acceptance

用户明确要求过滤截图中的 `[进度]` 与 `【TASK_RESULT】` 原文。复用既有过滤内核与过程折叠，不新增依赖。

1. 部分完成、阻塞、等待人工进度改为简短中文；继续保留实际下一步与缺口，不虚构待答表单。
2. 显式 TASK_RESULT 中的 JSON/常用 YAML 交接字段显示状态、说明、缺件影响和下一步；内部产物路径清单与标记放入已有过程折叠。
3. 带围栏的回报以代码围栏结束为边界，后续普通正文不被吞掉；off 回退保留原文。
4. 流式任意切分与逐字显示不泄露原协议；代码示例与普通 JSON 保留。
5. 定向测试、全量、构建、差异检查与实际 Edge 渲染验证记录真实结果。

## Decisions

不引入通用 YAML 解析依赖；仅识别交接规范的语义字段，完整原文在消息数据中保留，实时工作台沿用过程详情展示。普通自然语言、代码与 JSON 不按字段名隐藏。

## Limits

现有 Edge 未开放已知调试接口，未读取用户当前页面、未刷新或重启当前任务；独立 Edge 验证使用受控截图同形文本，不代表真实后端端到端验证。

## Evidence

| 检查 | 结果 |
| --- | --- |
| `node --test tests/dialogue-filter.test.mjs tests/live-channel.test.mjs` | 79/79 通过，包含 JSON/YAML、无显式结束标记、闭合围栏后正文、任意切分和逐字符不泄露、缺件影响与下一步保留、原文默认折叠、off 回退 |
| `npm test` | 346 项中 343 通过，仍是成果外壳幂等、闸门转录滞后恢复、Word 分段函数大括号同三项失败 |
| `npm run build` | Python 校验、vue-tsc、Vite 通过，子进程 TEMP/TMP 使用项目临时目录 |
| `git diff --check` | 通过 |
| `node scripts/verify/task-result-browser.mjs` | 隔离配置的真实 Edge 通过 DOM 断言并生成截图，已人工查看；默认沙箱启动时 GPU 子进程因访问拒绝退出，获得执行权限后同一脚本通过，没有关闭浏览器安全机制 |
| 当前 Edge 可连接性 | 18734/9222/9223 不可用；额外只读检查 Edge 进程未发现 remote-debugging-port 参数，未接管原任务页 |

验证截图与 DOM：`.artifacts/verify/task-result/edge.png`、`dom.html`。日志：`outputs/task-result-targeted.log`、`outputs/task-result-all-tests.log`、`outputs/task-result-build.log`。

自查：普通代码/JSON 不按字段名过滤，协议原文不修改；只在明确 TASK_RESULT 块内转换交接字段。已更新原显示过滤规范，用户此次要求优先于旧版「交接原文完整铺正文」的口径。
