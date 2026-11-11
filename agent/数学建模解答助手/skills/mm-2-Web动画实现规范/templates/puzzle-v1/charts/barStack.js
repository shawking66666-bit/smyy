// puzzle-v1 · charts/barStack.js
// 各类别的总量与内部构成
// 渲染实现由 _family.js 的 barLike 产出；本文件只声明契约。

import { barLike } from './_family.js';

export const meta = {
    id: "chart.barStack",
    label: "堆叠柱",
    family: "category",
    summary: "各类别的总量与内部构成",
    req: ["categories", "series"],
    opt: { "series[].values": "长度等于 categories", series: "≥2 条" },
    limits: {
      series: [2, 5],
      categories: [2, 16]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "legend-toggle", "pick-category"],
    pitfalls: ["纵轴按累计和取范围", "负值堆叠会互相抵消，含负值时改用分组柱"],
    example: {
      type: "chart.barStack",
      caption: "堆叠柱",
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

export default barLike(true);
