// puzzle-v1 · canvases/full-figure.js — 主视觉独奏
// 一整块数据图说话，只有标题与图注陪衬
// 适用：机制展示、单结果公布、概览页
// 注意：两个以上主视觉会互相抢注意力
//
// 槽位（grid: head / figure / foot）
//   head        role=text    size=sm  数量 1–2  可放 text.heading, text.pills, text.badge
//   figure      role=figure  size=xl  数量 1–1  可放 chart.*
//   foot        role=text    size=xs  数量 0–2  可放 text.note, text.source, text.para

export const canvas = {
  id: "full-figure",
  label: "主视觉独奏",
  intent: "一整块数据图说话，只有标题与图注陪衬",
  best_for: ["机制展示", "单结果公布", "概览页"],
  grid: "head / figure / foot",
  grid_css: "\"head\" auto \"figure\" 1fr \"foot\" auto / 1fr",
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
      id: "figure",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "xl",
      min: 1,
      max: 1
    },
    {
      id: "foot",
      role: "text",
      accepts: ["text.note", "text.source", "text.para"],
      size: "xs",
      min: 0,
      max: 2
    }
  ],
  motion: "figure 以中心 scale(.94)→1 入场，曲线描边生长，图注延迟 240ms",
  avoid: "两个以上主视觉会互相抢注意力",
  frame: 'bare',
  height: 600
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "full-figure",
  slots: {
    head: [{ type: "text.heading", kicker: "Overview", title: "指标随序次的整体走向", sub: "四个等距序次上的观测值" }],
    figure: [
      {
        type: "chart.line",
        caption: "观测值分布",
        sub: "横轴为序次　纵轴为观测值",
        x_label: "序次",
        y_label: "观测值",
        series: [
          {
            label: "序列甲",
            points: [{ x: 1, y: 12 }, { x: 2, y: 18 }, { x: 3, y: 15 }, { x: 4, y: 24 }]
          },
          {
            label: "序列乙",
            points: [{ x: 1, y: 8 }, { x: 2, y: 11 }, { x: 3, y: 17 }, { x: 4, y: 16 }]
          }
        ]
      }
    ],
    foot: [{ type: "text.note", tone: "info", text: "两组序列在第 3 个序次出现交叉，后续分离扩大" }]
  }
};

export default canvas;
