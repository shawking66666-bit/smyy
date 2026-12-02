# Task: 首页全部赛题四行分页

## Status

`READY_TO_SHIP`

## Kind

`Bounded`

## Goal

首页“全部赛题”每页最多四行，列数随可用宽度变化。桌面五列时最多 20 个；窄屏按实际列数减少每页数量。

## In Scope

- 首页全部赛题的分页栏、翻页与筛选联动。
- 案例网格参考正式站自适应列数，窄窗口完整显示卡片。

## Out of Scope

- 精选案例轮播、案例管理页、后端接口、数据库。

## Acceptance Criteria

1. 每页最多四行：五列显示最多 20 个、四列最多 16 个、两列最多 8 个、单列最多 4 个；余下案例进入下一页。
2. 缩放或改变窗口宽度时重新计算分页，原页首个案例仍在新页内；窄窗口不卡片裁切。
3. 筛选条件变化后回到第 1 页；结果减少时页码保持有效。
4. 分页栏能显示总数、页码、上一页和下一页；边界按钮不可用。

## Relevant Context

- `src/legacy/prototype/home.ts` 渲染筛选和网格。
- `src/styles/prototype.scss` 和 `src/styles/mobile.scss` 控制网格列数。
- `src/views/PrototypeShell.vue` 有其他未提交修改，本任务不改该文件。

## Plan

1. 保留现有自适应网格与分页交互，按当前容器列数计算四行容量。
2. 容器宽度变化时重新分页，保留原页首个案例。
3. 运行针对性测试、构建和浏览器检查。

## Progress

- [x] 四行规则实现
- [x] 四行规则验证

## Evidence

| Check | Command / Method | Result |
|---|---|---|
| 四行容量、翻页、缩放锚点、结果减少后页码收敛、筛选重置 | `node --test tests/case-primary-type.test.mjs` | 7 passed |
| 自适应样式 | 同一测试的样式断言 | passed |
| 前端构建和类型检查 | `pnpm build` | passed |
| 补丁格式 | `git diff --check -- src/legacy/prototype/home.ts tests/case-primary-type.test.mjs` | passed |
| 本地浏览器布局 | Vite `http://127.0.0.1:5182/#/`，1500 / 1200 / 640 / 375 / 1600px | 4 / 3 / 2 / 1 / 5 列，每页分别最多 16 / 12 / 8 / 4 / 20 个；没有横向溢出 |
| 浏览器翻页和缩放 | 375px 第 2 页切到 1600px | 第 2 页首个案例仍在新页内；控制台无相关错误 |

## Decisions

- 2026-12-02 用户调整需求：以每页最多四行取代固定 20 个；列数仍跟随容器宽度，沿用约 272px 的卡片最小宽度。
- 宽度变化时，以旧页首个案例在新页中可见为定位原则；筛选变化仍回第一页。

## Follow-ups

- 浏览器当时显示 26 个公开案例；未验证真实登录后的私有案例库。Sass 构建输出已有 legacy JS API 弃用警告，不影响本次构建结果。
