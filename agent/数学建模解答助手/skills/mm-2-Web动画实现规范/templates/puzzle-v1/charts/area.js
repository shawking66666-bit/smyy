// puzzle-v1 · charts/area.js
// 强调单条序列的量级与累积感
// 渲染实现由 _family.js 的 lineLike 产出；本文件只声明契约。

import { lineLike } from './_family.js';

export const meta = {
    id: "chart.area",
    label: "面积",
    family: "series",
    summary: "强调单条序列的量级与累积感",
    req: ["series"],
    opt: {
      "series[].points": "points: [{x, y, lo?, hi?}]，x 单调递增",
      y_domain: "[下, 上]",
      "x_label / y_label": "轴名"
    },
    limits: {
      series: [1, 3],
      points: [2, 80]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "legend-toggle", "pick-point"],
    pitfalls: ["填充从 y=0 起，纵轴会自动含 0", "两条以上互相遮挡时改用堆叠面积或折线"],
    example: {
      type: "chart.area",
      caption: "面积",
      x_label: "序次",
      y_label: "读数",
      series: [
        {
          label: "读数",
          points: [{ x: 1, y: 5 }, { x: 2, y: 11 }, { x: 3, y: 9 }, { x: 4, y: 16 }]
        }
      ]
    }
  };

export default lineLike('area');
