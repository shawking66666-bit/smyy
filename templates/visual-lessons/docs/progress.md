# 进度与证据

状态：全局三幕（D0031 追踪）+ 问题一四幕（并集规则 / 形成过程滑杆回放 / 78 批散点探索 / 结果与边界判断）+ 问题二五幕（跨度端点 / 共现机制 / 前后变化 / 78 批柱图 / 结论边界）+ 问题三五幕（看懂目标 / 边际增量陷阱 / LPT 分担 / 最终路线 / 78 批对照散点）+ 结论与复核四幕（自主追踪 / 三问证据链 / 口径依赖 / 结论判断，沿用 problem4 命名）完成三视口与 iframe 验收；问题二封版；问题三、结论段为独立样板未登记平台。

## 本轮新增（2026-11-24 · 结论与复核四幕独立样板 · problem4 命名）

- 收束段定位：三道问题之后的结论与复核；页面标题「结论与复核」，不称「问题四」；参考已登记 problem4.html 的事实，版式独立。
- `scripts/prepare_p14.py`：新增 problem4 数据——D0243/D0031 三表记录复算核对（D0243：第 1 批、1 种、22 号架、距离 0、工人 3 第 2 单；D0031：第 3 批、109 种、1–200、199、工人 1 第 1 单，与全局段追踪/问题二跨度样例同源）；证据链三段与 facts/problem2/problem3 勾稽（78/66、154716→83922 −45.8%、3794→870）；四条口径依赖（N=200 / n=5 / 每批独立 / 这份数据）逐环节影响说明；四条判断陈述（fact×3 + limit×1）。
- `scripts/build.py`：注册 `order_review/evidence_chain/assumption_map/fact_check` 四类型 + `validate_problem4`（span 恒等式、worker 范围、链条数字与 problem2/problem3 交叉勾稽、口径影响环节枚举、陈述答案枚举 fact/limit 至少各一）。
- `src/lesson.js` / `src/theme.css`：四个渲染器——追踪幕逐项揭示（文件/字段/查询口径，切换订单进度重置、揭示前无答案）；证据链三段卡片＋卡片间内联箭头＋详情（明示三指标不画同一数值轴）；口径点选高亮受影响环节（不直接进入的环节明确说明）；逐条判断逐条揭示、四条后给结论边界。修复：judge4 判断后按「全部判断完→结论边界、否则→单条揭示」选择滚动目标；口径点选滚动到受影响环节卡。
- 单测 21 项全过；浏览器 35 组 PASS（3 视口 × 5 段 × 独立/iframe + problem4-evidence-1366x768 取证 + global4）。未在真实平台登记。

## 本轮新增（2026-11-24 · 问题三五幕独立样板 · 工人指派）

