// puzzle-v1 · charts/donut.js
// 占比 + 中心放一个总量或结论数字
// 渲染实现由 _family.js 的 pieLike 产出；本文件只声明契约。

import { pieLike } from './_family.js';

export const meta = {
    id: "chart.donut",
    label: "环",
    family: "share",
    summary: "占比 + 中心放一个总量或结论数字",
    req: ["series"],
    opt: { "series[0].points": "[{label, value}]", center: "中心数字，缺省取合计", center_label: "中心数字下方的说明，默认「合计」" },
    limits: {
      slices: [2, 8]
    },
    sizes: { sm: "中心数字字号下调", md: "完整", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout", "pick-slice"],
    pitfalls: ["center_label 过长方能换行，建议 ≤4 字"],
    example: {
      type: "chart.donut",
      caption: "环",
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
  };

export default pieLike(true);
