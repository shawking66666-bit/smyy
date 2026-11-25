# 数模解答对话输出整理

## Status / Kind

READY_TO_SHIP / Bounded

## Goal / Scope

修复 live 展示模块对过滤后空文本的错误分段，同时在总控定义补充讲解式输出约定。用户已要求合并连续无正文的思考区，并约束智能体正文内容。
不改 AG-UI 协议、原始事件、状态机、审批、数据、公共平台提示词或其他智能体。远端发布不包含在本次本地修改中。

## Acceptance Criteria

1. 思考、工具、空文本和过滤后无正文的消息交替时，只有一条持续的思考折叠区与一个转圈；只有可见正文或错误分段。
2. 单段 reasoning/tool 完成不结束整段思考状态；RUN_FINISHED、错误和取消收尾停止转圈。正文、错误、确认提示及原始块保留。
3. 更新过程详情时保留 details、summary 和现有转圈 DOM，展开状态持续。
4. 智能体指令明确先答问题、解释模型依据、证据状态与下一步，避免重复进度、内心独白和只交协议；保持机器契约。

## Plan / Verification

- 复用现有归约与过滤，仅按可见正文分段；复用 assistant-ui 相邻 reasoning/tool 分组思路，不引入依赖。
- 为连续思考、过滤空文本、工具间隙、正文分隔和收尾增加真实事件流回归。
- 运行相关 Node tests、pnpm build 及浏览器 DOM 探针；提示词做内容审查，模型效果需要发布后真实会话验证。

## Evidence

| 检查 | 方法 | 结果 |
|---|---|---|
| AC1、AC2 | `node --test tests/live-channel.test.mjs tests/dialogue-filter.test.mjs` | 87/87 通过，使用真实归约与打字机 |
| AC1、AC2、AC3 | `node scripts/verify/dialogue-output-browser.mjs` | 桌面 1000px、手机 420px、减少动画模式均通过；节点身份、单转圈、展开状态、正文分隔、收尾与横向溢出均断言 |
| 类型与构建 | `pnpm build`，该进程 TEMP/TMP 指向项目 `.artifacts/build-temp` | 通过；系统临时目录模式曾因 esbuild 删除权限失败，沙箱外同样复现 |
| 全量回归 | `pnpm test` | 479 通过、1 失败；outsourced-cases.test.mjs 初始化读取 import.meta.env.VITE_AUTH_MODE 失败，未扩大修改范围 |
| AC4 | 审查 `agent/数学建模解答助手/AGENTS.md` 输出约定 | 覆盖结论、模型讲解、证据状态、有效进度、可读交付、标签约束，保留机器协议 |
| 差异检查 | `git diff --check` | 通过 |

日志：`.artifacts/dialogue-tests.log`、`.artifacts/dialogue-build.log`、`.artifacts/dialogue-all-tests.log`。
浏览器证据：`.artifacts/verify/dialogue-output/{desktop,mobile,reduced}.{html,png}`。
浏览器只测试本地真实前端模块与构造事件，未调用模型、未做认证端到端，也未证明远端提示词生效。

## Decisions

前端只归并显示，不靠新增语义正则猜测正文。总控讲解必须来自已读取产物，不扩大其求解职责。

参考开源 assistant-ui 的相邻 reasoning/tool 分组思路：https://www.assistant-ui.com/docs/guides/chain-of-thought 。沿用 Vue 和现有过滤器，不引入 React 依赖。

## Follow-ups

发布本地前端与智能体定义后，以真实题目验证模型是否遵守输出约定。旧会话快照不会被此次改动自动重写。
