"""问题一：新建农业生态系统的食物网模型。

任务：构建包含生产者、初级/次级消费者、分解者与土壤养分的食物网，
纳入农业周期的季节性与除草剂/杀虫剂的人为干预，量化各物种生物量的
动态变化与生态系统稳定性。

输出：result1_foodweb.csv（四类药剂情景的稳态与振幅）、
result1_network.csv（碳流网络指标）、result1_centrality.csv（中心性）、
result1_sensitivity.csv（剂量灵敏度）。
"""

from __future__ import annotations

import json

import common as cm
from case_config import result_path


SCENARIOS = [
    ("无药剂", False, False),
    ("仅除草剂", True, False),
    ("仅杀虫剂", False, True),
    ("双药剂", True, True),
]

FIELDS = ["情景", "除草剂", "杀虫剂"]
AMP_FIELDS = [cm.NAMES[k] + "振幅" for k in cm.BASE_SPECIES]
BASE_FIELDS = [cm.NAMES[k] for k in cm.BASE_SPECIES]


def solve_scenario(herbicide: bool, pesticide: bool) -> dict:
    """求解单个药剂情景：稳态、年度振幅、时间序列。"""
    run = cm.integrate(days=3 * cm.YEAR, samples=365,
                       herbicide=herbicide, pesticide=pesticide)
    steady = cm.steady_state(herbicide=herbicide, pesticide=pesticide)
    # 振幅取最后一年：按采样时间筛，不按步数切
    last_year = [p for t, p in zip(run["times"], run["series"]) if t >= 2 * cm.YEAR]
    amplitude = {}
    for key in steady:
        values = [point[key] for point in last_year]
        amplitude[key] = max(values) - min(values) if values else 0.0
    return {"steady": steady, "amplitude": amplitude,
            "series": run["series"], "times": run["times"]}


def scenario_rows(scenario: tuple, baseline: dict) -> dict:
    """把单个情景展开成结果行。"""
    name, herb, pest = scenario
    solved = solve_scenario(herb, pest)
    steady, amp = solved["steady"], solved["amplitude"]
    row = {"情景": name, "除草剂": "是" if herb else "否", "杀虫剂": "是" if pest else "否"}
    for key in cm.BASE_SPECIES:
        row[cm.NAMES[key]] = round(steady[key], 4)
        row[cm.NAMES[key] + "振幅"] = round(amp[key], 4)
    row["作物相对无药剂"] = round(steady[cm.C] - baseline[cm.C], 4)
    return row


def network_table(scenarios: list[tuple]) -> list[dict]:
    """计算各情景的碳流网络指标。"""
    rows = []
    for name, herb, pest in scenarios:
        steady = cm.steady_state(herbicide=herb, pesticide=pest)
        met = cm.network_metrics(steady, {"R": False, "B": False, "H": False})
        row = {"情景": name}
        for field in ("node_count", "edge_count", "connectivity",
                      "avg_chain_length", "lambda_max", "shannon", "stability_index"):
            row[field] = round(met[field], 4)
        rows.append(row)
    return rows


def centrality_table(scenarios: list[tuple]) -> list[dict]:
    """提取各情景中作物与害虫的中心性，判断关键节点。"""
    rows = []
    for name, herb, pest in scenarios:
        steady = cm.steady_state(herbicide=herb, pesticide=pest)
        met = cm.network_metrics(steady, {"R": False, "B": False, "H": False})
        nodes = met["nodes"]
        central = met["centrality"]
        for label in ("作物", "害虫", "食虫鸟"):
            if label not in nodes:
                continue
            idx = nodes.index(label)
            rows.append({"情景": name, "节点": label,
                         "介数": round(central["betweenness"][idx], 4),
                         "接近度": round(central["closeness"][idx], 4),
                         "特征向量": round(central["eigenvector"][idx], 4)})
    return rows


def dose_sensitivity() -> list[dict]:
    """改变除草剂与杀虫剂剂量，观察作物与杂草稳态的变化。"""
    rows = []
    saved = dict(cm.PARAMS)
    for scale in (0.5, 0.75, 1.0, 1.25, 1.5):
        cm.PARAMS["herb_dose"] = saved["herb_dose"] * scale
        cm.PARAMS["pest_dose"] = saved["pest_dose"] * scale
        steady = cm.steady_state(herbicide=True, pesticide=True)
        rows.append({
            "剂量系数": scale,
            "作物": round(steady[cm.C], 4),
            "杂草": round(steady[cm.W], 4),
            "害虫": round(steady[cm.P], 4),
            "食虫鸟": round(steady[cm.N], 4),
        })
    cm.PARAMS.update(saved)
    return rows


def dose_elasticity(rows: list[dict]) -> dict:
    """剂量弹性：剂量变化 1% 引起作物稳态变化的百分比。"""
    base = next(r for r in rows if r["剂量系数"] == 1.0)
    out = {}
    if base["作物"] != 0.0:
        for row in rows:
            if row["剂量系数"] == 1.0:
                continue
            out[f"剂量{row['剂量系数']}弹性"] = round(
                (row["作物"] - base["作物"]) / base["作物"]
                / (row["剂量系数"] - 1.0), 4)
    return out


def run() -> dict:
    cm.prepare_outputs()
    baseline = solve_scenario(False, False)["steady"]
    rows = [scenario_rows(s, baseline) for s in SCENARIOS]
    net = network_table(SCENARIOS)
    cen = centrality_table(SCENARIOS)
    sens = dose_sensitivity()

    header = FIELDS + BASE_FIELDS + AMP_FIELDS + ["作物相对无药剂"]
    cm.write_csv(result_path("result1_foodweb.csv"), header,
                 [[r[h] for h in header] for r in rows])
    net_header = ["情景", "node_count", "edge_count", "connectivity",
                  "avg_chain_length", "lambda_max", "shannon", "stability_index"]
    cm.write_csv(result_path("result1_network.csv"), net_header,
                 [[r[h] for h in net_header] for r in net])
    cen_header = ["情景", "节点", "介数", "接近度", "特征向量"]
    cm.write_csv(result_path("result1_centrality.csv"), cen_header,
                 [[r[h] for h in cen_header] for r in cen])
    sens_header = ["剂量系数", "作物", "杂草", "害虫", "食虫鸟"]
    cm.write_csv(result_path("result1_sensitivity.csv"), sens_header,
                 [[r[h] for h in sens_header] for r in sens])

    return {
        "情景稳态": rows,
        "网络指标": net,
        "中心性": cen,
        "剂量灵敏度": sens,
        "剂量弹性": dose_elasticity(sens),
        "农业周期阶段": [s[2] for s in cm.STAGES],
    }


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False, indent=2))
