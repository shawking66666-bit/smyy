# 浏览器返回与本地演示存档移除

## Status
READY_TO_SHIP

## Kind
Bounded：站点导航缺陷修复及独立存档功能删除。

## Goal / Scope
保留用户页面切换历史，登录成功替换登录记录，已登录返回普通登录地址时转首页。
按用户明确确认删除本地演示存档面板、存储模块、专用任务恢复方法及对应测试。
保留正常任务缓存、历史会话、题库案例、生成的可视化演示和 mock 模式。
不修改后端、接口、数据库或部署。浏览器里旧演示记录不主动清除，避免顺带删除用户数据。

## Acceptance Criteria
1. 首页进入详情/工作台后，浏览器返回可回首页；前进恢复对应页面，详情之间切换也与地址一致。
2. 登录成功替换当前登录记录；登录态有效时返回普通登录地址回首页；未登录的工作台仍需登录；找回密码入口保留。
3. 页面不再挂载本地演示存档，生产源码无该功能引用；普通任务切换与会话追问仍正常。

## Context / Plan
- Vue Router 开源项目官方守卫文档：https://router.vuejs.org/guide/advanced/navigation-guards
- 原因：PrototypeShell 页面切换使用 replace，LoginView 成功使用 push，守卫不处理已登录访问登录页。
- 生成物不能手改；旧全量生成器与当前源码不一致。为 build-port 增加仅生成路由片段的模式，同时应用于全量生成输出。
- 依次修复历史记录、移除存档功能、执行真实路由测试/浏览器探针和构建、记录证据。

## Evidence
| Check | Command / Method | Result |
| --- | --- | --- |
| 回归 | pnpm test | 257/257 pass |
| 类型与构建 | pnpm build | pass |
| 浏览器 | node scripts/port/probe-navigation.mjs http://127.0.0.1:18781 | 22/22 pass，含个人中心 |
| 生成幂等 | 连续运行 build-port.mjs --navigation-only 并比对 SHA-256 | 相同 |
| 差异 | git diff --check | pass |

验证日志和截图位于 .artifacts/account-center/。浏览器使用独立临时配置与模拟接口。
首次构建因系统临时目录权限失败，改用项目内 tmp/build-temp 后通过；5181 在本机不可绑定，探针使用临时 18781。

## Limitations
不以本机模拟接口验证代替真实账号登录和部署验收。
