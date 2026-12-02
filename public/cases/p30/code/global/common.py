"""公共层：参数标定、季节性农业周期、食物网模型、积分器、网络指标与成本引擎。

所有路径与结果目录从 case_config 读取。本文件是全局唯一的成本引擎，
各问脚本只调用成本引擎，不复制成本逻辑，保证跨问成本口径一致、增量可比。

模型口径
--------
状态变量为生物量（g C/m^2）或土壤养分（g C/m^2），时间单位为天。
种间作用采用 Lotka-Volterra 型（Holling I 线性功能反应），每个物种带自限项，
保证存在唯一的稳定平衡态（稳定焦点），扰动后收敛而非发散。

参数标定
--------
题面不给任何数值，全部系数属建模假设。为避免"手调参数导致物种灭绝或爆炸"，
本层采用**参照稳态反解**：先给定生态学上合理的参照平衡态 REF，令各方程
dX/dt = 0，每个方程反解一个待定系数（生产者取内禀增长率、消费者取基线死亡率、
分解者与养分库取输入率）。由此 REF 精确成立，其余系数只影响扰动响应与恢复速度。
参照态取值与反解结果在 calibrate() 中显式列出，论文附录可直接复核。
"""

from __future__ import annotations

import collections
import json
import math
from pathlib import Path

from case_config import DATA_DIR, RESULT_DIR, prepare_outputs

# ============================================================
# 1. 物种索引与固定系数
# ============================================================

C, W, P, N, R, B, H, D, S = range(9)
NAMES = {
    C: "作物", W: "杂草", P: "害虫", N: "食虫鸟",
    R: "猛禽", B: "蝙蝠", H: "传粉蜂", D: "分解者", S: "土壤养分",
}
ROLES = {
    C: "生产者", W: "生产者", P: "初级消费者", N: "次级消费者",
    R: "三级消费者", B: "次级消费者", H: "传粉者", D: "分解者", S: "养分库",
}

# 参照平衡态（无化学药剂、无回归物种）。量级参照农田生态系统常见生物量。
REF = {C: 60.0, W: 40.0, P: 8.0, N: 2.0, D: 20.0, S: 40.0}
REF_R, REF_B, REF_H = 1.0, 2.0, 3.0   # 回归物种各自的参照密度

# 固定系数（属建模假设，量级取自生态学常见范围）
FIXED = {
    # 生产者自限与竞争：cWC > cCW 表示杂草对作物的压制强于反向
    "sC": 0.0030, "sW": 0.0035, "cCW": 0.0008, "cWC": 0.0020,
    # 取食（Holling I）与同化效率
    "a1": 0.010, "a2": 0.006, "e1": 0.20, "e2": 0.20,
    # 天敌捕食与同化
    "b1": 0.030, "e3": 0.30, "b2": 0.020, "e5": 0.35, "b3": 0.040, "e4": 0.35,
    # 各营养级自限（保证稳定焦点，避免中性振荡撞零）
    "sP": 0.004, "sN": 0.010, "sR": 0.005, "sB": 0.006, "sH": 0.008,
    # 生产者非捕食损失（作物含收获）
    "mC": 0.040, "mW": 0.035,
    # 传粉蜂：依赖显花资源，mH 为资源饱和下的最大增长率
    "mH": 0.15, "KH": 60.0,
    # 授粉收益：饱和型，上限 phiH+phiB，不构成线性正反馈
    "phiH": 0.35, "phiB": 0.15, "H0": 3.0, "B0": 3.0,
    # 分解者与土壤养分
    "kD": 0.30, "kS": 0.20, "uS": 0.0004, "Tr": 0.010,
    # 化学药剂：剂量 g/m^2、一阶衰减率 1/天、单位浓度附加死亡率
    # 杀虫剂对食虫鸟的非靶标杀伤强于对害虫，体现"害虫再猖獗"
    "herb_dose": 3.0, "herb_decay": 0.010, "herb_mort": 0.030,
    "pest_dose": 2.0, "pest_decay": 0.010, "pest_mort": 0.020,
    "pest_nontarget": 0.060,
}

