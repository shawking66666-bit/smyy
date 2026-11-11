// puzzle-v1 · charts/bar.js
// 离散类别的横向对比
// 渲染实现由 _family.js 的 barLike 产出；本文件只声明契约。

import { barLike } from './_family.js';

export const meta = {
    id: "chart.bar",
    label: "分组柱",
    family: "category",
    summary: "离散类别的横向对比",
    req: ["categories", "series"],
    opt: {
      categories: "[string]，2–16 项，保持短标签",
      "series[].values": "数值数组，长度必须等于 categories",
      "series[].label": "图例名",
      y_unit: "数值后缀"
    },
    limits: {
      series: [1, 5],
      categories: [2, 16]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "legend-toggle", "pick-category"],
    pitfalls: ["values 长度与 categories 不等会缺柱或错位", "类别超过 16 项改用条形排行或折线"],
    example: {
      type: "chart.bar",
      caption: "分组柱",
      categories: ["对象一", "对象二", "对象三", "对象四"],
      series: [
        {
          label: "分项甲",
          values: [14, 22, 9, 17]
        },
        {
          label: "分项乙",
          values: [8, 12, 19, 11]
        }
      ]
    }
  };

export default barLike(false);
