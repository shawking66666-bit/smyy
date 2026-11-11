// puzzle-v1 · canvases/pyramid-arg.js — 金字塔论证
// 结论在最上，依据居中，数据兜底
// 适用：结论页、答辩收束、强论点呈现
// 注意：thesis 写成待验证的假设，论证顺序就反了
//
// 槽位（grid: thesis / ground / base）
//   thesis      role=text    size=md  数量 1–1  可放 text.note, text.heading, text.quote
//   ground      role=figure  size=lg  数量 1–1  可放 chart.*
//   base        role=text    size=xs  数量 1–2  可放 text.kpiRow, text.source, text.pills

export const canvas = {
  id: "pyramid-arg",
  label: "金字塔论证",
  intent: "结论在最上，依据居中，数据兜底",
  best_for: ["结论页", "答辩收束", "强论点呈现"],
  grid: "thesis / ground / base",
  grid_css: "\"thesis\" auto \"ground\" 1fr \"base\" auto / 1fr",
  slots: [
    {
      id: "thesis",
      role: "text",
      accepts: ["text.note", "text.heading", "text.quote"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "ground",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "lg",
      min: 1,
      max: 1
    },
    {
      id: "base",
      role: "text",
      accepts: ["text.kpiRow", "text.source", "text.pills"],
      size: "xs",
      min: 1,
      max: 2
    }
  ],
  motion: "自上而下压入，thesis 最后落定并做一次轻微回弹",
  avoid: "thesis 写成待验证的假设，论证顺序就反了",
  frame: 'card',
  height: 580
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "pyramid-arg",
  slots: {
    thesis: [{ type: "text.note", tone: "success", text: "在中性条件下　安排乙的整体读数不超过安排甲" }],
    ground: [
      {
        type: "chart.barH",
        caption: "各分项读数排序",
        categories: ["项甲", "项乙", "项丙", "项丁", "项戊"],
        series: [
          {
            label: "读数",
            values: [26, 21, 17, 12, 6]
          }
        ]
      }
    ],
    base: [
      {
        type: "text.kpiRow",
        items: [
          { label: "样本量", value: 5, unit: "项" },
          { label: "极差", value: 20, unit: "" },
          { label: "首位占比", value: "31.7", unit: "%" }
        ]
      },
      { type: "text.source", text: "数据来源：合成示例　结论仅在所声明条件下成立" }
    ]
  }
};

export default canvas;