PARAMS: dict[str, float] = dict(FIXED)

# 基础情景包含的物种（Q1 食物网）
BASE_SPECIES = (C, W, P, N, D, S)
# Q2 物种回归后追加：猛禽（三级消费者）与传粉蜂
REGION_SPECIES = (R, H)
# Q3 引入蝙蝠
BAT_SPECIES = (B,)

# 农业周期：一年 365 天，按生长季编排（题面农业周期各阶段）
YEAR = 365
STAGES = [
    (0, 20, "整地备耕"), (20, 45, "播种出苗"), (45, 110, "营养生长"),
    (110, 150, "施肥与植保"), (150, 195, "生殖生长"), (195, 225, "收获"),
    (225, 365, "秸秆还田与分解"),
]


def season_factor(day: float) -> float:
    """温度与生长季节因子，取值 [0.35, 1.0]，一年一周期。"""
    phase = 2.0 * math.pi * (day % YEAR) / YEAR - math.pi / 2.0
    return 0.675 + 0.325 * math.sin(phase)


# 年均季节因子（用于标定，使参照态对应全年平均生长条件）
G_AVG = 0.675


def stage_of(day: float) -> str:
    """按农业周期返回当前阶段名（一年循环）。"""
    d = day % YEAR
    for start, end, label in STAGES:
        if start <= d < end:
            return label
    return STAGES[-1][2]


def chemical_schedule(herbicide: bool, pesticide: bool) -> list[tuple[int, str, float]]:
    """化学药剂施用计划：(年内天数, 类型, 剂量 g/m^2)。每年两轮植保。"""
    plan: list[tuple[int, str, float]] = []
    for day in (110, 250):
        if herbicide:
            plan.append((day, "herbicide", PARAMS["herb_dose"]))
        if pesticide:
            plan.append((day + 5, "pesticide", PARAMS["pest_dose"]))
    return plan


# ============================================================
# 2. 参数标定：由参照稳态反解待定系数
# ============================================================

def calibration_report() -> dict:
    """返回参照态与反解出的系数，供论文附录与独立验算复核。"""
    return {"参照态": {NAMES[k]: v for k, v in REF.items()},
            "回归物种参照密度": {"猛禽": REF_R, "蝙蝠": REF_B, "传粉蜂": REF_H},
            "反解系数": {k: PARAMS[k] for k in
                        ("bC", "bW", "mP", "mN", "mR", "dB", "dH", "dD", "IS")}}


def _derive() -> None:
    """由 REF 反解各方程的唯一待定系数，使 dX/dt = 0 在 REF 处精确成立。"""
    p = PARAMS
    # 生产者：bC*g - sC*C - cCW*W - a1*P - mC = 0
    p["bC"] = (p["sC"] * REF[C] + p["cCW"] * REF[W]
               + p["a1"] * REF[P] + p["mC"]) / G_AVG
    p["bW"] = (p["sW"] * REF[W] + p["cWC"] * REF[C]
               + p["a2"] * REF[P] + p["mW"]) / G_AVG
    # 害虫：e1*a1*C + e2*a2*W - b1*N - sP*P - mP = 0
    p["mP"] = (p["e1"] * p["a1"] * REF[C] + p["e2"] * p["a2"] * REF[W]
               - p["b1"] * REF[N] - p["sP"] * REF[P])
    # 食虫鸟：e3*b1*P - sN*N - mN = 0
    p["mN"] = p["e3"] * p["b1"] * REF[P] - p["sN"] * REF[N]
    # 猛禽：e4*b3*N - sR*R - mR = 0（在回归物种参照密度处）
    p["mR"] = p["e4"] * p["b3"] * REF[N] - p["sR"] * REF_R
    # 蝙蝠：e5*b2*P - sB*B - dB = 0
    p["dB"] = p["e5"] * p["b2"] * REF[P] - p["sB"] * REF_B
    # 传粉蜂：mH*(C+W)/(C+W+KH) - sH*H - dH = 0
    floral = REF[C] + REF[W]
    p["dH"] = p["mH"] * floral / (floral + p["KH"]) - p["sH"] * REF_H
    # 死亡通量（驱动分解者与养分库）
    dead = (p["mC"] * REF[C] + p["mW"] * REF[W]
            + p["mP"] * REF[P] + p["mN"] * REF[N])
    # 分解者：kD*dead - dD*D = 0
    p["dD"] = p["kD"] * dead / REF[D]
    # 养分库：IS + kS*dead - uS*S*(C+W) - Tr*S = 0
    p["IS"] = (p["uS"] * REF[S] * (REF[C] + REF[W]) + p["Tr"] * REF[S]
               - p["kS"] * dead)


