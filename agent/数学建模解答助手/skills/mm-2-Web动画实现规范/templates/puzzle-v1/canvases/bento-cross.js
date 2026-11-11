// puzzle-v1 · canvases/bento-cross.js — 交贯便当
// 主图在左跨两行，右栏上下一小一大，四块咬合成不对称版式
// 适用：主结论配副图、总览加脚注、评测概览
// 注意：右栏两个槽位都放图会让左栏主图失去分量
//
// 槽位（grid: head / fig / side / foot）
//   head        role=text    size=sm  数量 1–2  可放 text.heading, text.pills, text.badge
//   fig         role=figure  size=xl  数量 1–1  可放 chart.*
//   side        role=any     size=md  数量 1–1  可放 chart.*, text.kpi, text.kpiRow
//   foot        role=text    size=xs  数量 1–2  可放 text.note, text.definition, text.list

export const canvas = {
  id: "bento-cross",
  label: "交贯便当",
  intent: "主图跨行占左半，右栏上下咬合副图与脚注",
  best_for: ["主结论配副图", "总览加脚注", "评测概览"],
  grid: "head / fig / side / foot",
  grid_css: "\"head head\" auto \"fig side\" 1.32fr \"fig foot\" .7fr / 1.86fr 1fr",
  slots: [
    {
      id: "head",
      role: "text",
      accepts: ["text.heading", "text.pills", "text.badge"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "fig",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "xl",
      min: 1,
      max: 1
    },
    {
      id: "side",
      role: "any",
      accepts: ["chart.*", "text.kpi", "text.kpiRow"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "foot",
      role: "text",
      accepts: ["text.note", "text.definition", "text.list"],
      size: "xs",
      min: 1,
      max: 2
    }
  ],
  motion: "主图自左侧展开，右栏副图随后点亮，脚注最后补齐",
  avoid: "右栏两个槽位都放图会让左栏主图失去分量",
  frame: 'card',
  height: 620
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "bento-cross",
  slots: {
    head: [
      { type: "text.heading", kicker: "Matrix", title: "行与列的读数分布" },
      { type: "text.pills", items: ["三行", "四列"] }
    ],
    fig: [
      {
        type: "chart.heatmap",
        caption: "行列交叉的读数深浅",
        x_labels: ["列一", "列二", "列三", "列四"],
        y_labels: ["行一", "行二", "行三"],
        values: [[1, 3, 5, 7], [2, 4, 6, 8], [3, 6, 9, 12]]
      }
    ],
    side: [
      {
        type: "text.kpiRow",
        items: [
          { label: "峰值", value: 12, unit: "" },
          { label: "谷值", value: 1, unit: "" }
        ]
      }
    ],
    foot: [
      { type: "text.definition", term: "深浅口径", body: "按列内相对量着色　不跨列比较" },
      { type: "text.note", tone: "info", text: "末行末列为全图唯一两位数" }
    ]
  }
};

export default canvas;