- 教学主线：五人并行时本批完成取决于五人实际行走距离的最大值，距离总和不能替代这个目标。第 15 批为全程示例批（退化方案全局最大 3794）。
- `scripts/prepare_p14.py`：新增问题三数据准备——按 `assign_workers.py` / `sorting_optimization.py` 的真实规则完整复算两套分配：边际增量退化版（订单按最远货架降序、平手按单号；增量 = 加入后路线距离增量，选最小、平手取小号）与独立负载 LPT＋每人内部 2-opt（负载 = 2×(最远货架−1)）。复算与 CSV 全量核对通过才产出：78 批退化距离 = `assignment_baseline.csv` DegW1..W5 逐行一致；78 批 LPT 最终距离 = `assignment_summary.csv` W1Dist..W5Dist 一致；2-opt 后（工人，任务序）与 `result3.csv` 923 单逐单一致；硬校验 3794/870/78 批改善/107198/149288、第 15 批终点 3794/0/0/0/0、估算负载终点 1724/1618/1612/1598/1728、2-opt 前 920/864/742/768/842、工人读数 870/864/742/666/774 与 6/5/5/5/6（trace_assignment.csv ↔ assignment_summary.csv ↔ result3.csv 三方核对）。新增 `assignment_baseline` / `trace_assignment` 两条来源引用。
- `scripts/build.py`：注册 `problem3` 五类型（`worker_goal/marginal_replay/lpt_replay/final_routes/makespan_scatter`，全部必需）；新增 `validate_marginal / validate_lpt / validate_final_routes / validate_batches_p3 / validate_problem3`（被选工人必须是增量/累计负载最小者、未选工人数值不变、单调不减、终点与合计恒等式、两幕同序、78 批完整、全局口径与逐批一致）。
- `src/lesson.js`：五个渲染器——`worker_goal`（五条并行任务条 + 点选工人看订单数/实际距离/任务顺序，突出最大值 870 与总和 3916 回答不同问题）、`marginal_replay` / `lpt_replay`（滑杆 27 单回放，`updateMarginalScene/updateLptScene` 就地更新五人条形、被选工人、读数与解释，跳终点后解释 `ensureVisible`）、`final_routes`（同尺度对照退化方案与 LPT+2-opt，突出 3794→870、极差 3794→204、总和 3794→3916 反而变大的假象；2-opt 前距离标注为复算值）、`makespan_scatter`（78 批双系列散点，方块=退化 / 圆点=LPT，点选标记或下拉 `batchSelect3` 同步详情，结尾明示启发式实跑未证明全局最优）。术语全程区分「估算负载」与「实际行走距离」。
- `src/theme.css`：五幕样式（并行任务条、回放行、同尺度对照块、双系列散点、矮屏收紧）。
- `tests/test_lessons.py`：18 项（新增问题三数据勾稽、九类校验拦截、页面结构冒烟）。
- `verify_p14_browser.py`：28 组 PASS——三视口 × 四段 × 独立/iframe + `problem3-evidence-1366x768`（幕 1 初始可见性与工人点选、幕 2 滑杆重放与终点 3794/0/0/0/0、幕 3 终点负载均衡、幕 4 对照面板初始可见、幕 5 散点/下拉/Enter 激活与滚底切批反馈）。
- 未动已登记 P14 五段、复现页、DB、Skill；产物只在 `templates/visual-lessons/.artifacts/`。

## 封版返修三（2026-11-23 · P2-1 iframe 纵向布局）

- 目标：1366×768 模拟平台 iframe 初始视区内端点、刻度、拣选距离读数与解释完整可读（此前解释段超出舞台底 160px、图下缘超 29px）。
- 落点：`lesson.js` 货架轴图改宽扁几何（桌面 viewBox 680×90、底部两行刻度区 padB=40；≤650px 保持 140 高防图更小；`shelfAxisGeom(h, padB)` 加参）；新增 resize 重渲染——容器宽度跨越 650px 断点时重绘当前幕并保持滚动位置（修复 iframe 初始 300px 宽渲染出旧几何的问题）；`theme.css` 以 `.page[data-scene="span_rule"]` 作用域收紧幕头/切换入口/芯片/解释间距（仅 ≥651px 生效）。
- 固化断言：`verify_p14_browser.py` 的 `check_span_rule_scene` 开头新增初始视区断言（`.span-chart`/`.order-chips`/`#spanExplain` 完整在舞台可视区内，独立页与 iframe 全视口生效）。
- 复查：单测 15 项过；1366×768 / 1920×1080 × 独立页 / 模拟 iframe 4 组「初始 + 切换交互」全 PASS；1366 iframe 解释段底部 473（舞台底 484，余量 11px）；截图 `p2s1-*`。

## 封版返修（2026-11-23 · 问题二两处定点）

- P2-5 判断前隐藏答案性内容：初始标题改中性问句「总跨度下降，每笔订单都变短了吗？」，面板问句改「你的判断是？」；判断前只留判断按钮与虚线占位提示（`.boundary-hint`），占比条（871/29/23）、D0031 反例、结论边界一律隐藏，任一判断后一起揭示（`lesson.js` boundaryScene 条件渲染 + `prepare_p14.py` 标题文案）。
- P2-1 解释文案去掉「中间放了 109 种还是 5 种」的混淆表述，改为「拣选距离只由端点货架号决定，与这单有几种货品无关——5 种也好、109 种也好，端点不变距离就不变」。
- 定点验收：单测 15 项过；1366×768 / 1920×1080 × 独立页 / 模拟 iframe 共 4 组「两幕初始 + 交互后」全 PASS（截图 `p2recheck-*`）。说明：1366 iframe 舞台较矮，幕 1 区间图下缘超折线 29px 为既有几何（本轮未改图），iframe 分支按既有口径断言核心图 ≥60% 可见 + 入口可操作，独立页保持整图在视区断言。