_derive()


# ============================================================
# 3. 食物网右端函数
# ============================================================

def initial_state(opts: dict | None = None) -> dict[int, float]:
    """初始状态：新垦地，作物刚播种，杂草与害虫先于作物建立。

    启用猛禽/蝙蝠/传粉蜂时给其参照密度的一半，否则其增长项乘以自身恒为 0。
    """
    opts = opts or {}
    return {
        C: 10.0, W: 25.0, P: 5.0, N: 1.5, D: 5.0, S: 35.0,
        R: 0.5 * REF_R if opts.get("R") else 0.0,
        B: 0.5 * REF_B if opts.get("B") else 0.0,
        H: 0.5 * REF_H if opts.get("H") else 0.0,
    }


def chemical_state() -> dict[int, float]:
    return {0: 0.0, 1: 0.0}  # 0=除草剂浓度, 1=杀虫剂浓度


def pollination_benefit(state: dict[int, float]) -> float:
    """授粉带来的作物相对生长增益，饱和型，上限 phiH+phiB。"""
    p = PARAMS
    bonus = 0.0
    if state.get(B, 0.0) > 0.0:
        bonus += p["phiB"] * state[B] / (state[B] + p["B0"])
    if state.get(H, 0.0) > 0.0:
        bonus += p["phiH"] * state[H] / (state[H] + p["H0"])
    return bonus


