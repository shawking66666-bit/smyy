"""问题二：由离散曲率重建平面曲线并分析形状。

同一套自然三次样条沿用问题一；平面 Frenet 方程写成
x'=cosθ, y'=sinθ, θ'=-κ(s)，初值 (x,y)=(0,0), θ=π/4。
主积分用四阶 Runge-Kutta，Euler 仅作步长对照。
"""

import math

import common as cm

CURVE_STEP = 0.01
COMPARE_STEP = 0.002


def circle_reference(spline, s_end, sign=-1.0):
    """用平均曲率构造等半径圆，作为近圆程度的独立参照。"""
    samples = 4000
    ksum = 0.0
    for i in range(samples + 1):
        s = s_end * i / samples
        ksum += spline.eval(s)
    k_mean = ksum / (samples + 1)
    radius = 1.0 / k_mean
    theta0 = cm.THETA0
    # 顺时针圆：圆心在初始切线的右侧法向。
    cx = -sign * radius * math.sin(theta0)
    cy = sign * radius * math.cos(theta0)
    return {"k_mean_m_inv": k_mean, "radius_m": radius,
            "center_x_m": cx, "center_y_m": cy}


def analytic_circle_points(reference, s_end, sign=-1.0, count=301):
    """返回同一弧长下的解析圆点，用于最大偏差比较。"""
    radius = reference["radius_m"]
    theta0 = cm.THETA0
    points = []
    for i in range(count):
        s = s_end * i / (count - 1)
        theta = theta0 + sign * s / radius
        # x=∫cosθds, y=∫sinθds 的闭式积分，对 sign=+1/-1 都成立
        x = sign * radius * (math.sin(theta) - math.sin(theta0))
        y = sign * radius * (math.cos(theta0) - math.cos(theta))
        points.append((x, y))
    return points


def curve_metrics(states, spline, reference, sign=-1.0):
    """从状态序列提取曲线特征，不复用求解器的可行性判断。"""
    end = states[-1]
    xs = [item[1] for item in states]
    ys = [item[2] for item in states]
    segment_length = 0.0
    for i in range(1, len(states)):
        segment_length += math.hypot(states[i][1] - states[i - 1][1],
                                     states[i][2] - states[i - 1][2])
    circle = analytic_circle_points(reference, states[-1][0], sign=sign, count=len(states))
    circle_deviation = max(math.hypot(states[i][1] - circle[i][0],
                                      states[i][2] - circle[i][1])
                           for i in range(len(states)))
    return {
        "end_x_m": end[1], "end_y_m": end[2], "end_theta_deg": math.degrees(end[3]),
        "turns": abs(end[3] - cm.THETA0) / (2 * math.pi),
        "max_x_m": max(xs), "min_x_m": min(xs),
        "max_y_m": max(ys), "min_y_m": min(ys),
        "segment_length_m": segment_length,
        "length_error_m": abs(segment_length - states[-1][0]),
        "circle_max_deviation_m": circle_deviation,
        "closure_error_m": math.hypot(end[1], end[2]),
    }


def sensitivity_euler(spline, s_end, sign=-1.0):
    """积分方法灵敏度：同一步长下 Euler 与 RK4 的终点差。"""
    rk = cm.integrate_state(spline, s_end, sign=sign, step=COMPARE_STEP)[-1]
    eu = cm.euler_state(spline, s_end, sign=sign, step=COMPARE_STEP)[-1]
    return {
        "rk4_end": [rk[1], rk[2], rk[3]],
        "euler_end": [eu[1], eu[2], eu[3]],
        "end_distance_m": math.hypot(rk[1] - eu[1], rk[2] - eu[2]),
        "end_angle_diff_deg": abs(math.degrees(rk[3] - eu[3])),
    }


def build_csv_rows(curves):
    """两组曲线共用弧长列，导出位置、切向角与曲率。"""
    rows = []
    count = len(curves["test1"]["states"])
    for i in range(count):
        s, x1, y1, t1 = curves["test1"]["states"][i]
        _, x2, y2, t2 = curves["test2"]["states"][i]
        rows.append([
            "%.4f" % s,
            "%.6f" % x1, "%.6f" % y1, "%.4f" % math.degrees(t1),
            "%.5f" % curves["test1"]["spline"].eval(s),
            "%.6f" % x2, "%.6f" % y2, "%.4f" % math.degrees(t2),
            "%.5f" % curves["test2"]["spline"].eval(s),
        ])
    return rows


def solve():
    """执行问题二全部计算。"""
    sensor_data = cm.sensor_curvatures()
    splines = cm.make_splines(sensor_data)
    curves = {}
    for test, spline in splines.items():
        states = cm.integrate_state(spline, cm.S_END, sign=-1.0, step=CURVE_STEP)
        reference = circle_reference(spline, cm.S_END)
        curves[test] = {
            "spline": spline,
            "states": states,
            "circle": reference,
            "metrics": curve_metrics(states, spline, reference),
            "sensitivity": sensitivity_euler(spline, cm.S_END),
        }
    return {
        "q2": {
            "curves": {
                test: {
                    "states": [[round(v, 6) for v in row] for row in item["states"]],
                    "circle": item["circle"],
                    "metrics": item["metrics"],
                    "sensitivity": item["sensitivity"],
                }
                for test, item in curves.items()
            },
            "model": "x'=cosθ, y'=sinθ, θ'=-κ(s), θ(0)=45°",
            "step_m": CURVE_STEP,
        }
    }, curves


def main():
    payload, curves = solve()
    cm.write_json("q2.json", payload)
    cm.write_csv(
        "result2.csv",
        ["s_m", "test1_x_m", "test1_y_m", "test1_theta_deg", "test1_k_m_inv",
         "test2_x_m", "test2_y_m", "test2_theta_deg", "test2_k_m_inv"],
        build_csv_rows(curves),
    )
    m1 = payload["q2"]["curves"]["test1"]["metrics"]
    m2 = payload["q2"]["curves"]["test2"]["metrics"]
    print("Q2 OK  test1 R=%.4f m turns=%.3f  test2 R=%.4f m turns=%.3f"
          % (payload["q2"]["curves"]["test1"]["circle"]["radius_m"], m1["turns"],
             payload["q2"]["curves"]["test2"]["circle"]["radius_m"], m2["turns"]))
    return payload


if __name__ == "__main__":
    main()
