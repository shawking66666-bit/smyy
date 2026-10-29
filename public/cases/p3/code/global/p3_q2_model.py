import pandas as pd
import numpy as np
import pulp
from datetime import datetime, timedelta
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt
from sklearn.ensemble import RandomForestRegressor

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
OUT_DIR = "output/2"
os.makedirs(OUT_DIR, exist_ok=True)

# ============================================================
# 0. 全局参数
# ============================================================
eta_base = 0.9
S_init_base = 6000.0
S_min = 1200.0
S_max = 10800.0
P_max = 5000.0
dt = 10 / 60.0
C_max = P_max * dt
emergency_mult_base = 5.0
N_LAGS = 7
inv_eta = 1.0 / eta_base
RF_MIN_TRAIN_DAYS = 59
# ============================================================
# 1. 读取附件1
# ============================================================
file1 = "output/1/附件1_预处理后.xlsx"
df1 = pd.read_excel(file1, sheet_name="预处理数据")
T = len(df1)
price = df1["电价_元每kWh"].values
start_times = df1["开始时间"].astype(str).values
end_times = df1["结束时间"].astype(str).values

# ============================================================
# 2. 读取附件2预处理后数据
# ============================================================
file2 = "output/2/附件2_预处理后.xlsx"
load_df = pd.read_excel(file2, sheet_name="小区负载电量")
pv_df = pd.read_excel(file2, sheet_name="光伏发电量")

load_df["日期"] = pd.to_datetime(load_df["日期"]).dt.date
pv_df["日期"] = pd.to_datetime(pv_df["日期"]).dt.date

time_labels_144 = [c for c in load_df.columns if c != "日期"]
if len(time_labels_144) != T:
    raise ValueError(f"附件2预处理后列数不是 {T}")

load_energy = load_df[time_labels_144].values
pv_energy = pv_df[time_labels_144].values

date_to_idx = {d: i for i, d in enumerate(load_df["日期"].values)}
train_dates = list(load_df["日期"].values)

all_dates = []
cur = datetime(2025, 1, 1).date()
end_sim = datetime(2025, 12, 31).date()
while cur <= end_sim:
    all_dates.append(cur)
    cur += timedelta(days=1)

output_start = datetime(2025, 2, 1).date()

