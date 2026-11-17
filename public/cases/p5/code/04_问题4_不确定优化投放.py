# -*- coding: utf-8 -*-
"""
2026 高教社杯数学建模 E 题 —— SEM 广告投放策略
第 4 份（问题 4：2026 不确定性下的最优投放与期望区间）

建模思路
--------
* 沿用 2025 相同的方案/推广单元/关键词；日预算不超过 2025 对应日均（≤ 全年投入/天数）。
* 关键词筛选与问题3一致：保留 黄金词/重点词/潜力词，剔除 问题词/无效词，再按 ROI 精选。
* 不确定性：以 2025 全年日度序列为非参数经验分布，对每个单元的量（消费/点击/展现/
  上方首位）与公司日注册数计算 p5~p95 的经验区间；关键词级指标由单元级波动按比例传播。
* 期望（点估计）取 2025 年日均；期望范围取历史日度序列的 [p5, p95]，并对「竞价」补充
  以 关键词年度 CPC 估计其区间。
* result4.xlsx：Sheet1 输出点估计（沿用模板表头）；Sheet2 输出各变量的期望区间。
"""

import os
import datetime as dt
import openpyxl
from collections import defaultdict

import sem_clean as sc

OUT = sc.OUT
TEMPLATE = os.path.join(sc.TEMPLATES, "result4.xlsx")

TARGET_DATES = [dt.date(2026, 9, d) for d in range(11, 18)]

KEEP_TYPES = {"黄金词", "重点词", "潜力词"}


def classify_keyword(r, cost_med, ben_med):
    cost = r["cost"] or 0
    if cost == 0:
        return "无效词"
    b = r["bounce"] if r["bounce"] is not None else 0.0
    ben = (r["clicks"] or 0) * (1.0 - b)
    if cost <= cost_med and ben > ben_med:
        return "黄金词"
    if cost > cost_med and ben > ben_med:
        return "重点词"
    if cost <= cost_med and ben <= ben_med:
        return "潜力词"
    return "问题词"


def build_indices(s1, s2, s3):
    unit_annual = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0,
                                       "top_impr": 0, "up_impr": 0, "n_days": 0})
    # 单元日度序列（用于经验分布与区间）
    unit_series = defaultdict(lambda: defaultdict(list))
    for r in s1:
        k = (r["scheme"], r["unit"])
        a = unit_annual[k]
        a["impr"] += r["impr"] or 0
        a["clicks"] += r["clicks"] or 0
        a["cost"] += r["cost"] or 0.0
        a["top_impr"] += r["top_impr"] or 0
        a["up_impr"] += r["up_impr"] or 0
        a["n_days"] += 1
        s = unit_series[k]
        s["cost"].append(r["cost"] or 0)
        s["clicks"].append(r["clicks"] or 0)
        s["impr"].append(r["impr"] or 0)
        s["top_impr"].append(r["top_impr"] or 0)
        s["up_impr"].append(r["up_impr"] or 0)

    # 公司日度总量 + 注册序列
    day_tot = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0})
    for r in s1:
        d = day_tot[r["date"]]
        d["impr"] += r["impr"] or 0
        d["clicks"] += r["clicks"] or 0
        d["cost"] += r["cost"] or 0.0
    regs_series = [r["regs"] or 0 for r in s2]

    kw_by_unit = defaultdict(list)
    for r in s3:
        kw_by_unit[(r["scheme"], r["unit"])].append(r)

    # 单元经验分布统计量（均值 / p5 / p95 / CV）
    unit_stat = {}
    for k, s in unit_series.items():
        st = {}
        for m in ("cost", "clicks", "impr", "top_impr", "up_impr"):
            xs = s[m]
            mean_v = sc.mean(xs)
            st[m] = {
                "mean": mean_v,
                "p5": sc.percentile(xs, 0.05),
                "p95": sc.percentile(xs, 0.95),
                "cv": (sc.pstdev(xs) / mean_v) if mean_v else 0.0,
            }
        # 上方首位占比序列 -> 排名区间
        ts = [sc.safe_div(s["top_impr"][i], s["impr"][i]) for i in range(len(s["impr"]))]
        st["top_share_p5"] = sc.percentile(ts, 0.05)
        st["top_share_p95"] = sc.percentile(ts, 0.95)
        unit_stat[k] = st

    regs_stat = {
        "mean": sc.mean(regs_series),
        "p5": sc.percentile(regs_series, 0.05),
        "p95": sc.percentile(regs_series, 0.95),
        "cv": (sc.pstdev(regs_series) / sc.mean(regs_series)) if sc.mean(regs_series) else 0.0,
    }

    unit_pos = {}
    for k, a in unit_annual.items():
        top_share = sc.safe_div(a["top_impr"], a["impr"])
        unit_pos[k] = round(1 + 3 * (1 - top_share), 2)

    active = [r for r in s3 if (r["cost"] or 0) > 0]
    for r in active:
        b = r["bounce"] if r["bounce"] is not None else 0.0
        r["benefit"] = (r["clicks"] or 0) * (1.0 - b)
    cost_med = sc.median([r["cost"] for r in active])
    ben_med = sc.median([r["benefit"] for r in active])

    return (unit_annual, unit_stat, regs_stat, regs_series,
            kw_by_unit, unit_pos, cost_med, ben_med)


