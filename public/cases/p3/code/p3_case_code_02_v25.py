import pandas as pd
import numpy as np
import pulp

# ─────────────────────────────────────────────────────────────
# 沙箱路径约定（原代码写死 E:\Desktop\... 本机绝对路径，已统一改造）
#   输入：data/<原始附件>         ← 平台把赛题数据装进 data/
#   产物：output/<问号>/<文件>     ← 跑完存到平台，下一步运行会自动装回来
#   相对路径在任何机器、任何环境下都成立，不需要再改代码。
# ─────────────────────────────────────────────────────────────
import os
# 代码可能被放在工作区根目录，也可能被放进子目录里跑 —— 这里把工作目录锚到
# 含 data/ 或 output/ 的那一级，于是下面所有 data/... 与 output/... 都指向同一个地方。
def _smyy_root(start):
    cur = os.path.abspath(start)
    for _ in range(8):
        if os.path.isdir(os.path.join(cur, "data")) or os.path.isdir(os.path.join(cur, "output")):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    return os.path.abspath(start)


os.chdir(_smyy_root(os.getcwd()))

# ── 输入回退（2026-10-28）────────────────────────────────────
# result1/2/3/4-2/4-3.xlsx 这类文件既是上一步的产物，也作为附件上传过。
# 上一步没跑时 output/ 里没有它，读到这里就会 FileNotFoundError。
# 下面给读取函数挂一层回退：文件不存在就去 data/ 找同名文件，
# 仍然只影响「读」，写路径原样透传。
def _smyy_install_input_fallback():
    import os as _os

    def _alt(path):
        if isinstance(path, (bytes, bytearray)):
            return path
        if not isinstance(path, (str, _os.PathLike)):
            return path
        try:
            text = _os.fspath(path)
        except TypeError:
            return path
        if not isinstance(text, str) or not text or _os.path.exists(text):
            return path
        base = _os.path.basename(text)
        if not base:
            return path
        for cand in ("data/" + base, "output/" + base, base):
            if _os.path.exists(cand):
                return cand
        for root, _dirs, files in _os.walk("output"):
            if base in files:
                return _os.path.join(root, base)
        return path

    try:
        import pandas as _pd

        def _wrap(fn):
            def inner(io, *a, **k):
                return fn(_alt(io), *a, **k)
            return inner

        _excel_file = _pd.ExcelFile
        for _name in ("read_excel", "read_csv", "read_table", "read_json",
                      "read_pickle", "read_parquet", "read_html", "read_fwf"):
            _fn = getattr(_pd, _name, None)
            if _fn is not None:
                setattr(_pd, _name, _wrap(_fn))
        _pd.ExcelFile = _wrap(_excel_file)
    except Exception:
        pass

    try:
        import numpy as _np

        _np_load = _np.load
        _np.load = lambda f, *a, **k: _np_load(_alt(f), *a, **k)
    except Exception:
        pass

    try:
        import json as _json

        _json_load = _json.load

        def _json_guard(fp, *a, **k):
            if hasattr(fp, "read"):
                return _json_load(fp, *a, **k)
            with open(_alt(fp), "r", encoding=k.pop("encoding", "utf-8")) as _fh:
                return _json_load(_fh, *a, **k)

        _json.load = _json_guard
    except Exception:
        pass

    import builtins
    _open = builtins.open

    def _guarded_open(file, mode="r", *a, **k):
        if isinstance(mode, str) and "r" in mode and "+" not in mode:
            return _open(_alt(file), mode, *a, **k)
        return _open(file, mode, *a, **k)

    builtins.open = _guarded_open


_smyy_install_input_fallback()
OUT_DIR = "output/1"
os.makedirs(OUT_DIR, exist_ok=True)

# ============================================================
# 1. 读取预处理数据
# ============================================================
file_path = "output/1/附件1_预处理后.xlsx"
df = pd.read_excel(file_path, sheet_name="预处理数据")

T = len(df)
dt = 10 / 60.0

p = df["电价_元每kWh"].values
EL = df["负载电量_kWh"].values
EPV = df["光伏电量_kWh"].values

print(f"时段数 T = {T}")
print(f"全天负载电量 = {EL.sum():.2f} kWh")
print(f"全天光伏电量 = {EPV.sum():.2f} kWh")

# ============================================================
# 2. 储能参数
# ============================================================
eta = 0.9  # 充放电效率
S_min = 1200.0  # 储能最小电量
S_max = 10800.0  # 储能最大电量
P_max = 5000.0  # 最大充放电功率 kW
C_max = P_max * dt  # 每10分钟最大充/放电量 ≈ 833.33 kWh


