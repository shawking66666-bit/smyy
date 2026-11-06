import pandas as pd
import numpy as np
import pickle
import json
import os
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

# ============================================================
# 0. 全局参数
# ============================================================
eta = 0.9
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
TARGET_DATES = [datetime(2025,3,20).date(), datetime(2025,6,21).date(),
                 datetime(2025,9,23).date(), datetime(2025,12,21).date()]

AUX_JSON_FILE = "output/3/问题3_辅助实验结果.json"

# ============================================================
# 1. 读取模块一的缓存
# ============================================================
CACHE_FILE = "output/3/forecast_cache_full.pkl"

print(f"正在读取缓存文件: {CACHE_FILE} ...")
with open(CACHE_FILE, "rb") as f:
    cache = pickle.load(f)

price = cache["price"]
start_times = cache["start_times"]
end_times = cache["end_times"]
load_energy = cache["load_energy"]
pv_energy_true = cache["pv_energy_true"]
all_real_dates = cache["all_real_dates"]
date_to_idx = cache["date_to_idx"]
all_dates = cache["all_dates"]
load_forecast_raw = cache["load_forecast_raw"]
pv_forecast_raw = cache["pv_forecast_raw"]
print(f"缓存读取完成，覆盖日期范围: {all_dates[0]} ~ {all_dates[-1]}，共{len(all_dates)}天\n")

# ============================================================
# 2. 通用SOC不等式约束构造工具
# ============================================================
def build_soc_ineq(n, ch_start, dis_start, S0_const, total_width):
    L = np.tril(np.ones((n, n)))
    A_ub = np.zeros((2*n, total_width))
    A_ub[0:n, ch_start:ch_start+n]  = -eta * L
    A_ub[0:n, dis_start:dis_start+n] = (1/eta) * L
    A_ub[n:2*n, ch_start:ch_start+n]  = eta * L
    A_ub[n:2*n, dis_start:dis_start+n] = (-1/eta) * L
    b_ub = np.concatenate([np.full(n, S0_const - S_min), np.full(n, S_max - S0_const)])
    return A_ub, b_ub

# ============================================================
# 3. LP-1：0点计划
# ============================================================
def solve_plan(load_hat, pv_hat_kwh, S0):
    n = T; nv = 4*n
    idxG_s, idxCh_s, idxDis_s, idxW_s = 0, n, 2*n, 3*n
    c = np.zeros(nv); c[0:n] = price
    A_eq = np.zeros((n, nv)); b_eq = np.zeros(n)
    for t in range(n):
        A_eq[t, idxG_s+t]=1; A_eq[t, idxDis_s+t]=1; A_eq[t, idxCh_s+t]=-1; A_eq[t, idxW_s+t]=-1
        b_eq[t] = load_hat[t] - pv_hat_kwh[t]
    A_ub, b_ub = build_soc_ineq(n, idxCh_s, idxDis_s, S0, nv)
    bounds = [(0,None)]*n + [(0,C_max)]*n + [(0,C_max)]*n + [(0,None)]*n
    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=b_eq, bounds=bounds, method='highs')
    if res.status != 0: return None
    return res.x[0:n]

# ============================================================
# 4. LP-2：τ时刻调整
# ============================================================
def solve_adjust(t_tau, G_plan_full, load_hat_tail, pv_hat_tail_kwh, S_tau_real):
    n = T - t_tau; nv = 6*n
    idxG_s, idxDp_s, idxDm_s = 0, n, 2*n
    idxCh_s, idxDis_s, idxW_s = 3*n, 4*n, 5*n
    c = np.zeros(nv)
    local_price = price[t_tau:t_tau+n]
    c[idxDp_s:idxDp_s+n] = premium_mult * local_price
    c[idxDm_s:idxDm_s+n] = penalty_mult * local_price
    A_eq = np.zeros((2*n, nv)); b_eq = np.zeros(2*n)
    for t in range(n):
        gp = G_plan_full[t_tau+t]
        A_eq[t, idxG_s+t]=1; A_eq[t, idxDp_s+t]=-1; A_eq[t, idxDm_s+t]=1; b_eq[t]=gp
        A_eq[n+t, idxG_s+t]=1; A_eq[n+t, idxDis_s+t]=1; A_eq[n+t, idxCh_s+t]=-1; A_eq[n+t, idxW_s+t]=-1
        b_eq[n+t] = load_hat_tail[t] - pv_hat_tail_kwh[t]
    A_ub, b_ub = build_soc_ineq(n, idxCh_s, idxDis_s, S_tau_real, nv)
    bounds = [(0,None)]*n + [(0,None)]*n + [(0,None)]*n + [(0,C_max)]*n + [(0,C_max)]*n + [(0,None)]*n
    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=b_eq, bounds=bounds, method='highs')
    if res.status != 0: return None, np.inf
    return res.x[0:n], res.fun

