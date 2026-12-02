"""一键运行入口：依次执行四问建模，汇总结果到 results.json。

用法：
    python run_all.py
    python run_all.py q1        # 只跑问题一
"""

from __future__ import annotations

import json
import sys
import time

import common as cm
import q1
import q2
import q3
import q4
from case_config import PROJECT_ROOT, result_path


MODULES = {"q1": q1, "q2": q2, "q3": q3, "q4": q4}


def main(only: str = "") -> dict:
    cm.prepare_outputs()
    started = time.perf_counter()
    summary = {}
    for key, module in MODULES.items():
        if only and key != only:
            continue
        summary[key] = module.run()
    elapsed = time.perf_counter() - started

    # 汇总关键数字，供页面与论文绑定
    results = {
        "meta": {
            "case": "2025 ICM Problem E 森林转农田",
            "runtime_s": round(elapsed, 3),
            "questions": sorted(summary),
        },
        # 标定快照：参照态与全部系数，供独立验算在无求解器依赖下复算导数
        "calibration": {
            "REF": {cm.NAMES[k]: v for k, v in cm.REF.items()},
            "REF_REGION": {"猛禽": cm.REF_R, "蝙蝠": cm.REF_B, "传粉蜂": cm.REF_H},
            "G_AVG": cm.G_AVG,
            "YEAR": cm.YEAR,
            "PARAMS": {k: round(v, 10) for k, v in cm.PARAMS.items()},
            "COSTS": cm.COSTS,
            "DISCOUNT": cm.DISCOUNT,
            "YEARS": cm.YEARS,
            "ECOSYSTEM_SERVICE": cm.ECOSYSTEM_SERVICE,
        },
        "q1": summary.get("q1", {}),
        "q2": summary.get("q2", {}),
        "q3": summary.get("q3", {}),
        "q4": summary.get("q4", {}),
    }
    cm.write_json(result_path("results.json"), results)
    # 同时写一份到代码目录，便于验收比对
    cm.write_json(PROJECT_ROOT / "results.json", results)
    # 四情景最后一年时间序列，供论文 pgfplots 绘图与页面核对
    series = {}
    for key, herb, pest in (("none", False, False), ("herb", True, False),
                            ("pest", False, True), ("both", True, True)):
        run = cm.integrate(days=3 * cm.YEAR, samples=3 * cm.YEAR,
                           herbicide=herb, pesticide=pest)
        tail = [(t, p) for t, p in zip(run["times"], run["series"]) if t >= 2 * cm.YEAR]
        series[key] = [[round(t - 2 * cm.YEAR, 1)] + [round(p[k], 4) for k in cm.BASE_SPECIES]
                       for t, p in tail[::2]]
    cm.write_json(result_path("series_q1.json"), series)
    print(json.dumps({"status": "ok", "runtime_s": round(elapsed, 3),
                      "questions": sorted(summary)}, ensure_ascii=False))
    return results


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
