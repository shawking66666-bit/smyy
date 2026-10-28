import pandas as pd
import numpy as np
import pickle
from scipy.optimize import linprog
from datetime import datetime
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt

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
# 浏览器沙箱（Pyodide/wasm）没有多进程能力：桌面环境保留真并行，
# 沙箱里退化成串行执行，接口与 multiprocessing.Pool 完全一致，主流程代码不用改。
try:
    from multiprocessing import Pool, cpu_count
except Exception:
    def cpu_count():
        return 1

    class Pool:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def map(self, func, iterable):
            return [func(item) for item in iterable]

        def close(self):
            pass

        def join(self):
            pass
import warnings
warnings.filterwarnings('ignore')
# ============================================================
# 0. 全局参数
# ============================================================
eta = 0.9
inv_eta = 1.0 / eta
S_min, S_max = 1200.0, 10800.0
P_max = 5000.0
dt = 10/60.0
C_max = P_max * dt
emergency_mult = 5.0
premium_mult = 1.5
penalty_mult = 0.5
S_init = 6000.0
T = 144
ISSUE_SLOT = {0: 0, 6: 36, 12: 72, 18: 108}
ALPHA_DEFAULT = 0.0
COST_THRESHOLD_DEFAULT = 0.0
output_start = datetime(2025, 2, 1).date()
TARGET_DATES = [datetime(2025, 3, 20).date(),
                datetime(2025, 6, 21).date(),
                datetime(2025, 9, 23).date(),
                datetime(2025, 12, 21).date()]
# ============================================================
# 1. 读取模块一缓存
# ============================================================
CACHE_FILE = "output/4.3/forecast_cache_43.pkl"

print(f"正在读取缓存文件: {CACHE_FILE} ...")
with open(CACHE_FILE, "rb") as f:
    cache = pickle.load(f)

all_dates = cache["all_dates"]
all_real_dates = cache["all_real_dates"]
date_to_idx = cache["date_to_idx"]
time_labels_144 = cache["time_labels_144"]
start_times = cache["start_times"]
end_times = cache["end_times"]
load_energy = cache["load_energy"]
pv_energy_true = cache["pv_energy_true"]
load_forecast_raw = cache["load_forecast_raw"]
pv_forecast_by_issue = cache["pv_forecast_by_issue"]
price_by_date = cache["price_by_date"]
price_raw = cache["price_raw"]
price_pred_cache = cache["price_pred_cache"]
price_upper_cache = cache["price_upper_cache"]
price_date_to_idx = cache["price_date_to_idx"]
price_dates = cache["price_dates"]
print(f"缓存读取完成，覆盖日期范围: {all_dates[0]} ~ {all_dates[-1]}\n")

G_MAX = 2.0 * np.max(load_energy)
print(f"购电量单时段物理上限 G_MAX = {G_MAX:.2f} kWh (取全年最大负荷的2倍)\n")
def get_robust_opt_price(date):
    med = price_pred_cache.get(date)
    up = price_upper_cache.get(date)
    if med is None:
        return up
    if up is None:
        return med
    return np.maximum(med, up)

# ============================================================
# 2. 时间标签构造（对齐模板）
# ============================================================
def build_time_labels():
    labels = []
    for i in range(1, T):
        s_min = i * 10
        e_min = (i + 1) * 10
        s_h, s_m = divmod(s_min, 60)
        e_h, e_m = divmod(e_min, 60)
        if e_h >= 24:
            labels.append(f"{s_h}:{s_m:02d}-0:00+1")
        else:
            labels.append(f"{s_h}:{s_m:02d}-{e_h}:{e_m:02d}")
    labels.append("0:00-0:10+1")
    return labels

template_time_labels = build_time_labels()
data_order = list(range(1, T)) + [0]

# ============================================================
# 3. 通用 SOC 不等式约束
# ============================================================
def build_soc_ineq(n, ch_start, dis_start, S0_const, total_width):
    L = np.tril(np.ones((n, n)))
    A_ub = np.zeros((2*n, total_width))
    A_ub[0:n, ch_start:ch_start+n]   = -eta * L
    A_ub[0:n, dis_start:dis_start+n] = (1/eta) * L
    A_ub[n:2*n, ch_start:ch_start+n] = eta * L
    A_ub[n:2*n, dis_start:dis_start+n] = (-1/eta) * L
    b_ub = np.concatenate([np.full(n, S0_const - S_min),
                           np.full(n, S_max - S0_const)])
    return A_ub, b_ub