# ============================================================
# 5. LP-3：执行/估计通用函数
# ============================================================
def solve_execute(G_final, load_in, pv_in, S0, price_slice, length=None):
    n = length if length is not None else len(G_final)
    if n == 0:
        return np.array([]), np.array([]), np.array([]), np.array([S0]), 0.0
    nv = 4*n
    idxCh_s, idxDis_s, idxEm_s, idxW_s = 0, n, 2*n, 3*n
    c = np.zeros(nv); c[idxEm_s:idxEm_s+n] = emergency_mult * price_slice
    A_eq = np.zeros((n, nv)); b_eq = np.zeros(n)
    for t in range(n):
        A_eq[t, idxDis_s+t]=1; A_eq[t, idxEm_s+t]=1; A_eq[t, idxCh_s+t]=-1; A_eq[t, idxW_s+t]=-1
        b_eq[t] = load_in[t] - pv_in[t] - G_final[t]
    A_ub, b_ub = build_soc_ineq(n, idxCh_s, idxDis_s, S0, nv)
    bounds = [(0,C_max)]*n + [(0,C_max)]*n + [(0,None)]*n + [(0,None)]*n
    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=b_eq, bounds=bounds, method='highs')
    if res.status != 0: return None
    Ch = res.x[0:n]; Dis = res.x[n:2*n]; Em = res.x[2*n:3*n]
    S_path = S0 + np.cumsum(eta*Ch - Dis/eta)
    return Ch, Dis, Em, S_path, res.fun

# ============================================================
# 6. 金额对比触发规则
# ============================================================
def decide_adjust_or_not(t_tau, G_current, G_plan_full, load_hat_tail, pv_new_kwh,
                          S_tau_real, threshold=COST_THRESHOLD_DEFAULT):
    n = T - t_tau
    price_slice = price[t_tau:t_tau+n]

    noadjust_res = solve_execute(G_current[t_tau:], load_hat_tail,
                                  pv_new_kwh, S_tau_real,
                                  price_slice, length=n)
    if noadjust_res is None:
        noadjust_cost = np.inf
    else:
        Em_no = noadjust_res[2]
        noadjust_cost = ((price_slice * G_current[t_tau:]).sum()
                         + (emergency_mult * price_slice * Em_no).sum())

    g_adj, adjust_cost_vs_plan = solve_adjust(t_tau, G_plan_full, load_hat_tail,
                                               pv_new_kwh, S_tau_real)
    if g_adj is None:
        return False, None, {"noadjust_cost": noadjust_cost,
                             "adjust_total_cost": np.inf}

    adjust_total_cost = ((price_slice * G_plan_full[t_tau:]).sum()
                         + adjust_cost_vs_plan)

    savings = noadjust_cost - adjust_total_cost
    accept = savings > threshold
    return accept, (g_adj if accept else None), {
        "noadjust_cost": noadjust_cost,
        "adjust_total_cost": adjust_total_cost,
        "savings": savings}

# ============================================================
# 7. 负荷/光伏预测取值函数
# ============================================================
def get_load_forecast(date, alpha):
    return load_forecast_raw[date] * (1 + alpha)

def get_pv_forecast(date, issue_hour, alpha):
    return pv_forecast_raw[(date, issue_hour)] * (1 - alpha)

