// puzzle-v1 · canvases/split-reverse.js — 左图右文
// 先给视觉结论，再用文字解释成立条件
// 适用：结果先行、异常点说明、反直觉发现
// 注意：文字过长会把图挤成缩略图
//
// 槽位（grid: body）
//   figure      role=figure  size=lg  数量 1–1  可放 chart.*
//   text        role=text    size=md  数量 1–3  可放 text.*

export const canvas = {
  id: "split-reverse",
  label: "左图右文",
  intent: "先给视觉结论，再用文字解释成立条件",
  best_for: ["结果先行", "异常点说明", "反直觉发现"],
  grid: "body",
  grid_css: "\"figure text\" 1fr / 1.35fr 1.05fr",
  slots: [
    {
      id: "figure",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "lg",
      min: 1,
      max: 1
    },
    {
      id: "text",
      role: "text",
      accepts: ["text.*"],
      size: "md",
      min: 1,
      max: 3
    }
  ],
  motion: "图先绘制完成，文字随后逐条淡入，形成「先看后读」节奏",
  avoid: "文字过长会把图挤成缩略图",
  frame: 'card',
  height: 560
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "split-reverse",
  slots: {
    figure: [
      {
        type: "chart.bar",
        caption: "四类对象的分项读数",
        categories: ["对象一", "对象二", "对象三", "对象四"],
        series: [
          {
            label: "分项甲",
            values: [14, 22, 9, 17]
          },
          {
            label: "分项乙",
            values: [8, 12, 19, 11]
          }
        ]
      }
    ],
    text: [
      { type: "text.heading", kicker: "Finding", title: "分项甲在多数对象上更高" },
      {
        type: "text.list",
        ordered: true,
        items: ["对象二两类读数差距最大", "对象三为唯一的反向情形", "其余对象差距稳定在 5 以内"]
      },
      { type: "text.source", text: "数据来源：合成示例" }
    ]
  }
};

export default canvas;
