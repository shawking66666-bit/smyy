---
name: mm-2-动画一致性与可用性验收
description: 对已渲染的分档动画 HTML 做静态验收（占位符、内嵌 JSON、分档自洽、结构密度、质量阈值），并给出必须由人工完成的视觉与交互确认清单。没有浏览器能力时一律标 NOT_TESTED，不得声称已通过视觉验收。
---

# mm-2-动画一致性与可用性验收

## explanation-v1 开发分流（2026-11-05）

新协议契约见实现 Skill 的 `templates/explanation-v1/README.md`。新生成器已实现两个单幕原型；用本 Skill 的 check_explanation.py 独立验收，check_animation.py 遇新版报告分派同一检查器。检查输出哈希、内嵌配置、协议/模板版本、实际来源哈希与结果状态，不套下文旧幕数/四块/密度阈值，不用 deterministic 放行。生成返回 pending_qa；QA 无 FAIL 仍不代表真实智能体交接或全部视觉通过，脚本保留浏览器/智能体 NOT_TESTED，实际浏览器证据单列。维护源本地验证不等于运行态部署。

验收分两半：**能自动判的**交给脚本，**判不了的**明确标 `NOT_TESTED` 并交人工。这条边界不能含糊——把没看过的页面说成"已验收"是本环节最严重的错误。

2026-11-03 原型对齐补充：先按映射 Skill 的 `references/原型对齐规范.md` 对照版面——全局 3 幕、每问 2–3 幕、每幕 ≥4 块且有主视觉（手绘 SVG／chart／flow／matrix）、每幕有 `takeaway.syllabus/conclusion`。再按 `references/差异化讲解与过程舞台.md` 检查主交互是否解释本问机制，不能只换标题、标签文案或重复第一条附件曲线；同方法可共享风格但不得丢掉本问约束。`explain-story` 只作补充，整幕只有过程舞台判为未对齐。静态结构达标不能证明讲解质量。

2026-11-04 新增静态项：图表纵轴是否有效、滑杆长度是否与图表点数一致、图例项数与曲线条数是否一致、跨页导航目标是否存在、问题档是否有过程演示与差异化布局、图表是否全用平均序列、场景是否有 `source_anchor`、结论强度与 kW/kWh 口径、每幕动画元素是否 ≥8。动画元素/平均序列/结论强度/来源为人工复核（`NOT_TESTED`），纵轴/滑杆/图例为硬 FAIL；`--deterministic` 自测模式下 F5/F11/F12 按自测口径放宽。

## 一、静态验收（自动）

```
<RUN> "<MM2_ACCEPT>/check_animation.py" --animation "artifacts/<case_id>/animation" --out "artifacts/<case_id>/qa/qa_animation.json"
```

- 两个值的探测方法见 `mm-0-路径与会话隔离` 第四节（用 `glob_files`／`list_files`，不要依赖 shell 命令）。
- `check_animation.py` 自身无第三方依赖，用 `<RUN>` 借它的解释器挑选即可；包装脚本接受绝对路径的脚本参数。
- `--quality` 缺省自动取产物目录内的 `quality_report.json`。

| 检查项 | 判据 | FAIL 时怎么修 |
|---|---|---|
| F1 分档文件 | 至少 1 份，每份 ≥ 1000 字节 | 回渲染：产物异常小说明模板未填充 |
| F2 占位符 | 无 `__TITLE__` / `__STEPS_JSON__` 残留 | 回渲染：模板未替换，检查模板是否被改坏 |
| F3 内嵌 JSON | `<script id="DATA">` 可 `json.loads` | 回场景映射：多为 LaTeX 转义或 `</script>` 逃逸问题 |
| F4 分档切换 | 每份含 `splitnav`；`deck.files` 与目录实际文件一致 | 回渲染：档名与文件名不同步 |
| F5 结构 | 全局档 3 幕、问题档 2–3 幕；每幕 ≥4 块、块类型合法、有 takeaway、有 `source_anchor`、无禁用开场词 | 回场景映射改内容 |
| F6 质量阈值 | `parts ≥ 2`、`scenes ≥ 4`、`blocks ≥ 12`、`chart_points > 0` | 回场景映射补幕/补可视化 |
| F6b 内容完整性 | `quality_report.warnings` 逐条带出 | 回场景映射补公式/补数据，**不要删 warning** |
| F8 图表纵轴 | 每张图（含视图切换 option）有有效 `yMin/yMax` 且 `yMax>yMin` | 回渲染：检查 `normalize_chart_specs`；同时确认 series 有数据 |
| F9 滑杆绑定 | 每个 slider 的 `max-min+1` 等于所绑定图表点数 | 回场景映射：日序列与时段谱分开滑杆 |
| F10 图例一致 | 图例 `<span>` 项数等于曲线条数 | 回渲染：图例会被自动重建；仍不一致说明图表 spec 被改坏 |
| F11 布局与过程 | 三个以上问题档首幕块序列不重复；每问有 flow/explain-story；不是全用平均序列 | 人工复核项（`NOT_TESTED`）；正式流程另由结构闸门拦截 |
| F12 证据与口径 | 场景有 `source_anchor`；无无前提强结论；kW/kWh 有换算 | 人工复核项（`NOT_TESTED`），回场景映射补来源与口径 |
| F13 动画元素 | 每幕 `motion_score ≥ 8`；不是整屏静态文字卡 | 人工复核项（`NOT_TESTED`），补图表/SVG/flow/KPI/表格等动效元素 |
| F7 视觉与交互 | 永远 `NOT_TESTED` | 交人工，见第二节 |

