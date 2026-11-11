// puzzle-v1 · canvases/stage-narrative.js — 舞台叙述
// 上方演出主视觉，下方一条讲解带同步推进
// 适用：过程推演、逐拍讲解、交互演示
// 注意：stage 槽位放静态表格，浪费了整幕高度
//
// 槽位（grid: head / stage / narrator）
//   head        role=text    size=sm  数量 1–2  可放 text.heading, text.badge
//   stage       role=figure  size=xl  数量 1–1  可放 chart.*
//   narrator    role=text    size=sm  数量 1–2  可放 text.lead, text.para, text.note, text.formula

export const canvas = {
  id: "stage-narrative",
  label: "舞台叙述",
  intent: "上方演出主视觉，下方一条讲解带同步推进",
  best_for: ["过程推演", "逐拍讲解", "交互演示"],
  grid: "head / stage / narrator",
  grid_css: "\"head\" auto \"stage\" 1fr \"narrator\" auto / 1fr",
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
      id: "stage",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "xl",
      min: 1,
      max: 1
    },
    {
      id: "narrator",
      role: "text",
      accepts: ["text.lead", "text.para", "text.note", "text.formula"],
      size: "sm",
      min: 1,
      max: 2
    }
  ],
  motion: "舞台常驻不重绘，讲解带逐条替换（旧条上移淡出、新条下移淡入）",
  avoid: "stage 槽位放静态表格，浪费了整幕高度",
  frame: 'bare',
  height: 660
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "stage-narrative",
  slots: {
    head: [
      { type: "text.heading", kicker: "Step 3", title: "第三个序次后增幅开始收敛" },
      { type: "text.badge", text: "进行中", tone: "gold" }
    ],
    stage: [
      {
        type: "chart.line",
        caption: "逐序次累计值",
        x_label: "序次",
        y_label: "累计值",
        series: [
          {
            label: "累计",
            points: [
              { x: 1, y: 4 },
              { x: 2, y: 9 },
              { x: 3, y: 15 },
              { x: 4, y: 19 },
              { x: 5, y: 22 },
              { x: 6, y: 24 }
            ]
          }
        ]
      }
    ],
    narrator: [
      { type: "text.lead", text: "单步增量的绝对值逐序次递减　累计值趋近上界 {{cap}}" },
      { type: "text.formula", expr: "Δyₙ = yₙ − yₙ₋₁", caption: "增量逐次收窄" }
    ]
  },
  vars: { cap: "26" }
};

export default canvas;
