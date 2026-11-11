// puzzle-v1 · canvases/column-pair.js — 双栏通图
// 上半两栏并行讲理由，下半一张通栏图兜底
// 适用：先讲两条理由再给总图、方法论说明、机制拆两面
// 注意：两栏字数差距过大，下半图会显得重心偏移
//
// 槽位（grid: head / c1 / c2 / fig）
//   head        role=text    size=sm  数量 1–1  可放 text.heading
//   c1          role=text    size=sm  数量 1–2  可放 text.para, text.definition, text.lead
//   c2          role=text    size=sm  数量 1–2  可放 text.list, text.para, text.note
//   fig         role=figure  size=lg  数量 1–1  可放 chart.*

export const canvas = {
  id: "column-pair",
  label: "双栏通图",
  intent: "两栏并列陈述在先，通栏数据图在后兜底",
  best_for: ["两条理由后给总图", "方法论说明", "机制拆两面"],
  grid: "head / c1 / c2 / fig",
  grid_css: "\"head head\" auto \"c1 c2\" auto \"fig fig\" 1fr / 1fr 1fr",
  slots: [
    {
      id: "head",
      role: "text",
      accepts: ["text.heading"],
      size: "sm",
      min: 1,
      max: 1
    },
    {
      id: "c1",
      role: "text",
      accepts: ["text.para", "text.definition", "text.lead"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "c2",
      role: "text",
      accepts: ["text.list", "text.para", "text.note"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "fig",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "lg",
      min: 1,
      max: 1
    }
  ],
  motion: "两栏同拍淡入，通栏图随后整幅展开并自左向右推进",
  avoid: "两栏字数差距过大，下半图会显得重心偏移",
  frame: 'split',
  height: 640
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "column-pair",
  slots: {
    head: [
      {
        type: "text.heading",
        kicker: "Mechanism",
        title: "总量固定下的两次分流",
        sub: "先看结构　再看每一步的去向"
      }
    ],
    c1: [
      {
        type: "text.para",
        text: "总量先按来源分成三支　三支各自再按去向继续切分　每一层的合计保持不变",
        em: ["合计保持不变"]
      },
      { type: "text.definition", term: "分流口径", body: "同层节点合计等于上一层流入总量" }
    ],
    c2: [
      {
        type: "text.list",
        ordered: true,
        items: ["首层分出三支　比例约为六比四比二", "次层只有两支承接全部流入", "任一层的合计与上层相等"]
      }
    ],
    fig: [
      {
        type: "chart.sankey",
        caption: "两次分流的完整去向",
        layers: 3,
        nodes: [
          { id: "a", label: "来源", layer: 0 },
          { id: "b", label: "去向一", layer: 1 },
          { id: "c", label: "去向二", layer: 1 },
          { id: "d", label: "去向三", layer: 1 },
          { id: "e", label: "汇总一", layer: 2 },
          { id: "f", label: "汇总二", layer: 2 }
        ],
        links: [
          { from: "a", to: "b", value: 12 },
          { from: "a", to: "c", value: 8 },
          { from: "a", to: "d", value: 5 },
          { from: "b", to: "e", value: 9 },
          { from: "c", to: "e", value: 5 },
          { from: "c", to: "f", value: 3 },
          { from: "d", to: "f", value: 5 }
        ]
      }
    ]
  }
};

export default canvas;
