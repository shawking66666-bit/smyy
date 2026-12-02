"""一键入口：跑三问并汇总 results.json 与四份 CSV。纯标准库，确定性输出。"""

from __future__ import annotations

import sys
import time

import case_config as CFG
import common as C
import q1
import q2
import q3


def main():
    CFG.prepare_outputs()
    started = time.time()
    r1 = q1.analyse()
    r2 = q2.analyse()
    r3 = q3.analyse()
    elapsed = time.time() - started

    results = {
        "meta": {
            "title": "第十五届华中杯 C 题 空气质量预测与预警",
            "source": "附件1 污染物浓度 3041 天；附件2 气象数据 3041 天；附件3 待预测 12 天",
            "n_days": r1["n_days"],
            "date_range": r1["date_range"],
            "runtime_s": round(elapsed, 3),
            "python": "%d.%d.%d" % sys.version_info[:3],
            "deps": "标准库；xlsx 用 zipfile+ElementTree 直读",
            "seed": "置换检验固定种子 20231123，其余计算确定性",
        },
        "headline": {
            "n_selected": r1["n_selected"],
            "top3": r1["top3"],
            "top_name": r1["top3"][0]["name"],
            "top_rho": r1["top3"][0]["spearman"],
            "q1_r2": r1["ridge"]["r2"],
            "n_missing": sum(r1["missing"].values()),
            "n_filled": sum(r1["filled"].values()),
            "n_winsor": sum(r1["winsorized"].values()),
            "q2_rmse": r2["rmse"],
            "q2_improve_12": r2["improvement_12"],
            "q3_mean_rmse": r3["mean_rmse"],
            "q3_counts": r3["counts"],
            "forecast_n": len(r2["forecast"]),
        },
        "q1": r1,
        "q2": r2,
        "q3": r3,
    }
    C.dump_json(results, CFG.RESULT_DIR / "results.json")
    print("完成 %.2fs｜天数 %d｜入选因素 %d｜PM2.5 12步RMSE %.1f｜AQI 平均RMSE %.1f｜预警 %s"
          % (elapsed, r1["n_days"], r1["n_selected"], r2["rmse"][12],
             r3["mean_rmse"], r3["counts"]))


if __name__ == "__main__":
    main()
