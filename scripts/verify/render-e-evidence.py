"""Rebuild the E deck with figures computed from the source workbook."""
import argparse
from collections import defaultdict
from datetime import date, timedelta
from html import escape
import json
from math import sqrt
from pathlib import Path
from statistics import mean, median, quantiles
import sys

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts"))
from render_animation import _normalize_parts, _render_htmls, _sha256
from data_facts import resolve_chart_data

COLORS = {"gold": "#067979", "focus": "#2254ce", "potential": "#7891ad", "problem": "#be3b4c"}
GROUPS = {"gold": "黄金词", "focus": "重点词", "potential": "潜力词", "problem": "问题词"}
CALENDAR = "https://www.gov.cn/zhengce/zhengceku/202411/content_6986383.htm"


def block(html):
    return {"type": "html", "html": html}


def filters(options):
    return '<div class="evidence-tools" role="group" aria-label="聚焦数据">' + "".join(
        f'<button type="button" data-viz-filter="{key}" data-viz-summary="{escape(summary)}" '
        f'aria-pressed="{str(key == "all").lower()}">{escape(label)}</button>'
        for key, label, summary in options
    ) + '</div>'


def board(title, tag, visual, readout, notes, source, controls=""):
    explanation = "".join(f'<h3>{escape(heading)}</h3><p>{escape(text)}</p>' for heading, text in notes)
    return block(
        f'<section class="evidence-board"><div class="evidence-kicker">{escape(tag)}</div><h2>{escape(title)}</h2>'
        f'{controls}<div class="evidence-deck"><div class="evidence-plot">{visual}</div>'
        f'<aside><p class="evidence-note" data-viz-readout aria-live="polite">{escape(readout)}</p>'
        f'<div class="evidence-detail">{explanation}</div></aside></div>'
        f'<div class="evidence-foot">{source}</div></section>'
    )


def scene(kicker, heading, lead, source, blocks, conclusion):
    return {"title": kicker, "kicker": kicker, "h1": heading, "lead": lead, "source_anchor": source,
            "blocks": blocks, "takeaway": {"syllabus": source, "conclusion": conclusion}}


def note(text):
    return block(f'<div class="note">{escape(text)}</div>')


def evidence(dataset, title, *notes):
    return {"type": "evidence", "dataset": dataset, "title": title,
            "notes": [{"heading": heading, "text": description} for heading, description in notes]}


def group(label, summary, points):
    return {"label": label, "summary": summary, "rows": points}


def bar_dataset(unit, source, groups):
    return {"kind": "bars", "unit": unit, "source": source, "groups": groups}


def day_range(start, end):
    return [start + timedelta(days=i) for i in range((end - start).days + 1)]