退出码：0 = 无 `FAIL`（可含 `NOT_TESTED`）；1 = 存在 `FAIL`。**有 FAIL 不得交付**，回对应阶段修，同类错误最多 3 轮，之后 `[HITL_REQUIRED]`。

## 二、人工确认清单（转给用户，不要代答）

在交付前把这份清单原样给用户，请其打开 `artifacts/<case_id>/animation/01_*.html` 逐项确认：

1. 逐幕翻页、底部圆点是否正常，键盘 ←/→/空格 是否可翻幕、`r` 是否重播本幕；
2. 顶栏分档切换能否在各问之间跳转且当前档高亮正确；
3. 图表交互：拖 `slider` 数值是否联动曲线、图上拖动是否反向更新数值、悬停是否读出曲线值；若滑杆配了 `readouts`，拖动时读数卡是否同步变化；
4. `pills` 切换是否在同 canvas 内换图、`matrix` 点格子是否高亮对应数据、`svgclick` 点节点是否联动右侧说明；
5. 手机宽度（约 375px）下是否无裁切、无横向滚动条；顶栏工具与分档导航是否可横向滚动且不被裁切；
6. 内容层面：有没有把示意数字当成实测结论、缺数据处是否已标注；同一图表是否混装不同量纲；平均曲线是否被当成某一天/某一时段的结论；
7. 把任一页另存为/下载为带前后缀的文件名后，顶栏其他分档链接是否仍能打开对应页面（模板会按当前文件名推断同一装饰）；
8. 过程舞台自身的播放/暂停、前后步、进度点和对象点选是否有效；持续对象是否移动/分流/聚焦，换幕是否暂停，键盘 r 是否复位；键盘和手机上可操作；动效关时可手动读完。
9. 对比各小问，遮住标题后能否从对象、操作和模型机制分辨题目差异；分类应讲规则、优化应讲变量与约束、预测应区分历史与未来，不是每问都展示同一条通用序列。
10. 动画密度：打开页面是否默认「自动讲解 · 开」，每幕逐块入场；图表是否从左到右绘制、SVG 路径是否描边、KPI/计数器是否滚动、表格行/卡片/节点是否逐拍出现；关闭动效（系统低动效或点「动效」）后是否仍能完整阅读。整屏只有静态文字卡和一张不动的图，按「像 PPT」退回。

用户确认后把结论写进 `artifacts/<case_id>/qa/qa_animation.json`（追加 `human_review` 段），未确认前状态只能是 `ANIMATION_REVIEW_PENDING`。

## 三、状态与汇报

- 验收结果按 `mm-0-产物交接协议` 回报：`status=COMPLETED` 仅当静态 0 FAIL **且**人工确认完成；否则 `PARTIAL`（静态过了、人工待确认）或 `BLOCKED`（有 FAIL 且 3 轮未修好）。
- `artifacts` 必须含 `artifacts/<case_id>/qa/qa_animation.json`；交付页 `artifacts/<case_id>/animation/01_*.html` 一并登记（均带自身会话目录前缀）。
- 禁止在汇报里写"视觉验收通过""交互正常"之类未经确认的表述；`NOT_TESTED` 就是 `NOT_TESTED`。
