# Task: 数模工作台接入计划审批

Kind: Bounded

Status: IMPLEMENTED_WITH_VERIFICATION_LIMITS

## Goal

识别实际 SSE 中的 `permission_confirm / plan_exit`，在右栏显示摘要及批准、拒绝按钮，通过现有 AG-UI resume 回传决定。

## Scope and acceptance

1. 开题及追问收到该事件时进入等待审批，不走缺表单错误或自动清理。
2. 批准和拒绝按完整中断 ID 分别发送 `resolved / approved: true` 和 `resolved / approved: false`。待受理时防重复点击，失败可重试，不隐式取消其他未决项。
3. 右栏重建仅在转录中的 `plan_exit` 与后端活中断匹配时恢复审批，已处理项不重弹。
4. 普通表单保持现有提交载荷。通过真实请求构造的回归用例及构建检查。

后端代码、权限规则和接口定义不在范围内。真实 S1a 执行结果需登录后复现验证。

## Evidence

- `npm test` 404/404。开题请求覆盖真实事件结构、拒收后重试、批准和拒绝载荷，以及缺其他中断时不代答。追问覆盖等待用户操作、受理回执与同会话续跑。刷新恢复覆盖转录与权威中断 ID 配对。
- `npm run build` 通过。Windows 系统临时目录无法移除 esbuild 临时文件，重跑时只给构建进程使用项目内的 `.tmp-build`。
- `git diff --check` 通过。旧表单协议继续由原有用例覆盖。

审批接入使用现有接口。若后端要求同一次请求回答多项中断，单项审批会保留后端拒收结果，等待用户处理。尚未用已登录会话实测 S1a 是否开始执行，也未在浏览器中验证卡片动画。