def rhs(state: dict[int, float], day: float, chem: dict[int, float],
        opts: dict) -> dict[int, float]:
    """食物网 ODE 右端。opts 控制是否启用猛禽/蝙蝠/传粉蜂。

    所有导数必须基于原始状态一次算完再返回，不能边算边覆盖状态，
    否则后续物种会拿前面物种的导数当生物量使用。
    """
    x = dict(state)
    p = PARAMS
    herb = chem.get(0, 0.0)
    pest = chem.get(1, 0.0)
    g = season_factor(day)
    use_R, use_B, use_H = opts["R"], opts["B"], opts["H"]

    d: dict[int, float] = {key: 0.0 for key in state}

    # 生产者：内禀增长（含授粉增益）+ 自限 + 种间竞争 + 被取食 + 收获与死亡
    poll = pollination_benefit(x)
    d[C] = x[C] * (p["bC"] * g * (1.0 + poll)
                   - p["sC"] * x[C] - p["cCW"] * x[W]
                   - p["a1"] * x[P] - p["mC"])
    d[W] = x[W] * (p["bW"] * g
                   - p["sW"] * x[W] - p["cWC"] * x[C]
                   - p["a2"] * x[P] - p["mW"] - p["herb_mort"] * herb)

    # 初级消费者（害虫）：取食转化 - 天敌捕食 - 自限 - 死亡（含杀虫剂）
    d[P] = x[P] * (p["e1"] * p["a1"] * x[C] + p["e2"] * p["a2"] * x[W]
                   - p["b1"] * x[N]
                   - (p["b2"] * x[B] if use_B else 0.0)
                   - p["sP"] * x[P]
                   - p["mP"] - p["pest_mort"] * pest)

    # 次级消费者（食虫鸟）：捕食转化 - 自限 - 被猛禽捕食 - 死亡（含非靶标杀伤）
    d[N] = x[N] * (p["e3"] * p["b1"] * x[P]
                   - (p["b3"] * x[R] if use_R else 0.0)
                   - p["sN"] * x[N]
                   - p["mN"] - p["pest_nontarget"] * pest)

    # 三级消费者（猛禽，Q2 物种回归）
    if use_R:
        d[R] = x[R] * (p["e4"] * p["b3"] * x[N] - p["sR"] * x[R] - p["mR"])

    # 蝙蝠（Q3：食虫 + 授粉）
    if use_B:
        d[B] = x[B] * (p["e5"] * p["b2"] * x[P] - p["sB"] * x[B] - p["dB"])

    # 传粉蜂（Q2 物种回归）：依赖显花资源的饱和增长
    if use_H:
        floral = x[C] + x[W]
        d[H] = x[H] * (p["mH"] * floral / (floral + p["KH"])
                       - p["sH"] * x[H] - p["dH"])

    # 死亡通量：驱动分解者与土壤养分
    dead = (p["mC"] * x[C] + p["mW"] * x[W] + p["mP"] * x[P] + p["mN"] * x[N]
            + (p["mR"] * x[R] if use_R else 0.0)
            + (p["dB"] * x[B] if use_B else 0.0)
            + (p["dH"] * x[H] if use_H else 0.0))
    d[D] = p["kD"] * dead - p["dD"] * x[D]

    # 土壤养分：残体与粪便输入、被生产者吸收、径流输出
    d[S] = (p["IS"] + p["kS"] * dead
            - p["uS"] * x[S] * (x[C] + x[W]) - p["Tr"] * x[S])
    return d


def _clip(state: dict[int, float]) -> dict[int, float]:
    return {k: (0.0 if v < 0.0 else v) for k, v in state.items()}


def _scale(vec: dict[int, float], factor: float) -> dict[int, float]:
    return {k: v * factor for k, v in vec.items()}


def _add(a: dict[int, float], b: dict[int, float]) -> dict[int, float]:
    return {k: a[k] + b[k] for k in a}


# ============================================================
# 4. 积分器
# ============================================================

def integrate(days: int = 3 * YEAR, dt: float = 0.5,
              herbicide: bool = True, pesticide: bool = True,
              opts: dict | None = None, samples: int = 0) -> dict:
    """RK4 积分。返回时间序列与终态；samples>0 时按等间隔采样。"""
    opts = dict(opts or {})
    opts.setdefault("R", False)
    opts.setdefault("B", False)
    opts.setdefault("H", False)
    state = initial_state(opts)
    chem = chemical_state()
    schedule = {day: (kind, dose) for day, kind, dose in chemical_schedule(herbicide, pesticide)}

    times, series = [], []
    every = max(1, int(round(days / samples / dt))) if samples else 0
    for i in range(int(days / dt) + 1):
        day = i * dt
        # 药剂浓度按一阶衰减解析推进，不在 rhs 内修改，避免 RK4 子步骤重复衰减
        chem[0] *= math.exp(-PARAMS["herb_decay"] * dt)
        chem[1] *= math.exp(-PARAMS["pest_decay"] * dt)
        kind, dose = schedule.get(int(day % YEAR), (None, 0.0))
        if kind is not None:
            chem[0 if kind == "herbicide" else 1] += dose
        if every and i % every == 0:
            times.append(day)
            series.append(dict(state))
        k1 = rhs(state, day, chem, opts)
        k2 = rhs(_add(state, _scale(k1, 0.5 * dt)), day + 0.5 * dt, chem, opts)
        k3 = rhs(_add(state, _scale(k2, 0.5 * dt)), day + 0.5 * dt, chem, opts)
        k4 = rhs(_add(state, _scale(k3, dt)), day + dt, chem, opts)
        for key in state:
            state[key] += dt / 6.0 * (k1[key] + 2 * k2[key] + 2 * k3[key] + k4[key])
        state = _clip(state)
    times.append(float(days))
    series.append(dict(state))
    return {"times": times, "series": series, "final": dict(state)}


