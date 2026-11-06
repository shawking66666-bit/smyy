import pandas as pd
import numpy as np
import pickle
from datetime import datetime, timedelta
from sklearn.ensemble import RandomForestRegressor
from lightgbm import LGBMRegressor
import warnings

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
OUT_DIR = "output/4.3"
os.makedirs(OUT_DIR, exist_ok=True)
warnings.filterwarnings('ignore')
# ============================================================
# 0. 全局参数
# ============================================================
T = 144
dt = 10/60.0
N_LAGS = 7
RF_MIN_TRAIN_DAYS = 59
COLD_START_MONTHS = 2

TEST_END_DATE = datetime(2025, 12, 31).date()
CACHE_FILE = "output/4.3/forecast_cache_43.pkl"

# ============================================================
# 1. 读取附件1
# ============================================================
file1 = "output/1/附件1_预处理后.xlsx"
try:
    df1 = pd.read_excel(file1, sheet_name="预处理数据")
    start_times = df1["开始时间"].astype(str).values
    end_times = df1["结束时间"].astype(str).values
except Exception:
    start_times = None
    end_times = None
    print("[警告] 附件1读取失败，时间标签将自建")

# ============================================================
# 2. 读取附件2（真实负荷/光伏）
# ============================================================
file2 = "output/2/附件2_预处理后.xlsx"
load_df = pd.read_excel(file2, sheet_name="小区负载电量")
pv_df = pd.read_excel(file2, sheet_name="光伏发电量")
load_df["日期"] = pd.to_datetime(load_df["日期"]).dt.date
pv_df["日期"] = pd.to_datetime(pv_df["日期"]).dt.date

time_labels_144 = [c for c in load_df.columns if c != "日期"]
assert len(time_labels_144) == T

load_energy = load_df[time_labels_144].values.astype(float)
pv_energy_true = pv_df[time_labels_144].values.astype(float)
all_real_dates = list(load_df["日期"].values)
date_to_idx = {d: i for i, d in enumerate(all_real_dates)}

# ============================================================
# 3. 读取附件4（实时电价）
# ============================================================
file4 = "output/4/附件4_预处理后.xlsx"
price_df = pd.read_excel(file4, sheet_name="Sheet1")
price_df["日期"] = pd.to_datetime(price_df["日期"]).dt.date
price_cols = [c for c in price_df.columns if c != "日期"]

if len(price_cols) == 24:
    price_raw = np.repeat(price_df[price_cols].values.astype(float), 6, axis=1)
elif len(price_cols) == T:
    price_raw = price_df[price_cols].values.astype(float)
else:
    raise ValueError(f"附件4列数 {len(price_cols)} 无法匹配 T={T}")

price_dates = list(price_df["日期"].values)
price_date_to_idx = {d: i for i, d in enumerate(price_dates)}
price_by_date = {d: price_raw[i] for i, d in enumerate(price_dates)}
print(f"附件4电价数据形状: {price_raw.shape}")

# ============================================================
# 4. 读取附件3（0/6/12/18四个时刻的光伏滚动预报）
# ============================================================
file3 = "data/附件3.xlsx"
raw3 = pd.read_excel(file3, sheet_name="Sheet1")
raw3["日期"] = raw3["日期"].ffill()
raw3["日期"] = pd.to_datetime(raw3["日期"]).dt.date

hour_cols = [f"预报{k}小时" for k in range(1, 25)]
hour_cols = [c for c in hour_cols if c in raw3.columns]


def interp_issue_to_144_energy(pv_24_kW, issue_hour, anchor0_kwh, dt=10 / 60.0, T=144):
    t_tau = int(issue_hour * 6)
    n_remaining = T - t_tau

    anchor0_kw = anchor0_kwh / dt
    anchors_kw = np.concatenate([[anchor0_kw], pv_24_kW])
    anchors_min = np.arange(0, 25) * 60

    sample_min = np.arange(0, n_remaining * 10, 10)
    pv_interp_kw = np.interp(sample_min, anchors_min, anchors_kw)

    result = np.zeros(T)
    result[t_tau:] = pv_interp_kw * dt
    return result