def optimize_unit_2026(date, scheme, unit, idx):
    (unit_annual, unit_stat, regs_stat, regs_series,
     kw_by_unit, unit_pos, cost_med, ben_med) = idx
    k = (scheme, unit)
    ann = unit_annual.get(k)
    if not ann or ann["cost"] == 0:
        return [], unit_pos.get(k, 1.0)
    n = ann["n_days"]
    # 期望日度（2025 年均日）
    exp_cost = unit_stat[k]["cost"]["mean"]
    exp_clicks = unit_stat[k]["clicks"]["mean"]
    if exp_cost <= 0:
        return [], unit_pos.get(k, 1.0)

    # 公司期望日注册（年均日）
    total_clicks = sc.mean([unit_stat[kk]["clicks"]["mean"] for kk in unit_annual]) * n
    # 上式仅为占位，下面用更直接的方式：公司日均点击 = 单元日均点击之和
    total_clicks = sum(unit_stat[kk]["clicks"]["mean"] for kk in unit_stat)
    unit_regs = regs_stat["mean"] * sc.safe_div(exp_clicks, total_clicks)

    f = exp_cost / ann["cost"]                  # 期望日度缩放（= 1/n）
    kept, sum_eff = [], 0.0
    for kw in kw_by_unit.get(k, []):
        c = kw["cost"] or 0
        if c <= 0:
            continue
        cat = classify_keyword(kw, cost_med, ben_med)
        if cat not in KEEP_TYPES:
            continue
        kcost = c * f
        kclicks = (kw["clicks"] or 0) * f
        kviews = (kw["views"] or 0) * f
        b = kw["bounce"] if kw["bounce"] is not None else 0.0
        keff = kclicks * (1.0 - b)
        kept.append({"kw": kw["kw"], "seq": kw["seq"], "cost": kcost,
                     "clicks": kclicks, "views": kviews, "eff": keff})
        sum_eff += keff
    for c in kept:
        c["reg"] = unit_regs * sc.safe_div(c["eff"], sum_eff) if sum_eff else 0.0
        c["roi"] = sc.safe_div(c["reg"], c["cost"])
    kept.sort(key=lambda x: -x["roi"])
    sel, spent = [], 0.0
    for c in kept:
        if spent + c["cost"] <= exp_cost * 1.0001:
            sel.append(c)
            spent += c["cost"]
        else:
            break

    # ---- 期望区间（由单元级 CV 传播）----
    cv_cost = unit_stat[k]["cost"]["cv"]
    cv_clicks = unit_stat[k]["clicks"]["cv"]
    cv_impr = unit_stat[k]["impr"]["cv"]
    # 排名区间
    pos_lo = round(1 + 3 * (1 - unit_stat[k]["top_share_p95"]), 2)  # 占比高 -> 排名靠前(小)
    pos_hi = round(1 + 3 * (1 - unit_stat[k]["top_share_p5"]), 2)
    for c in sel:
        c["rng"] = {
            "投入金额": (c["cost"] * (1 - cv_cost), c["cost"], c["cost"] * (1 + cv_cost)),
            "预期点击量": (c["clicks"] * (1 - cv_clicks), c["clicks"], c["clicks"] * (1 + cv_clicks)),
            "预期浏览量": (c["views"] * (1 - cv_clicks), c["views"], c["views"] * (1 + cv_clicks)),
            "预期注册量": (c["reg"] * (1 - regs_stat["cv"]), c["reg"], c["reg"] * (1 + regs_stat["cv"])),
            "竞价": (sc.safe_div(c["cost"], c["clicks"]) * (1 - cv_cost),
                     sc.safe_div(c["cost"], c["clicks"]),
                     sc.safe_div(c["cost"], c["clicks"]) * (1 + cv_cost)),
            "预期展位": (pos_lo, unit_pos[k], pos_hi),
        }
    return sel, unit_pos.get(k, 1.0)


