#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题三：招生规模与专业组合。

逐席配置：总容量受限时，把席位给「每席净社会价值」最高的专业；缩招腾出的席位按技能相似度转入相邻专业。
"""
import common as C


def programme_values(inst, skills, adjacent, outside, final):
    """每个专业的每席价值倍数，以及它与旗舰专业的技能相似度。"""
    flagship = inst["programs"][0]
    base = skills[flagship["id"]]
    values, sims = {}, {}
    for program in inst["programs"]:
        sim = C.cosine(base, skills[program["id"]])
        own = program["id"] == flagship["id"]
        emp = final["emp_index"] if own else adjacent[program["id"]]["emp"]
        wage = final["wage_index"] if own else adjacent[program["id"]]["wage"]
        values[program["id"]] = C.programme_value(program, sim, emp, wage, outside)
        sims[program["id"]] = sim
    return values, sims


def program_row(inst, program, values, sims, plan):
    """单个专业一行：现状、建议、对口就业率的变化方向。"""
    now, after = program["seats"], plan[program["id"]]
    change = (after - now) / now * 100.0
    return [
        inst["id"], inst["name"], program["id"], program["name"],
        "旗舰" if program["id"] == inst["programs"][0]["id"] else "相邻",
        now, program["absorb"], C.f(values[program["id"]]), C.f(sims[program["id"]]),
        after, C.f(change, 1),
        C.f(C.matched_share(program["absorb"], now) * 100.0, 1),
        C.f(C.matched_share(program["absorb"], after) * 100.0, 1),
        "扩招" if change > 2 else "缩招" if change < -2 else "持平",
    ]


def transfer_rows(inst, plan, skills):
    """缩招专业腾出的席位按余弦相似度分给扩招专业，用最大余数法保证总数守恒。"""
    rows = []
    losers = [p for p in inst["programs"] if plan[p["id"]] < p["seats"] * 0.98]
    winners = [p for p in inst["programs"] if plan[p["id"]] > p["seats"]]
    for loser in losers:
        freed = loser["seats"] - plan[loser["id"]]
        pool = winners or [p for p in inst["programs"] if p["id"] != loser["id"]]
        shares = sorted(((C.cosine(skills[loser["id"]], skills[w["id"]]), w) for w in pool),
                        key=lambda item: (-item[0], item[1]["id"]))
        total = sum(sim for sim, _ in shares) or 1.0
        exact = [(freed * sim / total, sim, winner) for sim, winner in shares]
        moved = [int(value) for value, _, _ in exact]
        order = sorted(range(len(exact)), key=lambda i: -(exact[i][0] - moved[i]))
        for index in order[:freed - sum(moved)]:
            moved[index] += 1
        for (_, sim, winner), count in zip(exact, moved):
            rows.append([inst["id"], loser["name"], winner["name"], C.f(sim, 4), freed, count])
    return rows


def solve():
    data = C.params()
    cap = data["capacity"]
    skills = data["program_skills"]
    outside = data["outside_option"]
    program_rows, moved_rows, inst_rows, payload = [], [], [], {}

    for inst in data["institutions"]:
        occ = data["occupations"][inst["career"]]
        _, path = C.simulate(occ)
        final = path[-1]
        values, sims = programme_values(inst, skills, data["adjacent_indices"],
                                        outside[inst["id"]], final)
        total_now = sum(p["seats"] for p in inst["programs"])
        capacity = round(total_now * cap["expand"])
        floor = {p["id"]: round(p["seats"] * cap["floor"]) for p in inst["programs"]}
        ceiling = {p["id"]: round(p["seats"] * cap["ceiling"]) for p in inst["programs"]}
        plan = C.seat_plan(inst["programs"], values, capacity, floor, ceiling, cap["mismatch_cost"])

        for program in inst["programs"]:
            program_rows.append(program_row(inst, program, values, sims, plan))
        moved_rows.extend(transfer_rows(inst, plan, skills))
        inst_rows.append([
            inst["id"], inst["name"], inst["career"], total_now, capacity,
            sum(plan.values()), C.f(sum(plan.values()) / total_now, 3),
            sum(1 for p in inst["programs"] if plan[p["id"]] < p["seats"]),
            sum(1 for p in inst["programs"] if plan[p["id"]] > p["seats"]),
            C.f(outside[inst["id"]], 2),
        ])
        payload[inst["id"]] = {
            "name": inst["name"], "program": inst["program"], "career": inst["career"],
            "flagship_emp_index": round(final["emp_index"], 4),
            "flagship_wage_index": round(final["wage_index"], 4),
            "outside": outside[inst["id"]], "capacity": capacity,
            "programs": [{
                "id": p["id"], "name": p["name"], "seats": p["seats"], "absorb": p["absorb"],
                "value": round(values[p["id"]], 4), "sim": round(sims[p["id"]], 4),
                "plan": plan[p["id"]],
                "change_pct": round((plan[p["id"]] - p["seats"]) / p["seats"] * 100.0, 2),
                "matched_now_pct": round(C.matched_share(p["absorb"], p["seats"]) * 100.0, 2),
                "matched_plan_pct": round(C.matched_share(p["absorb"], plan[p["id"]]) * 100.0, 2),
            } for p in inst["programs"]],
        }

    C.write_csv("result3_programs.csv",
                ["院校代码", "院校", "专业代码", "专业", "类型", "当前席位", "吸纳能力",
                 "每席价值倍数", "与旗舰相似度", "建议席位", "变化_pct",
                 "对照就业率_pct", "建议就业率_pct", "判定"],
                program_rows)
    C.write_csv("result3_transfer.csv",
                ["院校代码", "转出专业", "转入专业", "技能相似度", "腾出席位", "分配席位"],
                moved_rows)
    C.write_csv("result3_inst.csv",
                ["院校代码", "院校", "职业", "当前总席位", "容量上界", "建议总席位",
                 "总规模倍数", "缩招专业数", "扩招专业数", "替代路径价值"],
                inst_rows)
    return payload
