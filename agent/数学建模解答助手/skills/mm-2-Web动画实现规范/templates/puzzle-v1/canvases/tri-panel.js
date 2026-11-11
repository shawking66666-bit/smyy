// puzzle-v1 · canvases/tri-panel.js — 三栏并列
// 视觉、解释、指标三线并行，一眼看全
// 适用：综合结论、多维评估、案例小结
// 注意：b 栏塞长表格会破坏三栏节奏
//
// 槽位（grid: body）
//   a           role=figure  size=md  数量 1–1  可放 chart.*
//   b           role=text    size=sm  数量 1–3  可放 text.*
//   c           role=text    size=sm  数量 1–4  可放 text.kpi, text.kpiRow, text.pills, text.badge

export const canvas = {
  id: "tri-panel",
  label: "三栏并列",
  intent: "视觉、解释、指标三线并行，一眼看全",
  best_for: ["综合结论", "多维评估", "案例小结"],
  grid: "body",
  grid_css: "\"a b c\" 1fr / 1.25fr .95fr .8fr",
  slots: [
    {
      id: "a",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "b",
      role: "text",
      accepts: ["text.*"],
      size: "sm",
      min: 1,
      max: 3
    },
    {
      id: "c",
      role: "text",
      accepts: ["text.kpi", "text.kpiRow", "text.pills", "text.badge"],
      size: "sm",
      min: 1,
      max: 4
    }
  ],
  motion: "三栏以 90ms 间隔依次升起，右栏指标数字滚动",
  avoid: "b 栏塞长表格会破坏三栏节奏",
  frame: 'paper',
  height: 540
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "tri-panel",
  slots: {
    a: [
      {
        type: "chart.donut",
        center: 40,
        center_label: "合计",
        series: [
          {
            points: [
              { label: "部分一", value: 16 },
              { label: "部分二", value: 11 },
              { label: "部分三", value: 8 },
              { label: "部分四", value: 5 }
            ]
          }
        ]
      }
    ],
    b: [
      {
        type: "text.para",
        text: "占比最高的部分接近总量的一半　前两部分合计超过 {{pct}}",
        em: ["前两部分"]
      },
      { type: "text.definition", term: "占比口径", body: "以合计为分母　各项取一位小数" }
    ],
    c: [
      { type: "text.kpi", label: "总量", value: 40, unit: "件", delta: "+8" },
      { type: "text.kpi", label: "最大占比", value: "40.0", unit: "%", delta: "+2.1" },
      { type: "text.badge", text: "已核对", tone: "" }
    ]
  },
  vars: { pct: "67%" }
};

export default canvas;