def solve_plan(load_hat, pv_hat_kwh, price_plan_robust, S0):
    n = T
    nv = 4*n
    iG, iCh, iDis, iW = 0, n, 2*n, 3*n
    c = np.zeros(nv)
    c[iG:iG+n] = price_plan_robust

    A_eq = np.zeros((n, nv))
    b_eq = np.zeros(n)
    for t in range(n):
        A_eq[t, iG+t] = 1
        A_eq[t, iDis+t] = 1
        A_eq[t, iCh+t] = -1
        A_eq[t, iW+t] = -1
        b_eq[t] = load_hat[t] - pv_hat_kwh[t]

    A_ub, b_ub = build_soc_ineq(n, iCh, iDis, S0, nv)
    # 【修复】G_t上限从None改为G_MAX
    bounds = [(0, G_MAX)]*n + [(0, C_max)]*n + [(0, C_max)]*n + [(0, None)]*n

    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=b_eq,
                  bounds=bounds, method='highs')
    if res.status != 0:
        return None
    return res.x[iG:iG+n]

def solve_adjust(t_tau, G_plan_full, load_hat_tail, pv_hat_tail_kwh,
                 S_tau_real, price_opt_tail, price_settle_tail):
    n = T - t_tau
    nv = 6*n
    iG, iDp, iDm = 0, n, 2*n
    iCh, iDis, iW = 3*n, 4*n, 5*n

    c = np.zeros(nv)
    c[iDp:iDp+n] = premium_mult * price_opt_tail
    c[iDm:iDm+n] = penalty_mult * price_opt_tail

    A_eq = np.zeros((2*n, nv))
    b_eq = np.zeros(2*n)
    for t in range(n):
        gp = G_plan_full[t_tau + t]
        A_eq[t, iG+t] = 1
        A_eq[t, iDp+t] = -1
        A_eq[t, iDm+t] = 1
        b_eq[t] = gp

        A_eq[n+t, iG+t] = 1
        A_eq[n+t, iDis+t] = 1
        A_eq[n+t, iCh+t] = -1
        A_eq[n+t, iW+t] = -1
        b_eq[n+t] = load_hat_tail[t] - pv_hat_tail_kwh[t]

    A_ub, b_ub = build_soc_ineq(n, iCh, iDis, S_tau_real, nv)
    bounds = [(0, G_MAX)]*n + [(0, None)]*n + [(0, None)]*n + \
             [(0, C_max)]*n + [(0, C_max)]*n + [(0, None)]*n

    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=b_eq,
                  bounds=bounds, method='highs')
    if res.status != 0:
        return None, None, np.inf, None, None

    G_final = res.x[iG:iG+n]
    Dp = res.x[iDp:iDp+n]
    Dm = res.x[iDm:iDm+n]
    adjust_cost_opt = res.fun
    adjust_cost_settle = (premium_mult * price_settle_tail * Dp).sum() + \
                         (penalty_mult * price_settle_tail * Dm).sum()
    return G_final, adjust_cost_settle, adjust_cost_opt, Dp, Dm

# ============================================================
# 6. LP-3：执行/估计
# ============================================================
def solve_execute(G_final, load_in, pv_in, S0, price_slice, length=None):
    n = length if length is not None else len(G_final)
    if n == 0:
        return np.array([]), np.array([]), np.array([]), np.array([S0]), 0.0
    nv = 4*n
    iCh, iDis, iEm, iW = 0, n, 2*n, 3*n

    c = np.zeros(nv)
    c[iEm:iEm+n] = emergency_mult * price_slice

    A_eq = np.zeros((n, nv))
    b_eq = np.zeros(n)
    for t in range(n):
        A_eq[t, iDis+t] = 1
        A_eq[t, iEm+t] = 1
        A_eq[t, iCh+t] = -1
        A_eq[t, iW+t] = -1
        b_eq[t] = load_in[t] - pv_in[t] - G_final[t]

    A_ub, b_ub = build_soc_ineq(n, iCh, iDis, S0, nv)
    bounds = [(0, C_max)]*n + [(0, C_max)]*n + [(0, None)]*n + [(0, None)]*n

    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=b_eq,
                  bounds=bounds, method='highs')
    if res.status != 0:
        return None

    Ch = res.x[iCh:iCh+n]
    Dis = res.x[iDis:iDis+n]
    Em = res.x[iEm:iEm+n]
    S_path = S0 + np.cumsum(eta*Ch - inv_eta*Dis)
    return Ch, Dis, Em, S_path, res.fun

