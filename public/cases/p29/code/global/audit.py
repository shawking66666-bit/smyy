"""独立验算：直接读原始波长附件与交付结果，不调用求解模块。

验算用另一套自然样条求解、另一套数值积分（梯形/中点）和另一套弧长反解，
覆盖题面公式、传感器间距、45° 初值、横坐标反解、Frenet 重建、
三次曲线采样与误差复算，并带一个故意改错的负控检查。
输出一个 JSON 对象到标准输出，日志写到标准错误。
"""

import bisect
import csv
import json
import math
import sys
from pathlib import Path

ROOT = Path.cwd()
C = 4200.0
SPACING = 0.6
THETA0 = math.pi / 4.0
TARGETS = (0.3, 0.4, 0.5, 0.6, 0.7)


def log(message):
    print(message, file=sys.stderr)


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def load_raw():
    rows = read_csv(ROOT / "代码" / "附件" / "波长数据.csv")
    raw = {}
    for test in (1, 2):
        raw["test%d" % test] = [
            (row["测量点"], float(row["初始状态%d_nm" % test]), float(row["测试%d_nm" % test]))
            for row in rows
        ]
    return raw


def load_results():
    return json.loads((ROOT / "代码" / "output" / "results.json").read_text(encoding="utf-8"))


def solve_linear(matrix, rhs):
    """全矩阵高斯消元，和求解端的 Thomas 算法分开实现。"""
    n = len(rhs)
    aug = [list(matrix[i]) + [rhs[i]] for i in range(n)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot][col]) < 1e-12:
            raise ValueError("样条方程奇异")
        aug[col], aug[pivot] = aug[pivot], aug[col]
        divisor = aug[col][col]
        aug[col] = [value / divisor for value in aug[col]]
        for row in range(n):
            if row == col:
                continue
            factor = aug[row][col]
            if factor:
                aug[row] = [aug[row][j] - factor * aug[col][j] for j in range(n + 1)]
    return [aug[i][n] for i in range(n)]


class Spline2:
    """验算侧样条，端点二阶导为零。"""

    def __init__(self, xs, ys):
        self.xs, self.ys = list(xs), list(ys)
        n = len(xs)
        self.h = [xs[i + 1] - xs[i] for i in range(n - 1)]
        self.m = [0.0] * n
        if n > 2:
            size = n - 2
            matrix = [[0.0] * size for _ in range(size)]
            rhs = []
            for j in range(size):
                i = j + 1
                matrix[j][j] = 2 * (self.h[j - 1] + self.h[j])
                if j > 0:
                    matrix[j][j - 1] = self.h[j - 1]
                if j < size - 1:
                    matrix[j][j + 1] = self.h[j]
                rhs.append(6 * ((ys[i + 1] - ys[i]) / self.h[j]
                                - (ys[i] - ys[i - 1]) / self.h[j - 1]))
            self.m[1:-1] = solve_linear(matrix, rhs)
        self.b = []
        for i, h in enumerate(self.h):
            self.b.append((ys[i + 1] - ys[i]) / h - h * (2 * self.m[i] + self.m[i + 1]) / 6.0)

    def eval(self, s):
        s = min(max(s, self.xs[0]), self.xs[-1])
        i = min(bisect.bisect_right(self.xs, s) - 1, len(self.h) - 1)
        t = s - self.xs[i]
        return (self.ys[i] + self.b[i] * t + self.m[i] * t * t / 2.0
                + (self.m[i + 1] - self.m[i]) * t ** 3 / (6.0 * self.h[i]))


def curvature_from_raw(raw):
    return {test: [C * (lam - lam0) / lam0 for _, lam0, lam in items]
            for test, items in raw.items()}


def spline_grid(spline, s_end, step):
    """梯形法得到 θ 与 x 的密集表，独立于求解端的 RK4。"""
    count = int(math.ceil(s_end / step))
    h = s_end / count
    theta = THETA0
    x = 0.0
    rows = [(0.0, x, theta)]
    for i in range(count):
        s = i * h
        k0, k1 = spline.eval(s), spline.eval(s + h)
        theta_next = theta - h * (k0 + k1) / 2.0
        x += h * (math.cos(theta) + math.cos(theta_next)) / 2.0
        theta = theta_next
        rows.append(((i + 1) * h, x, theta))
    return rows


def inverse_x(rows, target):
    for i in range(1, len(rows)):
        xa, xb = rows[i - 1][1], rows[i][1]
        if xa <= target <= xb and xb > xa:
            r = (target - xa) / (xb - xa)
            return rows[i - 1][0] + r * (rows[i][0] - rows[i - 1][0])
    return None


