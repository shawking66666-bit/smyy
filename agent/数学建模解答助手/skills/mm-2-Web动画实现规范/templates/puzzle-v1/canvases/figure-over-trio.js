// puzzle-v1 · canvases/figure-over-trio.js — 图下三注
// 通栏主图在上，下方三段并列注释把图讲清楚
// 适用：图后要立刻分点解释、多维结论拆解
// 注意：三段注释字数差距过大会让底栏像补丁
//
// 槽位（grid: figure / n1 / n2 / n3）
//   figure      role=figure  size=xl  数量 1–1  可放 chart.*
//   n1          role=text    size=xs  数量 1–2  可放 text.list, text.para, text.definition
//   n2          role=text    size=xs  数量 1–2  可放 text.list, text.para, text.definition
//   n3          role=text    size=xs  数量 1–2  可放 text.kpi, text.kpiRow, text.source, text.badge

export const canvas = {
  id: "figure-over-trio",
  label: "图下三注",
  intent: "通栏主图在上，三段并列注释在下接住结论",
  best_for: ["图后分点解释", "多维结论拆解", "评估小结"],
  grid: "figure / n1 / n2 / n3",
  grid_css: "\"figure figure figure\" 1.24fr \"n1 n2 n3\" auto / 1fr 1fr 1fr",
  slots: [
    {
      id: "figure",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "xl",
      min: 1,
      max: 1
    },
    {
      id: "n1",
      role: "text",
      accepts: ["text.list", "text.para", "text.definition"],
      size: "xs",
      min: 1,
      max: 2
    },
    {
      id: "n2",
      role: "text",
      accepts: ["text.list", "text.para", "text.definition"],
      size: "xs",
      min: 1,
      max: 2
    },
    {
      id: "n3",
      role: "text",
      accepts: ["text.kpi", "text.kpiRow", "text.source", "text.badge"],
      size: "xs",
      min: 1,
      max: 2
    }
  ],
  motion: "主图先完成绘制，三段注释按 90ms 间隔自下而上补齐",
  avoid: "三段注释字数差距过大会让底栏像补丁",
  frame: 'split',
  height: 600
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "figure-over-trio",
  slots: {
    figure: [
      {
        type: "chart.area",
        caption: "单序列在六段序次上的读数",
        sub: "阴影为观测区间",
        x_label: "序次",
        y_label: "读数",
        series: [
          {
            label: "读数",
            points: [
              { x: 1, y: 5, lo: 4.2, hi: 5.8 },
              { x: 2, y: 11, lo: 9.6, hi: 12.4 },
              { x: 3, y: 9, lo: 8.1, hi: 9.9 },
              { x: 4, y: 16, lo: 14.2, hi: 17.8 },
              { x: 5, y: 14, lo: 12.6, hi: 15.4 },
              { x: 6, y: 20, lo: 18.1, hi: 21.9 }
            ]
          }
        ]
      }
    ],
    n1: [
      {
        type: "text.list",
        ordered: true,
        items: ["第 2 段到第 3 段出现一次回折", "回折幅度约为前一段增量的六成"]
      }
    ],
    n2: [
      { type: "text.para", text: "末段读数最高　区间同时收窄", em: ["区间同时收窄"] },
      { type: "text.definition", term: "读数区间", body: "上下界为观测波动范围　非置信区间" }
    ],
    n3: [
      {
        type: "text.kpiRow",
        items: [
          { label: "段数", value: 6, unit: "段" },
          { label: "末段", value: 20, unit: "" },
          { label: "极差", value: 15, unit: "" }
        ]
      },
      { type: "text.source", text: "来源：合成示例　仅用于渲染验证" }
    ]
  }
};

export default canvas;