# ============================================================
# 7. 调整触发规则
# ============================================================
def decide_adjust_or_not(t_tau, G_current, G_plan_full,
                          load_hat_tail, pv_new_tail, S_tau_real,
                          price_opt, price_settle, threshold=0.0):
    n = T - t_tau
    p_opt = price_opt[t_tau:t_tau+n]
    p_set = price_settle[t_tau:t_tau+n]
    gp_tail = G_plan_full[t_tau:t_tau+n]
    gc_tail = G_current[t_tau:t_tau+n]

    # 方案A：不调整，维持G_current——正确分解为
    # "G_plan部分按正常电价" + "G_current相对G_plan的偏离部分按1.5/0.5倍" + 紧急购电
    diff_current = gc_tail - gp_tail
    current_adj_settle = (premium_mult * p_set * np.maximum(diff_current, 0)).sum() + \
                          (penalty_mult * p_set * np.maximum(-diff_current, 0)).sum()

    res_no = solve_execute(gc_tail, load_hat_tail, pv_new_tail,
                            S_tau_real, p_set, length=n)
    if res_no is None:
        no_cost = np.inf
    else:
        Em_no = res_no[2]
        no_cost = (p_set * gp_tail).sum() + current_adj_settle + \
                  (emergency_mult * p_set * Em_no).sum()

    # 方案B：调整
    G_adj, adj_settle, _, _, _ = solve_adjust(
        t_tau, G_plan_full, load_hat_tail, pv_new_tail,
        S_tau_real, p_opt, p_set)
    if G_adj is None:
        return False, None, {"noadjust_cost": no_cost, "adjust_cost": np.inf}

    adj_total = (p_set * gp_tail).sum() + adj_settle
    savings = no_cost - adj_total
    accept = savings > threshold
    return accept, (G_adj if accept else None), {
        "noadjust_cost": no_cost,
        "adjust_total_cost": adj_total,
        "savings": savings,
    }

# ============================================================
# 8. 负荷/光伏预测读取
# ============================================================
def get_load_forecast(date, alpha):
    return load_forecast_raw[date] * (1 + alpha)

def get_pv_forecast(date, issue_hour, alpha):
    arr = pv_forecast_by_issue.get((date, issue_hour))
    if arr is None:
        return None
    return arr * (1 - alpha)

# ============================================================
# 9. 单日完整流程
# ============================================================
def run_one_day(date, idx, S_start,
                 price_plan_robust, price_actual,
                 alpha=ALPHA_DEFAULT, threshold=COST_THRESHOLD_DEFAULT,
                 load_source='forecast', pv_source='forecast',
                 allowed_checkpoints=(6, 12, 18)):
    load_true = load_energy[idx]
    pv_true = pv_energy_true[idx]

    if load_source == 'true':
        load_hat0 = load_true.copy()
    else:
        load_hat0 = get_load_forecast(date, alpha)
    if pv_source == 'true':
        pv0_kwh = pv_true.copy()
    else:
        pv0_kwh = get_pv_forecast(date, 0, alpha)
        if pv0_kwh is None:
            pv0_kwh = pv_true.copy()

    # 0点计划：用稳健优化电价
    G_plan = solve_plan(load_hat0, pv0_kwh, price_plan_robust, S_start)
    if G_plan is None:
        return None
    G_current = G_plan.copy()
    S_tau_real = S_start
    trigger_log = []

    for issue_h in [6, 12, 18]:
        t_tau = ISSUE_SLOT[issue_h]

        if t_tau > 0:
            exec_part = solve_execute(G_current[:t_tau], load_true[:t_tau],
                                       pv_true[:t_tau], S_start,
                                       price_actual[:t_tau], length=t_tau)
            if exec_part is not None:
                S_tau_real = exec_part[3][-1]

        if issue_h not in allowed_checkpoints:
            trigger_log.append(False)
            continue

        if pv_source == 'true':
            pv_new_kwh = pv_true[t_tau:]
        else:
            pv_new_full = get_pv_forecast(date, issue_h, alpha)
            pv_new_kwh = pv_new_full[t_tau:] if pv_new_full is not None else pv_true[t_tau:]
        load_hat_tail = load_hat0[t_tau:]

        accept, g_adj, diag = decide_adjust_or_not(
            t_tau, G_current, G_plan,
            load_hat_tail, pv_new_kwh, S_tau_real,
            price_plan_robust, price_actual, threshold=threshold)
        trigger_log.append(accept)
        if accept:
            G_current[t_tau:] = g_adj

    exec_final = solve_execute(G_current, load_true, pv_true, S_start, price_actual)
    if exec_final is None:
        return None
    Ch, Dis, Em, S_path, _ = exec_final

    return {"G_plan": G_plan, "G_final": G_current,
            "Ch": Ch, "Dis": Dis, "Em": Em,
            "S_start": S_start, "S_end": S_path[-1],
            "trigger_log": trigger_log}

