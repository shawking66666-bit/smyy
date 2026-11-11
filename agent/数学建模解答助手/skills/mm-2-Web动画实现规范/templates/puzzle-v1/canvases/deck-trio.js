// puzzle-v1 · canvases/deck-trio.js — 三格甲板
// 三块等宽格位横向排开，底部一条结论收口
// 适用：三个并列读数、阶段完成度、三档对比
// 注意：三格都放满图时横向只剩窄条，读数会糊成一片
//
// 槽位（grid: head / g1 / g2 / g3 / foot）
//   head        role=text    size=sm  数量 1–2  可放 text.heading, text.badge
//   g1          role=any     size=md  数量 1–1  可放 chart.gauge, chart.funnel, chart.donut, text.kpi, text.kpiRow
//   g2          role=any     size=md  数量 1–1  可放 chart.gauge, chart.funnel, chart.donut, text.kpi, text.kpiRow
//   g3          role=any     size=md  数量 1–1  可放 chart.gauge, chart.funnel, chart.donut, text.kpi, text.kpiRow
//   foot        role=text    size=xs  数量 1–1  可放 text.note, text.source

export const canvas = {
  id: "deck-trio",
  label: "三格甲板",
  intent: "三块等宽格位横排读数，结论压在最下",
  best_for: ["三个并列读数", "阶段完成度", "三档对比"],
  grid: "head / g1 / g2 / g3 / foot",
  grid_css: "\"head head head\" auto \"g1 g2 g3\" 1fr \"foot foot foot\" auto / 1fr 1fr 1fr",
  slots: [
    {
      id: "head",
      role: "text",
      accepts: ["text.heading", "text.badge"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "g1",
      role: "any",
      accepts: ["chart.gauge", "chart.funnel", "chart.donut", "text.kpi", "text.kpiRow"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "g2",
      role: "any",
      accepts: ["chart.gauge", "chart.funnel", "chart.donut", "text.kpi", "text.kpiRow"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "g3",
      role: "any",
      accepts: ["chart.gauge", "chart.funnel", "chart.donut", "text.kpi", "text.kpiRow"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "foot",
      role: "text",
      accepts: ["text.note", "text.source"],
      size: "xs",
      min: 1,
      max: 1
    }
  ],
  motion: "三格自左向右 100ms 逐格点亮，底部结论最后压入",
  avoid: "三格都放满图时横向只剩窄条，读数会糊成一片",
  frame: 'card',
  height: 540
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "deck-trio",
  slots: {
    head: [
      { type: "text.heading", kicker: "Deck", title: "三段完成度与逐段通过量" },
      { type: "text.badge", text: "同刻度", tone: "mute" }
    ],
    g1: [
      {
        type: "chart.gauge",
        caption: "首段完成度",
        value: 92,
        min: 0,
        max: 100,
        unit: "%",
        threshold: 0.9,
        threshold_value: 90
      }
    ],
    g2: [
      {
        type: "chart.funnel",
        caption: "次段逐层通过",
        steps: [
          { label: "起点", value: 100 },
          { label: "通过一", value: 72 },
          { label: "通过二", value: 48 },
          { label: "通过三", value: 26 }
        ]
      }
    ],
    g3: [{ type: "text.kpi", label: "末段留存量", value: 26, unit: "%", delta: "-4" }],
    foot: [{ type: "text.note", tone: "info", text: "三格用同一刻度　跨格比较才成立" }]
  }
};

export default canvas;