# ============================================================
# 8. 单日完整流程
# ============================================================
def run_one_day(date, idx, S_start, alpha=ALPHA_DEFAULT, threshold=COST_THRESHOLD_DEFAULT,
                 load_source='forecast', pv_source='forecast',
                 allowed_checkpoints=(6, 12, 18)):
    load_true_full = load_energy[idx]
    pv_true_full = pv_energy_true[idx]

    load_hat0 = load_true_full if load_source == 'true' else get_load_forecast(date, alpha)
    pv0_kwh = pv_true_full if pv_source == 'true' else get_pv_forecast(date, 0, alpha)

    G_plan = solve_plan(load_hat0, pv0_kwh, S_start)
    if G_plan is None: return None

    G_current = G_plan.copy()
    S_tau_real = S_start
    trigger_log = []

    for issue_h in [6, 12, 18]:
        t_tau = ISSUE_SLOT[issue_h]
        if t_tau > 0:
            exec_part = solve_execute(G_current[:t_tau], load_true_full[:t_tau],
                                       pv_true_full[:t_tau], S_start, price[:t_tau], length=t_tau)
            if exec_part is not None:
                S_tau_real = exec_part[3][-1]

        if issue_h not in allowed_checkpoints:
            trigger_log.append(False)
            continue

        pv_new_kwh = pv_true_full[t_tau:] if pv_source == 'true' else get_pv_forecast(date, issue_h, alpha)
        load_hat_tail = load_hat0[t_tau:]

        accept, g_adj, diag = decide_adjust_or_not(
            t_tau, G_current, G_plan, load_hat_tail, pv_new_kwh, S_tau_real, threshold=threshold)
        trigger_log.append(accept)
        if accept:
            G_current[t_tau:] = g_adj

    exec_final = solve_execute(G_current, load_true_full, pv_true_full, S_start, price)
    if exec_final is None: return None
    c_v, d_v, Em_v, S_v, _ = exec_final

    return {"G_plan": G_plan, "G_final": G_current, "Ch": c_v, "Dis": d_v, "Em": Em_v,
            "S_start": S_start, "S_end": S_v[-1], "trigger_log": trigger_log}

# ============================================================
# 9. 结果导出辅助函数
# ============================================================
segments = [("0:00-4:00",0,24),("4:00-8:00",24,48),("8:00-12:00",48,72),
            ("12:00-16:00",72,96),("16:00-20:00",96,120),("20:00-24:00",120,144)]

def merge_emergency_segments(Em, thresh=1e-6):
    out = []; t = 0
    while t < T:
        if Em[t] > thresh:
            s = t; amt = 0.0
            while t < T and Em[t] > thresh:
                amt += Em[t]; t += 1
            end_t = end_times[t-1]
            if end_t == "24:00": end_t = "0:00+1"
            out.append((f"{start_times[s]}-{end_t}", amt))
        else: t += 1
    return out

def build_time_labels():
    labels = []
    for i in range(1, T):
        s, e = start_times[i], end_times[i]
        if e == "24:00": e = "0:00+1"
        labels.append(f"{s}-{e}")
    labels.append("0:00-0:10+1")
    return labels

try:
    TEMPLATE_FILE_R3 = "data/附件5/result3.xlsx"
    template_time_labels = pd.read_excel(TEMPLATE_FILE_R3, sheet_name="计划购电量").columns.tolist()[1:145]
except Exception:
    print("未找到result3模板文件，使用自建列标签")
    template_time_labels = build_time_labels()
data_order = list(range(1, T)) + [0]