# ============================================================
# 3. 封装求解函数
# ============================================================
def solve_problem1(fix_S0=None):

    model = pulp.LpProblem("Problem1_Microgrid", pulp.LpMinimize)

    # 决策变量
    x = [pulp.LpVariable(f"x_{t}", lowBound=0) for t in range(T)]
    c = [pulp.LpVariable(f"c_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    d = [pulp.LpVariable(f"d_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    w = [pulp.LpVariable(f"w_{t}", lowBound=0) for t in range(T)]
    S = [pulp.LpVariable(f"S_{t}", lowBound=S_min, upBound=S_max) for t in range(T)]
    u = [pulp.LpVariable(f"u_{t}", cat="Binary") for t in range(T)]

    # 自由初始电量变量
    if fix_S0 is None:
        S_start = pulp.LpVariable("S_start", lowBound=S_min, upBound=S_max)
    else:
        S_start = fix_S0

    # 目标函数
    model += pulp.lpSum(p[t] * x[t] for t in range(T))

    # 约束
    for t in range(T):
        # 电量平衡
        model += (x[t] + EPV[t] + d[t] == EL[t] + c[t] + w[t], f"Balance_{t}")
        # 充放电互斥
        model += c[t] <= C_max * u[t], f"ChargeLink_{t}"
        model += d[t] <= C_max * (1 - u[t]), f"DischargeLink_{t}"

    # 储能电量递推
    for t in range(T):
        if t == 0:
            model += (S[t] == S_start + eta * c[t] - d[t] / eta, f"SOC_0")
        else:
            model += (S[t] == S[t - 1] + eta * c[t] - d[t] / eta, f"SOC_{t}")

    # 0点和24点储电量相同
    model += S[T - 1] == S_start, "CycleConstraint"

    # 求解
    solver = pulp.PULP_CBC_CMD(msg=False, timeLimit=300, gapRel=0.0, gapAbs=0.0)
    model.solve(solver)

    # 提取结果
    x_val = np.array([pulp.value(x[t]) for t in range(T)])
    c_val = np.array([pulp.value(c[t]) for t in range(T)])
    d_val = np.array([pulp.value(d[t]) for t in range(T)])
    w_val = np.array([pulp.value(w[t]) for t in range(T)])
    S_val = np.array([pulp.value(S[t]) for t in range(T)])

    total_buy = x_val.sum()
    total_cost = (p * x_val).sum()
    S_start_val = pulp.value(S_start) if fix_S0 is None else fix_S0

    return {
        "status": pulp.LpStatus[model.status],
        "x": x_val, "c": c_val, "d": d_val, "w": w_val, "S": S_val,
        "total_buy": total_buy, "total_cost": total_cost,
        "S_start": S_start_val, "S_end": S_val[-1]
    }


# ============================================================
# 4. 分别求解：自由初始电量 vs 固定6000
# ============================================================
print("\n" + "=" * 50)
print("求解自由初始电量模型（理论最优经济性）...")
res_free = solve_problem1(fix_S0=None)
print(f"求解状态: {res_free['status']}")
print(f"最优初始储电量 S_0 = {res_free['S_start']:.2f} kWh")
print(f"最优结束储电量 S_24 = {res_free['S_end']:.2f} kWh")
print(f"全天购电费 = {res_free['total_cost']:.2f} 元")
print(f"全天购电量 = {res_free['total_buy']:.2f} kWh")

print("\n" + "=" * 50)
print("求解固定初始电量6000模型（实际连续运行）...")
res_fixed = solve_problem1(fix_S0=6000.0)
print(f"求解状态: {res_fixed['status']}")
print(f"初始储电量 S_0 = {res_fixed['S_start']:.2f} kWh")
print(f"结束储电量 S_24 = {res_fixed['S_end']:.2f} kWh")
print(f"全天购电费 = {res_fixed['total_cost']:.2f} 元")
print(f"全天购电量 = {res_fixed['total_buy']:.2f} kWh")

# ============================================================
# 5. 对比分析
# ============================================================
diff_cost = res_fixed['total_cost'] - res_free['total_cost']
print("\n" + "=" * 50)
print("【方案C 对比分析】")
print(f"自由初始电量最优费用: {res_free['total_cost']:.2f} 元 (S_0={res_free['S_start']:.2f})")
print(f"固定6000初始电量费用: {res_fixed['total_cost']:.2f} 元 (S_0=6000.00)")
print(f"固定6000相比自由变量的经济损失: {diff_cost:.2f} 元 ({diff_cost / res_free['total_cost'] * 100:.4f}%)")
if diff_cost < 1e-3:
    print("结论：固定6000恰好也是经济最优解，无需折中。")
else:
    print("结论：固定6000牺牲了少量经济性，但保证了全年仿真初值连续性，工程上可接受。")


# ============================================================
# 6. 输出Excel函数
# ============================================================
def save_result(res, filename):
    x_val, c_val, d_val, S_val = res["x"], res["c"], res["d"], res["S"]
    S_start, S_end = res["S_start"], res["S_end"]
    total_buy, total_cost = res["total_buy"], res["total_cost"]

    # 计划购电量
    def fmt_time(t_str):
        return "0:00+1" if t_str == "24:00" else t_str

    time_labels = []
    for i in range(T):
        start = fmt_time(df.loc[i, "开始时间"])
        end = fmt_time(df.loc[i, "结束时间"])
        time_labels.append(f"{start}-{end}")

    buy_df = pd.DataFrame({
        "时间段": time_labels,
        "购电量": np.round(x_val, 4)
    })

    # 充放电量
    segments = [
        ("0:00-4:00", 0, 24),
        ("4:00-8:00", 24, 48),
        ("8:00-12:00", 48, 72),
        ("12:00-16:00", 72, 96),
        ("16:00-20:00", 96, 120),
        ("20:00-24:00", 120, 144),
    ]
    seg_rows = []
    for name, a, b in segments:
        seg_rows.append({
            "时间段": name,
            "充电量": round(c_val[a:b].sum(), 4),
            "放电量": round(d_val[a:b].sum(), 4),
        })
    seg_df = pd.DataFrame(seg_rows)

    soc_df = pd.DataFrame({
        "时刻": ["0:00", "24:00"],
        "储电量": [round(S_start, 4), round(S_end, 4)]
    })

    with pd.ExcelWriter(filename, engine="openpyxl") as writer:
        buy_df.to_excel(writer, sheet_name="计划购电量", index=False)
        seg_df.to_excel(writer, sheet_name="充放电量", index=False, startrow=0, startcol=0)
        soc_df.to_excel(writer, sheet_name="充放电量", index=False, startrow=0, startcol=3)

    print(f"\n结果已保存到 {filename}")
    print(f"  全天购电量: {total_buy:.2f} kWh")
    print(f"  全天购电费: {total_cost:.2f} 元")
    print(f"  0:00 储电量: {S_start:.2f} kWh")
    print(f"  24:00 储电量: {S_end:.2f} kWh")


save_result(res_free, "output/1/result1_自由初始电量.xlsx")
save_result(res_fixed, "output/1/result1_固定6000.xlsx")

# ============================================================
# 7. 关键检查与指定时段输出（以固定6000为例）
# ============================================================
print("\n" + "=" * 50)
print("【固定6000模型 指定时段购电量】")
targets = ["10:00-10:10", "12:00-12:10", "14:00-14:10",
           "16:00-16:10", "18:00-18:10", "20:00-20:10"]

for target in targets:
    start, end = target.split("-")
    mask = (df["开始时间"] == start) & (df["结束时间"] == end)
    if mask.any():
        idx = df.index[mask][0]
        print(f"{target}: {res_fixed['x'][idx]:.2f} kWh")
    else:
        print(f"{target}: 未找到")

print(f"\n全天购电量：{res_fixed['total_buy']:.2f} kWh")
print(f"全天购电费：{res_fixed['total_cost']:.2f} 元")

# 同时充放电检查
print(f"\n是否有同时充放电：{np.any((res_fixed['c'] > 1e-6) & (res_fixed['d'] > 1e-6))}")
print(f"储能电量范围：min={res_fixed['S'].min():.2f}, max={res_fixed['S'].max():.2f}")


# ============================================================
# 8. 可视化
# ============================================================
import matplotlib.pyplot as plt
import matplotlib

matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False

def fmt_time_plot(t_str):
    return "0:00+1" if t_str == "24:00" else t_str

time_labels_plot = []
for i in range(T):
    start = fmt_time_plot(str(df.loc[i, "开始时间"]))
    end = fmt_time_plot(str(df.loc[i, "结束时间"]))
    time_labels_plot.append(f"{start}-{end}")

# ---------- 构造绘图数据（固定6000模型） ----------
x_fixed = res_fixed["x"]
c_fixed = res_fixed["c"]
d_fixed = res_fixed["d"]
S_fixed = res_fixed["S"]
w_fixed = res_fixed["w"]
S0_fixed = res_fixed["S_start"]
S24_fixed = res_fixed["S_end"]
cost_fixed = res_fixed["total_cost"]

# ---------- 构造绘图数据（自由初始电量模型） ----------
S_free = res_free["S"]
cost_free = res_free["total_cost"]
S0_free = res_free["S_start"]

plot_df = pd.DataFrame({
    "时间段": time_labels_plot,
    "电价": df["电价_元每kWh"].values,
    "负载电量": df["负载电量_kWh"].values,
    "光伏电量": df["光伏电量_kWh"].values,
    "计划购电量": x_fixed,
    "充电量": c_fixed,
    "放电量": d_fixed,
    "弃电量": w_fixed,
    "时段末储电量": S_fixed,
})

plot_df_free = pd.DataFrame({
    "时段末储电量": S_free,
})

x_axis = np.arange(len(plot_df))
tick_idx = np.arange(0, len(plot_df), 12)
tick_labels = [plot_df["时间段"].iloc[i].split("-")[0] for i in tick_idx]

# ---------- 图1：电价—购电量—光伏—负载时序图 ----------
fig, ax1 = plt.subplots(figsize=(14, 6))
ax1.bar(x_axis, plot_df["计划购电量"], width=0.8, color="steelblue", alpha=0.6, label="计划购电量")
ax1.plot(x_axis, plot_df["负载电量"], color="black", linewidth=2, label="负载电量")
ax1.plot(x_axis, plot_df["光伏电量"], color="green", linewidth=2, label="光伏电量")
ax1.set_ylabel("电量 (kWh)")
ax1.set_xlabel("时间")
ax1.set_xticks(tick_idx)
ax1.set_xticklabels(tick_labels, rotation=45)
ax1.legend(loc="upper left")

ax2 = ax1.twinx()
ax2.plot(x_axis, plot_df["电价"], color="red", linestyle="--", linewidth=1.5, label="电价")
ax2.set_ylabel("电价 (元/kWh)")
ax2.legend(loc="upper right")

plt.title("典型日电价、购电量、光伏与负载时序图")
plt.tight_layout()
plt.savefig("output/1/图1_电价购电光伏负载.png", dpi=300)
plt.close()

# ---------- 图2：储能SOC轨迹 + 充放电联合图 ----------
fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(14, 8), sharex=True)

ax1.plot(x_axis, plot_df["时段末储电量"], color="purple", linewidth=2, label="储能电量")
ax1.axhline(1200, color="red", linestyle="--", linewidth=1, label="下限 1200")
ax1.axhline(10800, color="red", linestyle="--", linewidth=1, label="上限 10800")
ax1.axhline(6000, color="gray", linestyle=":", linewidth=1, label="初始/结束 6000")
ax1.set_ylabel("储电量 (kWh)")
ax1.set_title("储能SOC轨迹与充放电策略")
ax1.legend(loc="upper right")

ax2.bar(x_axis, plot_df["充电量"], width=0.8, color="green", alpha=0.6, label="充电量")
ax2.bar(x_axis, -plot_df["放电量"], width=0.8, color="orange", alpha=0.6, label="放电量")
ax2.axhline(0, color="black", linewidth=0.8)
ax2.set_ylabel("充放电量 (kWh)")
ax2.set_xlabel("时间")
ax2.set_xticks(tick_idx)
ax2.set_xticklabels(tick_labels, rotation=45)
ax2.legend(loc="upper right")

plt.tight_layout()
plt.savefig("output/1/图2_储能SOC与充放电.png", dpi=300)
plt.close()

# ---------- 图3：固定6000 vs 自由初始电量 SOC轨迹对比 ----------
fig, ax2 = plt.subplots(figsize=(14, 5))

ax2.plot(x_axis, plot_df_free["时段末储电量"], color="skyblue", linewidth=2,
         label="自由初始电量 (S0=%.0f)" % S0_free)
ax2.plot(x_axis, plot_df["时段末储电量"], color="salmon", linewidth=2, linestyle="--",
         label="固定6000 (S0=6000)")
ax2.axhline(1200, color="red", linestyle=":", linewidth=1)
ax2.axhline(10800, color="red", linestyle=":", linewidth=1)
ax2.set_ylabel("储电量 (kWh)")
ax2.set_xlabel("时间")
ax2.set_xticks(tick_idx)
ax2.set_xticklabels(tick_labels, rotation=45)
ax2.set_title("两种方案SOC轨迹对比")
ax2.legend()

plt.tight_layout()
plt.savefig("output/1/图3_SOC轨迹对比.png", dpi=300)
plt.close()

print("\n四张可视化图已保存为 PNG 文件，存放在输出目录。")