# ============================================================
# 10. 时间标签与紧急购电合并
# ============================================================
def _slot_start_label(slot_idx):
    minutes = slot_idx * 10
    h, m = divmod(minutes, 60)
    return f"{h}:{m:02d}"

def merge_emergency_segments(Em, thresh=1e-6):
    out = []
    t = 0
    while t < T:
        if Em[t] > thresh:
            s = t
            amt = 0.0
            while t < T and Em[t] > thresh:
                amt += Em[t]
                t += 1
            start_label = _slot_start_label(s)
            if t >= T:
                end_label = "0:00+1"
            else:
                end_label = _slot_start_label(t)
            out.append((f"{start_label}-{end_label}", amt))
        else:
            t += 1
    return out

segments = [("0:00-4:00", 0, 24), ("4:00-8:00", 24, 48),
            ("8:00-12:00", 48, 72), ("12:00-16:00", 72, 96),
            ("16:00-20:00", 96, 120), ("20:00-24:00", 120, 144)]

# ============================================================
# 11. 全年滚动
# ============================================================
def run_year_43(alpha=ALPHA_DEFAULT, threshold=COST_THRESHOLD_DEFAULT,
                 price_mode="predicted",
                 save_result=False, result_file="output/4.3/result4-3.xlsx",
                 load_source='forecast', pv_source='forecast',
                 verbose=True, keep_daily_records=False,
                 allowed_checkpoints=(6, 12, 18)):
    S_cur = S_init
    total_plan = 0.0
    total_adj = 0.0
    total_em = 0.0
    total_em_kwh = 0.0
    total_trig = 0
    total_poss = 0

    plan_rows, adjust_rows, charge_rows, emergency_rows = [], [], [], []
    daily_records = {}

    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None:
            continue
        price_actual = price_by_date.get(date)
        if price_actual is None:
            continue
        if price_mode == "perfect":
            price_plan_robust = price_actual
        elif price_mode == "robust":
            price_plan_robust = price_upper_cache.get(date, price_actual)
        else:  # "predicted" 或其他，一律走稳健电价
            price_plan_robust = get_robust_opt_price(date)
            if price_plan_robust is None:
                price_plan_robust = price_actual

        res = run_one_day(date, idx, S_cur,
                           price_plan_robust, price_actual,
                           alpha=alpha, threshold=threshold,
                           load_source=load_source, pv_source=pv_source,
                           allowed_checkpoints=allowed_checkpoints)
        if res is None:
            print(f"警告：{date} 求解失败，已跳过")
            continue

        S_cur = res["S_end"]

        plan_cost = (price_actual * res["G_plan"]).sum()
        diff = res["G_final"] - res["G_plan"]
        adj_cost = (premium_mult * price_actual * np.maximum(diff, 0)).sum() + \
                   (penalty_mult * price_actual * np.maximum(-diff, 0)).sum()
        em_cost = (emergency_mult * price_actual * res["Em"]).sum()
        em_kwh = res["Em"].sum()

        total_plan += plan_cost
        total_adj += adj_cost
        total_em += em_cost
        total_em_kwh += em_kwh
        total_trig += sum(res["trigger_log"])
        total_poss += len(res["trigger_log"])

        if keep_daily_records and date in TARGET_DATES:
            daily_records[date] = {
                "res": res, "plan_cost": plan_cost,
                "adj_cost": adj_cost, "em_cost": em_cost,
            }

        if save_result and date >= output_start:
            reordered_plan = res["G_plan"][data_order]
            row_p = {"日期": date}
            for lbl, v in zip(template_time_labels, reordered_plan):
                row_p[lbl] = round(float(v), 4)
            row_p["全天购电量"] = round(float(res["G_plan"].sum()), 4)
            row_p["全天购电费"] = round(float(plan_cost), 4)
            plan_rows.append(row_p)

            reordered_final = res["G_final"][data_order]
            row_a = {"日期": date}
            for lbl, v in zip(template_time_labels, reordered_final):
                row_a[lbl] = round(float(v), 4)
            row_a["全天购电量"] = round(float(res["G_final"].sum()), 4)
            row_a["全天购电费"] = round(float(plan_cost + adj_cost), 4)
            adjust_rows.append(row_a)

            for i, (seg_name, a, b) in enumerate(segments):
                charge_rows.append({
                    "日期": date if i == 0 else None,
                    "时间段": seg_name,
                    "充电量": round(float(res["Ch"][a:b].sum()), 4),
                    "放电量": round(float(res["Dis"][a:b].sum()), 4),
                    "时刻": "00:00:00" if i == 0 else ("24:00" if i == 1 else None),
                    "储电量": round(float(res["S_start"]), 4) if i == 0
                              else (round(float(res["S_end"]), 4) if i == 1 else None),
                })

            for k, (lbl, amt) in enumerate(merge_emergency_segments(res["Em"])):
                emergency_rows.append({
                    "日期": date if k == 0 else None,
                    "购电时间段": lbl,
                    "购电量": round(float(amt), 4),
                })

    total_cost = total_plan + total_adj + total_em
    if verbose:
        rate = total_trig / max(total_poss, 1) * 100
        print(f"总费用={total_cost:.0f}元 "
              f"(计划{total_plan:.0f}+调整{total_adj:.0f}+紧急{total_em:.0f}), "
              f"紧急={total_em_kwh:.0f}kWh, "
              f"触发率={total_trig}/{total_poss}={rate:.1f}%")
    if save_result:
        plan_df = pd.DataFrame(plan_rows,
                                columns=["日期"] + template_time_labels +
                                        ["全天购电量", "全天购电费"])
        adj_df = pd.DataFrame(adjust_rows,
                               columns=["日期"] + template_time_labels +
                                       ["全天购电量", "全天购电费"])
        ch_df = pd.DataFrame(charge_rows,
                              columns=["日期", "时间段", "充电量", "放电量",
                                       "时刻", "储电量"])
        em_df = pd.DataFrame(emergency_rows) if emergency_rows else \
                pd.DataFrame(columns=["日期", "购电时间段", "购电量"])

        with pd.ExcelWriter(result_file, engine="openpyxl") as w:
            plan_df.to_excel(w, sheet_name="计划购电量", index=False)
            adj_df.to_excel(w, sheet_name="调整购电量", index=False)
            ch_df.to_excel(w, sheet_name="充放电量", index=False)
            em_df.to_excel(w, sheet_name="紧急购电量", index=False)
        print(f"已保存: {result_file}")

    return total_cost, total_em_kwh, total_trig, total_poss, daily_records

