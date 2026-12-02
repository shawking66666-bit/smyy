#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""公共层：任务级暴露分解、扩散曲线、就业与工资路径、课程配方、容量配置与统计工具。

四问共用本文件；分问脚本只做编排，不重复实现公式。
"""
import csv
import json
import math

import case_config as cfg

PARAM_FILE = "题面参数.json"
PARAMS = None


# ---------------- 读写 ----------------

def params():
    global PARAMS
    if PARAMS is None:
        path = cfg.attachment_path(PARAM_FILE)
        PARAMS = json.loads(path.read_text(encoding="utf-8"))
    return PARAMS


def write_json(name, payload):
    path = cfg.result_path(name)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def write_csv(name, header, rows):
    path = cfg.result_path(name)
    with open(path, "w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(rows)
    return path


def f(value, digits=4):
    """定长小数，保证 CSV 每次复跑逐字节一致。"""
    text = "%.*f" % (digits, value)
    return "0" + text[2:] if text.startswith("-0.") and float(text) == 0 else text


# ---------------- 扩散与任务分解 ----------------

def rollout(year):
    """生成式 AI 任务能力在企业内落地的扩散曲线。"""
    r = params()["rollout"]
    return r["a_max"] / (1.0 + math.exp(-r["k"] * (year - r["t_mid"])))


def task_aggregate(occ):
    """把任务表压成三个总量：替代份额、增强份额、加权增强弹性。"""
    phi_raw = sum(t["w"] * t["E"] * t["sigma"] for t in occ["tasks"])
    alpha_raw = sum(t["w"] * t["E"] * (1.0 - t["sigma"]) for t in occ["tasks"])
    gain = sum(t["w"] * t["E"] * (1.0 - t["sigma"]) * t["gamma"] for t in occ["tasks"])
    gamma = gain / alpha_raw if alpha_raw else 0.0
    return {"phi_raw": phi_raw, "alpha_raw": alpha_raw, "gamma": gamma,
            "exposure": sum(t["w"] * t["E"] for t in occ["tasks"])}


def labour_requirement(phi, alpha, gamma):
    """单位产出的劳动需求：被替代部分不再需要人，被增强部分人均产出提高。"""
    return (1.0 - phi) / (1.0 + gamma * alpha)


def simulate(occ, start=None, end=None):
    """逐年给出替代、增强、成本、就业、工资与溢价。"""
    roll = params()["rollout"]
    start = start or roll["year_start"]
    end = end or roll["year_end"]
    agg = task_aggregate(occ)
    supply = params()["wage"]["supply_elasticity"]
    keep = params()["wage"]["premium_retention"]
    rows = []
    for year in range(start, end + 1):
        a = rollout(year)
        phi = a * agg["phi_raw"]
        alpha = a * agg["alpha_raw"]
        labour = labour_requirement(phi, alpha, agg["gamma"])
        saving = 1.0 - labour
        dln = -phi + occ["eta"] * saving + occ["nu"] * (phi + alpha)
        rows.append({
            "year": year, "a": a, "phi": phi, "alpha": alpha,
            "saving": saving, "dln": dln,
            "wage": dln / supply,
            "premium": keep * agg["gamma"] * alpha,
        })
    base = rows[0]
    for row in rows:
        row["emp_index"] = math.exp(row["dln"] - base["dln"])
        row["wage_index"] = math.exp(row["wage"] - base["wage"])
    return agg, rows


def critical_eta(occ, final):
    """净就业归零所需的需求弹性：实际弹性高于它才扩张。"""
    using = final["phi"] - occ["nu"] * (final["phi"] + final["alpha"])
    return using / final["saving"] if final["saving"] else float("inf")


def verdict(dln):
    if dln > 0.02:
        return "扩张"
    if dln < -0.02:
        return "收缩"
    return "持平"


# ---------------- 课程配方 ----------------

def theta(career, agg, final):
    """四类能力在劳动力市场上的权重。越暴露，工具与批判越值钱；增强越大，判断越值钱。"""
    phi, alpha = final["phi"], final["alpha"]
    return {
        "core": 1.0,
        "tool": 0.55 + 1.5 * (phi + alpha),
        "judge": 0.40 + 1.8 * agg["gamma"] * alpha,
        "crit": 0.15 + 1.2 * phi,
    }


def allocation_value(split, th, tau, risk_base, phi, omega):
    """课时分配的能力现值：边际递减的饱和曲线，减去 AI 依赖风险。"""
    total = sum(th[k] * (1.0 - math.exp(-split[k] / tau[k])) for k in th)
    hours = sum(split.values())
    risk = risk_base * (split["tool"] / hours) * (1.0 - split["crit"] / hours) * phi if hours else 0.0
    return total - omega * risk, risk


def solve_allocation(inst, th, tau, risk_base, phi, omega, step=0.02):
    """在总学时与上下限内枚举（三维网格后局部细化），不假设目标可分离。"""
    hours = inst["hours"]
    lo = {"core": inst["core_floor"], "tool": 0.0, "judge": 0.0, "crit": inst["crit_floor"]}
    hi = {"core": 0.75, "tool": inst["tool_cap"], "judge": 0.65, "crit": 0.35}
    grid = [i * step for i in range(int(1.0 / step) + 1)]

    def evaluate(share):
        split = {k: share[k] * hours for k in share}
        within = all(lo[k] - 1e-12 <= share[k] <= hi[k] + 1e-12 for k in share)
        if not within:
            return None
        return allocation_value(split, th, tau, risk_base, phi, omega)

    best = None
    for core in grid:
        for tool in grid:
            remain = 1.0 - core - tool
            if remain < 0:
                continue
            for judge in grid:
                crit = remain - judge
                if crit < 0:
                    break
                share = {"core": core, "tool": tool, "judge": judge, "crit": crit}
                scored = evaluate(share)
                if scored and (best is None or scored[0] > best[0][0] + 1e-15):
                    best = (scored, share)
    if best is None:
        raise ValueError("没有可行配方：" + inst["id"])
    value, risk = best[0]
    share = dict(best[1])
    # 在最优格子附近按 0.002 细化，避免网格步长把结论锁死
    for _ in range(3):
        improved = False
        for key in ("core", "tool", "judge", "crit"):
            for delta in (-0.01, -0.005, -0.002, 0.002, 0.005, 0.01):
                trial = dict(share)
                trial[key] = share[key] + delta
                trial["crit"] = 1.0 - trial["core"] - trial["tool"] - trial["judge"]
                scored = evaluate(trial)
                if scored and scored[0] > value + 1e-12:
                    share, value, risk, improved = trial, scored[0], scored[1], True
        if not improved:
            break
    return {"share": share, "split": {k: share[k] * hours for k in share},
            "value": value, "risk": risk}


def used_share(share, hours):
    return {k: share[k] * hours for k in share}


# ---------------- 容量配置 ----------------

def cosine(left, right):
    dot = sum(a * b for a, b in zip(left, right))
    norm = math.sqrt(sum(a * a for a in left)) * math.sqrt(sum(b * b for b in right))
    return dot / norm if norm else 0.0


def programme_value(program, flagship_sim, emp_index, wage_index, outside):
    """每名毕业生相对「不上这个专业」的就业价值倍数。"""
    transfer = 0.6 + 0.4 * flagship_sim
    return emp_index * wage_index * transfer / outside


def seat_marginal(value, absorb, mismatch, seats):
    """多招一席的净社会价值：对口就业收益减未对口就业的损失，随规模递减。"""
    return (value - 1.0 + mismatch) * math.exp(-seats / absorb) - mismatch


def matched_share(absorb, seats):
    """对口就业率：吸纳能力 A 下的饱和吸收量除以毕业生数。规模越小越接近 1。"""
    return (absorb / seats) * (1.0 - math.exp(-seats / absorb)) if seats else 0.0


def seat_plan(programs, values, capacity, floor, ceiling, mismatch):
    """从下限起逐席加点边际价值最高的专业，直到容量用尽或边际价值转负。"""
    plan = {p["id"]: floor[p["id"]] for p in programs}

    def marginal(pid):
        return seat_marginal(values[pid], next(p for p in programs if p["id"] == pid)["absorb"],
                             mismatch, plan[pid])

    room = capacity - sum(plan.values())
    while room > 0:
        candidates = [pid for pid in plan if plan[pid] < ceiling[pid] - 1e-9]
        if not candidates:
            break
        pick = max(candidates, key=lambda pid: (marginal(pid), pid))
        if marginal(pick) <= 0:
            break
        plan[pick] += 1
        room -= 1
    return plan


# ---------------- 统计 ----------------

def spearman(pairs):
    """秩相关；同值按出现顺序定秩，本题无并列。"""
    def rank(values):
        order = sorted(range(len(values)), key=lambda i: values[i])
        out = [0] * len(values)
        for position, index in enumerate(order):
            out[index] = position
        return out

    n = len(pairs)
    rank_x = rank([p[0] for p in pairs])
    rank_y = rank([p[1] for p in pairs])
    mean = (n - 1) / 2.0
    num = sum((rank_x[i] - mean) * (rank_y[i] - mean) for i in range(n))
    den = math.sqrt(sum((r - mean) ** 2 for r in rank_x) * sum((r - mean) ** 2 for r in rank_y))
    return num / den if den else 0.0


def clamp(value, low, high):
    return max(low, min(high, value))

def spearman_perm_p(pairs, n_perm=20000, seed=2026):
    """秩相关的置换检验双尾 p 值；n=10 时解析近似不可靠，直接用置换分布。"""
    import random
    obs = spearman(pairs)
    ys = [p[1] for p in pairs]
    xs = [p[0] for p in pairs]
    rnd = random.Random(seed)
    hits = 0
    for _ in range(n_perm):
        rnd.shuffle(ys)
        if abs(spearman(list(zip(xs, ys)))) >= abs(obs) - 1e-12:
            hits += 1
    return obs, (hits + 1) / (n_perm + 1)