pv_forecast_by_issue = {}
ISSUE_SLOT_MAP = {0: 0, 6: 36, 12: 72, 18: 108}

for issue_h in [0, 6, 12, 18]:
    issue_str = f"{issue_h}:00"
    mask = raw3["预报时刻"].astype(str).str.strip() == issue_str
    sub = raw3[mask].sort_values("日期").reset_index(drop=True)
    if len(sub) == 0:
        print(f"[警告] 附件3中未找到 {issue_str} 预报记录")
        continue
    pv_hourly = sub[hour_cols].values.astype(float)
    t_tau = ISSUE_SLOT_MAP[issue_h]
    for i, date in enumerate(sub["日期"].values):
        idx = date_to_idx.get(date)
        if idx is None:
            continue
        anchor0_kwh = pv_energy_true[idx][t_tau]  # 发布时刻的真实光伏电量作锚点
        pv_forecast_by_issue[(date, issue_h)] = interp_issue_to_144_energy(
            pv_hourly[i], issue_h, anchor0_kwh)
print(f"附件3解析完成(已修复时间轴错位)，共 {len(pv_forecast_by_issue)} 条 (日期×时刻) 预报")
# ============================================================
# 5. 全年日期列表
# ============================================================
all_dates = []
cur = datetime(2025, 1, 1).date()
while cur <= TEST_END_DATE:
    all_dates.append(cur)
    cur += timedelta(days=1)
