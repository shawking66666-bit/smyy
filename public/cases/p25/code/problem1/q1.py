"""问题一：筛选与 PM2.5 浓度变化有关的因素并量化影响程度。

思路：先补齐附件缺失并做 IQR 截尾，再用 Pearson、Spearman 与固定种子置换检验
逐一考察 10 个候选因素与 PM2.5 的相关性；最后用标准化岭回归把「影响程度」
落到同一量纲的回归系数上，R² 说明整体解释力。
"""

from __future__ import annotations

import common as C


def degree(r):
    a = abs(r)
    if a >= 0.5:
        return "强"
    if a >= 0.3:
        return "中等"
    if a >= 0.1:
        return "弱"
    return "极弱"


def analyse():
    rows, stats = C.prepared_rows()
    n = len(rows)

    pm25 = [r["PM2.5"] for r in rows]

    yearly = {}
    for r in rows:
        y = r["date"][0]
        yearly.setdefault(y, []).append(r["PM2.5"])
    yearly_means = [{"year": str(y), "mean": round(C.mean(v), 2)}
                    for y, v in sorted(yearly.items())]

    factors = []
    for name in C.FACTORS:
        xs = [r[name] for r in rows]
        pr = C.pearson(xs, pm25)
        sp = C.spearman(xs, pm25)
        p = C.permutation_p(xs, pm25)
        factors.append({"name": name, "pearson": round(pr, 4),
                        "spearman": round(sp, 4), "p": round(p, 4)})

    # 标准化岭回归（全部 10 个候选），系数即同量纲影响程度
    xs = [[r[name] for name in C.FACTORS] for r in rows]
    model = C.ridge_fit(xs, pm25, lam=10.0)
    pred = model["predict"](xs)
    sse = sum((a - b) ** 2 for a, b in zip(pm25, pred))
    sst = sum((a - C.mean(pm25)) ** 2 for a in pm25)
    r2 = 1 - sse / sst

    selected = [f for f in factors if f["p"] < 0.01 and abs(f["spearman"]) >= 0.2]
    beta = {name: round(float(b), 4) for name, b in zip(C.FACTORS, model["beta"])}

    header = ["因素", "单位", "Pearson", "Spearman", "置换p值",
              "标准化回归系数", "相关程度", "是否入选", "影响方向"]
    rows_out = []
    for f in factors:
        name = f["name"]
        rows_out.append([name, C.FACTOR_UNITS[name], f["pearson"], f["spearman"], f["p"],
                         beta[name], degree(f["spearman"]),
                         "是" if f in selected else "否",
                         "正" if f["spearman"] >= 0 else "负"])
    C.write_csv(C.CFG.RESULT_DIR / "result1.csv", header, rows_out)

    top3 = sorted(selected, key=lambda f: -abs(f["spearman"]))[:3]
    return {
        "n_days": n,
        "date_range": stats["date_range"],
        "missing": stats["missing"],
        "filled": stats["filled"],
        "winsorized": stats["winsorized"],
        "factors": factors,
        "selected": [f["name"] for f in selected],
        "top3": [{"name": f["name"], "spearman": f["spearman"],
                  "beta": beta[f["name"]]} for f in top3],
        "ridge": {"lambda": 10.0, "r2": round(r2, 4),
                  "beta": beta},
        "yearly_pm25": yearly_means,
        "n_selected": len(selected),
    }


if __name__ == "__main__":
    r = analyse()
    print("n", r["n_days"], "selected", r["selected"], "top3", r["top3"], "r2", r["ridge"]["r2"])
