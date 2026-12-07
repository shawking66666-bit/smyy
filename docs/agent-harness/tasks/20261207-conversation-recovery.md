# Task: 对话回执超时与刷新恢复

## Status

DONE（本地修复与验证；生产未发布）

## Kind

Bounded

## Goal

修复刷新、回执超时和网络错误后输出接回不可靠的问题。保持原会话，不以重发指令或中断后台作为恢复手段。

## In Scope

- 前端回执核对、发送队列、事件补拉、刷新恢复顺序与跟随停止判据
- 原型生成源及局部生成结果同步

## Out of Scope

- 后端任务执行、数据库、鉴权协议、生产部署及正在运行的用户任务

## Acceptance Criteria

1. 首事件超过 20 秒，转为受理待确认并持续只读核对；匹配原 runId 或用户消息 ID 才确认受理，不自动重发。
2. 网络错误和前端运行报错不阻止后续后台回复接回；停止、换任务或换账号后撤销旧恢复。
3. 刷新立即接回会话，标题与产物读取不阻塞；游标重试不重复消息。
4. 后台仍忙时，旧 DONE/IDLE 不让跟随提前结束；真实确认卡仍按等待处理。
5. 受理未知消息不显示失败重试入口；迟到回执可更新队列，已停止的队列不再更新。

## Plan

1. 核对线上入口、超时及队列链路
2. 修复上述分支并补充针对真实实现的回归
3. 执行关联测试、全量测试、构建与浏览器验证

## Evidence

| Check | Method | Result |
|---|---|---|
| 线上版本 | 读取公开入口及资源，检查旧超时文案 | 仍有旧逻辑；认证接口未登录返回 401，不能据此确定首事件延迟来源 |
| 修改前复现 | 上轮实际 store 加模拟网络，审计脚本 | 回执超时绕过恢复、中文错误漏匹配、旧台账覆盖 busy 均已复现 |
| 停止标记残留 | 新增回归先失败，再修复 askAgent 入口 | skipped=true 后明确发送的新消息也能进入恢复 |
| AC1、AC2、AC4、AC5 | node --test tests/conversation-recovery.test.mjs tests/gate-resume-follow.test.mjs tests/message-outbox.test.mjs tests/follow-policy.test.mjs tests/live-channel.test.mjs tests/gate-rebuild.test.mjs tests/navigation-restore.test.mjs | 144/144 通过，覆盖原消息确认、停止/换身份撤销、网络恢复、旧台账与队列去重 |
| AC3、生成源同步 | conversation-recovery.test.mjs 执行实际恢复函数与局部生成器 | reconnect 先于 reuse，产物 Promise 未完成也不阻塞；局部生成幂等 |
| 构建 | pnpm build | Python 资源检查、vue-tsc、Vite 全部通过 |
| 全量 | pnpm test | 642 项，638 通过，4 项既有失败；案例列表 3 项测试桩缺 grid.querySelector，指导书示例 1 项缺预期文件 |
| 既有失败核对 | node --test tests/outsourced-cases.test.mjs tests/guide-prompt-cards.test.mjs；git diff --quiet 核对相关原文件 | 同样 4 项失败，相关案例与指导书源码/测试未改；未削弱检查或扩展修改范围 |
| 真实浏览器 AC1、AC3、AC5 | node scripts/verify/connection-recovery-browser.mjs（隔离 Edge + 本机受控 HTTP 后端 + 真实源码 bundle） | 20.164 秒显示 confirming，25.190 秒迟到受理，随后运行中刷新补齐正文；全程 runs=1、interrupts=0 |
| 证据 | .artifacts/verify/connection-fix-20261207/ | related-tests.log、tests.log、build.log、baseline-unrelated.log、browser/result.json、browser/browser.png |

浏览器验证前的 Vite 动态模块加载连续阻塞，已停止重复尝试并改用现有 esbuild 打包原始模块及本机 HTTP fixture。中间一次脚本把预期的 ERR_ABORTED 误报为加载失败，已修正为仅检查非预期取消错误。最终浏览器脚本退出 0。该测试不等于线上认证智能体任务验收。

## Decisions

- 参考 Azure/fetch-event-source 的取消及重连分工，复用项目已有 GET 事件恢复，不为有副作用的 POST 增加自动重试。
- 回执超时只停止该物理流，不撤销会话恢复的生命周期。
- 不宣称已确定线上首事件延迟原因；缺少该会话认证网络时间线与服务端日志。

## Follow-ups

- 生产仍是旧前端，需按既有发布流程更新构建产物；本轮没有修改服务器、数据库或中断用户任务。
- 尚未取得具体会话的认证网络时间线与服务器日志，首事件为何变慢未定性为后端或代理故障。
- 全量测试的 4 项既有失败另行处理。
