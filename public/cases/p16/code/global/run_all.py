"""一键入口：依次执行四问并汇总未舍入结果。"""
from __future__ import annotations

import time

import q1
import q2
import q3
import q4
from common import write_json


def main():
    started = time.time()
    results = {
        "meta": {
            "title": "就业状态分析与预测",
            "model_version": "whole-case-v1",
            "seed": 42,
            "attach": "附件1 数据-C题.xlsx（由原始 .xls 经 Excel 只读转换）",
        },
        "q1": q1.run(),
        "q2": q2.run(),
        "q3": q3.run(),
        "q4": q4.run(),
    }
    results["meta"]["elapsed_s"] = round(time.time() - started, 3)
    write_json(results, "results.json")
    # 展示口径：百分比在此处统一乘 100 后保留两位，供五件套共用同一数值源。
    display = {
        "n_total": results["q1"]["n_total"],
        "n_employed": results["q1"]["n_employed"],
        "n_unemployed": results["q1"]["n_unemployed"],
        "q1_rate_pct": round(results["q1"]["employment_rate"] * 100, 2),
        "q2_acc_pct": round(results["q2"]["metrics"]["RandomForest"]["accuracy"] * 100, 2),
        "q2_f1_pct": round(results["q2"]["metrics"]["RandomForest"]["f1"] * 100, 2),
        "q3_acc_pct": round(results["q3"]["metrics"]["RandomForest"]["accuracy"] * 100, 2),
        "q3_f1_pct": round(results["q3"]["metrics"]["RandomForest"]["f1"] * 100, 2),
    }
    write_json(display, "display_metrics.json")
    print("PASS 四问计算完成，results.json 与 display_metrics.json 已冻结")


if __name__ == "__main__":
    main()