print(f"预计算覆盖日期范围: {all_dates[0]} ~ {all_dates[-1]}，共{len(all_dates)}天")
# ============================================================
# 6. 负荷预测：前2月Lag-7兜底，3月起按月滚动RF
# ============================================================
def build_features_for_day(i, n_lags=N_LAGS):
    dow = all_real_dates[i].weekday()
    feats = []
    for t in range(T):
        feat = [load_energy[i - lag, t] for lag in range(1, n_lags + 1)]
        feat += [t // 6, dow]
        feats.append(feat)
    return np.array(feats)

def build_training_set(train_end, n_lags=N_LAGS):
    X_list, y_list = [], []
    for i in range(n_lags, train_end):
        X_list.append(build_features_for_day(i, n_lags))
        y_list.append(load_energy[i])
    return np.vstack(X_list), np.concatenate(y_list)

print("\n===== 负荷预测（RF + Lag-7兜底）=====")
load_forecast_raw = {}
month_groups = {}
for date in all_dates:
    idx = date_to_idx.get(date)
    if idx is not None:
        month_groups.setdefault(date.month, []).append((date, idx))

for month in sorted(month_groups.keys()):
    mdates = month_groups[month]
    first_idx = mdates[0][1]

    if first_idx < RF_MIN_TRAIN_DAYS:
        print(f"[月 {month:02d}] 训练数据仅{first_idx}天，未达门槛，使用 Lag-7")
        for date, idx in mdates:
            if idx >= N_LAGS:
                load_forecast_raw[date] = np.maximum(load_energy[idx - 7], 0)
            elif idx >= 1:
                load_forecast_raw[date] = np.maximum(load_energy[idx - 1], 0)
            else:
                load_forecast_raw[date] = np.maximum(load_energy[idx], 0)
        continue

    print(f"[月 {month:02d}] RF 训练截止到第 {first_idx-1} 天")
    X, y = build_training_set(first_idx)
    rf = RandomForestRegressor(n_estimators=100, max_depth=15,
                                n_jobs=-1, random_state=42)
    rf.fit(X, y)
    for date, idx in mdates:
        Xi = build_features_for_day(idx)
        load_forecast_raw[date] = np.maximum(rf.predict(Xi), 0)
print(f"负荷预测完成：{len(load_forecast_raw)} 天")
# ============================================================
# 7. 电价预测：分位数 LGBM 按月滚动
# ============================================================
def build_train_xy(arr, dates_list, n_lags=N_LAGS):
    X, y = [], []
    for i in range(n_lags, len(dates_list)):
        dow = dates_list[i].weekday()
        for t in range(T):
            feat = [arr[i - lag, t] for lag in range(1, n_lags + 1)]
            feat += [t // 6, dow]
            X.append(feat)
            y.append(arr[i, t])
    return np.array(X), np.array(y)

def predict_day(model, arr, dates_list, day_idx, n_lags=N_LAGS):
    if day_idx < n_lags:
        return arr[max(0, day_idx - 1)]
    dow = dates_list[day_idx].weekday()
    X_pred = []
    for t in range(T):
        feat = [arr[day_idx - lag, t] for lag in range(1, n_lags + 1)]
        feat += [t // 6, dow]
        X_pred.append(feat)
    return model.predict(np.array(X_pred))

def train_lgbm_price(arr, dates_list, alpha=0.5):
    X, y = build_train_xy(arr, dates_list)
    model = LGBMRegressor(
        objective="quantile", alpha=alpha,
        n_estimators=300, max_depth=8, learning_rate=0.05,
        num_leaves=31, subsample=0.8, colsample_bytree=0.8,
        min_child_samples=20, random_state=42, n_jobs=-1, verbose=-1)
    model.fit(X, y)
    return model
print("\n===== 电价预测（分位数 LGBM）=====")
price_pred_cache = {}
price_upper_cache = {}
price_month_groups = {}
for d in all_dates:
    idx = price_date_to_idx.get(d)
    if idx is not None:
        price_month_groups.setdefault(d.month, []).append((d, idx))
for month in sorted(price_month_groups.keys()):
    mdates = price_month_groups[month]
    first_idx = mdates[0][1]
    print(f"[月 {month:02d}] 电价训练截止到第 {first_idx-1} 天")

    if first_idx < N_LAGS + 1:
        for d, idx in mdates:
            ref = price_raw[max(0, idx - 1)]
            price_pred_cache[d] = ref.copy()
            price_upper_cache[d] = ref.copy()
        continue

    train_p = price_raw[:first_idx]
    train_d = price_dates[:first_idx]
    m_med = train_lgbm_price(train_p, train_d, 0.5)
    m_up = train_lgbm_price(train_p, train_d, 0.9)
    for d, idx in mdates:
        price_pred_cache[d] = np.maximum(predict_day(m_med, price_raw, price_dates, idx), 0)
        price_upper_cache[d] = np.maximum(predict_day(m_up, price_raw, price_dates, idx), 0)
print(f"电价预测完成：{len(price_pred_cache)} 天")
# ============================================================
# 8. 打包保存
# ============================================================
cache = {
    # 时间
    "all_dates": all_dates,
    "all_real_dates": all_real_dates,
    "date_to_idx": date_to_idx,
    "time_labels_144": time_labels_144,
    "start_times": start_times,
    "end_times": end_times,
    # 真实值
    "load_energy": load_energy,
    "pv_energy_true": pv_energy_true,
    # 负荷预测
    "load_forecast_raw": load_forecast_raw,
    # 光伏预报（分时刻）
    "pv_forecast_by_issue": pv_forecast_by_issue,
    # 电价
    "price_by_date": price_by_date,
    "price_raw": price_raw,
    "price_dates": price_dates,
    "price_date_to_idx": price_date_to_idx,
    "price_pred_cache": price_pred_cache,
    "price_upper_cache": price_upper_cache,
}
with open(CACHE_FILE, "wb") as f:
    pickle.dump(cache, f)
print(f"\n全部预计算完成，已保存到 {CACHE_FILE}")
print(f"覆盖日期范围: {all_dates[0]} ~ {all_dates[-1]}")