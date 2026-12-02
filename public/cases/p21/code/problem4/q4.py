# -*- coding: utf-8 -*-
"""问题四：按题面口径回测交易，计算总收益率、信息比率、最大回撤。

    python q4.py       单独运行
    python q4.py all   由 q1.py all 调用

设定：初始资金 100 万元，交易佣金 0.3%（双边各计一次），
以问题三的预测信号决定次日持仓（预测收益为正满仓，否则空仓），
用实际收盘价成交，避免前视。中证500 日收益率按题面 90% 权重进入超额。

绩效口径完全按题面说明：
  总收益率 = [∏(1 + 当日收益率) - 1] × 100%
  当日收益率 = (当日收盘总资产 - 前一日收盘总资产) / 前一日收盘总资产
  超额收益率 = 当日收益率 - 当日中证500收益率 × 90%
  日均超额收益率 = Σ超额收益率 / T
  信息比率 = 日均超额收益率 / 超额收益率标准差（样本标准差）
  最大回撤率 = max_{i<j} (D_i - D_j) / D_i × 100%

对照：买入持有、空仓（现金）、信号阈值灵敏度（0 / 0.0005 / 0.001）。
"""
import json
import math
import sys

import numpy as np

import algos
import common as c


def run(threshold=0.0, bars=None, kept=None, vol_pred=None, write=True):
    if bars is None:
        bars = c.load_minute()
    if kept is None:
        _, kept, _ = __import__("q1").run_selection(bars, c.load_external())
    if vol_pred is None:
        vol_pred = __import__("q2").full_prediction(
            alpha=100.0, bars=bars, kept=kept)
    p3, pred_close, test, _ = __import__("q3").run(
        alpha=10.0, bars=bars, kept=kept, vol_pred=vol_pred, write=write)
    indicators = c.load_external()
    all_days = sorted({b["date"] for b in bars})
    all_csi = algos.csi500_daily_returns(indicators, all_days)
    test_csi = {d: all_csi.get(d, 0.0) for d in sorted({b["date"] for b in test})}
    equity_rows, extras = algos.backtest(
        test, pred_close, fee_rate=0.003, threshold=threshold,
        csi_returns=test_csi)
    perf = algos.performance(equity_rows)
    benchmark = algos.buy_hold_benchmark(test)
    # 阈值灵敏度：实跑多档信号门槛
    sens = []
    for th in (0.0, 0.0005, 0.001, 0.002):
        rows, _ = algos.backtest(test, pred_close, fee_rate=0.003,
                                 threshold=th, csi_returns=test_csi)
        m = algos.performance(rows)
        sens.append({"threshold": th, "total_return_pct": c.rounded(m["total_return_pct"], 4),
                     "information_ratio": c.rounded(m["information_ratio"], 4),
                     "max_drawdown_pct": c.rounded(m["max_drawdown_pct"], 4),
                     "trades": rows[-1]["trades"] if rows else 0})
    # 佣金灵敏度：0.3% 题面值，对照 0.15% 与 0.6%
    fee_sens = []
    for fee in (0.0015, 0.003, 0.006):
        rows, _ = algos.backtest(test, pred_close, fee_rate=fee,
                                 threshold=threshold, csi_returns=test_csi)
        m = algos.performance(rows)
        fee_sens.append({"fee_rate": fee, "total_return_pct": c.rounded(m["total_return_pct"], 4)})
    if write:
        header = ["日期", "当日收益率", "中证500收益率", "超额收益率",
                  "期末总资产", "持仓标志", "累计交易次数"]
        rows = [[
            r["date"].isoformat(), c.rounded(r["daily_ret"], 8),
            c.rounded(r["csi_ret"], 8), c.rounded(r["excess"], 8),
            c.rounded(r["equity"], 2), r["position"], r["trades"],
        ] for r in equity_rows]
        c.write_csv("result4.csv", header, rows)
    result = {
        "metrics": {k: (c.rounded(v, 6) if isinstance(v, float) else v)
                    for k, v in perf.items()},
        "buy_hold_return_pct": c.rounded(benchmark, 4),
        "trades": extras["trades"],
        "threshold": threshold,
        "threshold_sensitivity": sens,
        "fee_sensitivity": fee_sens,
        "initial_capital": 1_000_000,
        "commission_rate": 0.003,
    }
    print("[Q4] 总收益率=%.3f%%，信息比率=%.4f，最大回撤=%.3f%%，交易 %d 次；买入持有 %.3f%%" % (
        perf["total_return_pct"], perf["information_ratio"],
        perf["max_drawdown_pct"], extras["trades"], benchmark))
    return result, equity_rows


if __name__ == "__main__":
    mode = "all" if len(sys.argv) > 1 and sys.argv[1] == "all" else "one"
    res, _ = run(threshold=0.0)
    if mode == "one":
        c.write_json("results.json", {"problem4": res, "meta": {"mode": "one"}})
