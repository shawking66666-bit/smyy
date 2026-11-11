// puzzle-v1 · canvases/dashboard-quad.js — 四宫格指标盘
// 四个独立读数或小图拼成一块面板
// 适用：结果总览、多子问题汇总、模型评估四项
// 注意：四格用四种不同图型会读不出主次
//
// 槽位（grid: quad）
//   tl          role=any     size=sm  数量 1–1  可放 chart.*, text.kpi, text.kpiRow
//   tr          role=any     size=sm  数量 1–1  可放 chart.*, text.kpi, text.kpiRow
//   bl          role=any     size=sm  数量 1–1  可放 chart.*, text.kpi
//   br          role=any     size=sm  数量 1–1  可放 chart.*, text.kpi

export const canvas = {
  id: "dashboard-quad",
  label: "四宫格指标盘",
  intent: "四个独立读数或小图拼成一块面板",
  best_for: ["结果总览", "多子问题汇总", "模型评估四项"],
  grid: "quad",
  grid_css: "\"tl tr\" 1fr \"bl br\" 1fr / 1fr 1fr",
  slots: [
    {
      id: "tl",
      role: "any",
      accepts: ["chart.*", "text.kpi", "text.kpiRow"],
      size: "sm",
      min: 1,
      max: 1
    },
    {
      id: "tr",
      role: "any",
      accepts: ["chart.*", "text.kpi", "text.kpiRow"],
      size: "sm",
      min: 1,
      max: 1
    },
    {
      id: "bl",
      role: "any",
      accepts: ["chart.*", "text.kpi"],
      size: "sm",
      min: 1,
      max: 1
    },
    {
      id: "br",
      role: "any",
      accepts: ["chart.*", "text.kpi"],
      size: "sm",
      min: 1,
      max: 1
    }
  ],
  motion: "对角入场 tl→br，四格间距用 stagger 120ms，避免同拍齐亮",
  avoid: "四格用四种不同图型会读不出主次",
  frame: 'card',
  height: 500
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "dashboard-quad",
  slots: {
    tl: [{ type: "text.kpi", label: "主指标", value: 128, unit: "%", delta: "+6.4" }],
    tr: [{ type: "text.kpi", label: "次指标", value: 0.87, unit: "", delta: "-0.03" }],
    bl: [
      {
        type: "chart.bar",
        categories: ["甲", "乙", "丙", "丁"],
        series: [
          {
            label: "读数",
            values: [12, 19, 14, 8]
          }
        ]
      }
    ],
    br: [
      {
        type: "chart.gauge",
        value: 72,
        min: 0,
        max: 100,
        unit: "完成度",
        threshold: 0.7,
        threshold_value: 70
      }
    ]
  }
};

export default canvas;
