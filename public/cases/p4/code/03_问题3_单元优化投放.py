# -*- coding: utf-8 -*-
"""
2026 高教社杯数学建模 E 题 —— SEM 广告投放策略
第 3 份（问题 3：各推广单元每日最优投放策略）

建模思路
--------
1. 对每个 (推广单元) 收集其关键词（附件1 Sheet3 的年度汇总），作为候选集。
2. 对目标日（2025-02-01~08、2025-08-01~08），利用该单元当日的消费/点击历史
   （Sheet1）将关键词年度指标按「单元当日总量 / 单元年度总量」比例缩放为日度估计；
   若该单元当日无记录，则用年度日均代替。
3. 效益代理量：以「注册量」为目标。公司当日总注册（Sheet2）按各单元点击占比分摊到
   单元，再按单元内各关键词点击占比分摊到关键词（数据未提供单元/关键词级注册，
   采用点击占比分摊是标准代理做法）。
4. 优化：在「单元当日预算 ≤ 该单元当日历史消费」约束下，以「每元注册量(ROI)」为
   贪心顺序选取关键词（分数背包的 0-1 近似），使总预期注册量最大——契合
   “低成本、高效益、不超预算”的要求。
5. 预期展位：用单元年度「上方首位展现占比」映射为平均排名（1~4）。

结果写入 result3.xlsx（沿用附件2模板表头）。
"""

import os
import datetime as dt
import openpyxl
from collections import defaultdict

import sem_clean as sc

OUT = sc.OUT
TEMPLATE = os.path.join(sc.TEMPLATES, "result3.xlsx")

TARGET_DATES = []
for d in range(1, 9):
    TARGET_DATES.append(dt.date(2025, 2, d))
for d in range(1, 9):
    TARGET_DATES.append(dt.date(2025, 8, d))


def classify_keyword(r, cost_med, ben_med):
    """与第2份一致的五分类（复用成本/效益中位数阈值）。"""
    cost = r["cost"] or 0
    if cost == 0:
        return "无效词"
    b = r["bounce"] if r["bounce"] is not None else 0.0
    ben = (r["clicks"] or 0) * (1.0 - b)
    low_cost = cost <= cost_med
    low_ben = ben <= ben_med
    if low_cost and not low_ben:
        return "黄金词"
    if (not low_cost) and (not low_ben):
        return "重点词"
    if low_cost and low_ben:
        return "潜力词"
    return "问题词"


# 进入优化时保留的关键词类型（问题词=高成本低效益、无效词=无效益，予以剔除）
KEEP_TYPES = {"黄金词", "重点词", "潜力词"}


def build_indices(s1, s2, s3):
    # 单元年度汇总（来自 Sheet1）
    unit_annual = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0,
                                       "top_impr": 0, "up_impr": 0, "n_days": 0})
    # 单元-日 明细（来自 Sheet1）
    unit_day = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0,
                                    "top_impr": 0, "up_impr": 0})
    for r in s1:
        k = (r["scheme"], r["unit"])
        a = unit_annual[k]
        a["impr"] += r["impr"] or 0
        a["clicks"] += r["clicks"] or 0
        a["cost"] += r["cost"] or 0.0
        a["top_impr"] += r["top_impr"] or 0
        a["up_impr"] += r["up_impr"] or 0
        a["n_days"] += 1
        dk = (r["date"], r["scheme"], r["unit"])
        b = unit_day[dk]
        b["impr"] += r["impr"] or 0
        b["clicks"] += r["clicks"] or 0
        b["cost"] += r["cost"] or 0.0
        b["top_impr"] += r["top_impr"] or 0
        b["up_impr"] += r["up_impr"] or 0

    # 公司日度总量（来自 Sheet1 + Sheet2）
    day_tot = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0})
    for r in s1:
        d = day_tot[r["date"]]
        d["impr"] += r["impr"] or 0
        d["clicks"] += r["clicks"] or 0
        d["cost"] += r["cost"] or 0.0
    regs_map = {r["date"]: (r["regs"] or 0) for r in s2}

    # 关键词按 (scheme,unit) 分组（来自 Sheet3 年度汇总）
    kw_by_unit = defaultdict(list)
    for r in s3:
        kw_by_unit[(r["scheme"], r["unit"])].append(r)

    # 单元平均排名（年度 上方首位占比 -> 1~4）
    unit_pos = {}
    for k, a in unit_annual.items():
        top_share = sc.safe_div(a["top_impr"], a["impr"])
        unit_pos[k] = round(1 + 3 * (1 - top_share), 2)

    # 问题2 成本/效益中位数阈值（与第2份一致）
    active = [r for r in s3 if (r["cost"] or 0) > 0]
    for r in active:
        b = r["bounce"] if r["bounce"] is not None else 0.0
        r["benefit"] = (r["clicks"] or 0) * (1.0 - b)
    cost_med = sc.median([r["cost"] for r in active])
    ben_med = sc.median([r["benefit"] for r in active])

    return (unit_annual, unit_day, day_tot, regs_map, kw_by_unit,
            unit_pos, cost_med, ben_med)