def run_year(alpha=ALPHA_DEFAULT, threshold=COST_THRESHOLD_DEFAULT,
             save_result=False, result_file="output/3/result3.xlsx",
             load_source='forecast', pv_source='forecast', verbose=True,
             keep_daily_records=False,
             allowed_checkpoints=(6, 12, 18)):
    S_cur = S_init
    total_plan_cost=0.0; total_adj_cost=0.0; total_em_cost=0.0; total_em_kwh=0.0
    total_trigger=0; total_possible=0
    plan_rows, adjust_rows, charge_rows, emergency_rows = [], [], [], []
    daily_records = {}

    for date in all_dates:
        idx = date_to_idx.get(date)
        if idx is None or (date, 0) not in pv_forecast_raw:
            continue
        res = run_one_day(date, idx, S_cur, alpha=alpha, threshold=threshold,
                           load_source=load_source, pv_source=pv_source,
                           allowed_checkpoints=allowed_checkpoints)
        if res is None:
            print(f"警告：{date} 求解失败，已跳过"); continue
        S_cur = res["S_end"]

        plan_cost = (price*res["G_plan"]).sum()
        diff = res["G_final"] - res["G_plan"]
        adj_cost = (premium_mult*price*np.maximum(diff,0)).sum() + (penalty_mult*price*np.maximum(-diff,0)).sum()
        em_cost = (emergency_mult*price*res["Em"]).sum()
        total_plan_cost += plan_cost; total_adj_cost += adj_cost; total_em_cost += em_cost
        total_em_kwh += res["Em"].sum()
        total_trigger += sum(res["trigger_log"]); total_possible += len(res["trigger_log"])

        if keep_daily_records and date in TARGET_DATES:
            daily_records[date] = {"res": res, "plan_cost": plan_cost, "adj_cost": adj_cost, "em_cost": em_cost}

        if save_result and date >= output_start:
            reordered_plan = res["G_plan"][data_order]
            row = {"日期": date}
            for label, val in zip(template_time_labels, reordered_plan): row[label] = round(float(val),4)
            row["全天购电量"] = round(float(res["G_plan"].sum()),4)
            row["全天购电费"] = round(float(plan_cost),4)
            plan_rows.append(row)
            reordered_final = res["G_final"][data_order]
            row2 = {"日期": date}
            for label, val in zip(template_time_labels, reordered_final): row2[label] = round(float(val),4)
            row2["全天购电量"] = round(float(res["G_final"].sum()),4)
            row2["全天购电费"] = round(float(plan_cost+adj_cost),4)
            adjust_rows.append(row2)
            for i,(seg_name,a,b) in enumerate(segments):
                charge_rows.append({
                    "日期": date if i==0 else None, "时间段": seg_name,
                    "充电量": round(float(res["Ch"][a:b].sum()),4), "放电量": round(float(res["Dis"][a:b].sum()),4),
                    "时刻": "00:00:00" if i==0 else ("24:00" if i==1 else None),
                    "储电量": round(res["S_start"],4) if i==0 else (round(res["S_end"],4) if i==1 else None)})
            for k,(seg_label,amt) in enumerate(merge_emergency_segments(res["Em"])):
                emergency_rows.append({"日期": date if k==0 else None, "购电时间段": seg_label, "购电量": round(amt,4)})

    total_cost = total_plan_cost+total_adj_cost+total_em_cost
    if verbose:
        print(f"总费用={total_cost:.0f}元(计划{total_plan_cost:.0f}+调整{total_adj_cost:.0f}+紧急{total_em_cost:.0f}), "
              f"紧急购电量={total_em_kwh:.0f}kWh, 触发率={total_trigger}/{max(total_possible,1)}")

    if save_result:
        plan_df = pd.DataFrame(plan_rows, columns=["日期"]+template_time_labels+["全天购电量","全天购电费"])
        adjust_df = pd.DataFrame(adjust_rows, columns=["日期"]+template_time_labels+["全天购电量","全天购电费"])
        charge_df = pd.DataFrame(charge_rows, columns=["日期","时间段","充电量","放电量","时刻","储电量"])
        emergency_df = pd.DataFrame(emergency_rows, columns=["日期","购电时间段","购电量"]) if emergency_rows \
                        else pd.DataFrame(columns=["日期","购电时间段","购电量"])
        with pd.ExcelWriter(result_file, engine="openpyxl") as writer:
            plan_df.to_excel(writer, sheet_name="计划购电量", index=False)
            adjust_df.to_excel(writer, sheet_name="调整购电量", index=False)
            charge_df.to_excel(writer, sheet_name="充放电量", index=False)
            emergency_df.to_excel(writer, sheet_name="紧急购电量", index=False)
        print(f"已保存: {result_file}")

    return total_cost, total_em_kwh, total_trigger, total_possible, daily_records, \
           total_plan_cost, total_adj_cost, total_em_cost

