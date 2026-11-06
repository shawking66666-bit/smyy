import pandas as pd
import numpy as np
import pulp
from datetime import datetime, timedelta
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt
from sklearn.ensemble import RandomForestRegressor
from lightgbm import LGBMRegressor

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
OUT_DIR = "output/4"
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
COLD_START_MONTHS = 2

# ============================================================
# 1. 读取附件2：负载和光伏（真实值），获取144个时间段列名
# ============================================================
file2 = "output/2/附件2_预处理后.xlsx"
load_df = pd.read_excel(file2, sheet_name="小区负载电量")
pv_df = pd.read_excel(file2, sheet_name="光伏发电量")

load_df["日期"] = pd.to_datetime(load_df["日期"]).dt.date
pv_df["日期"] = pd.to_datetime(pv_df["日期"]).dt.date

time_labels_144 = [c for c in load_df.columns if c != "日期"]
T = len(time_labels_144)
if T != 144:
    raise ValueError(f"附件2时间段列数不是144，实际为{T}")

load_energy = load_df[time_labels_144].values
pv_energy = pv_df[time_labels_144].values
date_to_idx = {d: i for i, d in enumerate(load_df["日期"].values)}
train_dates = list(load_df["日期"].values)

# ============================================================
# 2. 读取附件4：历史实时电价
# ============================================================
file4 = "output/4/附件4_预处理后.xlsx"
price_df = pd.read_excel(file4, sheet_name="Sheet1")
price_df["日期"] = pd.to_datetime(price_df["日期"]).dt.date

price_cols = [c for c in price_df.columns if c != "日期"]
if len(price_cols) != T:
    if len(price_cols) == 24:
        print(f"检测到附件4为 24 小时电价，扩展到 {T} 个时段...")
        price_hourly = price_df[price_cols].values
        price_history = np.repeat(price_hourly, 6, axis=1)
    else:
        raise ValueError(f"附件4列数 {len(price_cols)} 无法匹配 T={T}")
else:
    price_history = price_df[price_cols].values

price_date_to_idx = {d: i for i, d in enumerate(price_df["日期"].values)}
price_dates = list(price_df["日期"].values)
print(f"附件4电价数据形状: {price_history.shape}")

# ============================================================
# 3. 读取附件3：光伏发电预报（只用每天0:00发布的）
#    将功率(kW)插值后乘以 dt 转换为电量(kWh)
# ============================================================
file3 = "data/附件3.xlsx"
pv_forecast_cache = {}

try:
    pv_forecast_df = pd.read_excel(file3, sheet_name="Sheet1")
    pv_forecast_df["日期"] = pd.to_datetime(pv_forecast_df["日期"]).dt.date

    pv_forecast_0 = pv_forecast_df[
        pv_forecast_df["预报时刻"].astype(str).str.strip() == "0:00"
    ].copy()
    pv_forecast_0 = pv_forecast_0.sort_values("日期").reset_index(drop=True)

    forecast_cols = [f"预报{i}小时" for i in range(1, 25)]
    forecast_cols = [c for c in forecast_cols if c in pv_forecast_0.columns]
    if len(forecast_cols) < 24:
        raise ValueError(f"附件3预报列数不足24，实际为{len(forecast_cols)}")

    pv_hourly_0 = pv_forecast_0[forecast_cols].values  # (N, 24) 单位：kW

    def interp_24_to_144_energy(pv_24_kW):
        known_hours = np.arange(1, 25)
        target_hours = np.linspace(0, 24, 144)
        pv_10min_kW = np.interp(target_hours, known_hours, pv_24_kW)
        return pv_10min_kW * dt

    for i, date in enumerate(pv_forecast_0["日期"].values):
        pv_forecast_cache[date] = interp_24_to_144_energy(pv_hourly_0[i])

    print(f"已生成 {len(pv_forecast_cache)} 天的0:00光伏预报（已转换为kWh）。")

except Exception as e:
    print(f"[警告] 附件3读取失败：{e}")
    print("将退回使用上一日实际光伏作为预报。")
    pv_forecast_cache = {}

# ============================================================
# 4. 全年日期列表
# ============================================================
all_dates = []
cur = datetime(2025, 1, 1).date()
end_sim = datetime(2025, 12, 31).date()
while cur <= end_sim:
    all_dates.append(cur)
    cur += timedelta(days=1)

output_start = datetime(2025, 2, 1).date()

