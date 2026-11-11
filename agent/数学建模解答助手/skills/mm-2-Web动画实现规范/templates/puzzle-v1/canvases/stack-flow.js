// puzzle-v1 · canvases/stack-flow.js — 上文下图带流程
// 先文字立论，再用图与流程落地到步骤
// 适用：方法路线、建模步骤、求解流程
// 注意：流程超过六步会挤成一排小方块
//
// 槽位（grid: text / figure / flow）
//   text        role=text    size=sm  数量 1–2  可放 text.heading, text.lead, text.para
//   figure      role=figure  size=lg  数量 1–1  可放 chart.*
//   flow        role=text    size=xs  数量 1–1  可放 text.steps, text.pills

export const canvas = {
  id: "stack-flow",
  label: "上文下图带流程",
  intent: "先文字立论，再用图与流程落地到步骤",
  best_for: ["方法路线", "建模步骤", "求解流程"],
  grid: "text / figure / flow",
  grid_css: "\"text\" auto \"figure\" 1fr \"flow\" auto / 1fr",
  slots: [
    {
      id: "text",
      role: "text",
      accepts: ["text.heading", "text.lead", "text.para"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "figure",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "lg",
      min: 1,
      max: 1
    },
    {
      id: "flow",
      role: "text",
      accepts: ["text.steps", "text.pills"],
      size: "xs",
      min: 1,
      max: 1
    }
  ],
  motion: "流程节点自左向右逐个点亮，图元素随之同步高亮",
  avoid: "流程超过六步会挤成一排小方块",
  frame: 'split',
  height: 640
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "stack-flow",
  slots: {
    text: [
      { type: "text.heading", kicker: "Route", title: "从输入到结论的四段处理" },
      { type: "text.lead", text: "每一段都留下可核对的结果　不允许跳段直接给结论" }
    ],
    figure: [
      {
        type: "chart.areaStack",
        caption: "各段累计贡献",
        x_label: "段序",
        y_label: "累计量",
        series: [
          {
            label: "来源甲",
            points: [{ x: 1, y: 6 }, { x: 2, y: 9 }, { x: 3, y: 12 }, { x: 4, y: 14 }]
          },
          {
            label: "来源乙",
            points: [{ x: 1, y: 3 }, { x: 2, y: 5 }, { x: 3, y: 6 }, { x: 4, y: 9 }]
          }
        ]
      }
    ],
    flow: [
      {
        type: "text.steps",
        active: 2,
        steps: [
          { label: "清点", hint: "确认实际输入" },
          { label: "核验", hint: "口径与量纲" },
          { label: "汇总", hint: "分段累加" },
          { label: "定论", hint: "给区间与条件" }
        ]
      }
    ]
  }
};

export default canvas;
