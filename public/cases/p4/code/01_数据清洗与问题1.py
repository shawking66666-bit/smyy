# -*- coding: utf-8 -*-
"""
2026 高教社杯数学建模 E 题 —— SEM 广告投放策略
第 1 份（数据清洗 + 问题 1）

本文件完成两件事：
  (1) 数据清洗：读取附件1三张表，统一字段、类型、日期，处理 '/' 占位符与
      逻辑异常，输出清洗后的中间 CSV，供后续 02~04 复用。
  (2) 问题 1：从「设计质量与创意 / 关键词管理 / 出价与预算 / 投放时间」四个
      维度评估投放策略合理性，并分析效益-时间变化规律与节假日效应。

运行环境：仅依赖 Python 标准库 + openpyxl（无需 numpy/pandas）。
输出：26E_solution/clean_*.csv 、26E_solution/问题1_*.csv 、问题1_报告.html
"""

import os
import datetime as dt
from collections import defaultdict

# 共享数据层：清洗 + 统计量
import sem_clean as sc

# 复用共享模块的符号
load_clean = sc.load_clean
save_csv = sc.save_csv
OUT = sc.OUT


def run_cleaning():
    s1, s2, s3, log = load_clean()
    # 写出清洗后中间数据
    save_csv("clean_s1.csv",
             ["date", "scheme", "unit", "impr", "clicks", "cost",
              "up_impr", "top_impr", "up_clicks", "up_cost"], s1)
    save_csv("clean_s2.csv", ["date", "regs"], s2)
    save_csv("clean_s3.csv",
             ["seq", "kw", "scheme", "unit", "cost", "clicks",
              "views", "bounce", "dur_sec"], s3)
    print(f"[清洗] Sheet1={len(s1)} 行  Sheet2={len(s2)} 行  Sheet3={len(s3)} 行")
    print(f"[清洗] 告警统计: {log if log else '无逻辑异常'}")
    return s1, s2, s3


# ===========================================================================
# 二、基础统计量（统一复用 sem_clean 的实现）
# ===========================================================================
from sem_clean import mean, median, percentile, pearson, safe_div


# ===========================================================================
# 三、问题 1：四维度分析 + 时间/节假日效应
# ===========================================================================
# 2025 年法定节假日（用于节假日效应分析）
HOLIDAYS = {}
for d in [(1, 1)]:
    HOLIDAYS[dt.date(2025, *d)] = "元旦"
for d in range(28, 31):                      # 春节 1/28-2/4
    HOLIDAYS[dt.date(2025, 1, d)] = "春节"
for d in range(1, 5):
    HOLIDAYS[dt.date(2025, 2, d)] = "春节"
for d in range(4, 7):                        # 清明 4/4-4/6
    HOLIDAYS[dt.date(2025, 4, d)] = "清明"
for d in range(1, 6):                        # 劳动 5/1-5/5
    HOLIDAYS[dt.date(2025, 5, d)] = "劳动节"
for d in range(31, 32):                      # 端午 5/31-6/2
    HOLIDAYS[dt.date(2025, 5, d)] = "端午"
for d in range(1, 3):
    HOLIDAYS[dt.date(2025, 6, d)] = "端午"
for d in range(1, 9):                        # 中秋国庆 10/1-10/8
    HOLIDAYS[dt.date(2025, 10, d)] = "中秋国庆"


