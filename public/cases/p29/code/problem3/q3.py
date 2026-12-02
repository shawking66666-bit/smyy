"""问题三：三次曲线等弧长采样、曲率重构与误差分析。

原曲线 y=x^3+x，x∈[0,1]，起点切线同样为 45°，曲率为正（逆时针弯曲）。
先按等弧长取点，计算理论曲率；再用自然三次样条得到 κ(s)，
最后用 Frenet 方程重构曲线，比较弧长参数一致点上的位置误差。
"""

import math

import common as cm

N_MAIN = 6
N_RANGE = range(4, 9)
ERROR_STEP = 0.002
PLOT_STEP = 0.005


def build_spline(arc, count):
    """等弧长采样并建立自然三次样条，返回样条与采样明细。"""
    samples = cm.q3_samples(arc, count)
    spline = cm.NaturalSpline([p["s_m"] for p in samples],
                              [p["curvature_m_inv"] for p in samples])
    return spline, samples


def error_row(arc, spline, count, method):
    """实跑一个传感点数量与积分方法的组合。"""
    result = cm.reconstruction_errors(spline, arc, ERROR_STEP, sign=1.0, method=method)
    return {
        "n_sensors": count,
        "method": method,
        "gae": result["gae"],
        "rmse": result["rmse"],
        "curvature_gae_m_inv": result["curvature_gae_m_inv"],
        "step_m": result["step_m"],
    }


def step_sensitivity(arc, spline):
    """步长灵敏度：固定 6 个传感点，只改积分步长，误差不靠推断。"""
    out = []
    for step in (0.01, 0.002):
        item = cm.reconstruction_errors(spline, arc, step, sign=1.0, method="rk4")
        out.append({
            "step_m": item["step_m"],
            "gae": item["gae"],
            "rmse": item["rmse"],
        })
    return out


def build_csv_rows(samples, sensitivity, step_rows):
    """主采样表与误差表共用一个 CSV，以 row_type 区分。"""
    rows = []
    for i, point in enumerate(samples, 1):
        rows.append([
            "sample", i, "%.6f" % point["s_m"], "%.6f" % point["x"],
            "%.6f" % point["y"], "%.6f" % point["curvature_m_inv"],
            "", "", "", "",
        ])
    for row in sensitivity:
        rows.append([
            "error", row["n_sensors"], "", "", "", "",
            row["method"], "%.6f" % row["gae"], "%.6f" % row["rmse"],
            "%.6f" % row["curvature_gae_m_inv"],
        ])
    for row in step_rows:
        rows.append([
            "step_sensitivity", N_MAIN, "", "", "", "",
            "rk4", "%.6f" % row["gae"], "%.6f" % row["rmse"],
            "%.6f" % row["step_m"],
        ])
    return rows


def solve():
    """执行问题三全部计算。"""
    arc = cm.ArcTable()
    sensory = {}
    sensitivity = []
    for count in N_RANGE:
        spline, samples = build_spline(arc, count)
        sensory[count] = {"spline": spline, "samples": samples}
        for method in ("rk4", "euler"):
            sensitivity.append(error_row(arc, spline, count, method))

    main = sensory[N_MAIN]
    curve = cm.reconstruction_errors(main["spline"], arc, PLOT_STEP, sign=1.0, method="rk4")
    best = min((row for row in sensitivity if row["method"] == "rk4"),
               key=lambda row: row["rmse"])

    payload = {
        "q3": {
            "arc_length_m": arc.total,
            "main_n_sensors": N_MAIN,
            "main_samples": main["samples"],
            "main_curve": {
                "states": [[round(v, 6) for v in row] for row in curve["states"]],
                "gae": curve["gae"],
                "rmse": curve["rmse"],
                "curvature_gae_m_inv": curve["curvature_gae_m_inv"],
            },
            "sensitivity": sensitivity,
            "step_sensitivity": step_sensitivity(arc, main["spline"]),
            "best_n_by_rmse": best["n_sensors"],
            "best_rmse": best["rmse"],
            "error_reasons": [
                "离散曲率样本丢失了样条节点之间的曲率变化，节点稀疏时误差显著",
                "自然边界强加 κ''=0，端点附近与真实曲率不一致",
                "等弧长采样需要反解 x(s)，弧长表和反解引入数值误差",
                "积分步长带来截断误差，但与插值误差相比量级很小",
            ],
        }
    }
    return payload, main["samples"]


def main():
    payload, samples = solve()
    cm.write_json("q3.json", payload)
    cm.write_csv(
        "result3.csv",
        ["row_type", "index", "s_m", "x", "y", "curvature_m_inv",
         "method", "gae", "rmse", "extra"],
        build_csv_rows(samples, payload["q3"]["sensitivity"],
                       payload["q3"]["step_sensitivity"]),
    )
    print("Q3 OK  L=%.5f m  6点RMSE=%.5f  best_n=%d"
          % (payload["q3"]["arc_length_m"], payload["q3"]["main_curve"]["rmse"],
             payload["q3"]["best_n_by_rmse"]))
    return payload


def error_source_note():
    """给页面复用的一句误差归因，避免各页各写一套口径。"""
    return ("曲率样本决定插值上限，自然边界决定端点形态，"
            "积分步长只贡献小量截断误差；"
            "三者按量级排序后才谈改进优先级")


if __name__ == "__main__":
    main()