# ============================================================
# 12. Checkpoint 消融实验
# ============================================================
def _scan_worker(args):
    alpha, threshold = args
    c, em, tr, po, _ = run_year_43(alpha=alpha, threshold=threshold,
                                    save_result=False, verbose=False)
    return alpha, threshold, c, em, tr, po

def run_checkpoint_ablation_43(alpha, threshold):
    print("\n" + "=" * 60)
    print("阶梯式开放实验：是否需要引入其他时刻的预报")
    print("=" * 60)
    scenarios = [
        ("S0: 只有0点，全天不调整", ()),
        ("S1: 0点+6点", (6,)),
        ("S2: 0点+6点+12点", (6, 12)),
        ("S3: 0点+6点+12点+18点(完整)", (6, 12, 18)),
    ]
    results = []
    for name, cps in scenarios:
        c, em, tr, po, _ = run_year_43(alpha=alpha, threshold=threshold,
                                        allowed_checkpoints=cps,
                                        save_result=False, verbose=False)
        results.append((name, cps, c, em, tr, po))
        print(f"{name}: 总费用={c:.0f}元, 紧急={em:.0f}kWh, 触发={tr}/{po}")

    print("\n--- 边际分析 ---")
    for i in range(1, len(results)):
        prev = results[i-1]; cur = results[i]
        delta = prev[2] - cur[2]
        tag = "有效" if delta > 0 else "反而更贵"
        print(f"{prev[0]} -> {cur[0]}: 节省 {delta:.0f} 元 ({tag})")

    names = [r[0].split(":")[0] for r in results]
    costs = [r[2] for r in results]
    plt.figure(figsize=(8, 5))
    plt.plot(names, costs, 'o-', color='#d62728')
    for i, (n, c) in enumerate(zip(names, costs)):
        plt.annotate(f'{c:.0f}', (i, c),
                     textcoords="offset points", xytext=(0, 8), ha='center')
    plt.ylabel('全年总费用(元)')
    plt.title('问题4-3：checkpoint阶梯式开放对总费用的影响（修复版）')
    plt.tight_layout()
    plt.savefig("output/4.3/问题4-3_checkpoint阶梯实验_修复版.png", dpi=300)
    plt.close()
    return results