def analyze_problem1(s1, s2, s3):
    # ---- 日度聚合（全公司）----
    day = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0,
                               "up_impr": 0, "top_impr": 0})
    for r in s1:
        d = day[r["date"]]
        d["impr"] += r["impr"] or 0
        d["clicks"] += r["clicks"] or 0
        d["cost"] += r["cost"] or 0.0
        d["up_impr"] += r["up_impr"] or 0
        d["top_impr"] += r["top_impr"] or 0
    regs_map = {r["date"]: r["regs"] for r in s2}

    daily = []
    for d, v in sorted(day.items()):
        impr = v["impr"] or 1
        ctr = (v["clicks"] or 0) / impr
        top_share = (v["top_impr"] or 0) / impr
        up_share = (v["up_impr"] or 0) / impr
        cpc = (v["cost"] or 0) / (v["clicks"] or 1)
        daily.append({
            "date": d.isoformat(), "impr": v["impr"], "clicks": v["clicks"],
            "cost": round(v["cost"], 2), "regs": regs_map.get(d, 0),
            "ctr": round(ctr, 4), "top_share": round(top_share, 4),
            "up_share": round(up_share, 4), "cpc": round(cpc, 2),
            "is_holiday": d in HOLIDAYS, "holiday": HOLIDAYS.get(d, ""),
        })
    save_csv("问题1_日度聚合.csv",
             ["date", "impr", "clicks", "cost", "regs", "ctr",
              "top_share", "up_share", "cpc", "is_holiday", "holiday"], daily)

    # ---- 月度聚合 ----
    month = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0, "regs": 0.0})
    for rec in daily:
        ym = rec["date"][:7]
        month[ym]["impr"] += rec["impr"]
        month[ym]["clicks"] += rec["clicks"]
        month[ym]["cost"] += rec["cost"]
        month[ym]["regs"] += rec["regs"]
    monthly = []
    for ym in sorted(month):
        v = month[ym]
        monthly.append({
            "month": ym, "impr": v["impr"], "clicks": v["clicks"],
            "cost": round(v["cost"], 2), "regs": round(v["regs"], 1),
            "ctr": round(v["clicks"] / v["impr"], 4) if v["impr"] else 0,
            "cpc": round(v["cost"] / v["clicks"], 2) if v["clicks"] else 0,
            "cost_per_reg": round(v["cost"] / v["regs"], 2) if v["regs"] else 0,
        })
    save_csv("问题1_月度聚合.csv",
             ["month", "impr", "clicks", "cost", "regs", "ctr",
              "cpc", "cost_per_reg"], monthly)

    # ---- 维度1：设计质量与创意（上方位/首位占比、CTR），按单元 ----
    unit = defaultdict(lambda: {"impr": 0, "clicks": 0, "cost": 0.0,
                                "up_impr": 0, "top_impr": 0, "up_clicks": 0})
    for r in s1:
        u = unit[(r["scheme"], r["unit"])]
        u["impr"] += r["impr"] or 0
        u["clicks"] += r["clicks"] or 0
        u["cost"] += r["cost"] or 0.0
        u["up_impr"] += r["up_impr"] or 0
        u["top_impr"] += r["top_impr"] or 0
        u["up_clicks"] += r["up_clicks"] or 0
    unit_rows = []
    for (sch, un), v in unit.items():
        impr = v["impr"] or 1
        unit_rows.append({
            "scheme": sch, "unit": un,
            "impr": v["impr"], "clicks": v["clicks"],
            "cost": round(v["cost"], 2),
            "ctr": round(v["clicks"] / impr, 4),
            "up_share": round(v["up_impr"] / impr, 4),
            "top_share": round(v["top_impr"] / impr, 4),
            "up_ctr": round((v["up_clicks"] or 0) / (v["up_impr"] or 1), 4),
            "cpc": round(v["cost"] / (v["clicks"] or 1), 2),
        })
    unit_rows.sort(key=lambda x: x["top_share"])
    save_csv("问题1_单元创意质量.csv",
             ["scheme", "unit", "impr", "clicks", "cost", "ctr",
              "up_share", "top_share", "up_ctr", "cpc"], unit_rows)

    # ---- 维度2：关键词管理（每个单元的关键词数、成本集中度、零成本词占比）----
    kw_by_unit = defaultdict(list)
    for r in s3:
        kw_by_unit[(r["scheme"], r["unit"])].append(r)
    kw_rows = []
    for (sch, un), kws in kw_by_unit.items():
        costs = sorted((k["cost"] or 0 for k in kws), reverse=True)
        total = sum(costs)
        n = len(costs)
        top20 = sum(costs[: max(1, n // 5)])
        zero = sum(1 for c in costs if c == 0)
        kw_rows.append({
            "scheme": sch, "unit": un, "n_kw": n,
            "zero_cost_kw": zero,
            "zero_cost_ratio": round(zero / n, 3) if n else 0,
            "top20_cost_share": round(top20 / total, 3) if total else 0,
            "total_cost": round(total, 2),
        })
    save_csv("问题1_关键词管理.csv",
             ["scheme", "unit", "n_kw", "zero_cost_kw",
              "zero_cost_ratio", "top20_cost_share", "total_cost"], kw_rows)

    # ---- 维度3：出价与预算（整体 CPC、月度预算分布）----
    total_cost = sum(r["cost"] or 0 for r in s1)
    total_clicks = sum(r["clicks"] or 0 for r in s1)
    total_regs = sum(r["regs"] or 0 for r in s2)
    budget_summary = {
        "全年总消费额": round(total_cost, 2),
        "全年总点击量": total_clicks,
        "全年总注册数": round(total_regs, 1),
        "整体CPC": round(total_cost / total_clicks, 2) if total_clicks else 0,
        "整体CPA(注册成本)": round(total_cost / total_regs, 2) if total_regs else 0,
        "日均消费额": round(total_cost / len(daily), 2) if daily else 0,
    }

    # ---- 维度4 + 效益-时间规律 + 节假日效应 ----
    # 效益-时间：日度消费额 与 日度注册数 相关性
    corr_cost_reg = pearson([d["cost"] for d in daily], [d["regs"] for d in daily])
    # 周末 vs 工作日
    wk = {"work": [], "weekend": []}
    for d in daily:
        dt_obj = dt.date.fromisoformat(d["date"])
        if dt_obj.weekday() >= 5:
            wk["weekend"].append(d)
        else:
            wk["work"].append(d)
    hol = [d for d in daily if d["is_holiday"]]
    nor = [d for d in daily if not d["is_holiday"]]

    def avg(key, seq):
        return round(mean([x[key] for x in seq]), 2)

    time_summary = {
        "corr_日消费_日注册": round(corr_cost_reg, 4),
        "工作日_日均消费": avg("cost", wk["work"]),
        "周末_日均消费": avg("cost", wk["weekend"]),
        "工作日_日均注册": avg("regs", wk["work"]),
        "周末_日均注册": avg("regs", wk["weekend"]),
        "节假日_日均消费": avg("cost", hol),
        "非节假日_日均消费": avg("cost", nor),
        "节假日_日均注册": avg("regs", hol),
        "非节假日_日均注册": avg("regs", nor),
    }

    # 写出汇总文本
    with open(os.path.join(OUT, "问题1_汇总.txt"), "w", encoding="utf-8") as f:
        f.write("==== 问题1 投放策略合理性分析汇总 ====\n\n")
        f.write("[出价与预算]\n")
        for k, v in budget_summary.items():
            f.write(f"  {k}: {v}\n")
        f.write("\n[效益-时间规律与节假日效应]\n")
        for k, v in time_summary.items():
            f.write(f"  {k}: {v}\n")
        f.write("\n[维度1 设计质量与创意（上方位/首位占比最低的单元，创意较弱）]\n")
        for r in unit_rows[:3]:
            f.write(f"  方案{r['scheme']} 单元{r['unit']}: "
                    f"top_share={r['top_share']} up_share={r['up_share']} "
                    f"ctr={r['ctr']} cpc={r['cpc']}\n")
        f.write("\n[维度2 关键词管理（零成本词占比最高的单元）]\n")
        for r in sorted(kw_rows, key=lambda x: -x["zero_cost_ratio"])[:3]:
            f.write(f"  方案{r['scheme']} 单元{r['unit']}: "
                    f"n_kw={r['n_kw']} zero_ratio={r['zero_cost_ratio']} "
                    f"top20_share={r['top20_cost_share']}\n")

    # 生成 HTML 图文报告
    html = build_report_html(monthly, daily, budget_summary, time_summary,
                             unit_rows, kw_rows)
    with open(os.path.join(OUT, "问题1_报告.html"), "w", encoding="utf-8") as f:
        f.write(html)

    print("[问题1] 已生成：日度/月度/单元/关键词 四个CSV + 汇总txt + HTML报告")
    print(f"[问题1] 日消费-日注册 相关系数 = {corr_cost_reg:.4f}")
    print(f"[问题1] 节假日日均注册 {avg('regs', hol)} vs 非节假日 "
          f"{avg('regs', nor)}")
    return budget_summary, time_summary


def build_report_html(monthly, daily, budget, time, unit_rows, kw_rows):
    """纯字符串拼装的内联 SVG 报告（不依赖任何绘图库）。"""
    # 月度双轴折线：消费额 + 注册数
    months = [m["month"][5:] for m in monthly]
    costs = [m["cost"] for m in monthly]
    regs = [m["regs"] for m in monthly]

    def line_chart(labels, series, title, color, w=720, h=260):
        import html as _h
        n = len(labels)
        if n < 2:
            return "<p>数据不足</p>"
        maxv = max(series) or 1
        pad = 40
        step = (w - 2 * pad) / (n - 1)
        pts = []
        for i, v in enumerate(series):
            x = pad + i * step
            y = h - pad - (v / maxv) * (h - 2 * pad)
            pts.append(f"{x:.1f},{y:.1f}")
        grid = ""
        for g in range(5):
            y = pad + g * (h - 2 * pad) / 4
            grid += f'<line x1="{pad}" y1="{y:.1f}" x2="{w-pad}" y2="{y:.1f}" stroke="#e5e7eb"/>'
        xlab = ""
        for i, lb in enumerate(labels):
            x = pad + i * step
            xlab += f'<text x="{x:.1f}" y="{h-15}" font-size="10" fill="#6b7280" text-anchor="middle">{_h.escape(lb)}</text>'
        return (f'<svg viewBox="0 0 {w} {h}" width="100%">'
                f'<text x="{pad}" y="20" font-size="13" fill="#111827">{title}</text>'
                f'{grid}'
                f'<polyline points="{" ".join(pts)}" fill="none" stroke="{color}" stroke-width="2"/>'
                f'{xlab}</svg>')

    cost_svg = line_chart(months, costs, "月度消费额（元）", "#2563eb")
    reg_svg = line_chart(months, regs, "月度新注册数", "#16a34a")

    # 单元 top_share 横向条形（取最低 8 个，创意较弱）
    weak = sorted(unit_rows, key=lambda x: x["top_share"])[:8]
    bar_svg = ""
    if weak:
        bh = 24 * len(weak) + 40
        bars = ""
        mx = max(x["top_share"] for x in weak) or 1
        for i, r in enumerate(weak):
            y = 30 + i * 24
            wbar = (r["top_share"] / mx) * 600
            bars += (f'<rect x="110" y="{y}" width="{wbar:.1f}" height="16" fill="#f59e0b"/>'
                     f'<text x="100" y="{y+13}" font-size="11" fill="#374151" text-anchor="end">'
                     f'方{r["scheme"]}-单{r["unit"]}</text>'
                     f'<text x="{115+wbar:.1f}" y="{y+13}" font-size="11" fill="#374151">{r["top_share"]:.3f}</text>')
        bar_svg = f'<svg viewBox="0 0 760 {bh}" width="100%"><text x="10" y="18" font-size="13" fill="#111827">上方首位展现占比最低单元（创意较弱）</text>{bars}</svg>'

    def kv(d):
        return "".join(f"<li><b>{k}</b>: {v}</li>" for k, v in d.items())

    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>问题1 投放策略分析报告</title>
<style>body{{font-family:-apple-system,'Microsoft YaHei',sans-serif;margin:24px;color:#111827}}
h1{{font-size:20px}}h2{{font-size:16px;margin-top:28px;color:#1d4ed8}}
.card{{background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:12px;margin:10px 0}}
ul{{line-height:1.9}}</style></head><body>
<h1>2025 SEM 广告投放策略合理性分析（问题1）</h1>
<div class="card"><h2>一、出价策略与预算</h2><ul>{kv(budget)}</ul></div>
<div class="card"><h2>二、效益-时间规律与节假日效应</h2><ul>{kv(time)}</ul></div>
<div class="card"><h2>三、月度消费额与新注册数</h2>{cost_svg}{reg_svg}</div>
<div class="card"><h2>四、设计质量与创意（薄弱单元）</h2>{bar_svg}</div>
<p style="color:#6b7280;font-size:12px">说明：上方首位/上方位展现占比用于刻画广告创意与质量得分；
零成本词与成本集中度用于刻画关键词管理；CPC/CPA 用于刻画出价与预算效率。</p>
</body></html>"""


# ===========================================================================
# 主流程
# ===========================================================================
if __name__ == "__main__":
    s1, s2, s3 = run_cleaning()
    analyze_problem1(s1, s2, s3)
    print("\n[完成] 第1份代码（数据清洗 + 问题1）已输出至", OUT)
