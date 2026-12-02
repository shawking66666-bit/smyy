"""公共层：题面数据、自然三次样条、曲线积分与误差口径。

路径统一由同目录 case_config.py 的「路径设置｜只改这里」维护。
本模块只用 Python 标准库，Windows 本地与 SMYY 沙箱均可直接运行。
"""

import bisect
import csv
import json
import math
from pathlib import Path

import case_config as cfg

# 题面常量（题源：题面.pdf 第 1 至 3 页）
C_COEFF = 4200.0
SENSOR_SPACING = 0.6
THETA0_DEG = 45.0
THETA0 = math.radians(THETA0_DEG)
X_TARGETS = (0.3, 0.4, 0.5, 0.6, 0.7)
S_END = 3.0                      # 6 个传感点，首点 s=0，间距 0.6 m
RK_STEP = 0.002                  # 主口径积分步长，单位 m
DENSE_STEP = 0.002               # 反解横坐标时的扫描步长


def result_dir():
    """返回结果目录并确保存在。"""
    cfg.prepare_outputs()
    return Path(cfg.RESULT_DIR)


def write_json(name, payload):
    """以稳定顺序写出 JSON，保证干净复跑逐字节一致。"""
    path = result_dir() / name
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                    encoding="utf-8", newline="\n")
    return path


def write_csv(name, header, rows):
    """写出 UTF-8 CSV，数值字段由调用方格式化。"""
    path = result_dir() / name
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        writer.writerows(rows)
    return path


def load_wavelengths():
    """读取题面表 1 的波长数据，保留原始列顺序。"""
    path = cfg.attachment_path("波长数据.csv")
    with path.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if len(rows) != 6:
        raise ValueError("波长数据应有 6 个传感点，实际 %d 个" % len(rows))
    return rows


def curvature_from_wavelength(lambda0, lambda1, c=C_COEFF):
    """题面公式 k = c(λ-λ0)/λ0，单位 m^-1。"""
    lam0 = float(lambda0)
    lam1 = float(lambda1)
    if lam0 <= 0:
        raise ValueError("初始波长必须为正")
    return c * (lam1 - lam0) / lam0


def sensor_curvatures(rows=None):
    """返回两组各 6 个测点的曲率，测点弧长为 0, 0.6, ..., 3.0 m。"""
    rows = rows or load_wavelengths()
    knots = [i * SENSOR_SPACING for i in range(len(rows))]
    result = {}
    for test in (1, 2):
        lam0_key = "初始状态%d_nm" % test
        lam_key = "测试%d_nm" % test
        values = [curvature_from_wavelength(row[lam0_key], row[lam_key]) for row in rows]
        result["test%d" % test] = {
            "knots": knots,
            "values": values,
            "points": [
                {
                    "sensor": row["测量点"],
                    "s_m": knots[i],
                    "lambda0_nm": float(row[lam0_key]),
                    "lambda_nm": float(row[lam_key]),
                    "curvature_m_inv": values[i],
                }
                for i, row in enumerate(rows)
            ],
        }
    return result


def solve_tridiagonal(lower, diag, upper, rhs):
    """Thomas 算法求解三对角方程，主对角占优时不需换主元。"""
    n = len(diag)
    cp = list(upper)
    dp = list(rhs)
    for i in range(1, n):
        factor = lower[i - 1] / diag[i - 1]
        diag[i] -= factor * cp[i - 1]
        dp[i] -= factor * dp[i - 1]
    solution = [0.0] * n
    solution[-1] = dp[-1] / diag[-1]
    for i in range(n - 2, -1, -1):
        solution[i] = (dp[i] - cp[i] * solution[i + 1]) / diag[i]
    return solution


