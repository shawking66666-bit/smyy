// puzzle-v1 · canvases/split-tall.js — 双列双证
// 左右两列各自带标题与图，两块证据平行成立
// 适用：两个子问题各有结论、两组独立证据
// 注意：两列若同源同构，应改用单图对照的画布
//
// 槽位（grid: la / lb / fa / fb）
//   la          role=text    size=sm  数量 1–2  可放 text.heading, text.badge
//   lb          role=text    size=sm  数量 1–2  可放 text.heading, text.badge
//   fa          role=figure  size=md  数量 1–1  可放 chart.*
//   fb          role=figure  size=md  数量 1–1  可放 chart.*

export const canvas = {
  id: "split-tall",
  label: "双列双证",
  intent: "左右各成一套标题加图，两块证据平行并列",
  best_for: ["两个子问题各有结论", "两组独立证据", "并列论证"],
  grid: "la / lb / fa / fb",
  grid_css: "\"la lb\" auto \"fa fb\" 1fr / 1fr 1fr",
  slots: [
    {
      id: "la",
      role: "text",
      accepts: ["text.heading", "text.badge"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "lb",
      role: "text",
      accepts: ["text.heading", "text.badge"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "fa",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "fb",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    }
  ],
  motion: "左列先立标题再绘图，右列滞后 140ms 重复同一节拍",
  avoid: "两列若同源同构，应改用单图对照的画布",
  frame: 'card',
  height: 560
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "split-tall",
  slots: {
    la: [
      { type: "text.heading", kicker: "Part one", title: "四部分构成的面积占比" },
      { type: "text.badge", text: "合计四十", tone: "mute" }
    ],
    lb: [{ type: "text.heading", kicker: "Part two", title: "同组数据的分布区间" }],
    fa: [
      {
        type: "chart.treemap",
        caption: "按部分切分　面积与读数成正比",
        children: [
          { label: "部分一", value: 16 },
          { label: "部分二", value: 11 },
          { label: "部分三", value: 8 },
          { label: "部分四", value: 5 }
        ]
      }
    ],
    fb: [
      {
        type: "chart.boxplot",
        caption: "三组读数的最小值到最大值",
        series: [
          { label: "组甲", points: [{ min: 2, q1: 5, med: 8, q3: 12, max: 17, outliers: [21] }] },
          { label: "组乙", points: [{ min: 1, q1: 4, med: 6, q3: 9, max: 13, outliers: [] }] },
          { label: "组丙", points: [{ min: 5, q1: 9, med: 13, q3: 16, max: 19, outliers: [2] }] }
        ]
      }
    ]
  }
};

export default canvas;