## 本轮新增（2026-11-23 · 问题二五幕独立样板）

- 按用户明确的五幕设计新增 `problem2` 段：`span_rule`（D0031 跨度 199 ↔ D0243 跨度 0 切换，端点/区间/数字/解释同步，明示跨批查货架必须用 GroupNo）、`coexist`（两条同尺度货架轴对比共现对，默认 P0489/P1820 同单 4 次、51/189→15/16，含一对优化后距离反而变远的反例对 P0275/P0768，明示对距离不是优化目标）、`order_change`（第 3 批 D0470 32–200/168 → 70–94/24 前后对齐区间图，29 单合计 4151→2748，可切真实订单并明示不暗示每单改善）、`batch_effect`（154716→83922、−70794、−45.8% 主数字 + 78 批改善柱图，点选柱/下拉切批同步详情，批号不是时间）、`boundary`（先判断再揭示：871 改善 / 29 不变 / 23 变差，D0031 197→199 反例，三段占比条，83922 未证明理论最小、各批独立摆放）。
- `scripts/prepare_p14.py`：新增问题二数据准备——逐货品基线货架号按 `sorting_optimization.py` 规则逐批重建（货品编号字典序 → 1..m 号架），逐批基线/优化跨度与 `placement_baseline.csv` 逐行核对、合计与「合计」行及 `placement_summary.csv` 的 PickupSpanSum 核对一致才产出；硬校验 154716/83922/70794/45.8%、D0031 199 与 D0243 0、P0489/P1820 共现 4 次 51/189→15/16、D0470 168→24、4151→2748、871/29/23、D0031 197→199。
- `scripts/build.py`：`SCENE_KINDS/REQUIRED_KINDS` 注册 `problem2` 五类型；新增 `validate_span_rule / validate_coexist / validate_order_change / validate_batches_p2 / validate_order_outcomes / validate_problem2`（跨度恒等式、不同货品不共架位、订单区间恒等式与批合计、78 批完整性、三类计数之和、总量勾稽、反例必须变差）。
- `src/lesson.js`：新增五个渲染器与共享货架轴几何（全尺度 1..200，两条轴永远同尺度）；SVG `rect` 柱支持点击与 Enter/Space；`choose()` 新增 spancase/pair/p2order/p2batch/judge2，反馈（解释文字）`ensureVisible` 保持在视线内；眉标改由 `section.eyebrow` 配置驱动。端点/架位标签在轴两端自动改锚向、近距对合并为单标签，避免叠压。
- `src/theme.css`：五幕样式（区间带、双轨对照、柱图、三段占比条、反例条、主数字块）与窄屏适配。
- `tests/test_lessons.py`：15 项（新增问题二数据勾稽、六类校验拦截、页面结构冒烟）。
- `verify_p14_browser.py`：21 组 PASS——三视口 × 三段 × 独立/iframe + `problem2-evidence-1366x768` 取证组（五幕初始可见性断言：幕 1 区间图/端点/切换入口、幕 2 双轴/货品对按钮、幕 3 区间图/下拉、幕 4 主数字/柱图/选批入口；关键交互：切换样例、反例对、变差订单、Enter 激活柱、滚底后切批反馈在视线内、判断揭示；截图均等入场动画结束）。
- 未动已登记 P14 五段、复现页、DB、Skill；产物只在 `templates/visual-lessons/.artifacts/`。

## 上一轮返修二（2026-11-20 · 回放起点与手机可读性）

