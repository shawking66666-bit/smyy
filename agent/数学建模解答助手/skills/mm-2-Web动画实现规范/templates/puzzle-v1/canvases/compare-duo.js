// puzzle-v1 · canvases/compare-duo.js — 双图对照
// 两个同构视觉并置，比较差异本身
// 适用：方案对比、前后对照、两组指标
// 注意：两侧图必须同类型同尺度，否则差异不可读
//
// 槽位（grid: head / dual / foot）
//   head        role=text    size=sm  数量 1–1  可放 text.heading
//   left        role=figure  size=md  数量 1–1  可放 chart.*
//   mid         role=text    size=xs  数量 0–1  可放 text.divider, text.compare
//   right       role=figure  size=md  数量 1–1  可放 chart.*
//   foot        role=text    size=xs  数量 1–2  可放 text.note, text.kpi, text.source

export const canvas = {
  id: "compare-duo",
  label: "双图对照",
  intent: "两个同构视觉并置，比较差异本身",
  best_for: ["方案对比", "前后对照", "两组指标"],
  grid: "head / dual / foot",
  grid_css: "\"head head head\" auto \"left mid right\" 1fr \"foot foot foot\" auto / minmax(0, 1fr) minmax(0, 22%) minmax(0, 1fr)",
  slots: [
    {
      id: "head",
      role: "text",
      accepts: ["text.heading"],
      size: "sm",
      min: 1,
      max: 1
    },
    {
      id: "left",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "mid",
      role: "text",
      accepts: ["text.divider", "text.compare"],
      size: "xs",
      min: 0,
      max: 1
    },
    {
      id: "right",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "foot",
      role: "text",
      accepts: ["text.note", "text.kpi", "text.source"],
      size: "xs",
      min: 1,
      max: 2
    }
  ],
  motion: "左图先入场，右图与其差值元素同步显现，中间关系符 morph 展开",
  avoid: "两侧图必须同类型同尺度，否则差异不可读",
  frame: 'card',
  height: 560
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "compare-duo",
  slots: {
    head: [{ type: "text.heading", kicker: "Comparison", title: "两种安排下的分项读数对照" }],
    left: [
      {
        type: "chart.bar",
        caption: "安排甲",
        y_domain: [0, 20],
        categories: ["项一", "项二", "项三"],
        series: [
          {
            label: "读数",
            values: [18, 12, 9]
          }
        ]
      }
    ],
    mid: [{ type: "text.divider", char: "对比", caption: "同尺度" }],
    right: [
      {
        type: "chart.bar",
        caption: "安排乙",
        y_domain: [0, 20],
        categories: ["项一", "项二", "项三"],
        series: [
          {
            label: "读数",
            values: [14, 14, 11]
          }
        ]
      }
    ],
    foot: [{ type: "text.note", tone: "success", text: "安排乙的分布更均衡　极差由 9 收窄到 3" }]
  }
};

export default canvas;
