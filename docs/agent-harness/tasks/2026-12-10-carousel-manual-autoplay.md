# 首页案例轮播手动与自动切换冲突

## Status
READY_TO_SHIP

## Kind
Bounded

## Goal
避免用户点击上一张、下一张或圆点时，自动播放紧接着切换而造成连跳。

## Scope
- 分页轮播手动切换后的自动播放计时与轮播整体悬停暂停。
- 内置轮播同步扩展悬停暂停区域，保留现有手动重置计时行为。
- 追加用户刷新缺失问题：修复隐藏容器初次测量导致首屏卡片不足，以及视觉缩放影响步长测量。
- 保留原有 3800ms 播放间隔、拖动、循环、分页及动画。
- 不涉及接口、数据库、登录、部署；不处理其他未提交内容。

## Acceptance Criteria
1. 临近自动播放时手动下一张，只前进一张，完成切换后重新等待完整播放间隔。
2. 鼠标停在轮播卡片、按钮或圆点上时暂停，移出后重新计时。
3. 动画中重复点击不会叠加翻页；上一张、圆点、拖动、循环及离开首页停止仍正常。
4. 刷新后直接铺满轮播视口，不依赖第一次自动切换或窗口缩放补齐卡片。

## Plan
1. 用可控计时回归复现手动切换后连跳。
2. 在现有轮播控制器中重置计时，将悬停区域扩到 .hero-reco。
3. 执行相关测试、构建及本地浏览器交互验证。

## Evidence
- 原因：分页轮播 go() 没有清除自动播放间隔；按钮和圆点在原悬停暂停区域之外。
- 首屏原因：容器隐藏时 measure() 得到 0 宽度并将 per 设成 1，render() 按旧 per 生成六张卡片后才重新测量；宽屏右侧因此留白。getBoundingClientRect() 还会混入卡片视觉缩放。
- 实现：切换期间停止计时，完成后重新计时；暂停区域扩展到 .hero-reco；显示容器并用 offsetWidth 测量后再生成卡片。
- 先失败再修复：计时及悬停两项回归分别复现旧计时连跳；首屏回归生成 6 张而非覆盖视口所需的 9 张；缩放回归步长为 301.64 而非布局宽度对应的 312。
- `node --test tests/paged-carousel-and-titles.test.mjs tests/carousel-slides.test.mjs`：10 通过。
- `pnpm test`：695 项，694 通过，0 失败，1 跳过。初次全量运行发现本次 legacy startCarousel 提前访问 DOM 导致三项既有夹具失败，已恢复无轮播节点时先退出的边界后全量通过。
- `pnpm build`：Python 资源检查、vue-tsc、Vite 构建通过；存在 Sass legacy API 弃用提示。
- `git diff --check`：通过。
- 本地 `http://localhost:5181/#/`，隔离无头 Edge + Playwright：1911、1440、390 三种宽度各连续刷新三次，右侧均覆盖、无页面横向溢出、无页面运行异常。
- 浏览器使用受控计时验证：临近自动播放时悬停按钮暂停；点击只前进一张；停留按钮不自动跳；移出后等待完整间隔再播放；上一张、圆点、动画中重复点击、拖动、正反向首尾循环均通过。
- 证据与临时脚本位于仓库外的 Codex 当前会话 visualizations 目录（carousel-browser.mjs、carousel-refresh-1911.png、carousel-refresh-390.png、carousel-test-suite-final.log、carousel-build-final.log）。

## Limits
- 验证范围为本地首页及 Node 回归，未部署或验收线上已登录页面。
- 保留原有动画与数据加载路径，无接口或数据库变更。
- 用户已授权以中文提交说明推送 GitLab develop；线上部署与验收不在本次交付范围。
