# 首页与案例媒体的承载上限

## Status

READY_TO_SHIP — 代码与本地验证完成，未部署/重启服务

## Kind

Bounded — 首页轮播、案例管理编辑预览、详情视频与长列表渲染

## Goal

案例数量和单个案例的视频、生成封面变大后，页面不再一次性承担所有卡片、原图和视频缓冲：置顶轮播只保留固定数量，封面统一走缩略图，离开详情释放视频。

## In Scope

- 首页置顶轮播的取数上限。
- 案例管理编辑弹窗的封面预览改用缩略图。
- 离开详情时释放已加载的讲解视频。
- 首页「全部赛题」长列表的渲染成本核对。
- 成果图片与动画截图的异步解码。

## Out of Scope

- 不改后端接口、封面生成、缩略图路由与视频转码。
- 不改首页网格分页或筛选交互；全部案例仍然一次可筛。
- 不改案例管理的每页 8 条分页。
- 不部署或重启现有服务。

## Acceptance Criteria

1. 置顶案例超过 12 个时，首页轮播只生成 12 个案例卡和必要的循环克隆，其余案例仍在「全部赛题」。
   - Verification: `tests/carousel-slides.test.mjs`；60 条模拟案例、30 条置顶时轮播节点为 22 个。
2. 案例管理编辑弹窗优先显示 480/960 宽缩略图，缩略图失败才回退原图。
   - Verification: `CaseManagementView.vue` 的 `coverPreviewSrc` 与 `coverPreviewOriginal`；类型检查与构建通过。
3. 离开详情或切回首页后，讲解视频不再保留 `src` 和缓冲；再次进入仍能点击播放。
   - Verification: `node scripts/verify/case-video-browser.mjs`，1440 与 390 视口均通过释放、重播、切页签和上传回归。
4. 首页 200 条案例时，网格重渲染 12–17ms，首屏长任务 153–166ms，与 60 条基本一致；不为此引入 `content-visibility`。
   - Verification: `.artifacts/stress-home-ab.mjs` 强制重绘计时；`content-visibility` 会把视口外卡片移出无障碍树，故撤回。
5. 成果图片和动画截图使用 `loading="lazy"` 与 `decoding="async"`，不阻塞主线程解码。
   - Verification: `detail/result.ts`、`animation/index.ts`。

## Relevant Context

- Files: `src/legacy/prototype/carouselSlides.mjs`, `src/legacy/prototype/home.ts`, `src/legacy/prototype/detail/video.ts`, `src/legacy/prototype/shell.ts`, `src/views/CaseManagementView.vue`, `src/styles/sitePolish.scss`
- Specs: `docs/agent-harness/tasks/cover-flash-20261201.md`, `docs/agent-harness/tasks/cover-performance-20261125.md`
- Constraints: `prototype.scss` 与 `PrototypeShell.vue` 是生成物，本次未改；`sitePolish.scss` 是手工覆盖层。
- Risks: 首页仍一次渲染全部案例卡，极端数量（上千条）会继续增加 DOM；本轮实测 200 条的重绘成本仍低。

## Plan

1. 给轮播取数加置顶上限，保留无置顶时的前 5 条规则。
2. 编辑弹窗封面预览改用缩略图并只回退一次原图。
3. 离开详情释放视频，并扩展浏览器验收。
4. 用 200 条 mock 案例核对长列表重绘成本，并验证 `content-visibility` 的无障碍影响。
5. 跑全量测试、类型检查、生产构建与封面/视频浏览器探针。

## Progress

- [x] 轮播置顶上限
- [x] 编辑弹窗缩略图
- [x] 离开详情释放视频
- [x] 长列表成本核对（未采用 content-visibility）
- [x] 全量测试、构建、浏览器探针

## Evidence

| Check | Command / Method | Result |
|---|---|---|
| 轮播、封面、题型回归 | `node --test tests/carousel-slides.test.mjs tests/outsourced-cases.test.mjs tests/case-primary-type.test.mjs` | 17 项通过 |
| 前端全量回归 | `node --test tests/*.test.mjs` | 555 项通过 |
| 类型检查 | `pnpm exec vue-tsc -b` | 通过 |
| 生产构建 | `pnpm build`（TEMP/TMP 指向 `.artifacts/build-tmp`） | 通过 |
| 60 条案例压力 | `.artifacts/stress-home.mjs`，mock 接口 | 网格 60 张，轮播 22 个节点，首屏长任务 154ms |
| 200 条案例重绘成本 | `.artifacts/stress-home-ab.mjs` | 网格强制重绘 12–17ms；首屏长任务 153–166ms，与 60 条的 154ms 基本一致 |
| 长列表无障碍核对 | 同上，CDP `Accessibility.getFullAXTree` | 开启 `content-visibility` 后视口外末条案例不在无障碍树；已撤回该规则 |
| 视频释放与重播 | `node scripts/verify/case-video-browser.mjs` | 1440/390 均通过，播放前 0 媒体请求 |
| 封面首帧 | `.artifacts/probe-cover-flash.mjs` | 冷启动/刷新/慢封面均先骨架后就绪，无空白帧 |

压力测试与封面探针使用本机 Chrome 和拦截接口，不是线上数据；视频验收使用 MDN CC0 样例和本地 fixture。未连接生产环境。

## Decisions

- 轮播上限取 12：一台桌面视口约显示 4 张，12 张足够循环且仍能覆盖常用置顶数量。
- 不给「全部赛题」加 `content-visibility`：200 条时网格重绘仅 12–17ms，收益不足以抵消视口外卡片退出无障碍树的代价。
- 视频只在离开详情时释放；切页签只暂停，避免用户切回视频要重新缓冲。
- 缩略图回退原图只发生一次，避免生成图缺失时反复请求大图。

## Follow-ups

- 若案例数继续增长到上千，首页网格应考虑分页或「加载更多」，本轮未改交互。
- 后端的缩略图生成若对大图耗时明显，可在生成阶段直接落一份 480 宽版本；本轮未改后端。
