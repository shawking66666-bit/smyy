"""问题一：测点曲率、自然三次样条与指定横坐标处的曲率。

题面口径：k=c(λ-λ0)/λ0，c=4200；传感点弧长 0, 0.6, ..., 3.0 m。
受力后初始切线与水平夹角 45°，取顺时针弯曲（θ'= -κ）。
指定横坐标是直角坐标 x，不是弧长，所以先积分得到 x(s) 再反解 s。
"""

import math

import common as cm


class LinearCurvature:
    """分段线性插值对照，参数与样条接口一致。"""

    def __init__(self, knots, values):
        self.knots = list(knots)
        self.values = list(values)

    def eval(self, s):
        s = min(max(s, self.knots[0]), self.knots[-1])
        for i in range(len(self.knots) - 1):
            if self.knots[i] <= s <= self.knots[i + 1]:
                h = self.knots[i + 1] - self.knots[i]
                r = (s - self.knots[i]) / h
                return self.values[i] * (1 - r) + self.values[i + 1] * r
        return self.values[-1]


def curvature_at_targets(spline, targets, sign=-1.0, step=cm.DENSE_STEP):
    """反解每个指定横坐标对应的首次弧长，并给出该处曲率。"""
    solved = cm.locate_x(spline, targets, sign=sign, step=step)
    rows = []
    for target in targets:
        s = solved["s_by_x"][target]
        rows.append({
            "x_m": target,
            "s_m": s,
            "curvature_m_inv": None if s is None else spline.eval(s),
            "reachable": s is not None,
        })
    return rows, solved["x_max"]


def sensitivity_by_interpolation(sensor_data, targets):
    """灵敏度：把自然样条换成分段线性，观察指定点曲率变化。"""
    result = {}
    for test, item in sensor_data.items():
        linear = LinearCurvature(item["knots"], item["values"])
        rows, x_max = curvature_at_targets(linear, targets)
        result[test] = {
            "curvature_m_inv": [row["curvature_m_inv"] for row in rows],
            "x_max_m": x_max,
        }
    return result


def sensitivity_by_step(spline, targets, sign=-1.0):
    """灵敏度：把积分/反解步长从 0.002 m 改为 0.005 m。"""
    rows, x_max = curvature_at_targets(spline, targets, sign=sign, step=0.005)
    return {"curvature_m_inv": [row["curvature_m_inv"] for row in rows], "x_max_m": x_max}


def spline_payload(spline):
    """导出样条系数，便于验算脚本独立重建。"""
    return {
        "knots": spline.xs,
        "values": spline.ys,
        "second_derivatives": spline.m,
        "first_derivatives_at_knots": spline.b,
    }


def build_csv_rows(sensor_data, target_rows):
    """结果表同时收录测点曲率与指定横坐标曲率，row_type 区分两类。"""
    rows = []
    for test, item in sensor_data.items():
        for point in item["points"]:
            rows.append([
                "sensor", test, point["sensor"], "",
                "%.6f" % point["s_m"],
                "%.3f" % point["lambda0_nm"],
                "%.3f" % point["lambda_nm"],
                "%.5f" % point["curvature_m_inv"],
                "yes",
            ])
    for test, entries in target_rows.items():
        for row in entries:
            rows.append([
                "x_target", test, "", "%.1f" % row["x_m"],
                "" if row["s_m"] is None else "%.6f" % row["s_m"],
                "", "",
                "" if row["curvature_m_inv"] is None else "%.5f" % row["curvature_m_inv"],
                "yes" if row["reachable"] else "no",
            ])
    return rows


def solve():
    """执行问题一全部计算，返回可写盘的结果对象。"""
    rows = cm.load_wavelengths()
    sensor_data = cm.sensor_curvatures(rows)
    splines = cm.make_splines(sensor_data)
    target_rows = {}
    x_max = {}
    for test, spline in splines.items():
        target_rows[test], x_max[test] = curvature_at_targets(spline, cm.X_TARGETS)

    linear = sensitivity_by_interpolation(sensor_data, cm.X_TARGETS)
    step_sensitivity = {}
    for test, spline in splines.items():
        step_sensitivity[test] = sensitivity_by_step(spline, cm.X_TARGETS)

    return {
        "q1": {
            "sensor_points": sensor_data,
            "splines": {test: spline_payload(spline) for test, spline in splines.items()},
            "x_targets": target_rows,
            "x_max_m": x_max,
            "sensitivity": {
                "linear_interpolation": linear,
                "step_005": step_sensitivity,
            },
            "assumptions": [
                "测点弧长从首点 0 m 起算，间距 0.6 m",
                "初始切线 45°，顺时针弯曲，θ(s)=π/4-∫κ(u)du",
                "指定横坐标取 x(s) 首次上升达到该值的弧长",
            ],
        }
    }


def main():
    payload = solve()
    cm.write_json("q1.json", payload)
    target_rows = payload["q1"]["x_targets"]
    cm.write_csv(
        "result1.csv",
        ["row_type", "test", "sensor", "x_m", "s_m", "lambda0_nm", "lambda_nm",
         "curvature_m_inv", "reachable"],
        build_csv_rows(payload["q1"]["sensor_points"], target_rows),
    )
    first = payload["q1"]["sensor_points"]["test1"]["points"][0]["curvature_m_inv"]
    print("Q1 OK  FBG1 k=%.5f m^-1  x_max(test1)=%.4f m  x_max(test2)=%.4f m"
          % (first, payload["q1"]["x_max_m"]["test1"], payload["q1"]["x_max_m"]["test2"]))
    return payload


if __name__ == "__main__":
    main()