def steady_state(**kwargs) -> dict[int, float]:
    """周期平均平衡态：取最后完整一年的平均，消除季节相位影响。

    必须显式采样——samples=0 时序列只有终点一个点，取"最后一年均值"
    会退化成终点瞬时值（恰好落在冬季低谷，系统性低估生物量）。
    """
    kwargs.setdefault("days", 3 * YEAR)
    kwargs["samples"] = kwargs["days"]        # 每天一个采样点
    run = integrate(**kwargs)
    dt = run["times"][1] - run["times"][0] if len(run["times"]) > 1 else 1.0
    span = max(1, int(round(YEAR / dt)))
    tail = run["series"][-span:]
    out = {}
    for key in run["final"]:
        out[key] = sum(point[key] for point in tail) / len(tail)
    return out


# ============================================================
# 5. 碳流网络与稳定性指标
# ============================================================

# 捕食关系：(被捕食, 捕食者) -> 系数键
TROPHIC_EDGES = {
    (C, P): "a1", (W, P): "a2", (P, N): "b1", (P, B): "b2", (N, R): "b3",
}
# 死亡通量进入分解者的系数键
DECOMP_EDGES = {C: "mC", W: "mW", P: "mP", N: "mN", R: "mR", B: "dB", H: "dH"}
# 基础食物网内始终存在的捕食者
ALWAYS_PREDATORS = (P, N)


def carbon_flows(state: dict[int, float], opts: dict) -> dict[tuple[int, int], float]:
    """有向碳流：捕食边取 c_ij*X_i*X_j，死亡边取 m_i*X_i。"""
    flows: dict[tuple[int, int], float] = {}
    for (prey, predator), key in TROPHIC_EDGES.items():
        enabled = predator in ALWAYS_PREDATORS or bool(opts.get(predator, False))
        if enabled and state.get(prey, 0.0) > 0.0 and state.get(predator, 0.0) > 0.0:
            flows[(prey, predator)] = PARAMS[key] * state[prey] * state[predator]
    for node, key in DECOMP_EDGES.items():
        if state.get(node, 0.0) > 0.0:
            flows[(node, D)] = PARAMS[key] * state[node]
    return flows


def present_nodes(state: dict[int, float]) -> list[int]:
    return [key for key in BASE_SPECIES + REGION_SPECIES + BAT_SPECIES
            if state.get(key, 0.0) > 0.0]


def all_pairs_distance(adj: list[list[float]], n: int) -> list[list[float]]:
    """无权最短路径（Floyd-Warshall），不可达记 inf。"""
    dist = [[math.inf] * n for _ in range(n)]
    for i in range(n):
        dist[i][i] = 0.0
    for i in range(n):
        for j in range(n):
            if adj[i][j] > 0:
                dist[i][j] = 1.0
    for k in range(n):
        for i in range(n):
            if dist[i][k] == math.inf:
                continue
            for j in range(n):
                if dist[k][j] != math.inf and dist[i][k] + dist[k][j] < dist[i][j]:
                    dist[i][j] = dist[i][k] + dist[k][j]
    return dist


