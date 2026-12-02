#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一键复跑五问。工作目录：本脚本所在目录。"""
import json
import time

import case_config as cfg
import common as C
import q1
import q2
import q3
import q4
import q5


def main():
    started = time.time()
    out = {
        "meta": {
            "title": "2025 MCM A · 磨损石阶的时间反演",
            "role": "中文教学案例",
            "method_source": "支撑材料/02_数据与参考资料/参考资料/2501909.pdf 的方法结构参照，"
                             "结果由本案例独立复算；数据为教学用模拟测量，见数据说明",
            "runtime_s": 0.0,
        },
        "inputs": {
            "site": C.SITE,
            "geometry": C.GEOM,
            "construction_estimate": C.BUILD,
            "daily_population": C.POP,
            "biomech": C.BIOMECH,
            "materials": {key: {"name": v["name"], "H_MPa": v["H_pa"] / 1e6, "K": v["K"]}
                          for key, v in C.MATERIALS.items()},
        },
        "q1": q1.solve(),
        "q2": q2.solve(),
        "q3": q3.solve(),
        "q4": q4.solve(),
        "q5": q5.solve(),
    }
    out["meta"]["runtime_s"] = round(time.time() - started, 3)
    payload = C.trim(out)
    C.write_json("results.json", payload)
    with open(cfg.CODE_DIR / "results.json", "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print("=== 五问复跑完成（%.1f s）===" % out["meta"]["runtime_s"])
    print("Q1 累计通行 %.3e 人次，日均 %.0f 人" % (out["q1"]["passages"]["median"], out["q1"]["daily"]["median"]))
    print("Q2 下行 %.1f%%，车道 %d 条，间距 %.2f m"
          % (out["q2"]["p_down_pct"], out["q2"]["lane_count"], out["q2"]["lane_spacing_m"]))
    print("Q3 重叠 %.1f%%，年代 %.0f 年（%.0f–%.0f）"
          % (out["q3"]["overlap_pct"], out["q3"]["age_median"], out["q3"]["age_low"], out["q3"]["age_high"]))
    print("Q4 候选修复级 %s" % out["q4"]["flagged_steps"])
    print("Q5 材料 %s（%.1f%%），使用模式 %s"
          % (out["q5"]["best_key"], out["q5"]["best_prob_pct"], out["q5"]["regime_verdict"]))


if __name__ == "__main__":
    main()