def print_target_date_tables(daily_records):
    target_slots_labels = ["10:00-10:10","12:00-12:10","14:00-14:10","16:00-16:10","18:00-18:10","20:00-20:10"]
    slot_idx = {f"{start_times[i]}-{end_times[i]}": i for i in range(T)}
    for date in TARGET_DATES:
        if date not in daily_records:
            print(f"\n({date} 不在保存的记录里，跳过)"); continue
        rec = daily_records[date]; res = rec["res"]
        G_plan, G_final, Ch, Dis, Em = res["G_plan"], res["G_final"], res["Ch"], res["Dis"], res["Em"]
        print("\n" + "="*70)
        print(f"{date}  表1格式：计划购电量 / 调整购电量（指定时段，单位kWh）")
        print("="*70)
        print("时间段".ljust(14) + "计划购电量".rjust(12) + "调整购电量".rjust(12))
        for lbl in target_slots_labels:
            i = slot_idx.get(lbl)
            if i is None: continue
            print(f"{lbl.ljust(14)}{G_plan[i]:12.2f}{G_final[i]:12.2f}")
        print(f"\n全天计划购电量: {G_plan.sum():.2f} kWh   全天计划购电费: {rec['plan_cost']:.2f} 元")
        print(f"全天调整后购电量: {G_final.sum():.2f} kWh   计划+调整相关费用: {rec['plan_cost']+rec['adj_cost']:.2f} 元")
        print(f"\n{date}  表2格式：储能设备充放电量")
        for seg_name, a, b in segments:
            print(f"  {seg_name}: 充电量={Ch[a:b].sum():.2f}, 放电量={Dis[a:b].sum():.2f}")
        print(f"  0:00储电量={res['S_start']:.2f} kWh,  24:00储电量={res['S_end']:.2f} kWh")
        print(f"\n{date}  表3格式：紧急购电时间段与购电量")
        segs = merge_emergency_segments(Em)
        if not segs: print("  当天无紧急购电")
        else:
            for lbl, amt in segs: print(f"  {lbl}: {amt:.2f} kWh")
        print(f"  当天紧急购电费: {rec['em_cost']:.2f} 元")

# ============================================================
# 10. 主流程相关函数
# ============================================================
def _run_year_worker(args):
    alpha, threshold = args
    c, em, trig, poss, _, _, _, _ = run_year(alpha=alpha, threshold=threshold, save_result=False, verbose=False)
    return alpha, threshold, c, em, trig, poss

def run_checkpoint_ablation(alpha, threshold):
    print("\n" + "="*60)
    print("阶梯式开放实验：是否需要引入其他时刻的预报做调整")
    print("="*60)

    scenarios = [
        ("S0: 只有0点，全天不调整",        ()),
        ("S1: 0点+6点",                   (6,)),
        ("S2: 0点+6点+12点",              (6,12)),
        ("S3: 0点+6点+12点+18点(完整版)",  (6,12,18)),
    ]

    results = []
    for name, checkpoints in scenarios:
        c, em, trig, poss, _, _, _, _ = run_year(alpha=alpha, threshold=threshold,
                                          allowed_checkpoints=checkpoints,
                                          save_result=False, verbose=False)
        results.append((name, checkpoints, c, em, trig, poss))
        print(f"{name}: 总费用={c:.0f}元, 紧急购电={em:.0f}kWh, 触发次数={trig}/{poss}")

    print("\n--- 边际分析：每多开放一个checkpoint，省了多少钱 ---")
    for i in range(1, len(results)):
        prev_name, _, prev_cost, _, _, _ = results[i-1]
        cur_name, _, cur_cost, _, _, _ = results[i]
        delta = prev_cost - cur_cost
        print(f"{prev_name} -> {cur_name}: 节省 {delta:.0f} 元 "
              f"({'有效' if delta>0 else '反而更贵，不建议引入'})")

    names = [r[0].split(':')[0] for r in results]
    costs = [r[2] for r in results]
    plt.figure(figsize=(8,5))
    plt.plot(names, costs, 'o-', color='#d62728')
    for i,(n,c) in enumerate(zip(names,costs)):
        plt.annotate(f'{c:.0f}', (i,c), textcoords="offset points", xytext=(0,8), ha='center')
    plt.ylabel('全年总费用(元)')
    plt.title('checkpoint阶梯式开放对总费用的影响')
    plt.tight_layout(); plt.savefig("output/3/问题3_checkpoint阶梯实验.png", dpi=300); plt.close()

    return results

