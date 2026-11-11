// puzzle-v1 · charts/pie.js
// 构成占比，强调部分与整体的直觉
// 渲染实现由 _family.js 的 pieLike 产出；本文件只声明契约。

import { pieLike } from './_family.js';

export const meta = {
    id: "chart.pie",
    label: "饼",
    family: "share",
    summary: "构成占比，强调部分与整体的直觉",
    req: ["series"],
    opt: {
      "series[0].points": "[{label, value}]，分值自动归一化",
      items: "[{label, value}] 的等价写法",
      "series[0].points[].color_index": "指定颜色"
    },
    limits: {
      slices: [2, 8]
    },
    sizes: { sm: "不显示扇区百分比", md: "占比 >30% 才标百分比", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout", "pick-slice"],
    pitfalls: ["超过 8 片改用条形排行", "各片量级接近时肉眼分不出，饼就不合适"],
    example: {
      type: "chart.pie",
      caption: "饼",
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
  };

export default pieLike(false);
