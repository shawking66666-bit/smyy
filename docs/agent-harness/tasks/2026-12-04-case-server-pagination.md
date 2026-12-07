# Task: 首页案例与置顶轮播后端分页

## Status

`IMPLEMENTED`

## Kind

`Feature`

## Goal

首页不再启动时加载全量公开案例。网格与置顶轮播按需请求，支持增长中的题库，同时保持既有详情、会员流水与后台管理流程。

## In Scope

- 后端新增公开网格分页、置顶分批和按编号批量标题查询；旧接口保持原样。
- 数据库先筛选再分页，保持公开范围和稳定排序；分页缓存可失效。
- 前端移除全局全量公开列表请求，接入网格与轮播按需加载，并迁移按编号查标题的用途。
- 更新相关测试、模拟接口和验证记录。

## Out of Scope

- 轮播卡片高亮样式；后台案例管理分页；删除旧接口；数据库 schema 与数据迁移；推送与部署。

## Acceptance Criteria

1. 首页和相关页面启动不请求 `GET /api/smyy/cases` 全量列表；网格仅请求当前筛选页，置顶按可见数量与下一小批按需请求。
2. 网格赛别、题型、年份先筛选后分页，返回真实总数；自动与指定布局页大小仍分别遵循当前规则，切换布局保留页码并在越界时钳制。
3. 轮播置顶数量不设上限，支持前后移动、自动播放和循环，未访问的远端卡片不会预先加载；不改变现有高亮样式。
4. 当前页外的案例仍可通过编号查到标题或详情；会员流水、任务标题、文件编辑和详情直链可用；后台案例管理与旧接口保持兼容。
5. 后端测试与 `mvn verify`、前端相关测试与 `pnpm build` 通过；浏览器检查请求路径和主要交互。

## Relevant Context

- 前端：`src/main.ts`、`src/stores/outsourcedCases.ts`、`src/legacy/prototype/home.ts`、`src/views/PrototypeShell.vue`。
- 后端：`SmyyOutsourcedCaseController`、`SmyyOutsourcedCaseService`、`SmyyOutsourcedCaseRepository`、`SmyyCaseListCache`。
- 旧公开全量列表仍被同步脚本和旧版本调用，不能静默改响应。

## Plan

1. 实现数据库分页及新接口，保留旧接口。
2. 分离首页网格、轮播与按编号查询的前端状态；移除全局全量请求。
3. 迁移间接依赖，验证和修正回归。

## Progress

- [x] 后端接口与查询
- [x] 前端按需加载
- [x] 间接依赖与验证

- 2026-12-07 收口修复（方案 A）：
  - 后端 [SmyyOutsourcedCaseRepository](../../../agents-backend-smyy/src/main/java/com/tipdm/agent/demo/repository/SmyyOutsourcedCaseRepository.java) 抽取共用 `PUBLIC_PAGE_WHERE`，补齐 `normalize(..., NFKC)` 与去空白的赛别规范化，与 Java/前端保持同一口径。
  - 前端 `src/legacy/prototype/pagedCarousel.ts` 与 `src/legacy/prototype/home.ts` 增加空卡片与空节点保护、置顶总数变化时同步清空 `pages`/`nodes` 缓存并钳制下标、`go()` 请求失败不误推进、首次加载失败后通过 `retryIfFailed()` / `start()` 自动重试，以及通过 `AbortController` 在 `destroy()` 清理 `window.resize` 与视口监听。
  - 前端 `src/stores/outsourcedCases.ts` 记录批量查询未返回的编号（上限 500，缓存失效或卡片出现时清理，请求异常不误记），避免重复请求。
  - 新增 `tests/paged-carousel-and-titles.test.mjs`。

## Evidence

| Check | Command / Method | Result |
|---|---|---|
| 后端 | `mvn -q verify`（2026-12-07 复核） | 通过（含 Checkstyle 与全部后端单测） |
| SQL | 本地 `agents_backend_smyy` 上对筛选分页 SQL 运行只读 `EXPLAIN` | 语法通过；当前小表使用顺序扫描 |
| 前端构建 | `pnpm build`（2026-12-07 复核） | 通过 |
| 前端测试 | `node --test tests/*.test.mjs`（2026-12-04）；`node --test tests/carousel-slides.test.mjs tests/paged-carousel-and-titles.test.mjs`（2026-12-07） | 全量 628 中 627 通过（缺本机“华中杯18A”文件，与分页无关）；2026-12-07 轮播与题名专项 5/5 通过 |
| 浏览器专项 | `node scripts/verify/case-pagination-browser.mjs http://127.0.0.1:5181`（2026-12-07 复核） | 100 条模拟案例通过：20 条首屏、筛选/翻页、布局页码、窄屏 5×4 横向滚动、置顶轮播分批及首尾循环；未请求旧全量接口，离开首页后无额外首页案例请求 |
| 真实服务联调 | `http://localhost:5181` → `localhost:8081` → `192.168.1.245`（2026-12-07 实测接口与无 Mock 浏览器检查） | 通过：首页首屏 20 条（`total=21`）、年份 2026/2025、国赛筛选（5 条）、`3×4` 翻页及切 `4×4` 保页、600px 窄屏 `5×4` 横向滚动、轮播前后切换、页外 `p21` 详情与题名接口均返回 200；匿名访问 `#/p/p1` 按预期跳登录门禁；全程 0 次请求 `/api/smyy/cases`、0 次 5xx、0 个脚本异常 |
| 浏览器全站 | `node scripts/verify/final-acceptance-browser.mjs http://127.0.0.1:5196`（2026-12-04） | 首页按页请求检查与脚本异常检查通过；全站其他检查仍有工作台 2px 溢出和沙箱产物页未加载，共 5 项失败，未归因于本次分页 |
| 差异 | 两仓库 `git diff --check` | 通过 |

## Decisions

- 旧公开列表保留供过渡；新前端不再主动请求。
- 轮播允许无限置顶，按可见范围加下一小批预取。
- 不修改轮播高亮样式。
- 后台管理继续走独立全量管理接口；旧公开全量接口继续保留供历史调用方使用。

## Follow-ups

- 等所有调用方迁移并有实际访问证据后，再讨论移除旧接口。
- 题库显著增长后重测筛选分页 SQL；只有出现实际扫描瓶颈时再单独申请索引变更。