def network_metrics(state: dict[int, float], opts: dict) -> dict:
    """连通度、平均食物链长、Perron 根、Shannon 流多样性与 May 稳定性判据。

    May 判据：随机矩阵稳定的充分条件是 sigma*sqrt(n*C) < 1，
    其中 C 为连通度、sigma 为归一化相互作用强度标准差。
    本层取 stability_index = 1/(1+sigma*sqrt(n*C)) ∈ (0,1]，越大越稳定。
    """
    nodes = present_nodes(state)
    index = {node: i for i, node in enumerate(nodes)}
    flows = carbon_flows(state, opts)
    edges = [(index[a], index[b]) for (a, b) in flows
             if a in index and b in index and flows[(a, b)] > 0.0]
    n, m = len(nodes), len(edges)

    # 连通度：实际边数占可能的有向边数（不含自环）
    connectance = m / (n * (n - 1)) if n > 1 else 0.0

    adj = [[0.0] * n for _ in range(n)]
    for a, b in edges:
        adj[a][b] = flows[(nodes[a], nodes[b])]
    dist = all_pairs_distance(adj, n)
    chain_lengths = [dist[i][j] for i in range(n) for j in range(n)
                     if i != j and math.isfinite(dist[i][j])]
    avg_chain = sum(chain_lengths) / len(chain_lengths) if chain_lengths else 0.0

    lam = perron_root(adj)

    # Shannon 流多样性（以流量占比为分布）
    total = sum(flows.values())
    shannon = 0.0
    if total > 0:
        for value in flows.values():
            if value > 0.0:
                prob = value / total
                shannon -= prob * math.log(prob)

    # May 稳定性判据：相互作用强度用流量相对均值衡量
    strengths = [v for v in flows.values() if v > 0.0]
    sigma = 0.0
    if strengths:
        mean = sum(strengths) / len(strengths)
        if mean > 0:
            var = sum((v / mean - 1.0) ** 2 for v in strengths) / len(strengths)
            sigma = math.sqrt(var)
    may = sigma * math.sqrt(n * connectance) if n > 0 else 0.0

    return {
        "nodes": [NAMES[i] for i in nodes],
        "node_count": n,
        "edge_count": m,
        "connectivity": connectance,
        "avg_chain_length": avg_chain,
        "lambda_max": lam,
        "shannon": shannon,
        "may_criterion": may,
        "stability_index": 1.0 / (1.0 + may),
        "centrality": centralities(adj, n, dist),
    }


def perron_root(matrix: list[list[float]], iters: int = 4000) -> float:
    """非负矩阵最大特征值，幂迭代（Rayleigh 商）。"""
    n = len(matrix)
    if n == 0:
        return 0.0
    vec = [1.0 / math.sqrt(n)] * n
    root = 0.0
    for _ in range(iters):
        new = [sum(matrix[i][j] * vec[j] for j in range(n)) for i in range(n)]
        norm = math.sqrt(sum(v * v for v in new))
        if norm <= 1e-12:
            return root
        root = sum(new[i] * vec[i] for i in range(n))  # ||vec||=1 时的 Rayleigh 商
        new = [v / norm for v in new]
        if max(abs(new[i] - vec[i]) for i in range(n)) < 1e-12:
            break
        vec = new
    return root


def centralities(adj: list[list[float]], n: int, dist: list[list[float]]) -> dict:
    """介数（Brandes）、接近度与特征向量中心性。"""
    between = [0.0] * n
    for src in range(n):
        order, pred = [], [[] for _ in range(n)]
        sigma = [0.0] * n
        depth = [-1] * n
        sigma[src] = 1.0
        depth[src] = 0
        queue = collections.deque([src])
        while queue:
            v = queue.popleft()
            order.append(v)
            for w in range(n):
                if adj[v][w] <= 0.0:
                    continue
                if depth[w] < 0:
                    depth[w] = depth[v] + 1
                    queue.append(w)
                if depth[w] == depth[v] + 1:
                    sigma[w] += sigma[v]
                    pred[w].append(v)
        delta = [0.0] * n
        while order:
            w = order.pop()
            for v in pred[w]:
                delta[v] += (sigma[v] / sigma[w]) * (1.0 + delta[w])
            if w != src:
                between[w] += delta[w]

    closeness = []
    for i in range(n):
        reach = [dist[i][j] for j in range(n) if i != j and math.isfinite(dist[i][j])]
        closeness.append(len(reach) / sum(reach) if reach else 0.0)

    return {"betweenness": between, "closeness": closeness,
            "eigenvector": eigen_centrality(adj, n)}