- 用户反馈两点：① 第二幕不宜默认第 27 单（一打开即结论，削弱「订单逐笔加入」的演示）；② 手机端 SVG 内坐标与节点标注等比缩小后几乎不可读。
- `src/lesson.js`：回放初始回到第 1 单（读数 D0190/118）；新增「跳到终点」按钮（`data-jump="end"`），与滑杆共用就地更新 `updateProcessScene()`（不整页重渲染、滑杆值同步）；process 图下方新增 `process-marks` 图外说明（轴含义 + 第 20 单并集满 200 + 第 27 单终点 608−408=200），scatter 图下方新增 `scatter-caption`（横轴/纵轴/虚线容量含义），均由配置数据驱动。
- `src/theme.css`：≤650px 隐藏两张图表 SVG 内的轴刻度、节点标注与容量小字（`.axis-text/.mark-text/.cap-label`），同时显示图外说明块；桌面不受影响。
- `docs/spec.md`：P1-2 改为「初始从第 1 单开始 + 跳到终点直达结论」；P1-2/P1-3 增补窄屏图内标注简化与图外可读说明要求。
- `tests/test_lessons.py`：更新冒烟断言（初始 `processStep:1`、jump 按钮、process-marks/scatter-caption、第 20 单关键节点文案）。
- `verify_p14_browser.py`：初始断言改第 1 单 + 跳到终点（读数 608/408、滑杆值同步）；≤650px 视口断言图内小字隐藏、图外说明可见。
- 验证：单测 12 项过；`build.py` 重建；Playwright 全 14 组 PASS；目检桌面初始（滑杆 1/27、淡化曲线、跳到终点）与手机截图（图内无小字、说明块可读）。

## 本轮返修一（2026-11-20 · 问题一四幕首屏与交互验收）

- `docs/spec.md` 先行更新：第二/三幕 1366×768 初始首屏同屏要素（完整曲线+容量线+滑杆+读数；分布+详情+选批入口）、滑杆进度突出与未回放淡化、容量线标签与白描边衬底、重叠点具体批次按钮组、散点 Enter/Space、幕内操作反馈保持视线内、补查项与截图要求。
- `src/lesson.js`：process 幕改「图 + 侧栏」双栏，初始默认回放到第 27 单（读数即终点 608/200/408），实色已回放区段 + ghost 淡化未回放区段，滑杆轨道按进度填充；`render()` 支持幕内交互保留滚动位置，新增 `ensureVisible()`（切批详情、判断揭示条、并集等式不在视口时滚到最近可见）；scatter 幕改双栏，常驻「选批入口」下拉 + 折叠批次列表（78 按钮不再常驻），重叠点点击后详情内出现该位置批次按钮组；散点圆点支持 Enter/Space 激活；新增 `change`（下拉选批）与 `keydown`（圆点键盘）监听。
- `src/theme.css`：process/scatter 双栏网格、ghost/白衬底/容量标签样式、range 滑杆自绘轨道与滑块、batch-pick/overlap-menu 样式；≤900px 回落单列；651–800px 高度收紧标题与面板。
- `tests/test_lessons.py`：新增第 12 项（选批入口/重叠按钮组/ghost 与实色/滑杆填充/键盘与 ensureVisible/初始 27 单冒烟）。
- `verify_p14_browser.py`：新增 `assert_in_view`（轮询式舞台可视区断言）、`scatter_point_geometry/isolated_batches`（复算散点像素坐标挑孤立点）；`capture_problem1_evidence()` 在 1366×768 独立视口产出四幕初始状态与关键交互截图并补查初始可见性、Enter/Space、滚动后切批反馈；scatter/result 检查改写为下拉选批 + 折叠列表 + 重叠按钮组 + 视线内断言。
- 证据：`.artifacts/problem1-initial-01..04-*.png`（四幕初始）、`problem1-after-01-dup / 02-slider20 / 03-overlap / 03-keyboard / 04-judged.png`。

## 上一轮新增（2026-11-20 · 问题一四幕）

