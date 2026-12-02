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
            "title": "2026 ICM-F 生成式 AI 取舍",
            "role": "中文教学案例",
            "data_source": "BLS 2024-34 预测、O*NET 任务陈述、2023 年三项生产力实验；任务级暴露度为案例自评标注",
            "runtime_s": 0.0,
        },
        "inputs": {
            "rollout": C.params()["rollout"],
            "occupations": {k: {"label": v["label"], "eta": v["eta"], "nu": v["nu"]}
                            for k, v in C.params()["occupations"].items()},
        },
        "q1": q1.solve(),
        "q2": q2.solve(),
        "q3": q3.solve(),
        "q4": q4.solve(),
    }
    out["meta"]["runtime_s"] = round(time.time() - started, 3)
    C.write_json("results.json", out)
    compat = cfg.CASE_ROOT / "代码/results.json"
    compat.parent.mkdir(parents=True, exist_ok=True)
    with open(compat, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("=== 四问复跑完成，用时 %.1f s ===" % out["meta"]["runtime_s"])
    for key in ("stem", "trade", "arts"):
        row = out["q1"][key]
        print("%s 净就业 %+.2f%%  临界弹性 %.3f  %s"
              % (row["label"], row["dln_pct"], row["eta_critical"], row["verdict"]))
    for inst in ("gt", "blinn", "risd"):
        row = out["q2"][inst]
        print("%s 最优配方 核心%.0f%% 工具%.0f%% 判断%.0f%% 批判%.0f%% 提升 %.2f%%"
              % (row["name"], row["optimum"]["core"] * 100, row["optimum"]["tool"] * 100,
                 row["optimum"]["judge"] * 100, row["optimum"]["crit"] * 100, row["gain_pct"]))
    for inst in ("gt", "blinn", "risd"):
        row = out["q3"][inst]
        print("%s 席位 %s" % (row["name"],
                              " → ".join("%s %d→%d" % (p["name"], p["seats"], p["plan"])
                                         for p in row["programs"])))
    print("外推秩相关 %.4f，方向命中 %d/%d"
          % (out["q4"]["backtest"]["spearman"], out["q4"]["backtest"]["direction_hit"],
             out["q4"]["backtest"]["total"]))
    return out


if __name__ == "__main__":
    main()