# ============================================================
# 诊断1：检查G_final全年最大值，看G_MAX上限有没有被触发
# ============================================================
def diagnose_g_max_usage(alpha=0.0, threshold=0.0):
    S_cur = S_init
    max_g_final_overall = 0.0
    max_g_final_date = None
    hit_gmax_count = 0

    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None:
            continue
        price_actual = price_by_date.get(date)
        if price_actual is None:
            continue
        price_plan_robust = get_robust_opt_price(date)
        if price_plan_robust is None:
            price_plan_robust = price_actual

        res = run_one_day(date, idx, S_cur, price_plan_robust, price_actual,
                           alpha=alpha, threshold=threshold,
                           allowed_checkpoints=(6,))
        if res is None:
            continue
        S_cur = res["S_end"]

        g_max_today = res["G_final"].max()
        if g_max_today > max_g_final_overall:
            max_g_final_overall = g_max_today
            max_g_final_date = date
        if g_max_today >= G_MAX - 1e-3:
            hit_gmax_count += 1

    print(f"\n===== 诊断1结果 =====")
    print(f"G_MAX上限设定值: {G_MAX:.2f} kWh")
    print(f"全年G_final出现过的最大值: {max_g_final_overall:.2f} kWh (出现在 {max_g_final_date})")
    print(f"全年有 {hit_gmax_count} 天的G_final触及了G_MAX上限")
    if max_g_final_overall < G_MAX * 0.5:
        print("=> G_MAX远未被触发，说明'无限购电'不是本次异常费用的直接原因，需要往别处查")
    else:
        print("=> G_MAX确实被频繁触及，说明上限设置本身可能有问题(比如设得太低反而导致大量不可行/紧急购电)")

