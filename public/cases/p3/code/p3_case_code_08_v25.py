import pandas as pd
import numpy as np
import pickle
from datetime import datetime, timedelta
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
OUT_DIR = "output/3"
os.makedirs(OUT_DIR, exist_ok=True)

# ============================================================
# 0. 全局参数
# ============================================================
T = 144
dt = 10/60.0
N_LAGS = 7
RF_MIN_TRAIN_DAYS = 59
# ============================================================
TEST_END_DATE = datetime(2025, 12, 31).date()
CACHE_FILE = "output/3/forecast_cache_full.pkl"

# ============================================================
# 1. 读取附件1（电价）—— 换成本地路径
# ============================================================
file1 = "output/1/附件1_预处理后.xlsx"
df1 = pd.read_excel(file1, sheet_name="预处理数据")
price = df1["电价_元每kWh"].values.astype(float)
start_times = df1["开始时间"].astype(str).values
end_times = df1["结束时间"].astype(str).values

# ============================================================
# 2. 读取附件2（真实负荷/光伏）—— 换成本地路径
# ============================================================
file2 = "output/2/附件2_预处理后.xlsx"
load_df = pd.read_excel(file2, sheet_name="小区负载电量")
pv_df   = pd.read_excel(file2, sheet_name="光伏发电量")
load_df["日期"] = pd.to_datetime(load_df["日期"]).dt.date
pv_df["日期"]   = pd.to_datetime(pv_df["日期"]).dt.date
time_labels_144 = [c for c in load_df.columns if c != "日期"]
load_energy    = load_df[time_labels_144].values.astype(float)
pv_energy_true = pv_df[time_labels_144].values.astype(float)
all_real_dates = list(load_df["日期"].values)
date_to_idx = {d: i for i, d in enumerate(all_real_dates)}

all_dates = []
cur = datetime(2025, 1, 1).date()
while cur <= TEST_END_DATE:
    all_dates.append(cur); cur += timedelta(days=1)
print(f"本次预计算覆盖日期范围: {all_dates[0]} ~ {all_dates[-1]}，共{len(all_dates)}天")

# ============================================================
# 3. 读取附件3（光伏滚动预报）—— 换成本地路径
# ============================================================
file3 = "data/附件3.xlsx"
raw3 = pd.read_excel(file3, sheet_name="Sheet1")
raw3["日期"] = raw3["日期"].ffill()
raw3["日期"] = pd.to_datetime(raw3["日期"]).dt.date
hour_cols = [f"预报{k}小时" for k in range(1, 25)]
forecast3 = {}
for _, row in raw3.iterrows():
    d = row["日期"]
    issue_h = int(str(row["预报时刻"]).split(":")[0])
    forecast3.setdefault(d, {})[issue_h] = row[hour_cols].values.astype(float)
print(f"附件3解析完成，覆盖 {len(forecast3)} 天")

def interpolate_pv_forecast_kwh(date, issue_hour, anchor0_kwh):
    anchor0_kw = anchor0_kwh / dt
    hourly_kw = forecast3[date][issue_hour]
    anchors_kw = np.concatenate([[anchor0_kw], hourly_kw])
    anchors_min = np.arange(0, 25) * 60
    span_min = (24 - issue_hour) * 60
    sample_min = np.arange(0, span_min, 10)
    pv_interp_kw = np.interp(sample_min, anchors_min, anchors_kw)
    return pv_interp_kw * dt

# ============================================================
# 4. 负荷预测：按月滚动重训练随机森林 + 早期月份lag-7兜底
# ============================================================
def build_features_for_day(i, n_lags=N_LAGS):
    dow = all_real_dates[i].weekday()
    feats = []
    for t in range(T):
        feat = [load_energy[i-lag, t] for lag in range(1, n_lags+1)]
        feat += [t // 6, dow]
        feats.append(feat)
    return np.array(feats)

def build_training_set(train_end, n_lags=N_LAGS):
    X_list, y_list = [], []
    for i in range(n_lags, train_end):
        X_list.append(build_features_for_day(i, n_lags))
        y_list.append(load_energy[i])
    return np.vstack(X_list), np.concatenate(y_list)

print("\n===== 开始按月滚动训练负荷预测模型（随机森林 + 早期lag-7兜底）=====")
load_forecast_raw = {}
month_groups = {}
for date in all_dates:
    idx = date_to_idx.get(date)
    if idx is None:
        continue
    month_groups.setdefault(date.month, []).append((date, idx))

for month in sorted(month_groups.keys()):
    month_dates = month_groups[month]
    first_idx = month_dates[0][1]

    if first_idx < RF_MIN_TRAIN_DAYS:
        print(f"[月份 {month:02d}] 训练数据仅{first_idx}天，未达门槛{RF_MIN_TRAIN_DAYS}天，本月用lag-7兜底")
        for date, idx in month_dates:
            if idx >= 7:
                load_forecast_raw[date] = np.maximum(load_energy[idx - 7], 0)
            elif idx >= 1:
                load_forecast_raw[date] = np.maximum(load_energy[idx - 1], 0)
            else:
                load_forecast_raw[date] = np.maximum(load_energy[idx], 0)
        continue

    print(f"[月份 {month:02d}] 训练集截止到第{first_idx-1}天，训练天数{first_idx}，使用随机森林")
    X, y = build_training_set(first_idx)
    rf = RandomForestRegressor(n_estimators=100, max_depth=15, n_jobs=-1, random_state=42)
    rf.fit(X, y)
    for date, idx in month_dates:
        Xi = build_features_for_day(idx)
        load_forecast_raw[date] = np.maximum(rf.predict(Xi), 0)

print(f"负荷预测缓存完成，覆盖{len(load_forecast_raw)}天\n")

# ============================================================
# 5. 光伏预报插值：0点/6点/12点/18点，全程使用附件3
# ============================================================
print("===== 开始预计算光伏预报插值（全程附件3，不做替换）=====")
pv_forecast_raw = {}
for date in all_dates:
    idx = date_to_idx.get(date)
    if idx is None or date not in forecast3:
        continue
    pv_true_full = pv_energy_true[idx]
    for issue_h in [0, 6, 12, 18]:
        t_tau = {0:0, 6:36, 12:72, 18:108}[issue_h]
        anchor_kwh = pv_true_full[t_tau]
        pv_forecast_raw[(date, issue_h)] = interpolate_pv_forecast_kwh(date, issue_h, anchor_kwh)
print(f"光伏预报插值缓存完成，覆盖{len([d for d in all_dates if d in forecast3])}天\n")

# ============================================================
# 6. 打包保存
# ============================================================
cache = {
    "price": price, "start_times": start_times, "end_times": end_times,
    "load_energy": load_energy, "pv_energy_true": pv_energy_true,
    "all_real_dates": all_real_dates, "date_to_idx": date_to_idx,
    "all_dates": all_dates,
    "load_forecast_raw": load_forecast_raw,
    "pv_forecast_raw": pv_forecast_raw,
}
with open(CACHE_FILE, "wb") as f:
    pickle.dump(cache, f)
print(f"全部预计算完成，已保存到 {CACHE_FILE}")
print(f"覆盖日期范围: {all_dates[0]} ~ {all_dates[-1]}")
