# -*- coding: utf-8 -*-
"""问题一：从 51 项候选指标中提取与"数字经济"板块有关的主要指标。

    python q1.py        只跑问题一，输出 result1.csv
    python q1.py all    一键跑完四问，输出全部结果表与 results.json

方法三步：
  ① 频率对齐：月频/季频指标用"截至交易日最近一次发布"前向填充，
     日频技术指标与国内外指数按交易日对齐，不使用未来数据。
  ② 双目标打分：综合分 = 0.6|r(日收益率)| + 0.4|r(log 日成交量)|，
     同时报告 Spearman 秩相关与双侧显著性 p 值。
  ③ 去冗余：按分数降序贪心选取，与已选指标 |Pearson| ≥ 0.85 的跳过。

对照实验：把日收益率随机打乱 200 次，看随机指标能否达到同等分数；
灵敏度：把相关阈值从 0.12 扫到 0.30，实跑入选数量是否稳定。
"""
import json
import math
import sys

import numpy as np

import algos
import common as c


def run_selection(bars, indicators, r_threshold=0.18):
    """在训练期日频数据上完成指标筛选，返回全表与入选表。"""
    train, _ = c.split_bars(bars)
    daily = c.daily_from_bars(train)
    table, kept = algos.select_indicators(
        indicators, daily, max_keep=12,
        r_threshold=r_threshold, p_threshold=0.05, redundancy=0.85)
    return table, kept, daily


def write_result1(table):
    header = ["指标类别", "频率", "指标名称", "单位", "样本数",
              "r_日收益率", "r_日成交量对数", "spearman", "p_日收益率",
              "p_日成交量", "综合分", "是否入选"]
    rows = []
    for t in sorted(table, key=lambda x: -x["score"]):
        rows.append([
            t["group"], t["freq"], t["name"], t["unit"], t["n"],
            c.rounded(t["r_ret"]), c.rounded(t["r_vol"]), c.rounded(t["rho"]),
            c.rounded(t["p_ret"], 8), c.rounded(t["p_vol"], 8),
            c.rounded(t["score"]), 1 if t["selected"] else 0,
        ])
    return c.write_csv("result1.csv", header, rows)


def permutation_baseline(indicators, daily, rounds=200, seed=2026):
    """对照：打乱目标序列，统计随机条件下能达到的最高综合分。"""
    rng = np.random.default_rng(seed)
    days = [r["date"] for r in daily]
    y_ret = np.array([r["ret"] for r in daily])
    y_vol = np.array([math.log1p(r["volume"]) for r in daily])
    best = []
    for _ in range(rounds):
        perm = rng.permutation(len(days))
        top = 0.0
        for ind in indicators:
            x = np.array(c.asof_aligned(ind["series"], days))
            r1, _ = c.pearson(x, y_ret[perm])
            r2, _ = c.pearson(x, y_vol[perm])
            if math.isfinite(r1) and math.isfinite(r2):
                top = max(top, 0.6 * abs(r1) + 0.4 * abs(r2))
        best.append(top)
    return {
        "rounds": rounds,
        "mean_top_score": float(np.mean(best)),
        "p95_top_score": float(np.percentile(best, 95)),
        "max_top_score": float(np.max(best)),
    }


def threshold_sensitivity(bars, indicators, thresholds=(0.12, 0.18, 0.25, 0.30)):
    """实跑多个相关阈值，记录入选数量与首位指标。"""
    out = []
    for th in thresholds:
        table, kept, _ = run_selection(bars, indicators, r_threshold=th)
        out.append({
            "threshold": th, "selected": len(kept),
            "top_name": kept[0]["name"] if kept else "",
            "top_score": c.rounded(kept[0]["score"]) if kept else None,
        })
    return out


def summary(table, kept, baseline, sensitivity):
    scored = [t for t in table if math.isfinite(t["score"])]
    return {
        "n_candidates": len(table),
        "n_scored": len(scored),
        "n_selected": len(kept),
        "selected": [
            {"name": k["name"], "group": k["group"], "freq": k["freq"],
             "r_ret": c.rounded(k["r_ret"]), "r_vol": c.rounded(k["r_vol"]),
             "rho": c.rounded(k["rho"]), "p_ret": c.rounded(k["p_ret"], 8),
             "score": c.rounded(k["score"])}
            for k in kept
        ],
        "permutation_baseline": baseline,
        "threshold_sensitivity": sensitivity,
        "baseline_separation": c.rounded(
            kept[0]["score"] - baseline["p95_top_score"]) if kept else None,
    }


def main(mode="one"):
    bars = c.load_minute()
    indicators = c.load_external()
    table, kept, daily = run_selection(bars, indicators)
    write_result1(table)
    baseline = permutation_baseline(indicators, daily)
    sens = threshold_sensitivity(bars, indicators)
    result = summary(table, kept, baseline, sens)
    print("[Q1] 候选 %d 项，入选 %d 项；首位 %s（综合分 %.4f）" % (
        result["n_candidates"], result["n_selected"],
        result["selected"][0]["name"], result["selected"][0]["score"]))
    print("[Q1] 打乱对照 P95=%.4f，实选首位高出 %.4f" % (
        baseline["p95_top_score"], result["baseline_separation"]))
    if mode == "all":
        return result, bars, indicators, kept
    c.write_json("results.json", {"problem1": result, "meta": {"mode": "one"}})
    return result, bars, indicators, kept


if __name__ == "__main__":
    mode = "all" if len(sys.argv) > 1 and sys.argv[1] == "all" else "one"
    main(mode)