class NaturalSpline:
    """自然边界三次样条：两端二阶导数为零。

    节点等距时仍按一般间距推导，便于复用到问题 3 的等弧长采样。
    """

    def __init__(self, xs, ys):
        if len(xs) != len(ys) or len(xs) < 2:
            raise ValueError("样条节点与函数值长度不一致或不足")
        self.xs = [float(x) for x in xs]
        self.ys = [float(y) for y in ys]
        n = len(self.xs)
        self.h = [self.xs[i + 1] - self.xs[i] for i in range(n - 1)]
        if any(h <= 0 for h in self.h):
            raise ValueError("样条节点必须严格递增")
        self.m = [0.0] * n
        if n > 2:
            lower = [self.h[i - 1] for i in range(1, n - 1)]
            diag = [2.0 * (self.h[i - 1] + self.h[i]) for i in range(1, n - 1)]
            upper = [self.h[i] for i in range(1, n - 1)]
            rhs = [6.0 * ((self.ys[i + 1] - self.ys[i]) / self.h[i]
                          - (self.ys[i] - self.ys[i - 1]) / self.h[i - 1])
                   for i in range(1, n - 1)]
            interior = solve_tridiagonal(lower, diag, upper, rhs)
            self.m[1:-1] = interior
        self.b = []
        self.cum = [0.0]
        for i, h in enumerate(self.h):
            self.b.append((self.ys[i + 1] - self.ys[i]) / h
                          - h * (2.0 * self.m[i] + self.m[i + 1]) / 6.0)
            self.cum.append(self.cum[-1] + (
                self.ys[i] * h + self.b[i] * h * h / 2.0
                + self.m[i] * h ** 3 / 6.0
                + (self.m[i + 1] - self.m[i]) * h ** 3 / 24.0))

    def interval(self, s):
        """返回节点区间编号，端点归入最后一个区间。"""
        if s < self.xs[0] - 1e-9 or s > self.xs[-1] + 1e-9:
            raise ValueError("弧长 %.6f 超出样条范围 [%.6f, %.6f]"
                             % (s, self.xs[0], self.xs[-1]))
        s = min(max(s, self.xs[0]), self.xs[-1])
        idx = bisect.bisect_right(self.xs, s) - 1
        return min(idx, len(self.h) - 1)

    def eval(self, s):
        i = self.interval(s)
        t = s - self.xs[i]
        h = self.h[i]
        return (self.ys[i] + self.b[i] * t + self.m[i] * t * t / 2.0
                + (self.m[i + 1] - self.m[i]) * t ** 3 / (6.0 * h))

    def deriv(self, s):
        i = self.interval(s)
        t = s - self.xs[i]
        h = self.h[i]
        return self.b[i] + self.m[i] * t + (self.m[i + 1] - self.m[i]) * t * t / (2.0 * h)

    def integral(self, s):
        """从首节点到 s 的精确积分，被积函数为样条本身。"""
        i = self.interval(s)
        t = s - self.xs[i]
        h = self.h[i]
        return self.cum[i] + (
            self.ys[i] * t + self.b[i] * t * t / 2.0
            + self.m[i] * t ** 3 / 6.0
            + (self.m[i + 1] - self.m[i]) * t ** 4 / (24.0 * h))


def make_splines(sensor_data):
    """由两组传感点曲率生成自然三次样条。"""
    return {
        key: NaturalSpline(item["knots"], item["values"])
        for key, item in sensor_data.items()
    }


def ode_derivative(s, state, spline, sign):
    """平面 Frenet 状态方程：x'=cosθ, y'=sinθ, θ'=sign·κ(s)。"""
    x, y, theta = state
    curvature = spline.eval(s)
    return (math.cos(theta), math.sin(theta), sign * curvature)


def integrate_state(spline, s_end, sign=1.0, theta0=THETA0, step=RK_STEP):
    """经典四阶 Runge-Kutta，输出等步长状态序列。"""
    if s_end <= 0:
        return [(0.0, 0.0, 0.0, theta0)]
    count = max(1, math.ceil(s_end / step))
    h = s_end / count
    state = (0.0, 0.0, theta0)
    states = [(0.0, *state)]
    for i in range(count):
        s = i * h
        k1 = ode_derivative(s, state, spline, sign)
        s2, h2 = s + h / 2.0, h / 2.0
        k2 = ode_derivative(s2, tuple(state[j] + h2 * k1[j] for j in range(3)), spline, sign)
        k3 = ode_derivative(s2, tuple(state[j] + h2 * k2[j] for j in range(3)), spline, sign)
        k4 = ode_derivative(s + h, tuple(state[j] + h * k3[j] for j in range(3)), spline, sign)
        state = tuple(state[j] + h / 6.0 * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j])
                      for j in range(3))
        states.append((s + h, *state))
    return states


def state_at(spline, s, sign=1.0, theta0=THETA0, step=RK_STEP):
    """给定弧长处的状态，根搜索时反复调用。"""
    states = integrate_state(spline, s, sign=sign, theta0=theta0, step=step)
    return states[-1]


