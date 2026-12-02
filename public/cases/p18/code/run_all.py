"""一键入口：依次求解三问并汇总冻结结果 results.json。"""

from __future__ import annotations

import json

import case_config as cfg
import q1
import q2
import q3


def main():
    cfg.prepare_outputs()
    r1, d1 = q1.main()
    r2, d2 = q2.main()
    d3 = q3.main()
    results = {
        "meta": {"case": "反射的艺术", "version": 1, "unit_length": "mm"},
        "q1": {"rows": r1, "details": d1},
        "q2": {"rows": r2, "details": d2},
        "q3": d3,
    }
    with open(cfg.RESULT_DIR / "results.json", "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
    return results


if __name__ == "__main__":
    results = main()
    print(f"完成：{len(results['q1']['rows'])} 个问题一设计、"
          f"{len(results['q2']['rows'])} 个问题二构造、"
          f"{len(results['q3']['summary'])} 个问题三对照")