def export_consolidated_tables(daily_records, out_file="output/3/论文指定日期汇总表.xlsx"):
    dates_order = TARGET_DATES
    date_labels = [d.strftime("%Y-%m-%d") for d in dates_order]

    target_slots = ["10:00-10:10","12:00-12:10","14:00-14:10","16:00-16:10","18:00-18:10","20:00-20:10"]
    slot_idx = {f"{start_times[i]}-{end_times[i]}": i for i in range(T)}

    rows1 = []
    for lbl in target_slots:
        i = slot_idx.get(lbl)
        row = {"时间段": lbl}
        for d, dl in zip(dates_order, date_labels):
            if d in daily_records:
                res = daily_records[d]["res"]
                row[f"{dl}_计划购电量"] = round(float(res["G_plan"][i]), 2)
                row[f"{dl}_调整购电量"] = round(float(res["G_final"][i]), 2)
            else:
                row[f"{dl}_计划购电量"] = None
                row[f"{dl}_调整购电量"] = None
        rows1.append(row)
    row_total = {"时间段": "全天购电量(kWh)"}
    row_cost = {"时间段": "全天购电费(元)"}
    for d, dl in zip(dates_order, date_labels):
        if d in daily_records:
            rec = daily_records[d]; res = rec["res"]
            row_total[f"{dl}_计划购电量"] = round(float(res["G_plan"].sum()), 2)
            row_total[f"{dl}_调整购电量"] = round(float(res["G_final"].sum()), 2)
            row_cost[f"{dl}_计划购电量"] = round(rec["plan_cost"], 2)
            row_cost[f"{dl}_调整购电量"] = round(rec["plan_cost"]+rec["adj_cost"], 2)
        else:
            row_total[f"{dl}_计划购电量"]=None; row_total[f"{dl}_调整购电量"]=None
            row_cost[f"{dl}_计划购电量"]=None; row_cost[f"{dl}_调整购电量"]=None
    rows1 += [row_total, row_cost]
    table1 = pd.DataFrame(rows1)

    rows2 = []
    for seg_name, a, b in segments:
        row = {"时间段": seg_name}
        for d, dl in zip(dates_order, date_labels):
            if d in daily_records:
                res = daily_records[d]["res"]
                row[f"{dl}_充电量"] = round(float(res["Ch"][a:b].sum()), 2)
                row[f"{dl}_放电量"] = round(float(res["Dis"][a:b].sum()), 2)
            else:
                row[f"{dl}_充电量"]=None; row[f"{dl}_放电量"]=None
        rows2.append(row)
    row_s0 = {"时间段": "0:00储电量(kWh)"}
    row_s24 = {"时间段": "24:00储电量(kWh)"}
    for d, dl in zip(dates_order, date_labels):
        if d in daily_records:
            res = daily_records[d]["res"]
            row_s0[f"{dl}_充电量"] = round(res["S_start"], 2); row_s0[f"{dl}_放电量"] = None
            row_s24[f"{dl}_充电量"] = round(res["S_end"], 2); row_s24[f"{dl}_放电量"] = None
        else:
            row_s0[f"{dl}_充电量"]=None; row_s0[f"{dl}_放电量"]=None
            row_s24[f"{dl}_充电量"]=None; row_s24[f"{dl}_放电量"]=None
    rows2 += [row_s0, row_s24]
    table2 = pd.DataFrame(rows2)

    per_date_segs = {}
    max_len = 0
    for d in dates_order:
        if d in daily_records:
            segs = merge_emergency_segments(daily_records[d]["res"]["Em"])
        else:
            segs = []
        per_date_segs[d] = segs
        max_len = max(max_len, len(segs), 1)

    rows3 = []
    for r in range(max_len):
        row = {}
        for d, dl in zip(dates_order, date_labels):
            segs = per_date_segs[d]
            if r < len(segs):
                row[f"{dl}_时间段"] = segs[r][0]
                row[f"{dl}_购电量"] = round(segs[r][1], 2)
            elif r == 0 and len(segs) == 0:
                row[f"{dl}_时间段"] = "无紧急购电"
                row[f"{dl}_购电量"] = 0.0
            else:
                row[f"{dl}_时间段"] = None
                row[f"{dl}_购电量"] = None
        rows3.append(row)
    table3 = pd.DataFrame(rows3)

    with pd.ExcelWriter(out_file, engine="openpyxl") as writer:
        table1.to_excel(writer, sheet_name="表1_计划与调整购电量", index=False)
        table2.to_excel(writer, sheet_name="表2_储能充放电量", index=False)
        table3.to_excel(writer, sheet_name="表3_紧急购电", index=False)
    print(f"合并表格已保存到: {out_file}")
    return table1, table2, table3