def workbook_data(path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        series = {}
        by_pair = defaultdict(dict)
        for time, plan, unit, views, clicks, spend, *_ in workbook["Sheet1"].iter_rows(min_row=2, values_only=True):
            day = time.date()
            cents = round(spend * 100)
            series.setdefault(day, [0, 0, 0])
            series[day][0] += views
            series[day][1] += clicks
            series[day][2] += cents
            key = (plan, unit)
            by_pair[key][day] = by_pair[key].get(day, 0) + cents
        registrations = {time.date(): total for time, total in workbook["Sheet2"].iter_rows(min_row=2, values_only=True)}
        keywords = defaultdict(lambda: [0, 0, 0])
        row_count = 0
        for _, key, _, _, spend, clicks, visits, *_ in workbook["Sheet3"].iter_rows(min_row=2, values_only=True):
            row_count += 1
            row = keywords[str(key)]
            row[0] += round(spend * 100)
            row[1] += clicks
            row[2] += visits
    finally:
        workbook.close()
    return series, by_pair, registrations, keywords, row_count


def classify_keywords(keywords, total_registrations):
    observed_views = sum(row[2] for row in keywords.values())
    valid = {word: row for word, row in keywords.items() if row[0] or row[1]}
    invalid = {word: row for word, row in keywords.items() if not row[0] and not row[1]}
    median_cost = median(row[0] for row in valid.values())
    median_views = median(row[2] for row in valid.values())
    rate = total_registrations / observed_views
    group_for = {(False, True): "gold", (True, True): "focus", (False, False): "potential", (True, False): "problem"}
    groups = {key: [] for key in GROUPS}
    for word, (cost, clicks, views) in valid.items():
        groups[group_for[cost >= median_cost, views >= median_views]].append((word, cost / 100, clicks, views, views * rate))
    return groups, invalid, median_cost / 100, median_views * rate, observed_views


def scatter(groups, median_cost, median_reg, view_total, reg_total):
    diagonal = len(groups["focus"]) + len(groups["potential"])
    points, options = [], []
    for i, (key, items) in enumerate(groups.items()):
        label = GROUPS[key]
        for word, cost, clicks, views, registrations in items:
            detail = f"关键词 {word} · {label} · 消费 ¥{cost:,.2f} · 点击 {clicks:,} · 浏览 {views:,} · 分摊注册 {registrations:,.2f} 人"
            points.append({"x": cost, "y": registrations, "group": i, "detail": detail})
        options.append({"label": f"{label} {len(items):,}", "summary":
                        f"{label} {len(items):,} 个 · 消费 ¥{sum(p[1] for p in items):,.2f}"
                        f" · 分摊注册 {sum(p[4] for p in items):,.2f} 人"})
    data = {"kind": "scatter", "points": points, "groups": options, "x_cut": median_cost,
            "y_cut": median_reg, "y_knee": .1, "x_label": "年度消费额（元）", "y_label": "分摊注册量（人）",
            "summary": f"重点词和潜力词合计 {diagonal:,} 个。可悬停或点选关键词查看读数。",
            "source": "附件1 Sheet3 跨单元按关键词聚合，Sheet2 年度注册总数，问题二双中位数规则"}
    chart = evidence("keywords", "花多少钱对应多少分摊注册",
                     ("先看分界", f"消费中位数 ¥{median_cost:.2f}，效益中位数 {median_reg:.3f} 人。等于阈值归高档。"),
                     ("怎么用", "筛选问题词找出高消费、低分摊注册的点，再核查这些词的转化来源与投放目标。"),
                     ("尺度与口径", f"注册按浏览份额分配：{reg_total:,} × 关键词浏览量 ÷ {view_total:,}。两轴采用带零点的对数尺度。"))
    return data, chart


def share_plot(groups):
    total_spend = sum(p[1] for points in groups.values() for p in points)
    total_reg = sum(p[4] for points in groups.values() for p in points)
    bars = []
    options = [("all", "全部类别", "比较同一类别的消费与分摊注册份额。")]
    for index, (key, points) in enumerate(groups.items()):
        cost = 100 * sum(p[1] for p in points) / total_spend
        benefit = 100 * sum(p[4] for p in points) / total_reg
        y = 37 + index * 55
        options.append((key, GROUPS[key], f"{GROUPS[key]} · 消费份额 {cost:.2f}% · 分摊注册份额 {benefit:.2f}%"))
        bars.append(f'<g data-viz-group="{key}"><text x="6" y="{y + 13}">{GROUPS[key]}</text>'
                    f'<rect x="80" y="{y}" width="{cost * 3.8:.2f}" height="11" rx="3" fill="#2156cf"/>'
                    f'<rect x="80" y="{y + 16}" width="{benefit * 3.8:.2f}" height="11" rx="3" fill="#87acd9"/>'
                    f'<text x="475" y="{y + 17}">{cost:.1f}% / {benefit:.1f}%</text></g>')
    svg = ('<svg viewBox="0 0 592 272" role="img" aria-label="四类词的消费份额与分摊注册份额">'
           '<g font-size="15" fill="#344c70"><text x="80" y="19">深蓝 消费份额　浅蓝 分摊注册份额</text>'
           '<path d="M80 28 V246 M270 28 V246 M460 28 V246" stroke="#e1e9f7"/>'
           f'{"".join(bars)}<text x="80" y="265">0%</text><text x="260" y="265">50%</text>'
           '<text x="440" y="265">100%</text></g></svg>')
    problem = groups["problem"]
    c, e = 100 * sum(p[1] for p in problem) / total_spend, 100 * sum(p[4] for p in problem) / total_reg
    return board("钱花在哪，估计产出又集中在哪", "全局 · 投放诊断", svg,
                 f"问题词占有效词消费 {c:.2f}%，占有效词分摊注册 {e:.2f}%。",
                 [("读条长差", "同组深蓝和浅蓝使用同一 0–100% 标尺。深蓝长、浅蓝短代表该类的消费份额高于分摊注册份额。"),
                  ("接到下一问", "总量份额容易被少数头部词主导。问题二可切到逐关键词散点，检查偏离来自个别词还是整组。")],
                 "来源：附件1 Sheet2/Sheet3。两种份额各自以四类有效词对应合计为分母。", filters(options))


def calendar_plot(series, registrations):
    holidays = {day for sm, sd, em, ed in ((1, 1, 1, 1), (1, 28, 2, 4), (4, 4, 4, 6), (5, 1, 5, 5),
                                          (5, 31, 6, 2), (10, 1, 10, 8))
                for day in day_range(date(2025, sm, sd), date(2025, em, ed))}
    work = {date(2025, month, day) for month, day in ((1, 26), (2, 8), (4, 27), (9, 28), (10, 11))}
    groups = {"holiday": ("假日", []), "weekend": ("普通周末", []), "workday": ("工作日", [])}
    months = defaultdict(list)
    for day, registrations_on_day in sorted(registrations.items()):
        key = "holiday" if day in holidays else "weekend" if day.weekday() >= 5 and day not in work else "workday"
        label, values = groups[key]
        values.append(registrations_on_day)
        activity = (f"点击 {series[day][1]:,} · 消费 ¥{series[day][2] / 100:,.2f}"
                    if day in series else "Sheet1 未记录该日")
        detail = f"{day} · {label} · 全站新注册 {registrations_on_day:,} 人 · {activity}"
        months[day.month].append(f'<button type="button" class="evidence-day" data-viz-group="{key}" '
                                 f'data-viz-detail="{escape(detail)}" aria-label="{escape(detail)}">{day.day}</button>')
    calendar = '<div class="evidence-calendar">' + "".join(
        f'<div class="evidence-month"><b>{month} 月</b><div class="evidence-days">'
        f'{"<span aria-hidden=true></span>" * date(2025, month, 1).weekday()}{"".join(cells)}</div></div>'
        for month, cells in months.items()
    ) + '</div>'
    holiday_median = median(groups["holiday"][1])
    weekend_median = median(groups["weekend"][1])
    options = [("all", "全年", f"假日的全站新注册中位数为 {holiday_median:g} 人，普通周末为 {weekend_median:g} 人。点选日期可核对实际读数。")]
    ranges = []
    domain = (max(registrations.values()) // 100 + 1) * 100
    x = lambda value: 114 + value / domain * 448
    for index, (key, (label, values)) in enumerate(groups.items()):
        q1, mid, q3 = quantiles(values, n=4, method="inclusive")
        y = 42 + index * 40
        color = ("#1749be", "#6897eb", "#a1afc2")[index]
        ranges.append(
            f'<g data-viz-group="{key}"><text x="5" y="{y + 5}">{label}</text>'
            f'<line x1="{x(min(values)):.2f}" x2="{x(max(values)):.2f}" y1="{y}" y2="{y}" stroke="{color}" stroke-width="1.5"/>'
            f'<rect x="{x(q1):.2f}" y="{y-9}" width="{x(q3)-x(q1):.2f}" height="18" rx="3" fill="{color}"/>'
            f'<line x1="{x(mid):.2f}" x2="{x(mid):.2f}" y1="{y-11}" y2="{y+11}" stroke="#0e2347" stroke-width="2"/>'
            f'<text x="{x(mid):.2f}" y="{y-13}" text-anchor="middle">{mid:g}</text></g>'
        )
        options.append((key, f"{label} {len(values)} 天",
                        f"{label} {len(values)} 天 · 新注册中位数 {median(values):g} 人 · 中间 50% 为 {q1:g}–{q3:g} 人"))
    plot = ('<svg viewBox="0 0 590 161" role="img" aria-label="按日类型比较注册人数的中位数与四分位距">'
            f'<g font-size="15" fill="#29466c">{"".join(ranges)}<text x="114" y="151">0</text>'
            f'<text x="562" y="151" text-anchor="end">{domain} 人</text></g></svg>')
    visual = plot + f'<details><summary>展开 365 天日历</summary>{calendar}</details>'
    notes = [("三组怎么比", "假日和普通周末是主要对照，工作日提供背景。调休上班日按实际作息归入工作日。"),
             ("读数说明", "横线是样本最小值到最大值，色块覆盖中间 50%，竖线是中位数。分布可能受投放节奏、季节和样本量影响，尚需统计检验。")]
    return board("假日、周末和工作日到底差在哪", "问题一 · 时间证据", visual, options[0][2],
                 notes, f'来源：附件1 Sheet1/Sheet2 及 <a href="{CALENDAR}">国务院办公厅 2025 年放假安排</a>。',
                 filters(options)), {label: {"days": len(values), "median_registrations": median(values)}
                                     for label, values in groups.values()}


def keyword_pipeline(raw_rows, keywords, groups, invalid):
    valid_count = sum(map(len, groups.values()))
    return bar_dataset("计数", "附件1 Sheet3，按关键词汇总后执行问题二双零判据", [
        group("统一分类对象", f"{raw_rows:,} 行汇总为 {len(keywords):,} 个词。两者相差 {raw_rows-len(keywords):,}，来自一个词对应多行。",
              [{"label": "原始记录（行）", "value": raw_rows}, {"label": "唯一关键词（个）", "value": len(keywords)}]),
        group("确认分类分母", f"{len(invalid):,} 个双零词单列，占唯一词 {len(invalid)/len(keywords):.1%}。计算中位数用 {valid_count:,} 个有效词。",
              [{"label": "双零词（个）", "value": len(invalid)}, {"label": "有效词（个）", "value": valid_count}]),
    ])


def weight_demo():
    entropy, critic = (.8, .2), (.35, .65)
    products = [sqrt(a * b) for a, b in zip(entropy, critic)]
    combo = [value / sum(products) for value in products]
    groups = []
    for name, (a, b) in (("只用熵权", entropy), ("只用 CRITIC", critic), ("几何平均组合", combo)):
        x, y = .9 * a + .35 * b, .5 * a + .85 * b
        groups.append(group(name, f"指标权重 {a:.1%} / {b:.1%}。示例词 X 得 {x:.3f}，Y 得 {y:.3f}，{'X' if x > y else 'Y'} 排在前面。",
                            [{"label": "示例词 X", "value": round(x, 4)}, {"label": "示例词 Y", "value": round(y, 4)}]))
    return bar_dataset("分", "问题一分析 §2 组合权重规则。输入权重、标准化指标和分数均为教学示例", groups)


def schedule_data(history, pair):
    historical = []
    for days, values in history[:2]:
        peak = values.index(max(values))
        month = days[0].month
        historical.append(group(f"{month} 月 · 历史观测",
                                f"合计 ¥{sum(values):,.2f}，{days[peak]:%m-%d} 峰值 ¥{values[peak]:,.2f}。",
                                [{"label": f"{day:%m-%d}", "value": value} for day, value in zip(days, values)]))
    days, caps = history[0]
    shifted = round(min(caps[:2]) * .1, 2)
    for label, increments in (("教学 · 日超限", [shifted, -shifted]),
                              ("教学 · 窗口缺口", [-shifted, 0]),
                              ("教学 · 两项通过", [0, 0])):
        values = [round(cap + delta, 2) for cap, delta in zip(caps, increments + [0] * 6)]
        points = []
        for day, value, cap in zip(days, values, caps):
            a = round(value * .6, 2)
            points.append({"label": f"{day:%m-%d}", "value": value, "limit": cap, "detail":
                           f"{day:%m-%d} · 教学词 A ¥{a:,.2f} + 教学词 B ¥{value-a:,.2f}"
                           f" = 日汇总 ¥{value:,.2f} · 日上限 ¥{cap:,.2f}"})
        summary = f"窗口投入 ¥{sum(values):,.2f} / 预算 ¥{sum(caps):,.2f}。"
        if max(a-b for a, b in zip(values, caps)) > 0:
            summary += f"窗口等式通过，首日超上限 ¥{shifted:,.2f}。"
        elif sum(increments) < 0:
            summary += f"每日通过，窗口缺口 ¥{shifted:,.2f}。"
        else:
            summary += "每日与窗口两项通过。"
        historical.append(group(label, summary, points))
    return bar_dataset("元", f"附件1 Sheet1 方案 {pair[0]}、单元 {pair[1]}。教学组用历史值作上限，词级金额为示意", historical)


def threshold_options(groups, median_cost, median_reg):
    valid = [point for items in groups.values() for point in items]
    mean_cost, mean_reg = mean(p[1] for p in valid), mean(p[4] for p in valid)
    group_for = {(False, True): "gold", (True, True): "focus", (False, False): "potential", (True, False): "problem"}
    options = []
    for name, cost, reg in (("按中位数", median_cost, median_reg), ("按均值试算", mean_cost, mean_reg)):
        count = defaultdict(int)
        changes = 0
        for key, items in groups.items():
            for _, spend, _, _, registrations in items:
                new = group_for[spend >= cost, registrations >= reg]
                count[new] += 1
                changes += new != key
        rows = "".join(f'<text x="8" y="{37+i*40}">{label}</text><rect x="92" y="{22+i*40}" '
                       f'width="{count[key]/len(valid)*440:.1f}" height="20" rx="4" fill="{COLORS[key]}"/>'
                       f'<text x="540" y="{37+i*40}">{count[key]}</text>' for i, (key, label) in enumerate(GROUPS.items()))
        svg = f'<svg viewBox="0 0 590 186" role="img" aria-label="四类有效词数量"><g font-size="16" fill="#29466c">{rows}</g></svg>'
        panel = board("改动阈值会让多少词改类", "敏感性试算 · 同一有效样本", svg,
                      f"消费阈值 ¥{cost:,.2f} · 分摊注册阈值 {reg:,.3f} 人 · {changes:,} 个词相对中位数改类。",
                      [("比较方法", "两种口径使用同一批有效词与同一条数量标尺。只改变两条切分线，再重算四类计数。"),
                       ("读法", "均值试算用来观察长尾下的分组敏感性。正式分类仍按分析稿采用中位数。")],
                      "来源：附件1 Sheet2/Sheet3。矩形长度按对应类别数量占有效词的比例计算。")
        options.append({"label": name, "html": panel["html"]})
    return {"type": "pills", "options": options}


def history_panel(days, values, pair, scale_max, label):
    bars = []
    for index, (day, value) in enumerate(zip(days, values)):
        height = value / scale_max * 155
        x = 64 + index * 64
        bars.append(f'<rect x="{x}" y="{188-height:.2f}" width="35" height="{height:.2f}" rx="3" fill="#255ce4" '
                    f'data-viz-detail="{day} · 历史消费 ¥{value:,.2f}"><title>{day} · ¥{value:,.2f}</title></rect>'
                    f'<text x="{x+18}" y="211" text-anchor="middle">{day:%m-%d}</text>')
    grid = "".join(f'<path d="M55 {188-155*i/4:.2f} H583" stroke="#dfe8f6"/>'
                   f'<text x="48" y="{193-155*i/4:.2f}" text-anchor="end">{scale_max*i/4:,.0f}</text>' for i in range(5))
    svg = ('<svg viewBox="0 0 600 231" role="img" aria-label="附件逐日历史消费">'
           f'<g font-size="14" fill="#3b5476"><text x="55" y="18">历史消费（元）</text>{grid}{"".join(bars)}</g></svg>')
    peak = values.index(max(values))
    return board(label, "附件观测 · 单元日级", svg,
                 f"窗口合计 ¥{sum(values):,.2f} · 峰值 {days[peak]:%m-%d} ¥{values[peak]:,.2f}",
                 [("同一方案与推广单元", f"方案 {pair[0]}，推广单元 {pair[1]}。各柱为 Sheet1 同日消费汇总。"),
                  ("解释边界", "此单元在三个窗口都有逐日记录，且在同样完整的候选中，2 月与 8 月合计消费最高。历史消费给出预算基线，关键词逐日计划仍需求解。")],
                 "来源：附件1 Sheet1，按日期、方案 ID 和推广单元 ID 聚合。")


def revise(deck, workbook):
    parts = deck["parts"]
    series, by_pair, registrations, keywords, row_count = workbook_data(workbook)
    reg_total = sum(registrations.values())
    groups, invalid, median_cost, median_reg, view_total = classify_keywords(keywords, reg_total)
    keyword_data, keyword_chart = scatter(groups, median_cost, median_reg, view_total, reg_total)
    datasets = {"keywords": keyword_data, "sample_count": keyword_pipeline(row_count, keywords, groups, invalid),
                "weight_demo": weight_demo()}
    parts[0]["scenes"][1] = scene(
        "全局 · 投放诊断", "投入集中度与产出集中度",
        "把消费份额和分摊注册份额放在同一尺度，先定位哪类词值得进一步核查。",
        "附件1 Sheet2/Sheet3；问题二分析",
        [share_plot(groups), note("注册为年度浏览份额分摊估计。份额差是筛查线索，后续要结合数据来源和业务目标判断。")],
        "先定位类别间的投入产出错配，再到问题二检查单个关键词。",
    )
    calendar, day_groups = calendar_plot(series, registrations)
    parts[1]["scenes"][0] = scene(
        "问题一 · 评价对象", "先区分年度关键词与日度投放",
        "年度综合评分回答哪个关键词在本批次表现更好，日度分析回答什么时候整体投放和全站注册有变化。",
        "附件1 Sheet1/Sheet2/Sheet3；问题一分析 §1–§2",
        [{"type": "matrix", "cols": ["观察粒度", "分析用途"], "rows": [
            {"label": "Sheet3", "cells": [f"年度 {len(keywords):,} 个唯一关键词", "浏览、内容质量、转化估计、投放效率"]},
            {"label": "Sheet1", "cells": ["方案 × 单元 × 日期", "日消费、展现与点击"]},
            {"label": "Sheet2", "cells": [f"全站 {len(registrations)} 个日期", "逐日注册，作为分摊总量与时间对照"]},
        ]}, note("年度关键词综合分按关键词出结果。两类评分分别建矩阵，注册分摊假设也按各自粒度计算。")],
        "读分数前先问评价对象和时间范围。年度关键词评分不能给出某个关键词的逐日转化。",
    )
    parts[1]["scenes"][1] = scene(
        "问题一 · 权重影响", "同一批指标为何会排出不同名次",
        "切换权重，看同样的两组标准化指标怎样得到不同分数。输入权重和分数均为教学示例。",
        "问题一分析 §2 熵权、CRITIC 与几何平均组合",
        [evidence("weight_demo", "权重变化如何改变示例词排名",
                  ("两法关注的证据", "熵权关注指标的区分度。CRITIC 同时看离散程度和指标间相关性，减少同类信息重复计权。"),
                  ("组合怎么算", "同一指标的两套权重先相乘，再取平方根并归一化，最后按组合权重对标准化指标加权求和。"),
                  ("如何复核", "切换后观察 X 与 Y 排序是否反转。正式结论需要真实权重、覆盖率和敏感性结果。")),
         note("示例词 X 的两项标准化值为 0.90、0.35，Y 为 0.50、0.85。图只演示赋权对排序的影响。")],
        "组合权重和排序均受指标清洗、覆盖率和相关结构影响。实际年度分数仍按每个关键词计算。",
    )
    parts[1]["scenes"][2] = scene(
        "问题一 · 时间规律", "用真实日期和注册分布比较三类日子",
        "按实际放假和调休安排分组。选中一个类别看样本分布，点选日期查原始日度口径。",
        "附件1 Sheet1/Sheet2；问题一分析 H3；国务院办公厅 2025 年放假安排",
        [calendar, note("比较假日与普通周末应同时报告样本量、效应量和显著性。这里先给描述性证据。")],
        "Sheet2 是全站新注册，Sheet1 是平台投放。日历支持按日期对照，关键词表没有日度粒度。",
    )
    parts[2]["scenes"][0] = scene(
        "问题二 · 样本处理", "先决定哪些词能进入比较",
        "分类前先统一单位和分母，按关键词汇总后再区分双零词与有效词。",
        "附件1 Sheet3；问题二分析的双零判据",
        [evidence("sample_count", "中位数计算究竟用了哪些词",
                  ("为什么先汇总", "同一关键词可出现在多条记录中。先合并它的年度消费、点击和浏览，分类时每个词只计一次。"),
                  ("什么才是双零", "只有年度消费额与点击量同时为零才单列。只满足一项仍保留。")),
         note("先确认样本范围，再读后续散点与中位线。")],
        "消费额和点击量同时为零的关键词单列，剩余有效词决定后续阈值。",
    )
    parts[2]["scenes"][1] = scene(
        "问题二 · 成本与效益", "在真实分布上找到高成本低效益词",
        "每个点对应一个有效关键词。分类使用原始消费额和分摊注册量，对数尺度用于阅读长尾。",
        "附件1 Sheet2/Sheet3；问题二分析的中位数分类",
        [keyword_chart, note("分类说明相对于当前样本的位置。效益端来自分摊假设。")],
        "双中位线的交叉产生四类。切换类别后可定位实际样本并读出分类依据。",
    )
    parts[2]["scenes"][2] = scene(
        "问题二 · 阈值敏感性", "换一条分界线，多少关键词会改类",
        "在同一批有效词上切换中位数与均值，观察四类规模和改类数量。",
        "附件1 Sheet2/Sheet3；问题二分析；按有效词中位数复算",
        [threshold_options(groups, median_cost, median_reg), note("等于阈值归高档。读数以本题分摊假设为前提。")],
        "两个中位线约束的是单轴边际分布，四类的规模仍取决于两轴的关联和边界值。",
    )

    feb = day_range(date(2025, 2, 1), date(2025, 2, 8))
    aug = day_range(date(2025, 8, 1), date(2025, 8, 8))
    sep = day_range(date(2025, 9, 11), date(2025, 9, 17))
    pair, spend = max(((key, days) for key, days in by_pair.items() if all(d in days for d in feb + aug + sep)),
                      key=lambda item: sum(item[1][d] for d in feb + aug))
    cap = max(spend[d] for d in feb + aug + sep) / 100
    plot_max = ((int(cap) // 1000) + 1) * 1000
    history = [(days, [spend[d] / 100 for d in days]) for days in (feb, aug, sep)]
    q3 = parts[3]["scenes"][2]
    datasets["daily_schedule"] = schedule_data(history, pair)
    q3["blocks"] = [
        evidence("daily_schedule", "同一单元，哪个投放日会先触及上限",
                 ("先查历史", f"比较方案 {pair[0]} 下同一单元的两个实际窗口。各状态共用同一横轴。"),
                 ("再试排期", "切到教学日超限。点选日期可查 A 与 B 的投入如何相加，黑线是该日上限，红柱提示超额。"),
                 ("为何仍不通过", "把部分投入从次日挪到首日时，窗口总额可以保持相同，单日约束仍会失败。")),
        note("每个日期保留关键词投入和单元汇总两个层次。教学组金额是试算，正式排期需要模型求解。"),
    ]
    q3["lead"] = "先比较同一单元两个窗口的真实日消费，再切换教学排期，检查关键词日投入怎样触及上限。"
    q3["source_anchor"] += "；历史观测来自附件1 Sheet1"
    q3["takeaway"]["conclusion"] = (
        f"这个单元两个窗口的历史消费为 ¥{sum(history[0][1]):,.2f} 和 ¥{sum(history[1][1]):,.2f}。"
        f"8 月约为 2 月的 {sum(history[1][1]) / sum(history[0][1]):.2f} 倍，这反映投入规模差异。"
        "教学排期中，窗口总额能对上时仍须逐日检查是否越界。"
    )
    q4 = parts[4]["scenes"][2]
    q4["h1"] = "哪一个预算情景先让投入越界"
    q4["lead"] = "拖动示意投入，比较各情景预算和整组判定。下方列出同一单元的真实历史波动，帮助区分观测和试算。"
    story = q4["blocks"][0]["story"]
    story["comparison"]["threshold"] = 95
    for beat in story["beats"]:
        beat["caption"] = f"{beat['title']} 用作情景标签。该行的预算为教学示意，可与整组覆盖判定一起阅读。"
    q4["blocks"].append(history_panel(*history[2], pair, plot_max, "2025 年 9 月 11–17 日历史波动"))
    q4["source_anchor"] += "；历史观测来自附件1 Sheet1"
    q4["takeaway"]["conclusion"] = (
        f"该单元同窗历史日消费为 ¥{min(history[2][1]):,.2f}–¥{max(history[2][1]):,.2f}。"
        "在等权教学例中，六个通过只有 85.7%。要跨过 95%，当前七个情景必须全部通过。"
        "这属于给定情景的样本覆盖率，未来实际覆盖率取决于情景代表性。"
    )

    return datasets, {"raw_rows": row_count, "unique_keywords": len(keywords), "invalid_keywords": len(invalid),
            "category_counts": {GROUPS[key]: len(items) for key, items in groups.items()},
            "median_cost": median_cost, "median_allocated_registrations": median_reg,
            "total_registrations": reg_total, "total_keyword_views": view_total, "day_groups": day_groups,
            "historical_pair": pair, "window_spend": [round(sum(values), 2) for _, values in history],
            "sheet1_spend": round(sum(values[2] for values in series.values()) / 100, 2),
            "sheet3_spend": round(sum(values[0] for values in keywords.values()) / 100, 2)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scene-map", type=Path, required=True)
    parser.add_argument("--workbook", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    deck = json.loads(args.scene_map.read_text(encoding="utf-8"))
    deck.pop("s2_checkpoints", None)
    datasets, facts = revise(deck, args.workbook)
    deck["analysis_only"] = True
    normalized = {**deck, "parts": _normalize_parts(deck)}
    source_facts = {"_evidence": datasets}
    resolve_chart_data(source_facts, normalized)
    pages = _render_htmls(normalized)
    args.out.mkdir(parents=True, exist_ok=True)
    for page in pages:
        (args.out / page["file"]).write_text(page["html"], encoding="utf-8")
    (args.out / "scene_map.json").write_text(json.dumps(deck, ensure_ascii=False, indent=2), encoding="utf-8")
    (args.out / "facts.json").write_text(json.dumps(source_facts, ensure_ascii=False, indent=2), encoding="utf-8")
    report = {"workbook_sha256": _sha256(args.workbook), "scene_map_sha256": _sha256(args.scene_map),
              "calendar_source": CALENDAR, **facts}
    (args.out / "evidence.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"pages": len(pages), **report}, ensure_ascii=False))


if __name__ == "__main__":
    main()