def euler_state(spline, s_end, sign=1.0, theta0=THETA0, step=RK_STEP):
    """显式 Euler 对照，用于问题 3 的积分方法敏感性。"""
    count = max(1, math.ceil(s_end / step))
    h = s_end / count
    x = y = 0.0
    theta = theta0
    states = [(0.0, x, y, theta)]
    for i in range(count):
        s = i * h
        dx, dy, dtheta = ode_derivative(s, (x, y, theta), spline, sign)
        x, y, theta = x + h * dx, y + h * dy, theta + h * dtheta
        states.append(((i + 1) * h, x, y, theta))
    return states


def locate_x(spline, targets, sign=-1.0, s_end=S_END, step=DENSE_STEP):
    """反解首次达到指定横坐标的弧长；超出可达横坐标时返回 None。"""
    dense = integrate_state(spline, s_end, sign=sign, step=step)
    x_max = max(item[1] for item in dense)
    found = {}
    for target in targets:
        hit = None
        for i in range(1, len(dense)):
            xa, xb = dense[i - 1][1], dense[i][1]
            if xa <= target <= xb and xb > xa:
                low, high = dense[i - 1][0], dense[i][0]
                for _ in range(34):
                    mid = (low + high) / 2.0
                    if state_at(spline, mid, sign=sign, step=step)[1] < target:
                        low = mid
                    else:
                        high = mid
                hit = (low + high) / 2.0
                break
        found[target] = hit
    return {"states": dense, "x_max": x_max, "s_by_x": found}


# ---------- 问题 3：三次曲线的解析几何 ----------

def original_y(x):
    return x ** 3 + x


def original_dy(x):
    return 3.0 * x * x + 1.0


def original_d2y(x):
    return 6.0 * x


def original_curvature(x):
    return original_d2y(x) / (1.0 + original_dy(x) ** 2) ** 1.5


class ArcTable:
    """用细网格累计梯形积分建立弧长表，并线性反解 x(s)。"""

    def __init__(self, x_end=1.0, count=200000):
        self.xs = [x_end * i / count for i in range(count + 1)]
        self.ss = [0.0]
        for i in range(1, count + 1):
            fa = math.hypot(1.0, original_dy(self.xs[i - 1]))
            fb = math.hypot(1.0, original_dy(self.xs[i]))
            self.ss.append(self.ss[-1] + (self.xs[i] - self.xs[i - 1]) * (fa + fb) / 2.0)
        self.total = self.ss[-1]

    def x_at(self, s):
        if s < -1e-9 or s > self.total + 1e-9:
            raise ValueError("弧长超出三次曲线范围")
        s = min(max(s, 0.0), self.total)
        idx = min(max(bisect.bisect_left(self.ss, s) - 1, 0), len(self.ss) - 2)
        span = self.ss[idx + 1] - self.ss[idx]
        frac = 0.0 if span == 0 else (s - self.ss[idx]) / span
        return self.xs[idx] + frac * (self.xs[idx + 1] - self.xs[idx])


def q3_samples(arc, count):
    """按等弧长取 count 个传感点，返回 s、x 与理论曲率。"""
    if count < 2:
        raise ValueError("传感点数量至少为 2")
    result = []
    for i in range(count):
        s = arc.total * i / (count - 1)
        x = arc.x_at(s)
        result.append({"s_m": s, "x": x, "y": original_y(x),
                       "curvature_m_inv": original_curvature(x)})
    return result


def reconstruction_errors(spline, arc, step, sign=1.0, method="rk4"):
    """按同一弧长网格比较重构点与原始曲线点，返回误差指标。"""
    count = max(2, math.ceil(arc.total / step))
    grid = [arc.total * i / count for i in range(count + 1)]
    integrator = euler_state if method == "euler" else integrate_state
    states = integrator(spline, arc.total, sign=sign, step=arc.total / count)
    sq = []
    gae = 0.0
    curvature_gae = 0.0
    for s, state in zip(grid, states):
        x_true = arc.x_at(s)
        dx = state[1] - x_true
        dy = state[2] - original_y(x_true)
        distance = math.hypot(dx, dy)
        gae = max(gae, distance)
        sq.append(distance * distance)
        curvature_gae = max(curvature_gae, abs(spline.eval(s) - original_curvature(x_true)))
    return {
        "method": method,
        "step_m": arc.total / count,
        "gae": gae,
        "rmse": math.sqrt(sum(sq) / len(sq)),
        "curvature_gae_m_inv": curvature_gae,
        "states": states,
    }


def fmt(value, digits=5):
    """页面与 CSV 共用的数值格式。"""
    return ("%.*f" % (digits, value)) if isinstance(value, (int, float)) else str(value)
