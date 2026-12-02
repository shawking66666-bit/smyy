"""一键运行入口：依次求解三问并汇总为 results.json。

用法：python run_all.py      （需要 PYTHONUTF8=1，验收器已自动设置）
路径统一在同目录 case_config.py 的「路径设置｜只改这里」修改。
"""

import json
import sys
import time

import case_config as cfg
import common as cm
import q1
import q2
import q3


def build():
    start = time.perf_counter()
    cm.ensure_dirs()
    answer1 = q1.build_answer()
    answer2 = q2.build_answer()
    answer3 = q3.build_answer()
    # 展示口径：把 0-1 的比例补成 0-100 的百分比字段，供页面数字绑定统一取用
    for key in ("image1", "image2"):
        rate = answer1[key]["agreement"]["rate"]
        answer1[key]["agreement"]["pct"] = round(rate * 100, 2)
    for step in answer2["sequence"]:
        step["coverage5_pct"] = round(step["coverage5"] * 100, 2)
    answer3["improvement_pct"] = round(
        (answer3["baseline"] - answer3["objective_at_recommend"]) / answer3["baseline"] * 100, 2)
    answer3["final_improvement_pct"] = round(
        (answer2["baseline"] - answer2["sequence"][-1]["objective"]) / answer2["baseline"] * 100, 2)
    elapsed = time.perf_counter() - start
    payload = {
        "problem1": answer1,
        "problem2": answer2,
        "problem3": answer3,
        "meta": {
            "runtime_s": round(elapsed, 3),
            "n_tiles": len(cm.TILE_RGB),
            "metric_primary": "CIE76 (CIE-L*ab)",
            "metric_control": "sRGB Euclidean",
            "demand_colors": answer2["n_demand"],
            "assumption": "Lab 主口径用于选色与新增色优化；22 色现有瓷砖固定不变；新增色成本同为一单位",
        },
    }
    cm.write_json(cfg.RESULT_DIR / "results.json", payload)
    return payload


if __name__ == "__main__":
    payload = build()
    print(json.dumps({
        "runtime_s": payload["meta"]["runtime_s"],
        "image1_n": payload["problem1"]["image1"]["n"],
        "image2_n": payload["problem1"]["image2"]["n"],
        "lab_mean": round(payload["problem1"]["combined"]["mean_lab_distance"], 4),
        "baseline": round(payload["problem2"]["baseline"], 4),
        "final_objective": round(payload["problem2"]["sequence"][-1]["objective"], 4),
        "recommended_k": payload["problem3"]["recommended_k"],
    }, ensure_ascii=False))
    sys.stdout.flush()