def eigen_centrality(adj: list[list[float]], n: int, iters: int = 3000) -> list[float]:
    vec = [1.0 / math.sqrt(n)] * n
    for _ in range(iters):
        new = [sum(adj[i][j] * vec[j] for j in range(n)) for i in range(n)]
        norm = math.sqrt(sum(v * v for v in new))
        if norm <= 1e-12:
            return vec
        new = [v / norm for v in new]
        if max(abs(new[i] - vec[i]) for i in range(n)) < 1e-12:
            return new
        vec = new
    return vec


# ============================================================
# 6. 成本引擎（全局唯一，各问共用）
# ============================================================

# 单位：USD/公顷/年；产量 kg/公顷；价格 USD/kg
COSTS = {
    "常规": {
        "投入": {"除草剂": 120.0, "杀虫剂": 180.0, "化肥": 220.0, "种子": 90.0,
                 "机械": 150.0, "人工": 260.0},
        "产出价格": 0.40, "产量系数": 1.00, "产量": 8000.0,
    },
    "有机": {
        "投入": {"堆肥": 260.0, "生物防治": 140.0, "人工除草": 340.0, "覆盖作物": 80.0,
                 "种子": 90.0, "机械": 150.0},
        "产出价格": 0.52, "产量系数": 0.80, "产量": 8000.0,
    },
    "再生": {
        "投入": {"堆肥": 260.0, "生物防治": 140.0, "人工除草": 340.0, "覆盖作物": 80.0,
                 "种子": 90.0, "机械": 150.0, "土壤改良": 120.0},
        "产出价格": 0.50, "产量系数": 0.88, "产量": 8000.0,
    },
}
DISCOUNT = 0.05
YEARS = 10
# 生态服务货币化：每公顷每年 USD，按生物多样性与稳定性折算
ECOSYSTEM_SERVICE = {"常规": 0.0, "有机": 120.0, "再生": 200.0}


def cost_engine(scheme: str, years: int = YEARS) -> dict:
    """计算单方案多年净现值。"""
    if scheme not in COSTS:
        raise ValueError(f"未知方案：{scheme}")
    spec = COSTS[scheme]
    unit_cost = sum(spec["投入"].values())
    yield_kg = spec["产量"] * spec["产量系数"]
    revenue = yield_kg * spec["产出价格"]
    service = ECOSYSTEM_SERVICE[scheme]
    rows = []
    for year in range(1, years + 1):
        net = revenue - unit_cost + service
        rows.append({"年份": year, "投入": unit_cost, "产出收入": revenue,
                     "生态服务": service, "净现金流": net})
    npv = sum(row["净现金流"] / (1.0 + DISCOUNT) ** (row["年份"] - 1) for row in rows)
    return {
        "方案": scheme,
        "单位投入": unit_cost,
        "单位收入": revenue,
        "产量": yield_kg,
        "生态服务": service,
        "净现值": npv,
        "年净现金流": rows[0]["净现金流"],
        "明细": rows,
    }


# ============================================================
# 7. 输出工具
# ============================================================

def write_csv(path: Path, header: list[str], rows: list[list]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = [",".join(header)]
    lines += [",".join(_fmt(v) for v in row) for row in rows]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def _fmt(value) -> str:
    if isinstance(value, float):
        return f"{value:.6g}"
    return str(value)


def write_json(path: Path, payload: dict) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def load_json(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def data_dir() -> Path:
    prepare_outputs()
    return DATA_DIR


def result_dir() -> Path:
    prepare_outputs()
    return RESULT_DIR
