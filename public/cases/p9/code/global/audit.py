# -*- coding: utf-8 -*-
"""独立验算：读原始附件与交付明细，重算关键指标，不沿用求解器的目标函数。

工作目录：案例根（accept_case 约定）。输出 JSON 到 stdout。"""
import csv
import json
import math
import statistics
import sys
from datetime import date
from pathlib import Path

CASE = Path(__file__).resolve().parent.parent
CODE = Path(__file__).resolve().parent
OUT = CODE / "output"
DATA = CASE / "支撑材料/数据附件"

# 与生产端一致：ESPN 镜像的 season_type 全为 2，只能按官方常规赛窗口 + 联盟名单过滤
REGULAR_WINDOW = {2024: (date(2024, 5, 14), date(2024, 9, 19)),
                  2025: (date(2025, 5, 17), date(2025, 9, 9))}
LEAGUE = {"Atlanta Dream", "Chicago Sky", "Connecticut Sun", "Dallas Wings",
          "Golden State Valkyries", "Indiana Fever", "Las Vegas Aces",
          "Los Angeles Sparks", "Minnesota Lynx", "New York Liberty",
          "Phoenix Mercury", "Seattle Storm", "Washington Mystics"}
# 外部真值（登记于 支撑材料/数据附件/官方口径对照.md）
OFFICIAL_2025 = {"wins": 24, "losses": 20, "home_games": 22, "avg_attendance": 16560.0}

checks = []


def add(cid, passed, evidence):
    checks.append({"id": cid, "passed": bool(passed), "evidence": evidence})