- 按用户明确的四幕设计重做问题一段（替换原三幕）：`union_rule`（D0190/D0145 并集去重，重复货品高亮开关）、`process`（第 2 批 27 单滑杆回放，双累计曲线 + 容量线，标记第 20/27 单）、`scatter`（78 批散点 + 批次列表，重叠点经列表选中）、`result`（66/12 占比 + 先判断再揭示）。
- `prepare_p14.py`：新增贪心复算模拟（best-fit 递减，逐批比对 result1.csv 全部一致才产出，回放顺序即贪心赋单顺序）；复算 union_rule/process/scatter 数据并硬校验关键值（193、608/200/408、满 200 在第 20 单、78 批 66 顶满）。
- `build.py`：problem1 可用类型扩为 `union_rule/process/scatter/constraint/compare/result`，必需类型 `union_rule/process/scatter/result`；新增 `validate_union_rule / validate_process / validate_scatter`（并集恒等式、曲线单调与端点、散点批数与顶满数勾稽）。
- `src/lesson.js`：新增三个渲染器；滑杆就地更新不丢焦点；散点支持 SVG 圆点与批次列表双通道选中；结果幕加判断-揭示交互。`src/theme.css` 新场景样式与窄屏适配。
- `tests/test_lessons.py`：四幕数据勾稽与新校验拦截。`verify_p14_browser.py`：problem1 四幕逐幕交互走查。

## 上一轮新增（2026-11-20 · 全局三幕）

- `build.py`：`SECTION_SCENES` 精确序列匹配改为 `SCENE_KINDS` 注册表 + `REQUIRED_KINDS` 必需类型；每段幕数下限 3、无上限；新增 `validate_trace`（距离勾稽、完工距离=最大工人路径、工人订单数合计）。
- `src/lesson.js`：渲染器注册表按 `kind` 选择，幕号运行时计算；新增 trace 渲染器（分批/摆放/指派三步切换，选中态、读数、解释、证据、图形同步）。
- `prepare_p14.py`：复算 D0031 追踪（result1/2/3 + assignment_summary，交叉核对 trace_examples.csv），写入 `global.trace` 与全局第 3 幕。
- `verify_p14_browser.py`：全局 3 幕走查 + trace 三步同步检查 + 4 幕导航验证（`p14-global4.html` 仅本地生成）。

## 已运行的验证（本轮返修）

- `python -m unittest tests.test_lessons`：12 项通过。
- `python scripts/build.py`：两段页面重新生成，无占位符/外链。
- Playwright + Chrome 全 14 组 PASS：1366×768/1920×1080/390×844 × 独立页/模拟 iframe（global + problem1）+ `problem1-evidence-1366x768`（四幕初始可见性、滑杆 20 单重放、重叠按钮组选批、Enter/Space、滚动后切批反馈、判断揭示视线内）+ 4 幕导航。
- 仓库 `npm test`：463 通过、2 失败（`tests/case-detail-loading.test.mjs`，平台前端存量问题，不在本次改动集内）。
- 「回放不重新求解」表述保留于 process 幕与数据来源行；全部数字仍由 `prepare_p14.py` 从原始 CSV 复算。

## 已运行的验证（上一轮 · 问题一四幕）

## 已运行的验证（上一轮 · 全局三幕）

- `python -m unittest discover -s templates/visual-lessons/tests -v`：9 项通过（含 3/4 幕构建、幕数与类型校验、trace 勾稽拦截）。
- Playwright + Chrome：13 组 PASS——1366×768/1920×1080/390×844 的两段独立页与模拟 iframe（trace 三步同步、来源面板、键盘、减动效、全屏、横向溢出、脚本错误），外加 4 幕页导航（End→04、点页码）。
- `smyy-case-maker/scripts/validate_case.py`：两份产物新模板分支 0 问题；`--selftest` 3 项 OK。
- 目视核对 trace 三步截图（`.artifacts/global-trace-{place,batch}.png` 等）；修复左端货架钉被跨度条遮挡的层叠问题。

## 范围边界

- 追踪样例的完工距离 828 直接取自 `assignment_summary.csv`（每工按 TaskNo 计路径、批内取最大），未在模板内重实现路径公式。
- 4 幕页 `p14-global4.html` 仅用于幕数扩展性验证，不是正式交付物；fixtures 保持 3 幕。
- 尚未在实际 SMYY 案例详情页登记或打开这两份页面；问题二至四两段样板未开始。

