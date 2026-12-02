# -*- coding: utf-8 -*-
"""一键复跑入口：python run_all.py

按顺序执行问题一到问题四，统一写 results.json 与 result1-4.csv。
固定随机种子写在各问内部，重复运行结果逐字节一致。
"""
import time

import common as c
import q1
import q2
import q3
import q4


def main():
    t0 = time.time()
    bars = c.load_minute()
    indicators = c.load_external()
    print("[RUN] 5分钟 bar %d 根，候选指标 %d 项" % (len(bars), len(indicators)))
    # 问题一完整结果与对照
    q1_table, q1_kept, daily = q1.run_selection(bars, indicators)
    q1.write_result1(q1_table)
    baseline = q1.permutation_baseline(indicators, daily)
    sens1 = q1.threshold_sensitivity(bars, indicators)
    p1 = q1.summary(q1_table, q1_kept, baseline, sens1)
    print("[Q1] 入选 %d 项，首位 %s" % (p1["n_selected"], p1["selected"][0]["name"]))

    p2, _, _, _ = q2.run(alpha=100.0, bars=bars, kept=q1_kept, write=True)
    vol_pred = q2.full_prediction(alpha=100.0, bars=bars, kept=q1_kept)
    p3, pred_close, test, actual_close = q3.run(
        alpha=10.0, bars=bars, kept=q1_kept, vol_pred=vol_pred, write=True)
    p4, equity_rows = q4.run(
        threshold=0.0, bars=bars, kept=q1_kept,
        vol_pred=vol_pred, write=True)

    elapsed = time.time() - t0
    results = {
        "meta": {
            "title": "第十四届华中杯 B 题 量化投资问题",
            "mode": "all", "elapsed_s": round(elapsed, 2),
            "train_range": "2021-07-14 至 2021-12-31",
            "test_range": "2022-01-04 至 2022-01-28",
            "n_bars": len(bars), "n_candidates": len(indicators),
        },
        "problem1": p1, "problem2": p2, "problem3": p3, "problem4": p4,
    }
    c.write_json("results.json", results)
    print("[RUN] 完成，用时 %.1fs，results.json 已写出" % elapsed)


if __name__ == "__main__":
    main()