# ============================================================
# 诊断2：找出全年调整代价(adj_cost)最大的一天，打印详细数值
# ============================================================
def diagnose_worst_day(alpha=0.0, threshold=0.0):
    S_cur = S_init
    worst_day = None
    worst_adj_cost = -1
    worst_res = None
    worst_price_plan = None
    worst_price_actual = None

    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None:
            continue
        price_actual = price_by_date.get(date)
        if price_actual is None:
            continue
        price_plan_robust = get_robust_opt_price(date)
        if price_plan_robust is None:
            price_plan_robust = price_actual

        res = run_one_day(date, idx, S_cur, price_plan_robust, price_actual,
                           alpha=alpha, threshold=threshold,
                           allowed_checkpoints=(6,))
        if res is None:
            continue
        S_cur = res["S_end"]

        diff = res["G_final"] - res["G_plan"]
        adj_cost = (premium_mult * price_actual * np.maximum(diff, 0)).sum() + \
                   (penalty_mult * price_actual * np.maximum(-diff, 0)).sum()

        if adj_cost > worst_adj_cost:
            worst_adj_cost = adj_cost
            worst_day = date
            worst_res = res
            worst_price_plan = price_plan_robust
            worst_price_actual = price_actual

    print(f"\n===== 诊断2结果：全年调整代价最大的一天 =====")
    print(f"日期: {worst_day}, 当天调整代价(按真实电价结算): {worst_adj_cost:.2f} 元")

    G_plan = worst_res["G_plan"]
    G_final = worst_res["G_final"]
    diff = G_final - G_plan
    t_tau = 36

    print(f"\n[0点计划] 全天购电量合计: {G_plan.sum():.2f} kWh")
    print(f"[6点调整后] 全天购电量合计: {G_final.sum():.2f} kWh")
    print(f"[尾段36-143] 计划购电量合计: {G_plan[t_tau:].sum():.2f} kWh")
    print(f"[尾段36-143] 调整后购电量合计: {G_final[t_tau:].sum():.2f} kWh")
    print(f"[尾段36-143] 净增量合计: {diff[t_tau:].sum():.2f} kWh")

    diff_tail = diff[t_tau:]
    worst_slot_local = np.argmax(np.abs(diff_tail))
    worst_slot_global = t_tau + worst_slot_local
    print(f"\n[单时段差异最大] 时段编号={worst_slot_global} (对应约{worst_slot_global*10//60}:{worst_slot_global*10%60:02d})")
    print(f"  该时段计划购电量: {G_plan[worst_slot_global]:.2f} kWh")
    print(f"  该时段调整后购电量: {G_final[worst_slot_global]:.2f} kWh")
    print(f"  该时段差异: {diff[worst_slot_global]:.2f} kWh")
    print(f"  该时段'稳健优化电价'(决策时用的): {worst_price_plan[worst_slot_global]:.4f} 元/kWh")
    print(f"  该时段'真实结算电价': {worst_price_actual[worst_slot_global]:.4f} 元/kWh")
    print(f"  该时段中位数预测电价: {price_pred_cache.get(worst_day, np.zeros(T))[worst_slot_global]:.4f} 元/kWh")
    print(f"  该时段0.9分位数预测电价: {price_upper_cache.get(worst_day, np.zeros(T))[worst_slot_global]:.4f} 元/kWh")
    if diff[worst_slot_global] > 0:
        print(f"  => 该时段是'多买'，多买部分按1.5倍真实电价结算，")
        print(f"     隐含贡献费用 ≈ 1.5 × {worst_price_actual[worst_slot_global]:.4f} × {diff[worst_slot_global]:.2f} = "
              f"{1.5*worst_price_actual[worst_slot_global]*diff[worst_slot_global]:.2f} 元")
    else:
        print(f"  => 该时段是'少买'，少买部分按0.5倍真实电价结算")

    print(f"\n[G_MAX检查] 该日G_final最大值: {G_final.max():.2f} kWh, G_MAX={G_MAX:.2f} kWh, "
          f"{'触及上限' if G_final.max()>=G_MAX-1 else '未触及上限'}")


if __name__ == "__main__":
    print("开始诊断...")
    diagnose_g_max_usage()
    diagnose_worst_day()