def optimize_unit(date, scheme, unit, idx):
    """返回该单元该日的选中关键词列表（含日度估计与预期注册）。"""
    (unit_annual, unit_day, day_tot, regs_map,
     kw_by_unit, unit_pos, cost_med, ben_med) = idx
    k = (scheme, unit)
    ann = unit_annual.get(k)
    if not ann or ann["cost"] == 0:
        return [], 0.0, unit_pos.get(k, 1.0)
    # 单元当日总量（历史或年度日均）
    dk = (date, scheme, unit)
    if dk in unit_day:
        dcost = unit_day[dk]["cost"]
        dclicks = unit_day[dk]["clicks"]
    else:
        dcost = ann["cost"] / ann["n_days"]
        dclicks = ann["clicks"] / ann["n_days"]
    if dcost <= 0:
        return [], 0.0, unit_pos.get(k, 1.0)

    # 公司当日总量与注册分摊
    tot = day_tot.get(date, {"clicks": 0, "impr": 0, "cost": 0.0})
    total_clicks = tot["clicks"] or 1
    total_regs = regs_map.get(date, 0)
    unit_regs = total_regs * sc.safe_div(dclicks, total_clicks)  # 单元当日预期注册

    # 关键词日度缩放 + 按问题2类型筛选
    f = dcost / ann["cost"]                       # 单元当日/年度 成本缩放
    kept = []
    sum_eff = 0.0
    for kw in kw_by_unit.get(k, []):
        c = kw["cost"] or 0
        if c <= 0:
            continue                              # 无效词不参与优化
        cat = classify_keyword(kw, cost_med, ben_med)
        if cat not in KEEP_TYPES:
            continue                              # 剔除 问题词 / 无效词
        kcost = c * f
        kclicks = (kw["clicks"] or 0) * f
        kviews = (kw["views"] or 0) * f
        b = kw["bounce"] if kw["bounce"] is not None else 0.0
        keff = kclicks * (1.0 - b)                # 有效点击（日度）
        kept.append({
            "kw": kw["kw"], "seq": kw["seq"],
            "cost": kcost, "clicks": kclicks,
            "views": kviews, "eff": keff, "cat": cat,
        })
        sum_eff += keff
    # 单元预期注册按「有效点击」占比分摊到保留关键词
    for c in kept:
        c["reg"] = unit_regs * sc.safe_div(c["eff"], sum_eff) if sum_eff else 0.0
        c["roi"] = sc.safe_div(c["reg"], c["cost"])
    # 在预算（≤ 单元当日历史消费）内，按 ROI 降序精选，进一步压降低效词
    kept.sort(key=lambda x: -x["roi"])
    selected, spent = [], 0.0
    for c in kept:
        if spent + c["cost"] <= dcost * 1.0001:
            selected.append(c)
            spent += c["cost"]
        else:
            break
    return selected, spent, unit_pos.get(k, 1.0)


def main():
    s1, s2, s3, log = sc.load_clean()
    idx = build_indices(s1, s2, s3)
    unit_annual = idx[0]

    # 表头
    wb_t = openpyxl.load_workbook(TEMPLATE, data_only=True)
    header = [c.value for c in wb_t[wb_t.sheetnames[0]][1]]
    wb_t.close()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws.append(header)  # 日期,方案ID,推广单元,关键词,投入金额,预期展位,预期点击量,预期浏览量,预期注册量

    all_units = sorted(unit_annual.keys())
    total_rows = 0
    total_budget = 0.0
    total_reg = 0.0
    for date in TARGET_DATES:
        for (scheme, unit) in all_units:
            sel, spent, pos = optimize_unit(date, scheme, unit, idx)
            for c in sel:
                ws.append([
                    date.isoformat(), scheme, unit, c["kw"],
                    round(c["cost"], 2), pos,
                    round(c["clicks"], 1), round(c["views"], 1),
                    round(c["reg"], 3),
                ])
                total_rows += 1
                total_reg += c["reg"]
            total_budget += spent

    out = os.path.join(OUT, "result3.xlsx")
    wb.save(out)
    print("[问题3] 目标日数=%d  推广单元组合数=%d" % (len(TARGET_DATES), len(all_units)))
    print("[问题3] 输出关键词行数=%d  总投入金额=%.2f  总预期注册=%.1f"
          % (total_rows, total_budget, total_reg))
    print("[问题3] 已写出", out)
    return out


if __name__ == "__main__":
    main()