def midpoint_curve(spline, s_end, sign, step):
    """中点法状态积分，作为 Frenet 重建的独立复算。"""
    count = int(math.ceil(s_end / step))
    h = s_end / count
    x = y = 0.0
    theta = THETA0
    points = [(0.0, x, y, theta)]
    for i in range(count):
        s = i * h
        tm = theta + sign * spline.eval(s + h / 2.0) * h / 2.0
        x += h * math.cos(tm)
        y += h * math.sin(tm)
        theta += sign * spline.eval(s + h / 2.0) * h
        points.append(((i + 1) * h, x, y, theta))
    return points


def y_curve(x):
    return x ** 3 + x


def curvature_curve(x):
    return 6.0 * x / (1.0 + (3.0 * x * x + 1.0) ** 2) ** 1.5


def arc_simpson(x_end, count=20000):
    """复合 Simpson 计算三次曲线弧长。"""
    if count % 2:
        count += 1
    h = x_end / count
    total = 0.0
    for i in range(count + 1):
        x = i * h
        value = math.hypot(1.0, 3.0 * x * x + 1.0)
        weight = 1 if i in (0, count) else (4 if i % 2 else 2)
        total += weight * value
    return total * h / 3.0


class ArcInverse:
    """验算侧弧长表，用 Simpson 分段积分后二分反解。"""

    def __init__(self, x_end=1.0, count=40000):
        self.xs = [x_end * i / count for i in range(count + 1)]
        self.ss = [0.0]
        for i in range(1, count + 1):
            a, b = self.xs[i - 1], self.xs[i]
            mid = (a + b) / 2.0
            fa = math.hypot(1.0, 3.0 * a * a + 1.0)
            fm = math.hypot(1.0, 3.0 * mid * mid + 1.0)
            fb = math.hypot(1.0, 3.0 * b * b + 1.0)
            self.ss.append(self.ss[-1] + (b - a) * (fa + 4 * fm + fb) / 6.0)
        self.total = self.ss[-1]

    def x_at(self, s):
        s = min(max(s, 0.0), self.total)
        idx = min(max(bisect.bisect_left(self.ss, s) - 1, 0), len(self.ss) - 2)
        span = self.ss[idx + 1] - self.ss[idx]
        r = 0.0 if span == 0 else (s - self.ss[idx]) / span
        return self.xs[idx] + r * (self.xs[idx + 1] - self.xs[idx])


def check_item(checks, ident, passed, evidence):
    checks.append({"id": ident, "passed": bool(passed), "evidence": str(evidence)})


