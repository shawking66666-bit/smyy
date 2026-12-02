# -*- coding: utf-8 -*-
"""一键复跑：读取三份附件，依次完成三问并把冻结结果写入 output/results.json。

运行：python run_all.py   （工作目录任意；路径由 case_config.py 统一管理）
"""
from __future__ import annotations

import time

import common as C
import q1
import q2
import q3


def main():
    t0 = time.time()
    C.cfg.prepare_outputs()
    raw, test_raw, info = C.load_raw()
    features = C.build_features(raw)
    test_features = C.build_features(test_raw)
    y1, y2 = C.labels(raw)

    if info["n1"] != info["n1_doc"] or info["n2"] != info["n2_doc"]:
        raise RuntimeError("样本量与题面不符：%s" % info)

    p1 = q1.solve(features, y1, y2)
    p2 = q2.solve(features, y1, y2)
    p3 = q3.solve(features, test_features, y2, p2["best_model"], p2["cv"])

    results = {
        "meta": {
            "title": "患者院内转运不良事件的分析与预测",
            "seed": C.SEED, "runtime_s": round(time.time() - t0, 2),
            "python_packages": "sklearn 1.9.1 / pandas 3.1.2 / numpy 2.5.5",
            "feature_mapping": "训练列2..59 ↔ 测试列0..57；训练列60 ↔ 测试列58（待预测标签）",
        },
        "data": info,
        "problem1": p1,
        "problem2": p2,
        "problem3": p3,
    }
    path = C.save_json(results, "results.json")
    print("样本：附件1 %d + 附件2 %d = %d；待预测 %d" %
          (info["n1"], info["n2"], info["n_train"], info["n_test"]))
    print("Q1 病情变化 %d 例（%.1f%%），最佳模型 %s，首要因素 %s" %
          (p1["positive"], 100 * p1["rate"], p1["best_model"], p1["top10"][0]["label"]))
    print("Q2 不良事件 %d 例（%.1f%%），最佳模型 %s，首要因素 %s" %
          (p2["positive"], 100 * p2["rate"], p2["best_model"], p2["top12"][0]["label"]))
    print("Q3 预测 %d 条：高风险 %d，低风险 %d；概率区间 %.3f–%.3f" %
          (p3["n_test"], p3["n_positive"], p3["n_negative"], p3["p_min"], p3["p_max"]))
    print("冻结结果：", path)


if __name__ == "__main__":
    main()