# ============================================================
# 3. 随机森林：仅用于负载预测
# ============================================================
def build_training_data(load_arr, dates_list, n_lags=N_LAGS):
    """仅构造负载训练集"""
    X, y_load = [], []
    for i in range(n_lags, len(dates_list)):
        dow = dates_list[i].weekday()
        for t in range(T):
            feat = []
            for lag in range(1, n_lags + 1):
                feat.append(load_arr[i - lag, t])
            feat.append(t // 6)
            feat.append(dow)
            X.append(feat)
            y_load.append(load_arr[i, t])
    return np.array(X), np.array(y_load)


def train_rf_load(load_arr, dates_list):
    X, y_load = build_training_data(load_arr, dates_list)
    print(f"  负载训练集样本数: {X.shape[0]}, 特征数: {X.shape[1]}")
    rf_load = RandomForestRegressor(
        n_estimators=100, max_depth=15, n_jobs=-1, random_state=42
    )
    rf_load.fit(X, y_load)
    return rf_load


def predict_day_rf_load(rf_load, load_arr, dates_list, day_idx, n_lags=N_LAGS):
    if day_idx < n_lags:
        return load_arr[day_idx - 1]
    dow = dates_list[day_idx].weekday()
    X_pred = []
    for t in range(T):
        feat = []
        for lag in range(1, n_lags + 1):
            feat.append(load_arr[day_idx - lag, t])
        feat.append(t // 6)
        feat.append(dow)
        X_pred.append(feat)
    X_pred = np.array(X_pred)
    return rf_load.predict(X_pred)


# ============================================================
# 3.5 按月滚动训练，前2月Lag-7兜底，3月起用RF
# ============================================================
print("\n===== 按月滚动训练（避免数据穿越）=====")

pred_cache = {}

# 按月分组
month_groups = {}
for date in all_dates:
    idx = date_to_idx.get(date)
    if idx is None:
        continue
    month_groups.setdefault(date.month, []).append((date, idx))

for month in sorted(month_groups.keys()):
    month_dates = month_groups[month]
    first_idx = month_dates[0][1]   # 本月第一天的索引

    print(f"\n[月份 {month:02d}] 本月共 {len(month_dates)} 天，"
          f"训练数据截止到第 {first_idx - 1} 天")

    if first_idx < RF_MIN_TRAIN_DAYS:
        print(f"  训练数据仅 {first_idx} 天，未达门槛 {RF_MIN_TRAIN_DAYS} 天，本月用 Lag-7 兜底")
        for date, idx in month_dates:
            # ========== 负载：Lag-7 ==========
            if idx >= 7:
                load_pred = load_energy[idx - 7]
            elif idx >= 1:
                load_pred = load_energy[idx - 1]
            else:
                load_pred = load_energy[idx]
            load_pred = np.maximum(load_pred, 0)

            # 光伏：3日滑动平均（保持不变）
            if idx >= 3:
                pv_pred = (pv_energy[idx-1] + pv_energy[idx-2] + pv_energy[idx-3]) / 3.0
            elif idx >= 1:
                pv_pred = pv_energy[idx-1]
            else:
                pv_pred = pv_energy[idx]

            pred_cache[date] = (load_pred, pv_pred)
        continue

    # ------ 3月及以后：用本月之前的全部数据训练随机森林 ------
    train_load = load_energy[:first_idx]
    train_dates_sub = train_dates[:first_idx]

    print(f"  训练集天数: {len(train_dates_sub)}，使用随机森林")
    rf = train_rf_load(train_load, train_dates_sub)

    for date, idx in month_dates:
        load_pred = predict_day_rf_load(rf, load_energy, train_dates, idx)
        load_pred = np.maximum(load_pred, 0)

        if idx >= 3:
            pv_pred = (pv_energy[idx-1] + pv_energy[idx-2] + pv_energy[idx-3]) / 3.0
        elif idx >= 1:
            pv_pred = pv_energy[idx-1]
        else:
            pv_pred = pv_energy[idx]

        pred_cache[date] = (load_pred, pv_pred)

print(f"\n已生成 {len(pred_cache)} 天的预测。")

# ============================================================
# 3.6 预测误差对比（保持原有 70/30 分割，作为独立验证）
# ============================================================
print("\n===== 预测误差对比 =====")
split = int(len(train_dates) * 0.7)
X_train, y_load_train = build_training_data(load_energy[:split], train_dates[:split])
rf_load_test = RandomForestRegressor(n_estimators=100, max_depth=15, n_jobs=-1, random_state=42)
rf_load_test.fit(X_train, y_load_train)

errors_rf_load, errors_lag7_load = [], []
errors_ma3_pv = []

for i in range(max(split, N_LAGS), len(train_dates)):
    load_pred_rf = predict_day_rf_load(rf_load_test, load_energy, train_dates, i)
    errors_rf_load.append(np.abs(load_pred_rf - load_energy[i]).mean())
    errors_lag7_load.append(np.abs(load_energy[i - 7] - load_energy[i]).mean())
    pv_pred_ma3 = (pv_energy[i-1] + pv_energy[i-2] + pv_energy[i-3]) / 3.0
    errors_ma3_pv.append(np.abs(pv_pred_ma3 - pv_energy[i]).mean())

print(f"负载 MAE - 随机森林: {np.mean(errors_rf_load):.4f} kWh/时段")
print(f"负载 MAE - Lag-7:    {np.mean(errors_lag7_load):.4f} kWh/时段")
print(f"光伏 MAE - 3日滑动:  {np.mean(errors_ma3_pv):.4f} kWh/时段")

# ============================================================
# 3.7 真实预测误差评估（严格按时间顺序，无穿越）
# ============================================================
print("\n===== 真实预测误差（按月滚动，无穿越）=====")
errors_rolling = []
for date in all_dates[7:]:   # 跳过前7天（历史不足）
    idx = date_to_idx.get(date)
    if idx is None or date not in pred_cache:
        continue
    load_pred = pred_cache[date][0]
    errors_rolling.append(np.abs(load_pred - load_energy[idx]).mean())
print(f"负载 MAE - 按月滚动（无穿越）: {np.mean(errors_rolling):.4f} kWh/时段")

# ============================================================
# 4. 两阶段 LP 求解函数
# ============================================================
def solve_stage1(load_pred, pv_pred, price, S_start, eta):
    inv_e = 1.0 / eta
    model = pulp.LpProblem("Stage1_Plan", pulp.LpMinimize)
    x = [pulp.LpVariable(f"x_{t}", lowBound=0) for t in range(T)]
    c = [pulp.LpVariable(f"c_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    d = [pulp.LpVariable(f"d_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    w = [pulp.LpVariable(f"w_{t}", lowBound=0) for t in range(T)]
    S = [pulp.LpVariable(f"S_{t}", lowBound=S_min, upBound=S_max) for t in range(T)]

    model += pulp.lpSum(price[t] * x[t] for t in range(T))

    for t in range(T):
        model += (x[t] + pv_pred[t] + d[t] == load_pred[t] + c[t] + w[t], f"Bal_{t}")

    for t in range(T):
        if t == 0:
            model += (S[t] == S_start + eta * c[t] - inv_e * d[t], f"SOC_0")
        else:
            model += (S[t] == S[t-1] + eta * c[t] - inv_e * d[t], f"SOC_{t}")

    solver = pulp.PULP_CBC_CMD(msg=False, timeLimit=20, gapRel=0.0, gapAbs=0.0)
    model.solve(solver)

    if pulp.LpStatus[model.status] != "Optimal":
        return None

    x_val = np.array([pulp.value(x[t]) for t in range(T)])
    c_val = np.array([pulp.value(c[t]) for t in range(T)])
    d_val = np.array([pulp.value(d[t]) for t in range(T)])

    if np.any((c_val > 1e-6) & (d_val > 1e-6)):
        print("警告：阶段一出现同时充放电！")

    return x_val


def solve_stage2(G_plan, load_true, pv_true, price, S_start, eta, emergency_mult):
    inv_e = 1.0 / eta
    model = pulp.LpProblem("Stage2_Real", pulp.LpMinimize)
    c = [pulp.LpVariable(f"c_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    d = [pulp.LpVariable(f"d_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    Em = [pulp.LpVariable(f"Em_{t}", lowBound=0) for t in range(T)]
    w = [pulp.LpVariable(f"w_{t}", lowBound=0) for t in range(T)]
    S = [pulp.LpVariable(f"S_{t}", lowBound=S_min, upBound=S_max) for t in range(T)]

    model += pulp.lpSum(emergency_mult * price[t] * Em[t] for t in range(T))

    for t in range(T):
        model += (G_plan[t] + pv_true[t] + d[t] + Em[t] == load_true[t] + c[t] + w[t],
                  f"Bal_{t}")

    for t in range(T):
        if t == 0:
            model += (S[t] == S_start + eta * c[t] - inv_e * d[t], f"SOC_0")
        else:
            model += (S[t] == S[t-1] + eta * c[t] - inv_e * d[t], f"SOC_{t}")

    solver = pulp.PULP_CBC_CMD(msg=False, timeLimit=20, gapRel=0.0, gapAbs=0.0)
    model.solve(solver)

    if pulp.LpStatus[model.status] != "Optimal":
        return None

    c_val = np.array([pulp.value(c[t]) for t in range(T)])
    d_val = np.array([pulp.value(d[t]) for t in range(T)])
    Em_val = np.array([pulp.value(Em[t]) for t in range(T)])
    S_val = np.array([pulp.value(S[t]) for t in range(T)])

    if np.any((c_val > 1e-6) & (d_val > 1e-6)):
        print("警告：阶段二出现同时充放电！")

    return c_val, d_val, Em_val, S_val


# ============================================================
# 5. 全年模拟函数
# ============================================================
def run_simulation(eta=eta_base, S_init=S_init_base, emergency_mult=emergency_mult_base,
                   alpha=0.0, save_result=False, result_file="output/2/result2.xlsx"):
    S_current = S_init
    total_cost = 0.0
    total_emergency = 0.0

    plan_buy_records = []
    charge_daily = []
    emergency_records = []

    template_time_labels = []
    for i in range(1, T):
        s = start_times[i]
        e = end_times[i]
        if e == "24:00":
            e = "0:00+1"
        template_time_labels.append(f"{s}-{e}")
    template_time_labels.append("0:00-0:10+1")
    data_order = list(range(1, T)) + [0]

    segments = [
        ("0:00-4:00", 0, 24), ("4:00-8:00", 24, 48), ("8:00-12:00", 48, 72),
        ("12:00-16:00", 72, 96), ("16:00-20:00", 96, 120), ("20:00-24:00", 120, 144),
    ]

    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None:
            continue

        load_true = load_energy[idx]
        pv_true = pv_energy[idx]

        if date in pred_cache:
            load_pred, pv_pred = pred_cache[date]
        else:
            load_pred = load_energy[max(0, idx - 1)]
            pv_pred = pv_energy[max(0, idx - 1)]

        # ===== 加入安全裕量 α =====
        load_pred_adj = np.maximum(load_pred * (1.0 + alpha), 0.0)
        pv_pred_adj   = np.maximum(pv_pred   * (1.0 - alpha), 0.0)

        G_plan = solve_stage1(load_pred_adj, pv_pred_adj, price, S_current, eta)
        if G_plan is None:
            continue

        result = solve_stage2(G_plan, load_true, pv_true, price, S_current, eta, emergency_mult)
        if result is None:
            continue
        c_real, d_real, Em_real, S_real = result

        S_start = S_current
        S_end = S_real[-1]
        S_current = S_end

        total_cost += (price * G_plan).sum() + (emergency_mult * price * Em_real).sum()
        total_emergency += Em_real.sum()

        if save_result and date >= output_start:
            total_buy = G_plan.sum()
            total_plan_cost = (price * G_plan).sum()
            ordered_buy = [G_plan[i] for i in data_order]
            row = {"日期": date}
            for label, val in zip(template_time_labels, ordered_buy):
                row[label] = val
            row["全天购电量"] = total_buy
            row["全天购电费"] = total_plan_cost
            plan_buy_records.append(row)

            seg_charges = [c_real[a:b].sum() for _, a, b in segments]
            seg_discharges = [d_real[a:b].sum() for _, a, b in segments]
            charge_daily.append({
                "日期": date, "seg_charges": seg_charges,
                "seg_discharges": seg_discharges,
                "S_start": S_start, "S_end": S_end,
            })

            for t in range(T):
                if Em_real[t] > 1e-6:
                    start_t = start_times[t]
                    end_t = end_times[t]
                    if end_t == "24:00":
                        end_t = "0:00+1"
                    emergency_records.append({
                        "日期": date,
                        "购电时间段": f"{start_t}-{end_t}",
                        "购电量": Em_real[t],
                    })

    if save_result:
        plan_df = pd.DataFrame(plan_buy_records)
        cols = ["日期"] + template_time_labels + ["全天购电量", "全天购电费"]
        plan_df = plan_df[cols]

        charge_rows = []
        for rec in charge_daily:
            for i, (seg_name, _, _) in enumerate(segments):
                charge_rows.append({
                    "日期": rec["日期"] if i == 0 else None,
                    "时间段": seg_name,
                    "充电量": rec["seg_charges"][i],
                    "放电量": rec["seg_discharges"][i],
                    "时刻": None, "储电量": None,
                })
            charge_rows.append({
                "日期": None, "时间段": None, "充电量": None, "放电量": None,
                "时刻": "00:00:00", "储电量": rec["S_start"],
            })
            charge_rows.append({
                "日期": None, "时间段": None, "充电量": None, "放电量": None,
                "时刻": "24:00", "储电量": rec["S_end"],
            })
        charge_df = pd.DataFrame(charge_rows)

        emergency_df = pd.DataFrame(emergency_records) if emergency_records else \
            pd.DataFrame(columns=["日期", "购电时间段", "购电量"])

        with pd.ExcelWriter(result_file, engine="openpyxl") as writer:
            plan_df.to_excel(writer, sheet_name="计划购电量", index=False)
            charge_df.to_excel(writer, sheet_name="充放电量", index=False)
            emergency_df.to_excel(writer, sheet_name="紧急购电量", index=False)

    return total_cost, total_emergency


# ============================================================
# 6. 基准优化
# ============================================================
print("\n正在进行基准优化 (alpha=0)，请稍候...")
base_cost, base_emergency = run_simulation(
    eta=eta_base, S_init=S_init_base, emergency_mult=emergency_mult_base,
    alpha=0.0, save_result=False
)
print(f"基准优化完成。全年总购电费 = {base_cost:.2f} 元，"
      f"全年紧急购电量 = {base_emergency:.2f} kWh")

# ============================================================
# 6.5 安全裕量 α 扫描
# ============================================================
print("\n===== 安全裕量 α 扫描 =====")

alpha_list = [0.00, 0.01, 0.02, 0.03, 0.05, 0.08, 0.10, 0.15]
alpha_costs = []
alpha_emerg = []

for a in alpha_list:
    cost, em = run_simulation(
        eta=eta_base, S_init=S_init_base, emergency_mult=emergency_mult_base,
        alpha=a, save_result=False
    )
    alpha_costs.append(cost)
    alpha_emerg.append(em)
    change = (cost - base_cost) / base_cost * 100
    print(f"alpha={a:.2f}: 总购电费={cost:.2f} 元 (变化 {change:+.2f}%), "
          f"紧急购电量={em:.2f} kWh")

# ============================================================
# 6.5.1 α 选取：以全年总购电费最小为目标，自动选出最优 α
# ============================================================
best_idx = int(np.argmin(alpha_costs))
best_alpha = alpha_list[best_idx]
best_cost = alpha_costs[best_idx]
best_emerg = alpha_emerg[best_idx]

print(f"\n最优 alpha = {best_alpha:.2f}, "
      f"总购电费 = {best_cost:.2f} 元, "
      f"紧急购电量 = {best_emerg:.2f} kWh")
print(f"相比基准 (alpha=0): 总购电费节省 {base_cost - best_cost:.2f} 元 "
      f"({(base_cost - best_cost) / base_cost * 100:.2f}%), "
      f"紧急购电量减少 {base_emergency - best_emerg:.2f} kWh "
      f"({(base_emergency - best_emerg) / base_emergency * 100:.2f}%)")
# ---- 可视化 ----
fig, ax1 = plt.subplots(figsize=(9, 5))
ax1.plot(alpha_list, alpha_costs, 'o-', color='#d62728', label='全年总购电费')
ax1.set_xlabel('安全裕量 α', fontsize=11)
ax1.set_ylabel('全年总购电费 (元)', fontsize=11, color='#d62728')
ax1.tick_params(axis='y', labelcolor='#d62728')
ax1.grid(True, linestyle='--', alpha=0.4)

ax2 = ax1.twinx()
ax2.plot(alpha_list, alpha_emerg, 's--', color='#1f77b4', label='全年紧急购电量')
ax2.set_ylabel('全年紧急购电量 (kWh)', fontsize=11, color='#1f77b4')
ax2.tick_params(axis='y', labelcolor='#1f77b4')

ax1.axvline(best_alpha, color='gray', linestyle=':', linewidth=1.2)
ax1.scatter([best_alpha], [best_cost], color='black', zorder=5, s=60,
            label=f'采用 α={best_alpha:.2f}')

h1, l1 = ax1.get_legend_handles_labels()
h2, l2 = ax2.get_legend_handles_labels()
ax1.legend(h1 + h2, l1 + l2, loc='upper center', fontsize=10)

plt.title('安全裕量 α 对总购电费与紧急购电量的影响', fontsize=12)
plt.tight_layout()
plt.savefig("output/2/alpha_扫描.png", dpi=300, bbox_inches='tight')
plt.close()

# ============================================================
# 6.6 用最优 alpha 重跑并保存 result2.xlsx
# ============================================================
print(f"\n用最优 alpha={best_alpha:.2f} 重新生成 result2.xlsx ...")
final_cost, final_em = run_simulation(
    eta=eta_base, S_init=S_init_base, emergency_mult=emergency_mult_base,
    alpha=best_alpha, save_result=True, result_file="output/2/result2.xlsx"
)
print(f"最终结果：全年总购电费 = {final_cost:.2f} 元，"
      f"全年紧急购电量 = {final_em:.2f} kWh")

# ============================================================
# 7. 灵敏度分析
# ============================================================
print("\n===== 灵敏度分析（基于最优 alpha）=====")

eta_list = [0.85, 0.90, 0.95]
eta_costs = []
print("\n--- 充放电效率灵敏度 ---")
for e in eta_list:
    cost, _ = run_simulation(eta=e, S_init=S_init_base,
                             emergency_mult=emergency_mult_base, alpha=best_alpha)
    eta_costs.append(cost)
    change = (cost - final_cost) / final_cost * 100
    print(f"效率 eta={e:.2f}: 全年购电费 = {cost:.2f} 元 (变化 {change:+.2f}%)")

s_init_list = [3000, 6000, 9000]
s_init_costs = []
print("\n--- 初始电量灵敏度 ---")
for s in s_init_list:
    cost, _ = run_simulation(eta=eta_base, S_init=s,
                             emergency_mult=emergency_mult_base, alpha=best_alpha)
    s_init_costs.append(cost)
    change = (cost - final_cost) / final_cost * 100
    print(f"初始电量 S_init={s}: 全年购电费 = {cost:.2f} 元 (变化 {change:+.2f}%)")

em_list = [3.0, 5.0, 10.0]
em_costs = []
print("\n--- 紧急购电倍数灵敏度 ---")
for em in em_list:
    cost, _ = run_simulation(eta=eta_base, S_init=S_init_base,
                             emergency_mult=em, alpha=best_alpha)
    em_costs.append(cost)
    change = (cost - final_cost) / final_cost * 100
    print(f"紧急购电倍数 = {em}: 全年购电费 = {cost:.2f} 元 (变化 {change:+.2f}%)")

plt.figure(figsize=(12, 4))
plt.subplot(1, 3, 1); plt.plot(eta_list, eta_costs, 'o-')
plt.xlabel('充放电效率'); plt.ylabel('全年购电费 (元)'); plt.title('效率灵敏度'); plt.grid(True)
plt.subplot(1, 3, 2); plt.plot(s_init_list, s_init_costs, 's-')
plt.xlabel('初始储电量 (kWh)'); plt.ylabel('全年购电费 (元)'); plt.title('初始电量灵敏度'); plt.grid(True)
plt.subplot(1, 3, 3); plt.plot(em_list, em_costs, '^-')
plt.xlabel('紧急购电倍数'); plt.ylabel('全年购电费 (元)'); plt.title('紧急购电倍数灵敏度'); plt.grid(True)
plt.tight_layout(); plt.savefig("output/2/灵敏度分析.png", dpi=300); plt.close()

# ============================================================
# 8. 启发式策略对比
# ============================================================
print("\n===== 启发式策略对比 =====")

def simulate_no_storage():
    total_cost = 0.0
    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None: continue
        buy = np.maximum(load_energy[idx] - pv_energy[idx], 0)
        total_cost += (price * buy).sum()
    return total_cost

def simulate_threshold(eta=0.9, S_init=6000.0, price_low=0.5, price_high=1.0):
    S_current = S_init; total_cost = 0.0
    inv_e = 1.0 / eta
    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None: continue
        load_true, pv_true = load_energy[idx], pv_energy[idx]
        for t in range(T):
            net_load = load_true[t] - pv_true[t]
            if price[t] < price_low:
                charge = min(C_max, (S_max - S_current) / eta)
                buy = max(0, net_load + charge)
                total_cost += price[t] * buy
                S_current += eta * charge
            elif price[t] > price_high:
                discharge = min(C_max, (S_current - S_min) * eta)
                buy = max(0, net_load - discharge)
                total_cost += price[t] * buy
                S_current -= discharge * inv_e
            else:
                buy = max(0, net_load)
                total_cost += price[t] * buy
    return total_cost

def simulate_greedy(eta=0.9, S_init=6000.0):
    S_current = S_init; total_cost = 0.0
    inv_e = 1.0 / eta
    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None: continue
        load_true, pv_true = load_energy[idx], pv_energy[idx]
        for t in range(T):
            net = load_true[t] - pv_true[t]
            if net <= 0:
                charge = min(C_max, -net, (S_max - S_current) / eta)
                S_current += eta * charge
            else:
                discharge = min(C_max, (S_current - S_min) * eta, net)
                S_current -= discharge * inv_e
                buy = max(0, net - discharge)
                total_cost += price[t] * buy
    return total_cost

cost_no_storage = simulate_no_storage()
cost_threshold = simulate_threshold(eta=eta_base, S_init=S_init_base)
cost_greedy = simulate_greedy(eta=eta_base, S_init=S_init_base)

print(f"\n优化模型(alpha={best_alpha:.2f})全年购电费: {final_cost:.2f} 元")
print(f"无储能策略全年购电费: {cost_no_storage:.2f} 元，优化模型节省: "
      f"{(cost_no_storage - final_cost) / cost_no_storage * 100:.2f}%")
print(f"固定阈值策略全年购电费: {cost_threshold:.2f} 元，优化模型节省: "
      f"{(cost_threshold - final_cost) / cost_threshold * 100:.2f}%")
print(f"贪心策略全年购电费: {cost_greedy:.2f} 元，优化模型节省: "
      f"{(cost_greedy - final_cost) / cost_greedy * 100:.2f}%")

strategies = ['优化模型', '无储能', '固定阈值', '贪心']
costs = [final_cost, cost_no_storage, cost_threshold, cost_greedy]
plt.figure(figsize=(8, 5))
bars = plt.bar(strategies, costs, color=['blue', 'gray', 'orange', 'green'])
plt.ylabel('全年购电费 (元)'); plt.title('优化模型与启发式策略购电费对比')
for bar, cost in zip(bars, costs):
    plt.text(bar.get_x() + bar.get_width()/2, bar.get_height() + 100,
             f'{cost:.0f}', ha='center')
plt.grid(axis='y'); plt.savefig("output/2/策略对比.png", dpi=300); plt.close()

print("\n全部完成。")