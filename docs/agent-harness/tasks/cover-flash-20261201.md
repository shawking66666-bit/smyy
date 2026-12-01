# 首页封面首帧

## Status

READY_TO_SHIP — 代码与本地验证完成，未部署/重启服务

## Kind

Bounded — 首页轮播卡片与案例列表加载

## Goal

刷新或首次进入首页时，轮播封面先显示品牌渐变占位或旧的内置封面，等接口和图片回来再换一次。改为先出上次的真实案例快照、再用中性骨架承接图片解码，内容一致时不重建卡片。

## In Scope

- 首页轮播卡片的封面占位与淡入。
- 公共案例列表的本地快照（只存卡片字段）。
- 相同案例列表重复应用时不重建卡片。

## Out of Scope

- 不改后端接口、缩略图生成与缓存策略。
- 不改案例管理页的编辑预览。
- 不改“全部赛题”网格（本来没有封面图）。
- 不部署或重启现有服务。

## Acceptance Criteria

1. 刷新首页时，若本机有上次的公共案例快照，首帧直接使用快照里的封面地址，不再先显示内置题库那一批封面。
   - Verification: CDP 探针在刷新后记录首帧卡片编号为 `p3 p5`，且接口返回后不再重建卡片。
2. 有实拍封面但图片尚未解码时，封面容器显示中性骨架，不显示品牌渐变，也不出现空白帧。
   - Verification: 延迟封面请求 1.5 秒，采样持续为 `skeleton`，图片完成后才出现 `ready`；浏览器截图见本地 `.artifacts/cover-flash/6b-refresh-slow-skeleton-crop.png`。
3. 图片在 `decode()` 完成后才切到可见，缩略图失败仍只回退一次原图，最终失败回落到无封面渐变。
   - Verification: `node --test tests/outsourced-cases.test.mjs`；卡片 HTML 含 `has-image` 与 `decode()`。
4. 公共案例列表内容未变、只有浏览次数更新时，只更新数字，不重建 `<img>`。
   - Verification: `node --test tests/outsourced-cases.test.mjs` 的去重用例。

## Relevant Context

- Files: `src/stores/outsourcedCases.ts`, `src/legacy/prototype/home.ts`, `src/styles/sitePolish.scss`
- Specs: `docs/agent-harness/tasks/cover-performance-20261125.md`
- Constraints: `prototype.scss` 与 `PrototypeShell.vue` 是生成物，本次只改手工维护的 `home.ts` 与 `sitePolish.scss`。
- Risks: 本地快照最多展示 7 天前的公开卡片；封面更新后可能先显示旧封面一瞬，接口回来即替换。

## Plan

1. 为公共案例列表加 7 天本地快照，并在首屏先读快照。
2. 有图片的封面改用中性骨架，图片 `decode()` 后标记 `is-ready`。
3. 给案例列表加渲染签名，内容一致时只同步浏览次数。
4. 跑测试、构建和真实 DOM 探针。

## Progress

- [x] 公共案例快照
- [x] 封面骨架与解码后显示
- [x] 相同列表不重建
- [x] 测试、构建、浏览器探针

## Evidence

| Check | Command / Method | Result |
|---|---|---|
| 案例与封面回归 | `node --test tests/outsourced-cases.test.mjs tests/case-primary-type.test.mjs tests/carousel-slides.test.mjs` | 15 项通过 |
| 前端全量回归 | `node --test tests/*.test.mjs` | 554 项通过 |
| 生产构建 | `pnpm build`（TEMP/TMP 指向 `.artifacts/build-tmp`） | 类型检查与 Vite 构建通过 |
| 刷新首帧 | 本地 Chrome CDP，延迟 `/api/smyy/cases` 900ms | 冷启动首帧为内置题库；刷新首帧直接为快照 `p3 p5`，接口返回后无第二次重建 |
| 慢封面 | 本地 Chrome CDP，封面请求延迟 1500ms | 303–1829ms 持续 `skeleton`，解码完成后 `ready` |

浏览器验证使用本机 dev server 与真实 DOM；接口和图片是延迟而不是替换数据。未连接线上环境。

## Decisions

- 只缓存公共列表，不缓存管理列表；快照字段在读取时做一次类型校验。
- 快照 TTL 7 天；过期或解析失败按没有快照处理，不影响正常请求。
- 骨架只用于“有封面地址”的卡片；没有封面的卡片继续用品牌渐变和图标。
- 用 `#grid.dataset.caseSignature` 记录渲染签名，不引入模块级状态，避免热更新/重挂载后误跳过渲染。

## Follow-ups

- 若要进一步消除“首次访问、无快照且接口较慢”时的内置题库文字切换，可让首屏先渲染骨架卡片，接口失败后再回落内置题库；本轮未做。
