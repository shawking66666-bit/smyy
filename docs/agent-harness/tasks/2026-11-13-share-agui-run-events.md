# 复用动画与代码运行的 AG-UI 事件收集

## Status

`READY_TO_SHIP`

## Kind

`Bounded`

## Goal

让 S2 动画和 S3 代码共用正文、工具进度、终态错误和中断表单的收集逻辑。

## In Scope

- 把两个 run 的 SSE 事件回调合并，保留每次运行独立的收集状态。
- 用现有入口验证原始事件、进度回调和失败结果。

## Out of Scope

- S1 的闸门续跑、S2/S3 的超时和取消、表单登记及产物轮询。

## Acceptance Criteria

1. 两条链路均先回调原始事件，再回调更新后的进度。
2. 流内错误优先于后续结束事件，中断登记、断流和产物判定沿用现有行为。
3. 相关测试、全量测试和生产构建通过。

## Relevant Context

- [AG-UI 事件定义](https://github.com/ag-ui-protocol/ag-ui/blob/main/docs/concepts/events.mdx)
- 复用现有 `parseAguiStream`、`extractInterrupts` 和 `runEventError`。

## Evidence

| 检查 | 方法 | 结果 |
| --- | --- | --- |
| S2/S3 回调顺序与错误优先级 | 通过两个公开运行入口喂入 SSE，检查正文、工具进度、错误及产物读取 | 通过 |
| 中断登记、断流与产物回归 | `node --test tests/production-flow.test.mjs tests/continuity.test.mjs` | 32 项通过 |
| 全量回归 | `npm test` | 431 项通过 |
| 类型与生产构建 | `npm run build -- --outDir .tmp-build/run-events-check/build/dist` | 通过 |
| 差异检查 | `git diff --check` | 通过 |

## Follow-ups

- 前端测试使用模拟 SSE 和产物接口，真实后端运行待联调。