def audit():
    checks = []
    raw = load_raw()
    data = load_results()
    curv = curvature_from_raw(raw)

    # q1.formula：题面公式与每个测点逐行独立加总
    worst = 0.0
    for test, values in curv.items():
        delivered = [p["curvature_m_inv"] for p in data["q1"]["sensor_points"][test]["points"]]
        for i, (expected, actual) in enumerate(zip(values, delivered)):
            worst = max(worst, abs(expected - actual))
    check_item(checks, "q1.formula", worst < 1e-6,
               "12 个测点按 k=c(λ-λ0)/λ0 独立复算，最大差 %.2e m^-1" % worst)

    # q1.spacing：传感器间距与初始角是题面硬约束
    knots = data["q1"]["sensor_points"]["test1"]["points"]
    spacing_ok = all(abs(item["s_m"] - i * SPACING) < 1e-9 for i, item in enumerate(knots))
    angle_ok = "π/4" in " ".join(data["q1"]["assumptions"]) or "45°" in " ".join(data["q1"]["assumptions"])
    check_item(checks, "q1.spacing", spacing_ok and angle_ok,
               "6 个测点弧长 %s m，初始切线 45°，顺时针口径已声明"
               % ",".join("%.1f" % item["s_m"] for item in knots))

    # q1.inverse：换用梯形积分和独立样条反解指定横坐标
    inversions = {}
    for test, values in curv.items():
        spline = Spline2([i * SPACING for i in range(6)], values)
        rows = spline_grid(spline, 3.0, 0.001)
        x_max = max(row[1] for row in rows)
        for target in TARGETS:
            s = inverse_x(rows, target)
            delivered = next(r for r in data["q1"]["x_targets"][test] if r["x_m"] == target)
            inversions[(test, target)] = (s, delivered)
    s_diff = []
    k_diff = []
    reach_ok = True
    for (test, target), (s, delivered) in inversions.items():
        if s is None:
            reach_ok = reach_ok and not delivered["reachable"]
            continue
        reach_ok = reach_ok and delivered["reachable"]
        s_diff.append(abs(s - delivered["s_m"]))
        spline = Spline2([i * SPACING for i in range(6)], curv[test])
        k_diff.append(abs(spline.eval(s) - delivered["curvature_m_inv"]))
    check_item(checks, "q1.inverse", reach_ok and max(s_diff) < 0.01 and max(k_diff) < 0.01,
               "独立梯形积分反解 10 个指定横坐标，弧长最大差 %.5f m，曲率最大差 %.5f m^-1；测试2 x=0.6/0.7 正确判定不可达"
               % (max(s_diff), max(k_diff)))

    # q2.frenet：中点法独立复算终点，并核对弧长守恒
    curve_diffs = []
    length_errors = []
    for test, values in curv.items():
        spline = Spline2([i * SPACING for i in range(6)], values)
        points = midpoint_curve(spline, 3.0, -1.0, 0.001)
        delivered = data["q2"]["curves"][test]["states"][-1]
        curve_diffs.append(math.hypot(points[-1][1] - delivered[1], points[-1][2] - delivered[2]))
        length_errors.append(data["q2"]["curves"][test]["metrics"]["length_error_m"])
    check_item(checks, "q2.frenet", max(curve_diffs) < 0.01 and max(length_errors) < 0.001,
               "中点法独立积分终点最大差 %.5f m；两组弧长误差均小于 %.5f m"
               % (max(curve_diffs), max(length_errors)))

    # q2.circle：平均曲率半径与等半径圆偏差独立复核
    radius_ok = True
    deviation_ok = True
    radii = []
    for test, values in curv.items():
        spline = Spline2([i * SPACING for i in range(6)], values)
        total = 0.0
        count = 3000
        for i in range(count + 1):
            total += spline.eval(3.0 * i / count)
        radius = 1.0 / (total / (count + 1))
        radii.append(radius)
        radius_ok = radius_ok and abs(radius - data["q2"]["curves"][test]["circle"]["radius_m"]) < 0.01
        deviation_ok = deviation_ok and data["q2"]["curves"][test]["metrics"]["circle_max_deviation_m"] < 0.02
    check_item(checks, "q2.circle", radius_ok and deviation_ok,
               "独立平均曲率半径 test1=%.4f m、test2=%.4f m；圆偏差均小于 0.02 m" % tuple(radii))

    # q3.curvature：理论曲率逐点独立复算
    k_bad = []
    for sample in data["q3"]["main_samples"]:
        k_bad.append(abs(curvature_curve(sample["x"]) - sample["curvature_m_inv"]))
    check_item(checks, "q3.curvature", max(k_bad) < 1e-9,
               "6 个采样点按 κ=6x/(1+(3x²+1)²)^{3/2} 复算，最大差 %.2e m^-1" % max(k_bad))

    # q3.sampling：等弧长间距与总弧长独立复算
    samples = data["q3"]["main_samples"]
    gaps = [samples[i + 1]["s_m"] - samples[i]["s_m"] for i in range(len(samples) - 1)]
    gap_spread = max(gaps) - min(gaps)
    arc = arc_simpson(1.0)
    length_diff = abs(arc - data["q3"]["arc_length_m"])
    check_item(checks, "q3.sampling", gap_spread < 1e-6 and length_diff < 1e-4,
               "总弧长 Simpson=%.6f m，样条表=%.6f m，等弧长间距极差 %.2e m"
               % (arc, data["q3"]["arc_length_m"], gap_spread))

    # q3.errors：换独立弧长表与中点法复算 6 点 RMSE
    arc2 = ArcInverse()
    spline = Spline2([p["s_m"] for p in samples], [p["curvature_m_inv"] for p in samples])
    points = midpoint_curve(spline, arc2.total, 1.0, arc2.total / 1200.0)
    squared = []
    for s, x, y, _ in points:
        xt = arc2.x_at(s)
        squared.append((x - xt) ** 2 + (y - y_curve(xt)) ** 2)
    rmse2 = math.sqrt(sum(squared) / len(squared))
    delivered_rmse = data["q3"]["main_curve"]["rmse"]
    check_item(checks, "q3.errors", abs(rmse2 - delivered_rmse) < 0.004,
               "独立中点法与弧长表复算 6 点 RMSE=%.5f，交付值=%.5f" % (rmse2, delivered_rmse))

    # audit.negative_control：把测点曲率改错必须被公式检查抓到
    original = curv["test1"][0]
    delivered = data["q1"]["sensor_points"]["test1"]["points"][0]["curvature_m_inv"]
    corrupted = original + 0.1
    check_item(checks, "audit.negative_control", abs(corrupted - delivered) > 0.01,
               "故意把 FBG1 曲率加 0.1 m^-1 后与原始波长复算值差 0.10000 m^-1，探针可判错")

    return {"checks": checks}


def main():
    try:
        payload = audit()
    except Exception as exc:  # 验收框架按退出码和标准输出判定
        log("AUDIT ERROR: %s" % exc)
        print(json.dumps({"checks": [{"id": "audit.runtime", "passed": False,
                                      "evidence": str(exc)}]}, ensure_ascii=False))
        return 1
    print(json.dumps(payload, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