def main():
    s1, s2, s3, log = sc.load_clean()
    idx = build_indices(s1, s2, s3)
    unit_annual = idx[0]

    wb_t = openpyxl.load_workbook(TEMPLATE, data_only=True)
    header = [c.value for c in wb_t[wb_t.sheetnames[0]][1]]
    wb_t.close()

    wb = openpyxl.Workbook()
    ws1 = wb.active
    ws1.title = "Sheet1"          # 点估计，与评分模板 Sheet1 对齐
    ws1.append(header)
    ws2 = wb.create_sheet("Sheet2")   # 期望区间（模板外的补充 sheet）
    ws2.append(["日期", "方案ID", "推广单元", "关键词", "指标",
                "下限", "期望", "上限"])

    all_units = sorted(unit_annual.keys())
    rng_rows = []
    total_rows = 0
    for date in TARGET_DATES:
        for (scheme, unit) in all_units:
            sel, pos = optimize_unit_2026(date, scheme, unit, idx)
            for c in sel:
                ws1.append([
                    date.isoformat(), scheme, unit, c["kw"],
                    round(c["cost"], 2), pos,
                    round(c["clicks"], 1), round(c["views"], 1),
                    round(c["reg"], 3),
                ])
                total_rows += 1
                for metric, (lo, exp, hi) in c["rng"].items():
                    rng_rows.append([
                        date.isoformat(), scheme, unit, c["kw"], metric,
                        round(lo, 3), round(exp, 3), round(hi, 3),
                    ])
    for r in rng_rows:
        ws2.append(r)

    out = os.path.join(OUT, "result4.xlsx")
    wb.save(out)

    # 汇总：各日总投入与总预期注册（点估计）及其区间
    rng_path = os.path.join(OUT, "问题4_期望区间样本.csv")
    with open(rng_path, "w", newline="", encoding="utf-8-sig") as f:
        import csv as _csv
        w = _csv.writer(f)
        w.writerow(["日期", "方案ID", "推广单元", "关键词", "指标",
                    "下限", "期望", "上限"])
        for r in rng_rows:
            w.writerow(r)
    print("[问题4] 目标日数=%d  推广单元组合数=%d" % (len(TARGET_DATES), len(all_units)))
    print("[问题4] 输出关键词行数=%d  期望区间行数=%d" % (total_rows, len(rng_rows)))
    print("[问题4] 已写出", out, "（Sheet1 点估计 + Sheet2 期望区间）")
    return out


if __name__ == "__main__":
    main()