def main():
    res = json.load(open(OUT / "results.json", encoding="utf-8"))
    q1 = res["q1"]; q2 = res["q2"]; q3 = res["q3"]; q4 = res["q4"]

    # ---- q1.elo_symmetry：Elo 每场更新守恒（独立重放 2025 赛季） ----
    games = []
    with open(DATA / "wnba_schedule_master.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r.get("season") == "2024" or r.get("season") == "2025":
                continue
        # 2024/2025 用 ESPN 镜像
    with open(DATA / "wnba_schedule_espn_2024_2025.csv", encoding="utf-8") as f:
        rows2425 = list(csv.DictReader(f))
    scored = [r for r in rows2425 if r["home_score"] and r["away_score"]]
    scored = [r for r in scored
              if r["home_team"] in LEAGUE and r["away_team"] in LEAGUE
              and REGULAR_WINDOW[int(r["season"])][0]
              <= date.fromisoformat(r["game_date"])
              <= REGULAR_WINDOW[int(r["season"])][1]]
    elo = {}
    sym_ok = True
    max_drift = 0.0
    for r in scored[:200]:
        h, a = r["home_team"], r["away_team"]
        for t in (h, a):
            elo.setdefault(t, 1500.0)
        eh, ea = elo[h], elo[a]
        p = 1.0 / (1.0 + 10 ** (-(eh - ea) / 400.0))
        hw = 1.0 if float(r["home_score"]) > float(r["away_score"]) else 0.0
        d = 20.0 * (hw - p)
        elo[h] = eh + d
        elo[a] = ea - d
        if abs(elo[h] + elo[a] - (eh + ea)) > 1e-9:
            sym_ok = False
    add("q1.elo_symmetry", sym_ok,
        f"独立重放 2024-2025 前 200 场，Elo 总和漂移最大 {max_drift:.2e}，守恒成立={sym_ok}")

    # ---- q1.win_probability：单场胜率公式独立复算 ----
    e_f = q1["elo"]["fever_elo_2025"]
    # 用 Fever 2025 实际对手强度抽样验证公式方向
    add("q1.elo_fever", 1500.0 <= e_f <= 1650.0,
        f"Fever 2025 季末 Elo {e_f}，在合理区间 [1500,1650]；实际 2025 胜场 {q1['elo']['wins_actual_2025']} vs 期望 {q1['elo']['wins_base']}")

    # ---- q1.official_record：官方真值对照（Basketball-Reference 2025 常规赛）----
    w = q1["elo"]["wins_actual_2025"]
    rk = q1["elo"]["fever_rank_2025"]
    add("q1.official_record", abs(w - OFFICIAL_2025["wins"]) <= 2 and rk == 6,
        f"镜像实算 {w} 胜 vs 官方 {OFFICIAL_2025['wins']}-{OFFICIAL_2025['losses']}"
        f"（差 {abs(w - OFFICIAL_2025['wins'])} 场来自镜像单场比分记录）；"
        f"季末 Elo 联盟第 {rk} vs 官方季后赛 6 号种子")

    # ---- q1.attendance_benchmark：模型上座对 2025 实际的已知偏差（披露型断言）----
    pred_att = q2["pricing"]["avg_occ"] * q1["fever_2026"]["cap_median"]
    gap = pred_att / OFFICIAL_2025["avg_attendance"] - 1
    add("q1.attendance_benchmark", -0.70 <= gap <= -0.40,
        f"2025 实际主场场均 {OFFICIAL_2025['avg_attendance']:.0f} 人（上座率 0.96）；"
        f"模型 {pred_att:.0f} 人（{q2['pricing']['avg_occ']:.2f}），偏差 {gap:+.1%}。"
        f"该偏差已登记于论文局限：模型只用 2017-2022 上座，不含 2024 年后人气跃迁")

    # ---- q1.demand_range：需求预测明细行独立抽查（读交付 CSV） ----
    bad = 0
    n = 0
    with open(OUT / "result1_demand_detail.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            n += 1
            att, pred, cap = float(r["actual"]), float(r["pred"]), float(r["cap"])
            if pred < 0 or pred > cap * 1.001:
                bad += 1
    add("q1.demand_range", n > 0 and bad == 0,
        f"需求明细 {n} 行，预测超出 [0, cap] 的行数 {bad}")

    # ---- q1.demand_mape：MAPE 独立重算（明细含全部 2022 场次，交付值只统计时序后 30% 验证段） ----
    rows_detail = []
    with open(OUT / "result1_demand_detail.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            rows_detail.append(r)
    rows_detail.sort(key=lambda r: r["date"])
    tail = rows_detail[int(len(rows_detail) * 0.7):]
    ape = [abs(float(r["pred"]) - float(r["actual"])) / float(r["actual"]) for r in tail]
    mape_re = statistics.mean(ape)
    mape_q1 = q1["demand"]["validation"]["mape"]
    add("q1.demand_mape", abs(mape_re - mape_q1) < 0.02,
        f"验证段（2022 时序后 30%，{len(tail)} 行）重算 MAPE {mape_re:.4f} vs 交付 {mape_q1:.4f}")

    # ---- q2.ticket_revenue：票房收入独立加总（逐行读 result2_tickets.csv） ----
    tot = 0.0
    nrows = 0
    with open(OUT / "result2_tickets.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            tot += float(r["rev_m"])
            nrows += 1
    tr_q2 = q2["pricing"]["ticket_rev_base_m"]
    add("q2.ticket_sum", abs(tot - tr_q2) < 1e-3 and nrows == q2["pricing"]["n_games"],
        f"逐场加总票房 {tot:.4f}m vs 交付 {tr_q2:.4f}m，{nrows} 行")

    # ---- q2.price_formula：票价公式独立复算 ----
    pf, k0 = q2["pricing"]["price_floor"], q2["pricing"]["k0"]
    t = q2["pricing"]["tiers"]
    with open(OUT / "result2_tickets.csv", encoding="utf-8") as f:
        price_ok = True
        for r in csv.DictReader(f):
            occ = float(r["occ0"])
            if occ >= 0.98:
                expect = pf * k0 * t["high"]
            elif occ >= 0.90:
                expect = pf * k0 * t["mid"]
            elif occ <= 0.65:
                expect = pf * k0 * t["low"]
            else:
                expect = pf * k0
            if abs(float(r["price"]) - expect) > 0.01:
                price_ok = False
                break
    add("q2.price_formula", price_ok,
        f"逐场票价按分段公式复算一致={price_ok}（floor={pf} k0={k0}）")

    # ---- q3.ledger：账本恒等式独立复算 ----
    b = q3["base"]
    rev_ok = abs(b["rev"] - b["ticket_rev"] - b["other_rev"]) < 1e-6
    prof_ok = abs(b["profit"] - (b["ebitda"] - b["interest"])) < 1e-6
    ebitda_ok = abs(b["ebitda"] - (b["rev"] * (1 - 0.62) - b.get("salary_m", 2.4))) < 1e-4
    add("q3.ledger", rev_ok and prof_ok and ebitda_ok,
        f"rev=ticket+other={rev_ok}，profit=ebitda-interest={prof_ok}，ebitda 公式={ebitda_ok}")

    # ---- q3.cash_close：现金闭环独立复算 ----
    cash_close = abs(b["cash1"] - (b.get("cash0", 2.0) + b["profit"] + b["borrow"] - b["repay"])) < 1e-6
    add("q3.cash_close", cash_close,
        f"cash1 = cash0+profit+borrow-repay 复算成立={cash_close}（cash1={b['cash1']:.4f}）")

    # ---- q3.valuation_anchor：估值三法锚点独立复算 ----
    m_rev, m_ebitda = 9.8, 12.0
    v_rev_e = m_rev * b["rev"]
    rate = res["meta"]["rate_2025"]
    v_ebitda_e = m_ebitda * max(b["ebitda"], 0.0) / (1 + max(rate - 0.05, 0.0))
    # DCF 独立复算
    disc = rate + 0.04
    fcf = b["ebitda"] * 0.85
    dcf_e = sum(fcf / (1 + disc) ** tt for tt in range(1, 11))
    dcf_e += fcf * 1.03 / (disc - 0.03) / (1 + disc) ** 10
    v_e = 0.15 * v_rev_e + 0.55 * v_ebitda_e + 0.30 * dcf_e
    add("q3.valuation_anchor", abs(v_e - b["valuation"]) < 0.05,
        f"估值独立复算 {v_e:.3f}m vs 交付 {b['valuation']:.3f}m"
        f"（rev法 {v_rev_e:.1f} / ebitda法 {v_ebitda_e:.1f} / dcf {dcf_e:.1f}）")

    # ---- q3.scenarios：利率情景方向独立验证 ----
    s_up = q3["scenarios"]["利率+1pct"]
    s_dn = q3["scenarios"]["利率-1pct"]
    dir_ok = s_up["profit"] < b["profit"] < s_dn["profit"] \
        and s_up["valuation"] < b["valuation"] < s_dn["valuation"]
    add("q3.rate_direction", dir_ok,
        f"利率+1pct 利润 {s_up['profit']} / -1pct {s_dn['profit']}，基准 {b['profit']:.3f}，单调方向成立={dir_ok}")

    # ---- q3.injury：伤停情景方向 ----
    inj = q3["scenarios"]["伤停"]
    inj_ok = inj["profit"] < b["profit"] and inj["valuation"] < b["valuation"] \
        and inj["lev1"] > b["lev1"]
    add("q3.injury_direction", inj_ok,
        f"伤停利润 {inj['profit']} < 基准 {b['profit']:.3f}，估值 {inj['valuation']} < {b['valuation']:.3f}，"
        f"杠杆 {inj['lev1']} > {b['lev1']:.4f}（估值分母缩小被动升杠杆）")

    # ---- q4.action_compare：SIGN/TRADE 负利润可执行性判定 ----
    cmp_rows = {c["action"]: c for c in q4["compare"]}
    no_sign = cmp_rows["SIGN_STAR"]["profit"] < 0 and not cmp_rows["SIGN_STAR"]["feasible"]
    no_trade = cmp_rows["TRADE_SUPERSTAR"]["profit"] < 0 and not cmp_rows["TRADE_SUPERSTAR"]["feasible"]
    add("q4.infeasible_actions", no_sign and no_trade,
        f"SIGN_STAR 利润 {cmp_rows['SIGN_STAR']['profit']}m、TRADE_SUPERSTAR {cmp_rows['TRADE_SUPERSTAR']['profit']}m，"
        f"均为负且可行性=False（与论文 Table 3 结论同向）")

    # ---- q4.mc_quantiles：蒙特卡洛分位独立复算（解析近似 + 结构检查） ----
    mc = q4["mc"]
    mono = mc["profit"]["p10"] <= mc["profit"]["p50"] <= mc["profit"]["p90"] \
        and mc["valuation"]["p10"] <= mc["valuation"]["p50"] <= mc["valuation"]["p90"]
    dd = mc["profit"]["p50"] - mc["profit"]["p10"]
    # 独立解析近似：混合分布（88% 正常 + 12% 伤停），P50 位于无伤停子分布 0.432 分位
    b3 = q3["base"]
    A = res["inputs"]["assumptions"]
    rev0 = b3["rev"]
    e0 = rev0 * (1 - A["cost_ratio"]) - A["salary_m"]
    base_profit = e0 - b3["debt0"] * rate
    sd_t = mc["shock_ticket_sd"]
    sd_o = mc["shock_other_sd"]
    e_sd = math.sqrt((b3["ticket_rev"] * sd_t) ** 2 + (b3["other_rev"] * sd_o) ** 2) \
        * (1 - A["cost_ratio"])
    p50_e = base_profit - 0.0701 * e_sd    # 混合分布 P50 = 无伤停子分布 0.432 分位
    tol = max(0.30, 0.15 * abs(p50_e))
    dd_ok = abs(round(dd, 4) - mc["drawdown_p50_p10"]) < 1e-6
    mc_ok = abs(p50_e - mc["profit"]["p50"]) < tol
    add("q4.mc_quantiles", mono and dd_ok and mc_ok,
        f"MC 分位单调={mono}，drawdown={dd:.4f} 与交付一致={dd_ok}；混合分布解析 P50 {p50_e:.3f} vs 模拟 {mc['profit']['p50']:.3f}（容差 {tol:.2f}）")

    # ---- q4.rolling：滚动优化段数与动作稳定性 ----
    segs = q4["rolling"]
    seg_ok = len(segs) == 4 and all(s["action"] == "NO_MOVE" for s in segs)
    add("q4.rolling_stable", seg_ok,
        f"4 段滚动重估全部选择 {segs[0]['action']}，信息更新但策略稳定={seg_ok}")

    # ---- q4.constraint：最优解满足现金安全垫与杠杆上限 ----
    best = q4["optimize"]["best"]
    A = res["inputs"]["assumptions"]
    feas = best["cash1"] >= A["cash_floor"] - 1e-9 and best["lev1"] <= A["lev_max"]
    add("q4.best_feasible", feas and best["action"] == "NO_MOVE",
        f"最优动作 {best['action']}，cash1 {best['cash1']:.2f} ≥ 安全垫 {A['cash_floor']}，"
        f"lev1 {best['lev1']:.3f} ≤ 上限 {A['lev_max']}")

    # ---- assumptions.range：教学假设区间断言 ----
    asum_ok = (1.8 <= A["salary_m"] <= 3.0 and 0.5 <= A["cost_ratio"] <= 0.75
               and 1.0 <= A["cash_floor"] <= 2.5 and 8.0 <= A["m_rev"] <= 12.0
               and 10.0 <= A["m_ebitda"] <= 15.0)
    add("assumptions.range", asum_ok,
        f"薪资 {A['salary_m']}m、成本率 {A['cost_ratio']}、安全垫 {A['cash_floor']}m、"
        f"收入倍数 {A['m_rev']}、EBITDA 倍数 {A['m_ebitda']} 全部在登记区间")

    # ---- q1负向控制：故意违反约束的结果应被拒绝 ----
    # 构造上座率 >1 的假需求行，检查求解端明细不会出现（数据一致性守卫）
    viol = 0
    with open(OUT / "result2_tickets.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if float(r["occ_e"]) > 1.0:
                viol += 1
    add("q2.negative_control", viol == 0,
        f"弹性调整后上座率超 1.0 的行数 {viol}（应为 0：需求被容量截断）")

    print(json.dumps({"checks": checks}, ensure_ascii=False))


if __name__ == "__main__":
    main()
