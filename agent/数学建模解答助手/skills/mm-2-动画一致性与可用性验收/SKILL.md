---
name: mm-2-动画一致性与可用性验收
description: 对已渲染的分档动画 HTML 做静态验收（占位符、内嵌 JSON、分档自洽、结构密度、质量阈值），并给出必须由人工完成的视觉与交互确认清单。没有浏览器能力时一律标 NOT_TESTED，不得声称已通过视觉验收。
---

# mm-2-动画一致性与可用性验收

## puzzle-v1 验收

继续调用 `check_animation.py --analysis-only`。检查器按质量报告的协议核对分档、离线配置和文件哈希，重复主图提示转独立复核。逐幕比对来源、判断和数据口径。实际打开浏览器核对跨档、窄屏刻度、拖动时静态区不闪、图表数据层不重画、自动讲解与重播。未实测项标 `NOT_TESTED`。

静态验收运行 `<RUN> check_animation.py --analysis-only --animation <当前分档目录>`，交付 `qa/qa_animation.json`。质检另核对图型、分镜来源、数据口径和条件反馈。没有浏览器证据就保留 NOT_TESTED。