def diagnose_pv_forecast_shift(date_str="2025-07-06", worst_slot=75):
    from datetime import datetime as _dt
    date = _dt.strptime(date_str, "%Y-%m-%d").date()
    idx = date_to_idx.get(date)
    if idx is None:
        print(f"找不到日期 {date}")
        return

    pv_true_full = pv_energy_true[idx]
    pv_0 = pv_forecast_by_issue.get((date, 0))
    pv_6 = pv_forecast_by_issue.get((date, 6))

    print(f"\n===== 诊断3结果：{date} 光伏预报对比 =====")
    print(f"{'时段':>6}{'0点预报(kWh)':>16}{'6点预报(kWh)':>16}{'真实值(kWh)':>16}")
    # 打印目标时段前后各3格，方便看趋势
    for t in range(max(0, worst_slot-3), min(T, worst_slot+4)):
        v0 = pv_0[t] if pv_0 is not None else float('nan')
        v6 = pv_6[t] if pv_6 is not None else float('nan')
        vt = pv_true_full[t]
        mark = " <== 差异最大时段" if t == worst_slot else ""
        print(f"{t:>6}{v0:>16.2f}{v6:>16.2f}{vt:>16.2f}{mark}")

    # 尾段(36-143)整体对比
    if pv_0 is not None and pv_6 is not None:
        pv0_tail_sum = pv_0[36:].sum()
        pv6_tail_sum = pv_6[36:].sum()
        pv_true_tail_sum = pv_true_full[36:].sum()
        print(f"\n尾段[36:144]光伏总量对比:")
        print(f"  0点预报: {pv0_tail_sum:.2f} kWh")
        print(f"  6点预报: {pv6_tail_sum:.2f} kWh")
        print(f"  真实值:  {pv_true_tail_sum:.2f} kWh")
        print(f"  0点->6点预报下修量: {pv0_tail_sum - pv6_tail_sum:.2f} kWh")
        print(f"  (对照：6点调整后购电量比0点计划多买了 43548.36 kWh)")
        if abs((pv0_tail_sum - pv6_tail_sum) - 43548.36) < 5000:
            print(f"  => 光伏预报下修量与多买电量高度吻合，确认是光伏预报大幅下修导致的，不是电价问题")
        else:
            print(f"  => 光伏预报下修量与多买电量对不上，需要继续往负荷预测方向排查")

    # 同时对比负荷预测有没有变化(0点决定后全天不变,这里只是确认)
    load_hat = get_load_forecast(date, 0.0)
    print(f"\n负荷预测(0点确定后全天不变)在该时段附近的值:")
    for t in range(max(0, worst_slot-1), min(T, worst_slot+2)):
        print(f"  时段{t}: {load_hat[t]:.2f} kWh")


if __name__ == "__main__":
    diagnose_pv_forecast_shift()
# ============================================================
# 13. 主入口
# ============================================================
if __name__ == "__main__":
    import time
    t0 = time.time()
    print("=" * 60)
    print("先验证：修复后S1场景是否恢复正常")
    print("=" * 60)
    c_s1, em_s1, tr_s1, po_s1, _ = run_year_43(
        alpha=0.0, threshold=0.0, allowed_checkpoints=(6,), verbose=True)
    print(f"S1(只开6点)修复后结果: {c_s1:.0f}元\n")

    print("=" * 60)
    print("Step1：alpha × threshold 网格搜索")
    print("=" * 60)
    alpha_list = [0.00, 0.01, 0.02, 0.03, 0.05]
    threshold_list = [0.0, 10.0, 20.0, 50.0]
    combos = [(a, t) for a in alpha_list for t in threshold_list]

    n_workers = max(1, cpu_count() - 1)
    print(f"共 {len(combos)} 组合，使用 {n_workers} 个进程并行")
    with Pool(n_workers) as pool:
        results = pool.map(_scan_worker, combos)

    print(f"\n{'alpha':>8}{'threshold':>12}{'总费用':>14}{'紧急':>12}{'触发率':>10}")
    best = None
    for a, t, c, em, tr, po in sorted(results, key=lambda r: (r[0], r[1])):
        rate = tr / max(po, 1) * 100
        print(f"{a:>8.3f}{t:>12.1f}{c:>14.0f}{em:>12.0f}{rate:>9.1f}%")
        if best is None or c < best[2]:
            best = (a, t, c)
    best_alpha, best_threshold, _ = best
    print(f"\n最优: alpha={best_alpha}, threshold={best_threshold}")

    print("\n" + "=" * 60)
    print("Step2：导出 result4-3.xlsx")
    print("=" * 60)
    run_year_43(alpha=best_alpha, threshold=best_threshold,
                 price_mode="predicted",
                 save_result=True,
                 result_file="output/4.3/result4-3.xlsx",
                 keep_daily_records=True)

    print("\n" + "=" * 60)
    print("Step3：checkpoint消融实验")
    print("=" * 60)
    run_checkpoint_ablation_43(best_alpha, best_threshold)

    print(f"\n全部完成，总耗时 {(time.time()-t0)/60:.1f} 分钟")
    print("生成文件：result4-3.xlsx, 问题4-3_checkpoint阶梯实验_修复版.png")