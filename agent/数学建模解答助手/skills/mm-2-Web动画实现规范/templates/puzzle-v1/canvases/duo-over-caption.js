// puzzle-v1 · canvases/duo-over-caption.js — 双图上注下
// 两图并排在上，一条通栏说明在下方收口
// 适用：两组同构读数并置、方案对照、前后比较
// 注意：两图尺度不同会让并置失去可比性
//
// 槽位（grid: head / l / r / foot）
//   head        role=text    size=sm  数量 1–2  可放 text.heading, text.badge, text.pills
//   l           role=figure  size=md  数量 1–1  可放 chart.*
//   r           role=figure  size=md  数量 1–1  可放 chart.*
//   foot        role=text    size=xs  数量 1–2  可放 text.note, text.source, text.kpiRow

export const canvas = {
  id: "duo-over-caption",
  label: "双图上注下",
  intent: "两图并排承担对照，通栏说明在下方收口",
  best_for: ["同构读数并置", "方案对照", "前后比较"],
  grid: "head / l / r / foot",
  grid_css: "\"head head\" auto \"l r\" 1fr \"foot foot\" auto / 1.08fr .92fr",
  slots: [
    {
      id: "head",
      role: "text",
      accepts: ["text.heading", "text.badge", "text.pills"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "l",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "r",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "foot",
      role: "text",
      accepts: ["text.note", "text.source", "text.kpiRow"],
      size: "xs",
      min: 1,
      max: 2
    }
  ],
  motion: "两图以 120ms 错拍先后绘制，通栏说明在两者结束后升起",
  avoid: "两图尺度不同会让并置失去可比性",
  frame: 'card',
  height: 580
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "duo-over-caption",
  slots: {
    head: [
      { type: "text.heading", kicker: "Comparison", title: "两种安排的五维读数对照" },
      { type: "text.badge", text: "同尺度", tone: "mute" }
    ],
    l: [
      {
        type: "chart.radar",
        caption: "安排甲",
        axes: ["维度一", "维度二", "维度三", "维度四", "维度五"],
        series: [{ label: "安排甲", values: [8, 6, 9, 5, 7] }]
      }
    ],
    r: [
      {
        type: "chart.radar",
        caption: "安排乙",
        axes: ["维度一", "维度二", "维度三", "维度四", "维度五"],
        series: [{ label: "安排乙", values: [5, 8, 6, 8, 4] }]
      }
    ],
    foot: [
      { type: "text.note", tone: "success", text: "甲在维度一与维度三更高　乙在维度二与维度四更高" },
      { type: "text.source", text: "来源：合成示例　两侧轴尺度与刻度完全一致" }
    ]
  }
};

export default canvas;
