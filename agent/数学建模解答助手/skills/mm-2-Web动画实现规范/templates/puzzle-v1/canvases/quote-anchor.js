// puzzle-v1 · canvases/quote-anchor.js — 论断锚定
// 一句可核对的论断压在顶部，证据图与理由并排在下承接
// 适用：结论页、答辩收束、先给立场再给证据
// 注意：论断写成条件句会削弱锚定效果
//
// 槽位（grid: quote / fig / why）
//   quote       role=text    size=md  数量 1–1  可放 text.quote, text.lead, text.heading
//   fig         role=figure  size=lg  数量 1–1  可放 chart.*
//   why         role=text    size=md  数量 1–3  可放 text.list, text.steps, text.note

export const canvas = {
  id: "quote-anchor",
  label: "论断锚定",
  intent: "论断占顶部整行，证据与理由在下方并排承接",
  best_for: ["结论页", "答辩收束", "先立场后证据"],
  grid: "quote / fig / why",
  grid_css: "\"quote quote\" auto \"fig why\" 1fr / 1.62fr 1fr",
  slots: [
    {
      id: "quote",
      role: "text",
      accepts: ["text.quote", "text.lead", "text.heading"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "fig",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "lg",
      min: 1,
      max: 1
    },
    {
      id: "why",
      role: "text",
      accepts: ["text.list", "text.steps", "text.note"],
      size: "md",
      min: 1,
      max: 3
    }
  ],
  motion: "论断先落定并做一次轻微回弹，证据图与理由随后自下升起",
  avoid: "论断写成条件句会削弱锚定效果",
  frame: 'paper',
  height: 580
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "quote-anchor",
  slots: {
    quote: [
      {
        type: "text.quote",
        text: "在中性条件下　终值等于起点值加上全部增减项之和",
        cite: "由合成示例推导"
      }
    ],
    fig: [
      {
        type: "chart.waterfall",
        caption: "从起点到终点的增减拆解",
        y_label: "累计量",
        items: [
          { label: "起点", value: 40, type: "start" },
          { label: "增一", value: 12 },
          { label: "增二", value: -8 },
          { label: "增三", value: 6 },
          { label: "终点", value: 50, type: "end" }
        ]
      }
    ],
    why: [
      {
        type: "text.list",
        ordered: true,
        items: ["起点与终点均为实测值　不参与累加", "三个增减项的代数和等于净增", "两处反向项已单独标出"]
      },
      { type: "text.note", tone: "success", text: "代数和 10　与终点减起点一致" }
    ]
  }
};

export default canvas;