# ============================================================
# 11.辅助实验结果保存函数——放在顶层，真正被调用
# ============================================================
def save_auxiliary_results_to_json(ablation_results, smin_entry=None,
                                     out_file=AUX_JSON_FILE):
    checkpoint_dict = {}
    for name, checkpoints, cost, em_kwh, trigger, possible in ablation_results:
        checkpoint_dict[name] = {
            "cost": round(float(cost), 2),
            "em_kwh": round(float(em_kwh), 2),
            "trigger": int(trigger),
            "possible": int(possible),
        }

    if os.path.exists(out_file):
        with open(out_file, "r", encoding="utf-8") as f:
            payload = json.load(f)
    else:
        payload = {}

    payload["checkpoint_results"] = checkpoint_dict

    if smin_entry is not None:
        smin_key, smin_val = smin_entry
        existing_smin = payload.get("smin_results", {})
        existing_smin[smin_key] = smin_val
        payload["smin_results"] = existing_smin

    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    print(f"辅助实验结果已保存到: {out_file}")

# ============================================================
# 12. 主流程
# ============================================================
if __name__ == "__main__":
    import time
    t_start = time.time()
    n_workers = max(1, cpu_count() - 1)
    print(f"检测到 {cpu_count()} 个CPU核心，使用 {n_workers} 个进程并行\n")

    print("="*60)
    print("Step0：alpha×threshold 合并网格搜索（收窄范围，一轮并行跑完）")
    print("="*60)
    alpha_list = [0.01]
    threshold_list = [20.0]
    combos = [(a, th) for a in alpha_list for th in threshold_list]
    print(f"共 {len(combos)} 组合，将分批次用 {n_workers} 个进程并行跑完\n")

    with Pool(n_workers) as pool:
        results = pool.map(_run_year_worker, combos)

    print(f"{'alpha':>8}{'threshold':>12}{'总费用':>14}{'紧急购电':>12}{'触发率':>10}")
    best = None
    for alpha, th, c, em, trig, poss in sorted(results, key=lambda r: (r[0], r[1])):
        rate = trig/max(poss,1)*100
        print(f"{alpha:>8.3f}{th:>12.1f}{c:>14.0f}{em:>12.0f}{rate:>9.1f}%")
        if best is None or c < best[2]:
            best = (alpha, th, c, em, trig, poss)
    best_alpha, best_threshold = best[0], best[1]
    print(f"\n最优组合: alpha={best_alpha}, threshold={best_threshold}, 总费用={best[2]:.0f}元")

    print("\n" + "="*60)
    print(f"Step1：用最优alpha={best_alpha}、threshold={best_threshold}正式生成result3.xlsx（单进程，需收集完整明细）")
    print("="*60)
    # 【修复1对应】接收新增的三项拆分返回值
    (final_cost, final_em, final_trig, final_poss, daily_records,
     final_plan_cost, final_adj_cost, final_em_cost) = run_year(
        alpha=best_alpha, threshold=best_threshold,
        save_result=True, result_file="output/3/result3.xlsx", keep_daily_records=True)

    print_target_date_tables(daily_records)
    export_consolidated_tables(daily_records)

    ablation_results = run_checkpoint_ablation(alpha=best_alpha, threshold=best_threshold)


    smin_key = f"S_min={S_min:.0f}"
    smin_val = {
        "cost": round(final_cost, 2),
        "plan": round(final_plan_cost, 2),
        "adj": round(final_adj_cost, 2),
        "em": round(final_em_cost, 2),
        "em_kwh": round(final_em, 2),
    }
    save_auxiliary_results_to_json(ablation_results, smin_entry=(smin_key, smin_val))

    print(f"\n=== 全部完成 ===")
    print(f"总耗时: {(time.time()-t_start)/60:.1f} 分钟  (未包含step1_precompute.py的预计算时间)")