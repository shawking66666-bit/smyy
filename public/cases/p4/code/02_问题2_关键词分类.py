# -*- coding: utf-8 -*-
"""
2026 高教社杯数学建模 E 题 —— SEM 广告投放策略
第 2 份（问题 2：关键词五分类）

依据「投入成本（消费额）」与「效益（点击量，并按跳出率做质量调整）」两个维度，
对附件1 Sheet3 中的每个关键词进行五分类：
    黄金词 = 低成本 & 高效益
    重点词 = 高成本 & 高效益
    潜力词 = 低成本 & 低效益
    问题词 = 高成本 & 低效益
    无效词 = 无成本 & 无效益（消费额=0 且 点击量=0）

分类阈值采用「有效关键词（cost>0）的成本中位数」与「效益中位数」二分。
详细结果写入 result2.xlsx（沿用附件2模板表头）。
"""

import os
import openpyxl
from collections import defaultdict, Counter

import sem_clean as sc

OUT = sc.OUT
TEMPLATE = os.path.join(sc.TEMPLATES, "result2.xlsx")


def classify(s3):
    """返回每个关键词记录的分类结果列表。"""
    active = [r for r in s3 if (r["cost"] or 0) > 0]   # 有效关键词
    # 效益：点击量为主，乘以 (1-跳出率) 做质量调整；跳出率缺失时按 1 处理
    for r in active:
        b = r["bounce"] if r["bounce"] is not None else 0.0
        r["benefit"] = (r["clicks"] or 0) * (1.0 - b)
    cost_med = sc.median([r["cost"] for r in active])
    ben_med = sc.median([r["benefit"] for r in active])

    results = []
    for r in s3:
        cost = r["cost"] or 0
        if cost == 0:
            cat = "无效词"
        else:
            b = r["bounce"] if r["bounce"] is not None else 0.0
            ben = (r["clicks"] or 0) * (1.0 - b)
            low_cost = cost <= cost_med
            low_ben = ben <= ben_med
            if low_cost and not low_ben:
                cat = "黄金词"
            elif (not low_cost) and (not low_ben):
                cat = "重点词"
            elif low_cost and low_ben:
                cat = "潜力词"
            else:
                cat = "问题词"
        results.append({**r, "category": cat})
    return results, cost_med, ben_med


def write_result2(results):
    # 表头沿用模板
    wb_t = openpyxl.load_workbook(TEMPLATE, data_only=True)
    header = [c.value for c in wb_t[wb_t.sheetnames[0]][1]]
    wb_t.close()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws.append(header)  # ['方案ID','推广单元','序号','黄金词','重点词','潜力词','问题词','无效词']
    cat_cols = {"黄金词": 3, "重点词": 4, "潜力词": 5, "问题词": 6, "无效词": 7}
    for r in results:
        row = [r["scheme"], r["unit"], r["seq"], None, None, None, None, None]
        row[cat_cols[r["category"]]] = r["kw"]
        ws.append(row)
    out = os.path.join(OUT, "result2.xlsx")
    wb.save(out)
    return out


def summarize(results):
    # 整体汇总
    cnt = Counter(r["category"] for r in results)
    cost_sum = defaultdict(float)
    for r in results:
        cost_sum[r["category"]] += (r["cost"] or 0)
    summary = []
    for cat in ["黄金词", "重点词", "潜力词", "问题词", "无效词"]:
        kw_list = [r for r in results if r["category"] == cat]
        summary.append({
            "类别": cat,
            "关键词数": len(kw_list),
            "合计消费额": round(sum(r["cost"] or 0 for r in kw_list), 2),
            "合计点击量": sum(r["clicks"] or 0 for r in kw_list),
            "平均消费额": round(sc.mean([r["cost"] for r in kw_list]), 2),
        })
    sc.save_csv("问题2_分类汇总.csv",
                ["类别", "关键词数", "合计消费额", "合计点击量", "平均消费额"], summary)
    return cnt, cost_sum, summary


def main():
    s1, s2, s3, log = sc.load_clean()
    results, cost_med, ben_med = classify(s3)
    out = write_result2(results)
    cnt, cost_sum, summary = summarize(results)

    print("[问题2] 分类阈值 成本中位数=%.2f  效益中位数=%.2f" % (cost_med, ben_med))
    print("[问题2] 各类别数量：", dict(cnt))
    print("[问题2] 各类别合计消费额：", {k: round(v, 2) for k, v in cost_sum.items()})
    print("[问题2] 已写出", out, "（共 %d 行关键词）" % len(results))
    return results


if __name__ == "__main__":
    main()
