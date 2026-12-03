# Task: 首页邀请框固定在视口右下角

## Status

`READY_TO_SHIP` — 2026-12-02 远程同步结束后重新验证，邀请框回归与全量构建均通过。

## Kind

`Bounded`

## Goal

桌面端首页滚动时，邀请提示框始终留在浏览器视口右下角；窄屏继续采用原有文档流排版。

## In Scope

- 修复邀请框随首页内容滚动的问题。
- 本地浏览器复现和回归验证。

## Out of Scope

- 改动案例轮播、输入区、导航及其他页面布局。
- 修改线上环境。

## Acceptance Criteria

1. 桌面端滚动首页时，邀请框与视口底部、右侧的间距保持 28px。
   - Verification: 登录态本地浏览器在两个滚动位置测量边界。
2. 窄屏邀请框仍在首页内容中参与排版。
   - Verification: 窄屏本地浏览器检查定位与父级。
3. 相关回归和前端构建通过。
   - Verification: 邀请框回归脚本、`pnpm build`。

## Relevant Context

- `HomeInvitePrompt.vue` 位于 `.hero-inner` 内，桌面样式为 `position: fixed`。
- `.hero-inner` 的入场动画结束后，浏览器计算出的 `transform` 仍是单位矩阵，为固定定位创建了包含块。
- 工作区已有其他未提交改动，避免修改相关文件。

## Plan

1. 用截图和本地浏览器确认邀请框定位根因。
2. 桌面端将邀请框传送到文档顶层，窄屏保留原位置。
3. 验证桌面滚动、窄屏排版和构建。

## Progress

- [x] 用户截图显示邀请框停在 hero 底部而非视口底部；本地确认祖先 `transform: matrix(1, 0, 0, 1, 0, 0)`。
- [x] 撤回先前无关的导航回顶修改。
- [x] 桌面端将邀请框传送至 `body`，窄屏保留原位置。
- [x] 桌面端滚动后确认邀请框始终距视口右侧、底部各 28px；窄屏确认仍在 hero 文档流中。
- [x] 邀请框浏览器回归脚本、脚本语法检查和目标文件差异检查通过。
- [x] 同步后 `git ls-files -u` 为空；全量构建重跑通过。

## Evidence

| Check | Command / Method | Result |
| --- | --- | --- |
| 祖先定位 | 本地浏览器 `getComputedStyle(.hero-inner).transform` | 单位矩阵，fixed 相对 hero 定位 |
| 桌面滚动 | 本地浏览器登录态夹具，滚动 432px 前后测量 | 邀请框矩形不变，距视口右侧、底部各 28px |
| 窄屏布局 | 本地浏览器 390px 视口 | 邀请框位于 `.hero-inner`，相对定位，无横向溢出 |
| 邀请框回归 | `node scripts/verify/home-invite-browser.mjs` | 同步后重跑 exit 0；含桌面 1440×1000 滚动 400px 位置不变、28px 边距、390×844 窄屏排版、复制和奖励交互；无 pageerror |
| 静态检查 | `node --check scripts/verify/home-invite-browser.mjs`；`git diff --check` | 通过 |
| 全量构建 | `pnpm build` | 同步后重跑 exit 0；Python 资源、vue-tsc、Vite 构建通过。此前合并冲突阻塞已解除 |

## Verification Limits

- 本次使用仓库现有 Playwright/Edge 隔离夹具（Browser 插件未提供），API 响应被 mock；未重新验证真实账号的后端业务流程或线上部署。
- 浏览器脚本报告原有注册页窄屏溢出提示（面板右边缘约 406.8px），与邀请框定位无关；构建存在 Sass 旧 JS API 弃用提示，均未阻断测试。

## Decisions

- 邀请框用 Teleport 脱离 transform 祖先；窄屏下禁用 Teleport，保留原有布局。

## Delivery Scope

- 用户授权仅推送本修复。以远程 `develop` 的 `a41880f` 为基线创建独立本地副本，避免带入原工作区已有的案例提交和未提交改动。
- 提交仅包含 `src/components/site/HomeInvitePrompt.vue`、`scripts/verify/home-invite-browser.mjs` 和本任务记录。
- 独立副本运行 `node --test tests/*.test.mjs`：560 项通过，0 失败；邀请框浏览器脚本重跑通过。
- 独立副本完整执行 package.json 的构建链（Python 检查 → `vue-tsc -b` → `vite build`），exit 0；复用现有依赖，未改动依赖清单或锁文件。
- 原工作区其他修改、案例文件删除和未跟踪文件不在提交范围内；推送源码不代表已部署线上。
