#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一键复跑四问。工作目录：本脚本所在目录。"""
import json
import time

import case_config as cfg
import common as C
import q1, q2, q3, q4


def main():
    started = time.time()
    out = {
        "meta": {
            "title": "2026 ICM-E 被动式太阳能遮阳",
            "role": "中文教学案例",
            "method_source": "支撑材料/参考资料/E_2605847_HonorableMention.pdf 的方法结构参照，结果独立复算",
            "runtime_s": 0.0,
        },
        "inputs": {
            "building": C.BUILDING,
            "sites": C.SITES,
            "physics": C.PHYS,
        },
        "q1": q1.solve(),
        "q2": q2.solve(),
        "q3": q3.solve(),
        "q4": q4.solve(),
    }
    out["meta"]["runtime_s"] = round(time.time() - started, 3)
    C.write_json("results.json", out)
    compat = cfg.CODE_DIR / "results.json"
    compat.parent.mkdir(parents=True, exist_ok=True)
    with open(compat, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print("=== 四问复跑完成 ===")
    print("Q1 制冷电降幅 %.2f%%" % out["q1"]["reduction_pct"])
    print("Q2 供暖降幅 %.2f%%" % out["q2"]["heating_reduction_pct"])
    print("Q3 策略切换 %.1f–%.1f C" % (out["q3"]["critical_low_c"], out["q3"]["critical_high_c"]))
    print("Q4 2040 制冷降幅 %.2f%%" % out["q4"]["cooling_reduction_pct"])
    return out


if __name__ == "__main__":
    main()
