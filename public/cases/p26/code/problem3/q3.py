#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题三：磨损与已知信息是否一致，以及年代估计有多可靠。

三件事分开做：① 用历史年代与日常人口给出"应有通行量"的区间，与实测反演值比对；
② 反过来用实测通行量与日常人口把年代反解成后验区间；③ 逐级比对，看偏差集中在哪几级。
一致性检验的结论必须能指出"差多少"，而不是只给"通过/不通过"。
"""
import math

import common as C
import q1

SEED = 20250308
MC_RUNS = 3000


def predicted_passages():
    """历史年代 × 日常人口 × 365：这是"文献允许的最大通行量"而不是真值。"""
    age_low, age_high = C.age_low(), C.age_high()
    pop = C.POP
    low = pop["low"] * age_low * 365.0
    high = pop["high"] * age_high * 365.0
    mid = pop["mid"] * C.age_mid() * 365.0
    return {"low": low, "high": high, "mid": mid,
            "age_low": age_low, "age_high": age_high,
            "pop_low": pop["low"], "pop_high": pop["high"]}


def consistency(observed, predicted):
    """区间重叠度与点估计比值。重叠为空即判定不一致，需要另找解释。"""
    ov = min(observed["high"], predicted["high"]) - max(observed["low"], predicted["low"])
    span = max(observed["high"], predicted["high"]) - min(observed["low"], predicted["low"])
    return {
        "overlap_m3": ov,
        "overlap_ratio": max(0.0, ov) / span if span > 0 else 0.0,
        "ratio": observed["median"] / predicted["mid"],
        "consistent": ov > 0,
    }


def age_posterior(observed, rel_sd=None):
    """T = N / (365 f)。N 与 f 都是区间量，所以年代只能给区间。

    rel_sd 给定时用它替代由问题一区间反推出的离散度，用于考察"材料被独立确认"
    之后的年代收窄幅度。
    """
    rng = C.rng(SEED)
    pop = C.POP
    if rel_sd is None:
        rel_sd = max(observed["high"] - observed["low"], 1.0) / (3.92 * observed["median"])
    draws = []
    for _ in range(MC_RUNS):
        n_value = C.lognorm(rng, observed["median"], rel_sd)
        f_value = rng.uniform(pop["low"], pop["high"])
        draws.append(n_value / (365.0 * f_value))
    return {
        "median": C.percentile(draws, 0.5),
        "low": C.percentile(draws, 0.025),
        "high": C.percentile(draws, 0.975),
        "draws": draws,
    }


def reliability(age_post):
    """可靠度定义：后验 95% 区间与历史区间的重叠长度 ÷ 历史区间长度。

    这个指标只说明"磨损证据支持多大一段历史区间"，不衡量历史记录本身是否可靠，
    也不把两者混成一个"正确率"。
    """
    low, high = C.age_low(), C.age_high()
    ov = min(age_post["high"], high) - max(age_post["low"], low)
    width_ratio = (age_post["high"] - age_post["low"]) / (high - low)
    covering = sum(1 for v in age_post["draws"] if low <= v <= high) / len(age_post["draws"])
    return {
        "overlap_years": max(0.0, ov),
        "overlap_pct": 100.0 * max(0.0, ov) / (high - low),
        "width_ratio": width_ratio,
        "covering_pct": 100.0 * covering,
        "historical_low": low,
        "historical_high": high,
    }


def per_step_deviation(steps, observed):
    """逐级观察值与"均匀暴露"预期的偏离。

    首末级天然更高，因此这里不判对错，只把偏离按级列出来，交给问题四做修复识别。
    """
    vp = observed["v_passage_m3"]
    expected = observed["median"] * vp
    rows = []
    for item in steps:
        ratio = item["volume_m3"] / expected
        rows.append({"step": item["step"], "ratio": ratio,
                     "volume_L": item["volume_m3"] * 1000.0})
    return rows


def solve():
    steps = C.analyze_steps()
    q1_out = q1.solve()
    observed = {
        "median": q1_out["passages"]["median"],
        "low": q1_out["passages"]["low"],
        "high": q1_out["passages"]["high"],
        "v_passage_m3": q1_out["v_passage_m3"],
    }
    predicted = predicted_passages()
    check = consistency(observed, predicted)
    age_post = age_posterior(observed)
    rel = reliability(age_post)
    age_narrow = age_posterior(observed, rel_sd=0.12)
    rel_narrow = reliability(age_narrow)
    dev = per_step_deviation(steps, observed)

    rows = [
        ["实测累计通行次数", "%.3e" % observed["median"], "%.3e" % observed["low"],
         "%.3e" % observed["high"], "本次反演（问题一）", "—"],
        ["文献允许的通行次数", "%.3e" % predicted["mid"], "%.3e" % predicted["low"],
         "%.3e" % predicted["high"], "年代 %d–%d a × 日均 %d–%d 人"
         % (predicted["age_low"], predicted["age_high"], predicted["pop_low"], predicted["pop_high"]),
         "区间"],
        ["两区间重叠度", "%.1f%%" % (check["overlap_ratio"] * 100), "—", "—",
         "以并集为分母", "一致" if check["consistent"] else "不一致"],
        ["点估计比值", "%.3f" % check["ratio"], "—", "—", "实测中值 ÷ 文献中值",
         "吻合" if 0.7 <= check["ratio"] <= 1.4 else "偏离"],
        ["年代后验区间", "%.0f 年" % age_post["median"], "%.0f 年" % age_post["low"],
         "%.0f 年" % age_post["high"], "T = N /(365 f)", "区间宽度为中值的 %.0f%%"
         % (100.0 * (age_post["high"] - age_post["low"]) / age_post["median"])],
        ["与历史区间重叠", "%.0f 年" % rel["overlap_years"], "—", "—",
         "历史 %d–%d a" % (rel["historical_low"], rel["historical_high"]),
         "覆盖后验样本的 %.0f%%" % rel["covering_pct"]],
        ["材料确认后的年代", "%.0f 年" % age_narrow["median"], "%.0f 年" % age_narrow["low"],
         "%.0f 年" % age_narrow["high"], "磨损系数离散度按 12% 计",
         "覆盖历史区间 %.0f%%" % rel_narrow["covering_pct"]],
    ]
    for item in dev:
        rows.append(["第 %d 级体积比" % item["step"], "%.3f" % item["ratio"], "—", "—",
                     "以问题一累计次数为分母", "偏高" if item["ratio"] > 1.15 else
                     ("偏低" if item["ratio"] < 0.85 else "相符")])

    C.write_csv("result3_consistency.csv",
                ["检验项", "点估计", "下界", "上界", "参照来源", "判定"],
                rows)

    return {
        "observed_passages": {k: observed[k] for k in ("median", "low", "high")},
        "predicted_passages": predicted,
        "overlap_pct": check["overlap_ratio"] * 100.0,
        "ratio": check["ratio"],
        "consistent": check["consistent"],
        "age_median": age_post["median"],
        "age_low": age_post["low"],
        "age_high": age_post["high"],
        "age_width_ratio": rel["width_ratio"],
        "age_width_over_median": (age_post["high"] - age_post["low"]) / age_post["median"],
        "age_cover_pct": rel["covering_pct"],
        "age_narrow_median": age_narrow["median"],
        "age_narrow_low": age_narrow["low"],
        "age_narrow_high": age_narrow["high"],
        "age_narrow_cover_pct": rel_narrow["covering_pct"],
        "historical_overlap_pct": rel["overlap_pct"],
        "historical_low": rel["historical_low"],
        "historical_high": rel["historical_high"],
        "deviation": [{"step": d["step"], "ratio": d["ratio"]} for d in dev],
        "deficit_steps": [d["step"] for d in dev if d["ratio"] < 0.85],
    }


if __name__ == "__main__":
    out = solve()
    print("实测 %.3e 人次 vs 文献允许 %.3e–%.3e，重叠 %.1f%%，比值 %.3f"
          % (out["observed_passages"]["median"], out["predicted_passages"]["low"],
             out["predicted_passages"]["high"], out["overlap_pct"], out["ratio"]))
    print("年代后验 %.0f 年（%.0f–%.0f），覆盖历史区间 %.0f%%"
          % (out["age_median"], out["age_low"], out["age_high"], out["age_cover_pct"]))
    print("材料确认后 %.0f 年（%.0f–%.0f），覆盖 %.0f%%"
          % (out["age_narrow_median"], out["age_narrow_low"], out["age_narrow_high"],
             out["age_narrow_cover_pct"]))
    print("体积明显偏低的级", out["deficit_steps"])
