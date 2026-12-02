"""问题二：样本比例、车流量与定位误差的影响，及附件2周期识别。"""
from __future__ import annotations

import random

import common
import q1

FILES = [f"附件2/B{i}.csv" for i in range(1, 6)]
SENS_FILES = ["附件1/A1.csv", "附件1/A2.csv", "附件1/A3.csv"]
FRACTIONS = [1.0, 0.7, 0.5, 0.3]
SIGMAS = [0.0, 0.5, 1.0, 2.0]
SEED = 20240422


def perturb(data, fraction, sigma, rng):
    ids = sorted(data)
    k = max(3, int(round(len(ids) * fraction)))
    chosen = ids if fraction >= 1.0 else rng.sample(ids, k)
    out = {}
    for vid in chosen:
        out[vid] = [
            (t, x + rng.gauss(0, sigma), y + rng.gauss(0, sigma))
            for t, x, y in data[vid]
        ]
    return out


def sensitivity():
    rng = random.Random(SEED)
    baselines = {name: q1.solve_one(name) for name in SENS_FILES}
    rows = []
    for name in SENS_FILES:
        data = common.load_trajectories(name)
        base = baselines[name]
        base_model = base["model"]
        for fraction in FRACTIONS:
            for sigma in SIGMAS:
                for rep in range(2):
                    sample = perturb(data, fraction, sigma, rng)
                    events = common.extract_events(sample, base["geom"])
                    fit = common.fit_cycle(events, 70, 130)
                    rows.append([
                        name.split("/")[-1].split(".")[0], fraction, sigma, rep + 1,
                        fit["cycle"], fit["green"], fit["red"],
                        abs(fit["cycle"] - base_model["cycle"]),
                        abs(fit["green"] - base_model["green"]),
                        fit["errors"], fit["n_events"],
                    ])
    header = ["路口", "样本比例", "定位误差sigma(米)", "重复", "估计周期", "估计绿灯",
              "估计红灯", "周期绝对误差", "绿灯绝对误差", "错分事件数", "事件数"]
    common.write_csv("sensitivity.csv", header, rows)
    summary = []
    for fraction in FRACTIONS:
        for sigma in SIGMAS:
            sub = [r for r in rows if r[1] == fraction and r[2] == sigma]
            summary.append({
                "fraction": fraction,
                "sigma": sigma,
                "mean_cycle_error": round(sum(r[7] for r in sub) / len(sub), 2),
                "mean_green_error": round(sum(r[8] for r in sub) / len(sub), 2),
                "mean_error_rate": round(
                    sum(r[9] / r[10] for r in sub) / len(sub), 4),
                "n_runs": len(sub),
            })
    return summary


def main():
    solutions = []
    for name in FILES:
        data = common.load_trajectories(name)
        geom = common.infer_geometry(data)
        events = common.extract_events(data, geom)
        model = common.fit_cycle(events)
        solutions.append((name, geom, events, model))

    rows = []
    payload = {"question": 2, "method": "抽样轨迹停车线事件 + 相位分类穷举",
               "intersections": {}, "sensitivity": [],
               "sensitivity_note": "在附件1完整轨迹上按比例抽样并叠加高斯定位误差，与真值口径比较"}
    for name, geom, events, model in solutions:
        key = name.split("/")[-1].split(".")[0]
        rows.append([
            key, model["red"], model["green"], model["cycle"], model["errors"],
            model["n_events"], model["error_rate"],
            round(geom["stop_point"][0], 2), round(geom["stop_point"][1], 2),
        ])
        payload["intersections"][key] = {
            "red": model["red"], "green": model["green"], "cycle": model["cycle"],
            "green_phase": model["phase"], "errors": model["errors"],
            "n_events": model["n_events"],
            "geometry": {
                "stop_point": [round(v, 3) for v in geom["stop_point"]],
                "u": [round(v, 4) for v in geom["u"]],
            },
        }
    common.write_csv(
        "result2.csv",
        ["路口", "红灯时长(秒)", "绿灯时长(秒)", "周期(秒)", "错分事件数", "事件数",
         "错分率", "停止线X(米)", "停止线Y(米)"],
        rows,
    )
    payload["sensitivity"] = sensitivity()
    common.write_json("q2.json", payload)
    for name, _, _, model in solutions:
        key = name.split("/")[-1].split(".")[0]
        print(f"{key}: C={model['cycle']}s R={model['red']}s G={model['green']}s "
              f"err={model['errors']}/{model['n_events']}")
    print("sensitivity runs:", len(payload["sensitivity"]))
    return solutions


if __name__ == "__main__":
    main()