# ============================================================
# 5. 通用特征工程函数
# ============================================================
def build_training_data(arr, dates_list, n_lags=N_LAGS):
    X, y = [], []
    for i in range(n_lags, len(dates_list)):
        dow = dates_list[i].weekday()
        for t in range(T):
            feat = []
            for lag in range(1, n_lags + 1):
                feat.append(arr[i - lag, t])
            feat.append(t // 6)
            feat.append(dow)
            X.append(feat)
            y.append(arr[i, t])
    return np.array(X), np.array(y)

def predict_day_model(model, arr, dates_list, day_idx, n_lags=N_LAGS):
    if day_idx < n_lags:
        return arr[day_idx - 1]
    dow = dates_list[day_idx].weekday()
    X_pred = []
    for t in range(T):
        feat = []
        for lag in range(1, n_lags + 1):
            feat.append(arr[day_idx - lag, t])
        feat.append(t // 6)
        feat.append(dow)
        X_pred.append(feat)
    return model.predict(np.array(X_pred))

# ============================================================
# 6. 负载预测：前2个月用Lag-7，3月起用随机森林（按月滚动）
# ============================================================
def train_rf_load(load_arr, dates_list):
    X, y = build_training_data(load_arr, dates_list)
    rf = RandomForestRegressor(
        n_estimators=100,
        max_depth=15,
        n_jobs=-1,
        random_state=42,
    )
    rf.fit(X, y)
    return rf

print(f"\n===== 负载预测：前{COLD_START_MONTHS}月用Lag-7，之后用RF =====")
load_pred_cache = {}
month_groups = {}
for date in all_dates:
    idx = date_to_idx.get(date)
    if idx is None:
        continue
    month_groups.setdefault(date.month, []).append((date, idx))

for month in sorted(month_groups.keys()):
    month_dates = month_groups[month]
    first_idx = month_dates[0][1]

    if month <= COLD_START_MONTHS:
        print(f"[月份 {month:02d}] 冷启动期，使用 Lag-7 预测")
        for date, idx in month_dates:
            if idx >= N_LAGS:
                load_pred = load_energy[idx - 7].copy()
            elif idx >= 1:
                load_pred = load_energy[idx - 1].copy()
            else:
                load_pred = load_energy[idx].copy()
            load_pred_cache[date] = np.maximum(load_pred, 0)
        continue

    print(f"[月份 {month:02d}] 使用 RF 预测，训练截止到第 {first_idx - 1} 天")

    if first_idx < N_LAGS + 1:
        for date, idx in month_dates:
            if idx >= N_LAGS:
                load_pred_cache[date] = np.maximum(load_energy[idx - 7], 0)
            else:
                load_pred_cache[date] = np.maximum(load_energy[max(0, idx - 1)], 0)
        continue

    train_load = load_energy[:first_idx]
    train_dates_sub = train_dates[:first_idx]
    rf_load = train_rf_load(train_load, train_dates_sub)

    for date, idx in month_dates:
        load_pred = predict_day_model(rf_load, load_energy, train_dates, idx)
        load_pred_cache[date] = np.maximum(load_pred, 0)

print(f"已生成 {len(load_pred_cache)} 天的负载预测。")

# ============================================================
# 7. 电价预测：分位数LightGBM + 滞后特征（按月滚动）
#    - 中位数（alpha=0.5）作为点预测
#    - 同时训练 0.1 和 0.9 分位数，用于区间估计
# ============================================================
def train_lgbm_price_quantile(price_arr, dates_list, alpha=0.5):
    X, y = build_training_data(price_arr, dates_list)
    model = LGBMRegressor(
        objective="quantile",
        alpha=alpha,
        n_estimators=300,
        max_depth=8,
        learning_rate=0.05,
        num_leaves=31,
        subsample=0.8,
        colsample_bytree=0.8,
        min_child_samples=20,
        random_state=42,
        n_jobs=-1,
        verbose=-1,
    )
    model.fit(X, y)
    return model

print("\n===== 电价预测：分位数LightGBM 按月滚动训练 =====")
price_pred_cache = {}
price_lower_cache = {}
price_upper_cache = {}

price_month_groups = {}
for date in all_dates:
    idx = price_date_to_idx.get(date)
    if idx is None:
        continue
    price_month_groups.setdefault(date.month, []).append((date, idx))

for month in sorted(price_month_groups.keys()):
    month_dates = price_month_groups[month]
    first_idx = month_dates[0][1]
    print(f"[月份 {month:02d}] 电价训练截止到第 {first_idx - 1} 天")

    if first_idx < N_LAGS + 1:
        for date, idx in month_dates:
            ref = price_history[idx - 1] if idx >= 1 else price_history[idx]
            price_pred_cache[date] = ref.copy()
            price_lower_cache[date] = ref.copy()
            price_upper_cache[date] = ref.copy()
        continue

    train_price = price_history[:first_idx]
    train_price_dates = price_dates[:first_idx]

    # 训练三个分位数模型
    model_median = train_lgbm_price_quantile(train_price, train_price_dates, alpha=0.5)
    model_lower  = train_lgbm_price_quantile(train_price, train_price_dates, alpha=0.1)
    model_upper  = train_lgbm_price_quantile(train_price, train_price_dates, alpha=0.9)

    for date, idx in month_dates:
        med = predict_day_model(model_median, price_history, price_dates, idx)
        low = predict_day_model(model_lower,  price_history, price_dates, idx)
        up  = predict_day_model(model_upper,  price_history, price_dates, idx)

        price_pred_cache[date]  = np.maximum(med, 0.0)
        price_lower_cache[date] = np.maximum(low, 0.0)
        price_upper_cache[date] = np.maximum(up,  0.0)

print(f"已生成 {len(price_pred_cache)} 天的电价预测（含分位数区间）。")

# ============================================================
# 8. 两阶段 LP 求解函数
# ============================================================
def solve_stage1(load_pred, pv_pred, price_plan, S_start, eta):
    inv_e = 1.0 / eta
    model = pulp.LpProblem("Stage1_Plan", pulp.LpMinimize)
    x = [pulp.LpVariable(f"x_{t}", lowBound=0) for t in range(T)]
    c = [pulp.LpVariable(f"c_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    d = [pulp.LpVariable(f"d_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    w = [pulp.LpVariable(f"w_{t}", lowBound=0) for t in range(T)]
    S = [pulp.LpVariable(f"S_{t}", lowBound=S_min, upBound=S_max) for t in range(T)]

    model += pulp.lpSum(price_plan[t] * x[t] for t in range(T))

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

def solve_stage2(G_plan, load_true, pv_true, price_actual, S_start, eta, emergency_mult):
    inv_e = 1.0 / eta
    model = pulp.LpProblem("Stage2_Real", pulp.LpMinimize)
    c = [pulp.LpVariable(f"c_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    d = [pulp.LpVariable(f"d_{t}", lowBound=0, upBound=C_max) for t in range(T)]
    Em = [pulp.LpVariable(f"Em_{t}", lowBound=0) for t in range(T)]
    w = [pulp.LpVariable(f"w_{t}", lowBound=0) for t in range(T)]
    S = [pulp.LpVariable(f"S_{t}", lowBound=S_min, upBound=S_max) for t in range(T)]

    model += pulp.lpSum(emergency_mult * price_actual[t] * Em[t] for t in range(T))

    for t in range(T):
        model += (G_plan[t] + pv_true[t] + d[t] + Em[t]
                  == load_true[t] + c[t] + w[t], f"Bal_{t}")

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
# 9. 通用全年仿真函数（增加月度统计与更多指标）
# ============================================================
def run_simulation(price_mode="predicted",
                   eta=eta_base, S_init=S_init_base,
                   emergency_mult=emergency_mult_base,
                   alpha=0.0, save_result=False,
                   result_file="output/4/result4-2.xlsx"):

    S_current = S_init
    total_cost = 0.0
    total_emergency = 0.0
    total_plan_cost_actual = 0.0
    total_emergency_cost = 0.0
    total_plan_volume = 0.0
    total_charge = 0.0
    total_discharge = 0.0

    monthly = {m: {"cost": 0.0, "plan_cost": 0.0, "plan_vol": 0.0,
                   "emerg_cost": 0.0, "emerg_vol": 0.0,
                   "charge": 0.0, "discharge": 0.0}
               for m in range(1, 13)}

    plan_buy_records = []
    charge_daily = []
    emergency_records = []

    template_time_labels = time_labels_144

    segments = [
        ("0:00-4:00", 0, 24), ("4:00-8:00", 24, 48), ("8:00-12:00", 48, 72),
        ("12:00-16:00", 72, 96), ("16:00-20:00", 96, 120), ("20:00-24:00", 120, 144),
    ]

    for date in all_dates:
        idx = date_to_idx.get(date)
        pidx = price_date_to_idx.get(date)
        if idx is None or pidx is None:
            continue

        load_true = load_energy[idx]
        pv_true = pv_energy[idx]
        price_actual = price_history[pidx]

        # ---------------- 计划电价 ----------------
        if price_mode == "perfect":
            price_plan = price_actual
        elif price_mode == "naive":
            price_plan = price_history[pidx - 1] if pidx >= 1 else price_actual
        elif price_mode == "predicted":
            price_plan = price_pred_cache.get(date, price_actual)
        elif price_mode == "robust":
            price_plan = price_upper_cache.get(date, price_actual)
        elif price_mode == "flat":
            price_plan = np.full(T, price_actual.mean())
        else:
            raise ValueError(f"未知 price_mode: {price_mode}")

        load_pred = load_pred_cache.get(date, load_energy[max(0, idx - 1)])

        if date in pv_forecast_cache:
            pv_pred = pv_forecast_cache[date]
        else:
            pv_pred = pv_energy[max(0, idx - 1)]

        # 安全裕量
        load_pred_adj = np.maximum(load_pred * (1.0 + alpha), 0.0)
        pv_pred_adj = np.maximum(pv_pred * (1.0 - alpha), 0.0)

        # 第一阶段
        G_plan = solve_stage1(load_pred_adj, pv_pred_adj, price_plan,
                              S_current, eta)
        if G_plan is None:
            continue

        # 第二阶段
        result = solve_stage2(G_plan, load_true, pv_true, price_actual,
                              S_current, eta, emergency_mult)
        if result is None:
            continue
        c_real, d_real, Em_real, S_real = result

        S_start = S_current
        S_end = S_real[-1]
        S_current = S_end


        plan_cost_actual = (price_actual * G_plan).sum()
        emerg_cost_actual = (emergency_mult * price_actual * Em_real).sum()
        plan_vol_day = G_plan.sum()
        emerg_vol_day = Em_real.sum()
        charge_day = c_real.sum()
        discharge_day = d_real.sum()

        total_plan_cost_actual += plan_cost_actual
        total_emergency_cost += emerg_cost_actual
        total_cost += plan_cost_actual + emerg_cost_actual
        total_emergency += emerg_vol_day
        total_plan_volume += plan_vol_day
        total_charge += charge_day
        total_discharge += discharge_day

        m = date.month
        monthly[m]["cost"] += plan_cost_actual + emerg_cost_actual
        monthly[m]["plan_cost"] += plan_cost_actual
        monthly[m]["plan_vol"] += plan_vol_day
        monthly[m]["emerg_cost"] += emerg_cost_actual
        monthly[m]["emerg_vol"] += emerg_vol_day
        monthly[m]["charge"] += charge_day
        monthly[m]["discharge"] += discharge_day

        # 保存结果
        if save_result and date >= output_start:
            total_fee = plan_cost_actual + emerg_cost_actual
            row = {"日期": date}
            for label, val in zip(template_time_labels, G_plan):
                row[label] = val
            row["全天购电量"] = plan_vol_day
            row["全天购电费"] = total_fee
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
                    emergency_records.append({
                        "日期": date,
                        "购电时间段": template_time_labels[t],
                        "购电量": Em_real[t],
                    })

    # 保存 Excel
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

    plan_avg_price = (total_plan_cost_actual / total_plan_volume
                      if total_plan_volume > 0 else 0.0)

    return {
        "total_cost": total_cost,
        "plan_cost": total_plan_cost_actual,
        "emergency_cost": total_emergency_cost,
        "total_emergency": total_emergency,
        "total_plan_volume": total_plan_volume,
        "plan_avg_price": plan_avg_price,
        "total_charge": total_charge,
        "total_discharge": total_discharge,
        "monthly": monthly,
    }

# ============================================================
# 10. α 扫描（在 predicted 模式下扫描）
# ============================================================
print("\n===== 在 predicted 模式下扫描安全裕量 α =====")
alpha_list = [0.00, 0.01, 0.02, 0.03, 0.05, 0.08]
alpha_costs, alpha_emerg = [], []
for a in alpha_list:
    r = run_simulation(price_mode="predicted", alpha=a, save_result=False)
    alpha_costs.append(r["total_cost"])
    alpha_emerg.append(r["total_emergency"])
    print(f"alpha={a:.2f}: 总购电费={r['total_cost']:.2f} 元, "
          f"紧急购电量={r['total_emergency']:.2f} kWh")

best_idx = int(np.argmin(alpha_costs))
best_alpha = alpha_list[best_idx]
print(f"\n最优 alpha = {best_alpha:.2f}")

fig, ax1 = plt.subplots(figsize=(9, 5))
ax1.plot(alpha_list, alpha_costs, 'o-', color='#d62728', label='全年总购电费')
ax1.set_xlabel('安全裕量 α'); ax1.set_ylabel('全年总购电费 (元)', color='#d62728')
ax1.grid(True, linestyle='--', alpha=0.4)
ax2 = ax1.twinx()
ax2.plot(alpha_list, alpha_emerg, 's--', color='#1f77b4', label='全年紧急购电量')
ax2.set_ylabel('全年紧急购电量 (kWh)', color='#1f77b4')
ax1.axvline(best_alpha, color='gray', linestyle=':')
h1, l1 = ax1.get_legend_handles_labels()
h2, l2 = ax2.get_legend_handles_labels()
ax1.legend(h1 + h2, l1 + l2, loc='upper center', fontsize=10)
plt.title('问题4-2：α 对总购电费与紧急购电量的影响')
plt.tight_layout(); plt.savefig("output/4/alpha_扫描_4-2.png", dpi=300); plt.close()

# ============================================================
# 11. 多模式对比：flat / naive / predicted / perfect
# ============================================================
print("\n===== 四种电价模式的全年对比 =====")
modes = ["flat", "naive", "predicted", "perfect"]
mode_labels_cn = {
    "flat":      "无分时套利\n(全天均价)",
    "naive":     "朴素预测\n(前一日电价)",
    "predicted": "本文模型\n(分位数LGBM)",
    "perfect":   "完美电价\n(理论上界)",
}

results = {}
for mode in modes:
    fname = f"output/4/result4-2_{mode}.xlsx"
    print(f"\n--- 运行模式: {mode} ---")
    r = run_simulation(price_mode=mode, alpha=best_alpha,
                       save_result=True, result_file=fname)
    results[mode] = r
    print(f"  全年总购电费   = {r['total_cost']:.2f} 元")
    print(f"  计划购电费     = {r['plan_cost']:.2f} 元")
    print(f"  紧急购电费     = {r['emergency_cost']:.2f} 元")
    print(f"  计划购电量     = {r['total_plan_volume']:.2f} kWh")
    print(f"  计划购电均价   = {r['plan_avg_price']:.4f} 元/kWh")
    print(f"  紧急购电量     = {r['total_emergency']:.2f} kWh")
    print(f"  储能充电量     = {r['total_charge']:.2f} kWh")
    print(f"  储能放电量     = {r['total_discharge']:.2f} kWh")

# ============================================================
# 12. 主对比表
# ============================================================
print("\n===== 主对比表 =====")
rows = []
base_cost = results["naive"]["total_cost"]
for mode in modes:
    r = results[mode]
    saving_vs_naive = (base_cost - r["total_cost"]) / base_cost * 100
    rows.append({
        "模式": mode_labels_cn[mode].replace("\n", ""),
        "总费用(万元)": round(r["total_cost"] / 1e4, 2),
        "计划购电费(万元)": round(r["plan_cost"] / 1e4, 2),
        "紧急购电费(万元)": round(r["emergency_cost"] / 1e4, 2),
        "计划购电量(万kWh)": round(r["total_plan_volume"] / 1e4, 2),
        "计划购电均价(元/kWh)": round(r["plan_avg_price"], 4),
        "紧急购电量(万kWh)": round(r["total_emergency"] / 1e4, 2),
        "储能充电量(万kWh)": round(r["total_charge"] / 1e4, 2),
        "相对朴素节省(%)": round(saving_vs_naive, 3),
    })
compare_df = pd.DataFrame(rows)
print(compare_df.to_string(index=False))
compare_df.to_excel("output/4/对比主表_4-2.xlsx", index=False)

# ============================================================
# 13. 分月总费用对比
# ============================================================
months = list(range(1, 13))
month_labels = [f"{m}月" for m in months]

fig, ax = plt.subplots(figsize=(12, 6))
colors = {"flat": "#7f7f7f", "naive": "#1f77b4",
          "predicted": "#d62728", "perfect": "#2ca02c"}
for mode in modes:
    costs = [results[mode]["monthly"][m]["cost"] / 1e4 for m in months]
    ax.plot(month_labels, costs, 'o-', color=colors[mode],
            label=mode_labels_cn[mode].replace("\n", ""), linewidth=2)
ax.set_xlabel("月份")
ax.set_ylabel("月度总购电费 (万元)")
ax.set_title("四种电价模式：分月总购电费对比")
ax.legend()
ax.grid(True, linestyle="--", alpha=0.4)
plt.tight_layout()
plt.savefig("output/4/分月费用对比_4-2.png", dpi=300)
plt.close()

# ============================================================
# 14. 计划购电均价与储能套利对比
# ============================================================
fig, axes = plt.subplots(1, 2, figsize=(14, 5))
x = np.arange(len(modes))

avg_prices = [results[m]["plan_avg_price"] for m in modes]
bars = axes[0].bar(x, avg_prices, color=[colors[m] for m in modes])
axes[0].set_xticks(x)
axes[0].set_xticklabels([mode_labels_cn[m] for m in modes], fontsize=9)
axes[0].set_ylabel("计划购电均价 (元/kWh)")
axes[0].set_title("计划购电均价：电价预测的核心效果")
axes[0].grid(axis="y", linestyle="--", alpha=0.4)
for b, v in zip(bars, avg_prices):
    axes[0].text(b.get_x() + b.get_width() / 2, v,
                 f"{v:.4f}", ha="center", va="bottom", fontsize=9)

charge_vol = [results[m]["total_charge"] / 1e4 for m in modes]
discharge_vol = [results[m]["total_discharge"] / 1e4 for m in modes]
w = 0.35
axes[1].bar(x - w/2, charge_vol, w, label="充电量", color="#4C72B0")
axes[1].bar(x + w/2, discharge_vol, w, label="放电量", color="#C44E52")
axes[1].set_xticks(x)
axes[1].set_xticklabels([mode_labels_cn[m] for m in modes], fontsize=9)
axes[1].set_ylabel("储能充放电量 (万kWh)")
axes[1].set_title("储能套利规模：物理约束下的上限")
axes[1].legend()
axes[1].grid(axis="y", linestyle="--", alpha=0.4)

plt.tight_layout()
plt.savefig("output/4/均价与套利对比_4-2.png", dpi=300)
plt.close()

# ============================================================
# 15. 关键结论指标
# ============================================================
C_flat = results["flat"]["total_cost"]
C_naive = results["naive"]["total_cost"]
C_pred = results["predicted"]["total_cost"]
C_perf = results["perfect"]["total_cost"]

VPI = C_naive - C_perf
save_pred_vs_naive = (C_naive - C_pred) / C_naive * 100
save_pred_vs_flat = (C_flat - C_pred) / C_flat * 100
save_perf_vs_naive = (C_naive - C_perf) / C_naive * 100
capture_ratio = (C_naive - C_pred) / (C_naive - C_perf) * 100 if VPI > 0 else 0

S_eff = S_max - S_min
daily_buy_avg = results["predicted"]["total_plan_volume"] / 365
storage_ratio = S_eff / daily_buy_avg * 100

print("\n===== 关键结论指标 =====")
print(f"无分时套利基准(flat)总费用 : {C_flat:.2f} 元")
print(f"朴素预测总费用(naive)      : {C_naive:.2f} 元")
print(f"本文模型总费用(predicted)  : {C_pred:.2f} 元")
print(f"完美预测总费用(perfect)    : {C_perf:.2f} 元")
print(f"")
print(f"完美信息价值 VPI = naive - perfect : {VPI:.2f} 元 "
      f"(占 naive 的 {save_perf_vs_naive:.3f}%)")
print(f"本文模型相对 naive 节省           : {save_pred_vs_naive:.3f}%")
print(f"本文模型相对 flat  节省           : {save_pred_vs_flat:.3f}%")
print(f"本文模型对 VPI 的捕获率           : {capture_ratio:.2f}%")
print(f"")
print(f"储能有效容量              : {S_eff:.0f} kWh")
print(f"日均计划购电量            : {daily_buy_avg:.0f} kWh")
print(f"储能有效容量/日均购电量   : {storage_ratio:.3f}%")
print(f"→ 说明电价预测的套利空间被储能容量限制在 {storage_ratio:.3f}% 量级。")

print("\n全部完成。结果文件：")
for mode in modes:
    print(f"  result4-2_{mode}.xlsx")
print("  对比主表_4-2.xlsx")
print("  alpha_扫描_4-2.png")
print("  分月费用对比_4-2.png")
print("  均价与套利对比_4-2.png")