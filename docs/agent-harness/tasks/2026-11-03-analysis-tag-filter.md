# Task: 修复 analysis 思考标签漏到工作台正文

## Status

DONE（本地代码与验证完成，Edge 当前运行页面未直接验证）

## Kind

Bounded

## Goal

用户在 `#/work` 的闸门续跑气泡看到 `<analysis>` 及英文会话复盘。将明确的 analysis 思考段复用既有 thinking 显示规则。

## In Scope

- `live/filter.ts` 的标签识别与对应回归用例
- 实时流、历史消息共用过滤入口；实时思考进入已有折叠条

## Out of Scope

- 不修改后端、原始消息、智能体提示词、任务状态与其他未提交改动
- 不按英文内容或自然语言猜测思考段

## Acceptance Criteria

1. analysis 内容不进入正文，闭合后的答案保留，未闭合段不泄露
2. 任意切分与逐字显示均不闪出内部分析
3. 代码引用、用户消息和原始数据保留；thinking 规则不回退
4. 定向测试、类型检查和差异检查通过；运行全量测试并披露失败

## Relevant Context

- 既有实现：`src/utils/analysis/live/filter.ts`、`render.ts`、`display.ts`
- 既有规范：`docs/agent-harness/specs/2026-10-28-dialogue-filter/spec.md`
- 用户截图是 analysis 标签漏过滤的直接证据；当前 Edge 页面无法直接接管

## Plan

1. 复用本仓库现有过滤器，仅扩展明确标签识别
2. 复现截图并覆盖实时、历史与代码引用
3. 运行检查并记录证据

## Evidence

- 修改前定向测试 67/67 通过，但没有 analysis 样本覆盖
- `node --test tests/dialogue-filter.test.mjs tests/live-channel.test.mjs`：71/71 通过，含截图文本、大小写标签、所有切分位置、逐字符显示、未闭合段、代码引用、历史与原始消息保留、实时过程折叠
- `npm test`：338 项中 335 通过，3 失败：成果外壳幂等、闸门转录滞后期恢复、Word 分段函数大括号；没有修改这些功能，也未验证它们在修改前的全量基线
- `npm run build`：Python 校验、vue-tsc、Vite 构建通过；首次构建遇到系统临时目录 esbuild 清理拒绝，随后仅对子进程设置项目内 TEMP/TMP 后通过
- `git diff --check`：通过
- HTTP 读取正在运行的 `:5181/src/utils/analysis/live/filter.ts`：开发服务已提供包含 analysis 识别的新代码；这不等于 Edge 内存中的旧气泡已更新
- 日志：`outputs/analysis-tag-filter-tests.log`、`outputs/analysis-tag-filter-build.log`

## Decisions

- 仅扩展三个标签正则，复用既有思考分类与折叠渲染；不新增依赖或内容猜测规则

## Follow-ups

- Edge 当前运行会话的实际显示需用户确认；不刷新或重启当前任务
