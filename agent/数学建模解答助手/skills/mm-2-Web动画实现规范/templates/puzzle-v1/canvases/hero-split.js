// puzzle-v1 · canvases/hero-split.js — 左文右图
// 左侧解释机制，右侧同步呈现变化
// 适用：参数效应、机制解释、公式与曲线同源
// 注意：左侧超过三段文字，视线会脱离图
//
// 槽位（grid: body）
//   text        role=text    size=md  数量 1–3  可放 text.*
//   figure      role=figure  size=lg  数量 1–1  可放 chart.*

export const canvas = {
  id: "hero-split",
  label: "左文右图",
  intent: "左侧解释机制，右侧同步呈现变化",
  best_for: ["参数效应", "机制解释", "公式与曲线同源"],
  grid: "body",
  grid_css: "\"text figure\" 1fr / 1.05fr 1.35fr",
  slots: [
    {
      id: "text",
      role: "text",
      accepts: ["text.*"],
      size: "md",
      min: 1,
      max: 3
    },
    {
      id: "figure",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "lg",
      min: 1,
      max: 1
    }
  ],
  motion: "文字自左 20px 滑入，图自右滑入并延迟 120ms 绘制",
  avoid: "左侧超过三段文字，视线会脱离图",
  frame: 'split',
  height: 560
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "hero-split",
  slots: {
    text: [
      { type: "text.heading", kicker: "Mechanism", title: "输入每增加一个单位　输出按固定斜率上升" },
      {
        type: "text.para",
        text: "当系数取 {{k}} 时　输出与输入保持线性关系　截距为 {{b}}",
        em: ["线性关系"]
      },
      {
        type: "text.formula",
        expr: "y = a·x + b",
        terms: ["a", "x", "b"],
        caption: "a = {{k}}　b = {{b}}"
      }
    ],
    figure: [
      {
        type: "chart.line",
        caption: "输出随输入变化",
        x_label: "输入 x",
        y_label: "输出 y",
        series: [
          {
            label: "输出值",
            points: [
              { x: 0, y: 2, lo: 1.4, hi: 2.6 },
              { x: 2, y: 6, lo: 5.1, hi: 6.9 },
              { x: 4, y: 10, lo: 8.8, hi: 11.2 },
              { x: 6, y: 14, lo: 12.4, hi: 15.6 },
              { x: 8, y: 18, lo: 16.2, hi: 19.8 }
            ]
          }
        ]
      }
    ]
  },
  vars: { k: 2, b: 2 }
};

export default canvas;
