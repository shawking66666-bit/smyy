
import pandas as pd
import numpy as np
import pickle
import json
import os
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt
from datetime import datetime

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

# ============================================================
# 0. 路径
# ============================================================
RESULT_FILE = "output/3/result3.xlsx"
CACHE_FILE  = "output/3/forecast_cache_full.pkl"
AUX_JSON_FILE = "output/3/问题3_辅助实验结果.json"
TARGET_DATES = [datetime(2025,3,20).date(), datetime(2025,6,21).date(),
                datetime(2025,9,23).date(), datetime(2025,12,21).date()]

# ============================================================
# 【改动核心】不再手动硬编码，改成从JSON文件自动读取
# ============================================================
if not os.path.exists(AUX_JSON_FILE):
    raise FileNotFoundError(
        f"找不到 {AUX_JSON_FILE}，请先在主脚本(W3.2.py)里跑完阶梯实验后，"
        f"调用 save_auxiliary_results_to_json(...) 生成这个文件，再运行本可视化脚本。"
    )

with open(AUX_JSON_FILE, "r", encoding="utf-8") as f:
    aux_data = json.load(f)

CHECKPOINT_RESULTS = aux_data["checkpoint_results"]
SMIN_RESULTS = aux_data.get("smin_results", None)

print(f"已从 {AUX_JSON_FILE} 自动读取阶梯实验与灵敏度分析结果，跟主脚本最新一次运行保持一致")
for name, v in CHECKPOINT_RESULTS.items():
    print(f"  {name}: 总费用={v['cost']:,.0f}元, 紧急购电={v['em_kwh']:,.0f}kWh, 触发={v['trigger']}/{v['possible']}")

# ============================================================
# 1. 读取 result3.xlsx 和缓存（原样保留，未改动）
# ============================================================
print("\n读取 result3.xlsx ...")
plan_df   = pd.read_excel(RESULT_FILE, sheet_name="计划购电量")
adjust_df = pd.read_excel(RESULT_FILE, sheet_name="调整购电量")
charge_df = pd.read_excel(RESULT_FILE, sheet_name="充放电量")
emerg_df  = pd.read_excel(RESULT_FILE, sheet_name="紧急购电量")

plan_df["日期"]   = pd.to_datetime(plan_df["日期"]).dt.date
adjust_df["日期"] = pd.to_datetime(adjust_df["日期"]).dt.date

print("读取 forecast_cache_full.pkl ...")
with open(CACHE_FILE, "rb") as f:
    cache = pickle.load(f)
price = cache["price"]
start_times = cache["start_times"]
end_times = cache["end_times"]
load_energy = cache["load_energy"]
pv_energy_true = cache["pv_energy_true"]
date_to_idx = cache["date_to_idx"]

# ============================================================
# 2. 汇总报告区间（2.1~12.31）—— 原样保留
# ============================================================
total_plan_cost = plan_df["全天购电费"].sum()
total_plan_adj_cost = adjust_df["全天购电费"].sum()
total_adj_cost = total_plan_adj_cost - total_plan_cost

def parse_emergency_cost(emerg_df, price, start_times, end_times):
    slot_to_idx = {f"{start_times[i]}-{end_times[i]}": i for i in range(len(start_times))}
    total_cost = 0.0
    total_kwh  = 0.0
    for _, row in emerg_df.iterrows():
        seg_label = row["购电时间段"]
        amt = row["购电量"]
        if seg_label in slot_to_idx:
            i = slot_to_idx[seg_label]
            total_cost += 5 * price[i] * amt
        else:
            total_cost += 5 * price.mean() * amt
        total_kwh += amt
    return total_cost, total_kwh

if len(emerg_df) > 0 and "购电时间段" in emerg_df.columns:
    total_em_cost, total_em_kwh = parse_emergency_cost(emerg_df, price, start_times, end_times)
else:
    total_em_cost, total_em_kwh = 0.0, 0.0

total_cost = total_plan_cost + total_adj_cost + total_em_cost

print("\n===== 报告区间（2025.2.1~12.31）费用汇总 =====")
print(f"  计划购电费   : {total_plan_cost:>14,.2f} 元 ({total_plan_cost/total_cost*100:.2f}%)")
print(f"  调整偏差费   : {total_adj_cost:>14,.2f} 元 ({total_adj_cost/total_cost*100:.2f}%)")
print(f"  紧急购电费   : {total_em_cost:>14,.2f} 元 ({total_em_cost/total_cost*100:.2f}%)")
print(f"  ---------------------------------------------")
print(f"  合计         : {total_cost:>14,.2f} 元")
print(f"  紧急购电量   : {total_em_kwh:>14,.2f} kWh")
print(f"  报告天数     : {len(plan_df)} 天")
print(f"  全天平均费用 : {total_cost/len(plan_df):>14,.2f} 元/天")

# ============================================================
# 图1：报告区间费用构成（原样保留）
# ============================================================
fig, axes = plt.subplots(1, 2, figsize=(13, 5))
cost_items = ["计划购电费", "调整偏差费", "紧急购电费"]
cost_values = [total_plan_cost, total_adj_cost, total_em_cost]
colors = ['#4C72B0', '#DD8452', '#C44E52']

bars = axes[0].bar(cost_items, cost_values, color=colors, width=0.55)
for bar, v in zip(bars, cost_values):
    axes[0].text(bar.get_x()+bar.get_width()/2, v+2e5,
                 f'{v/1e4:.1f}万\n({v/total_cost*100:.1f}%)',
                 ha='center', fontsize=10)
axes[0].set_ylabel('费用（元）')
axes[0].set_title(f'报告区间费用构成（2.1~12.31，共{len(plan_df)}天）')
axes[0].grid(axis='y', alpha=0.3)

axes[1].pie(cost_values, labels=cost_items, autopct='%1.2f%%',
            colors=colors, startangle=90, counterclock=False,
            wedgeprops={'edgecolor':'white','linewidth':1.5})
axes[1].set_title('费用占比')
plt.tight_layout()
plt.savefig("output/3/图1_费用构成.png", dpi=300, bbox_inches='tight')
plt.close()

# ============================================================
# 图2：月度费用分布（原样保留）
# ============================================================
plan_df["月份"]   = pd.to_datetime(plan_df["日期"]).dt.month
adjust_df["月份"] = pd.to_datetime(adjust_df["日期"]).dt.month
monthly_plan = plan_df.groupby("月份")["全天购电费"].sum()
monthly_adj  = adjust_df.groupby("月份")["全天购电费"].sum() - monthly_plan

if len(emerg_df) > 0:
    emerg_df["日期"] = pd.to_datetime(emerg_df["日期"].ffill()).dt.date
    emerg_df["月份"] = pd.to_datetime(emerg_df["日期"]).dt.month
    monthly_em_kwh = emerg_df.groupby("月份")["购电量"].sum()
    monthly_em = monthly_em_kwh * 5 * price.mean()
else:
    monthly_em = pd.Series(dtype=float)

months = list(range(2, 13))
mp = [monthly_plan.get(m, 0) for m in months]
ma = [monthly_adj.get(m, 0) for m in months]
me = [monthly_em.get(m, 0) for m in months]

fig, ax = plt.subplots(figsize=(12, 5))
x = np.arange(len(months))
ax.bar(x, mp, label='计划购电费', color='#4C72B0')
ax.bar(x, ma, bottom=mp, label='调整偏差费', color='#DD8452')
ax.bar(x, me, bottom=np.array(mp)+np.array(ma), label='紧急购电费', color='#C44E52')
ax.set_xticks(x)
ax.set_xticklabels([f'{m}月' for m in months])
ax.set_ylabel('费用（元）')
ax.set_title('报告区间月度购电费用分布（2月~12月）')
ax.legend(loc='upper left')
ax.grid(axis='y', alpha=0.3)
plt.tight_layout()
plt.savefig("output/3/图2_月度费用分布.png", dpi=300, bbox_inches='tight')
plt.close()

# ============================================================
# 图3：4个指定日期的调度对比（原样保留）
# ============================================================
fig, axes = plt.subplots(3, 4, figsize=(16, 10))
slot_labels = ["10:00-10:10","12:00-12:10","14:00-14:10",
               "16:00-16:10","18:00-18:10","20:00-20:10"]
slot_short = ["10:00","12:00","14:00","16:00","18:00","20:00"]

cd = charge_df.copy()
cd["日期"] = pd.to_datetime(cd["日期"].ffill()).dt.date

ed = emerg_df.copy()
if len(ed) > 0:
    ed["日期"] = pd.to_datetime(ed["日期"].ffill()).dt.date

for j, date in enumerate(TARGET_DATES):
    ax = axes[0, j]
    rp = plan_df[plan_df["日期"] == date]
    ra = adjust_df[adjust_df["日期"] == date]
    if len(rp) > 0:
        plan_vals = [rp.iloc[0][lbl] for lbl in slot_labels]
        adj_vals  = [ra.iloc[0][lbl] for lbl in slot_labels]
        x = np.arange(len(slot_labels))
        ax.bar(x-0.2, plan_vals, 0.4, label='计划', color='#4C72B0')
        ax.bar(x+0.2, adj_vals,  0.4, label='调整', color='#DD8452')
        ax.set_xticks(x); ax.set_xticklabels(slot_short, rotation=45, fontsize=8)
        ax.legend(fontsize=8, loc='upper right')
    ax.set_title(f'{date}', fontsize=11)
    ax.set_ylabel('购电量（kWh）' if j==0 else '')
    ax.grid(axis='y', alpha=0.3)

    ax = axes[1, j]
    sub = cd[(cd["日期"] == date) & (cd["时间段"].notna())]
    if len(sub) > 0:
        seg_names = ["0-4","4-8","8-12","12-16","16-20","20-24"]
        ch_vals = sub["充电量"].values
        dis_vals = sub["放电量"].values
        x = np.arange(6)
        ax.bar(x-0.2, ch_vals, 0.4, label='充电', color='#55A868')
        ax.bar(x+0.2, -dis_vals, 0.4, label='放电', color='#C44E52')
        ax.axhline(0, color='black', linewidth=0.6)
        ax.set_xticks(x); ax.set_xticklabels(seg_names, fontsize=8)
        ax.legend(fontsize=8, loc='upper right')
    ax.set_ylabel('充放电量（kWh）' if j==0 else '')
    ax.grid(axis='y', alpha=0.3)

    ax = axes[2, j]
    s0 = s24 = em_tot = 0
    if len(sub) > 0:
        sub_valid = sub[sub["储电量"].notna()]
        if len(sub_valid) >= 2:
            s0 = sub_valid["储电量"].iloc[0]
            s24 = sub_valid["储电量"].iloc[1]
    if len(ed) > 0:
        em_tot = ed[ed["日期"] == date]["购电量"].sum() if len(ed[ed["日期"] == date]) > 0 else 0

    labels = ["0:00\n储电量", "24:00\n储电量", "紧急\n购电量"]
    vals = [s0, s24, em_tot]
    colors_j = ['#4C72B0', '#4C72B0', '#C44E52']
    bars = ax.bar(labels, vals, color=colors_j, width=0.6)
    for bar, v in zip(bars, vals):
        ax.text(bar.get_x()+bar.get_width()/2, v+max(vals)*0.03+10,
                f'{v:.0f}', ha='center', fontsize=9)
    ax.set_ylabel('电量（kWh）' if j==0 else '')
    ax.set_ylim(0, max(max(vals)*1.3, 100))
    ax.grid(axis='y', alpha=0.3)

plt.suptitle('4个指定日期的调度特征对比', fontsize=14, y=1.00)
plt.tight_layout()
plt.savefig("output/3/图3_指定日期对比.png", dpi=300, bbox_inches='tight')
plt.close()

# ============================================================
# 图4：checkpoint阶梯实验 —— 数据来源已改成自动读取的CHECKPOINT_RESULTS，
#    画图代码本身完全没动
# ============================================================
scenarios = list(CHECKPOINT_RESULTS.keys())
costs = [CHECKPOINT_RESULTS[s]["cost"] for s in scenarios]
em_kwh = [CHECKPOINT_RESULTS[s]["em_kwh"] for s in scenarios]

fig, ax1 = plt.subplots(figsize=(10, 6))
color1 = '#4C72B0'
ax1.set_xlabel('预报时刻开放方案', fontsize=11)
ax1.set_ylabel('全年总费用（万元）', color=color1, fontsize=11)
bars = ax1.bar(np.arange(len(scenarios))-0.15, [c/1e4 for c in costs],
               0.3, color=color1, label='总费用')
ax1.tick_params(axis='y', labelcolor=color1)
ax1.set_xticks(np.arange(len(scenarios)))
ax1.set_xticklabels([s.split(':')[0] for s in scenarios], fontsize=10)
for bar, c in zip(bars, costs):
    ax1.text(bar.get_x()+bar.get_width()/2, bar.get_height()+3,
             f'{c/1e4:.0f}万', ha='center', fontsize=9, color=color1)

ax2 = ax1.twinx()
color2 = '#C44E52'
ax2.set_ylabel('全年紧急购电量（万kWh）', color=color2, fontsize=11)
bars2 = ax2.bar(np.arange(len(scenarios))+0.15, [e/1e4 for e in em_kwh],
                0.3, color=color2, label='紧急购电量')
ax2.tick_params(axis='y', labelcolor=color2)
for bar, e in zip(bars2, em_kwh):
    ax2.text(bar.get_x()+bar.get_width()/2, bar.get_height()+0.3,
             f'{e/1e4:.1f}', ha='center', fontsize=9, color=color2)

plt.title('预报时刻阶梯式开放实验：总费用 vs 紧急购电量', fontsize=12)
fig.tight_layout()
plt.savefig("output/3/图4_checkpoint阶梯实验.png", dpi=300, bbox_inches='tight')
plt.close()

# ============================================================
# 图5：储能边界灵敏度 —— 同样改成从SMIN_RESULTS(自动读取)取数，
#    如果JSON里没有这部分数据，就跳过这张图并给出提示，而不是报错崩溃
# ============================================================
if SMIN_RESULTS is not None:
    fig, axes = plt.subplots(1, 3, figsize=(14, 5))
    labels = list(SMIN_RESULTS.keys())

    ax = axes[0]
    vals = [SMIN_RESULTS[k]["cost"]/1e4 for k in labels]
    bars = ax.bar(labels, vals, color=['#4C72B0', '#DD8452'], width=0.5)
    for bar, v in zip(bars, vals):
        ax.text(bar.get_x()+bar.get_width()/2, v+2, f'{v:.1f}万', ha='center', fontsize=10)
    ax.set_ylabel('全年总费用（万元）'); ax.set_title('总费用对比'); ax.grid(axis='y', alpha=0.3)

    ax = axes[1]
    vals = [SMIN_RESULTS[k]["em_kwh"]/1e4 for k in labels]
    bars = ax.bar(labels, vals, color=['#4C72B0', '#DD8452'], width=0.5)
    for bar, v in zip(bars, vals):
        ax.text(bar.get_x()+bar.get_width()/2, v+0.1, f'{v:.2f}万', ha='center', fontsize=10)
    ax.set_ylabel('全年紧急购电量（万kWh）'); ax.set_title('紧急购电量对比'); ax.grid(axis='y', alpha=0.3)

    ax = axes[2]
    x = np.arange(2); w = 0.25
    ax.bar(x-w, [SMIN_RESULTS[k]["plan"]/1e4 for k in labels], w, label='计划购电费', color='#4C72B0')
    ax.bar(x,   [SMIN_RESULTS[k]["adj"]/1e4  for k in labels], w, label='调整偏差费', color='#DD8452')
    ax.bar(x+w, [SMIN_RESULTS[k]["em"]/1e4   for k in labels], w, label='紧急购电费', color='#C44E52')
    ax.set_xticks(x); ax.set_xticklabels(labels); ax.set_ylabel('费用（万元）')
    ax.set_title('三项费用对比'); ax.legend(fontsize=9); ax.grid(axis='y', alpha=0.3)

    plt.suptitle('储能安全边界灵敏度分析', fontsize=13, y=1.02)
    plt.tight_layout()
    plt.savefig("output/3/图5_储能边界灵敏度.png", dpi=300, bbox_inches='tight')
    plt.close()
else:
    print("警告：JSON里没有smin_results数据，跳过图5的生成（不影响其他图表）")

# ============================================================
# 图6：单日调度详情（原样保留）
# ============================================================
target_date = datetime(2025,3,20).date()
idx = date_to_idx[target_date]
rp = plan_df[plan_df["日期"] == target_date]
time_cols = [c for c in plan_df.columns if c not in ["日期","全天购电量","全天购电费","月份"]]
plan_10min = rp.iloc[0][time_cols].values.astype(float)
load_day = load_energy[idx]
pv_day   = pv_energy_true[idx]
t_axis   = np.arange(144) * 10 / 60

fig, axes = plt.subplots(3, 1, figsize=(14, 10), sharex=True)

ax = axes[0]
ax.plot(t_axis, price, color='#C44E52', linewidth=1.8)
ax.fill_between(t_axis, 0, price, color='#C44E52', alpha=0.15)
ax.set_ylabel('电价（元/kWh）')
ax.set_title(f'{target_date} 单日调度详情')
ax.grid(alpha=0.3)

ax = axes[1]
ax.plot(t_axis, load_day, color='#4C72B0', linewidth=1.5, label='负载（实际）')
ax.plot(t_axis, pv_day,   color='#55A868', linewidth=1.5, label='光伏（实际）')
ax.bar(t_axis, plan_10min, width=0.12, color='#4C72B0', alpha=0.5, label='计划购电')
ax.set_ylabel('电量（kWh/10min）')
ax.legend(fontsize=9, ncol=3, loc='upper left'); ax.grid(alpha=0.3)

sub = cd[(cd["日期"] == target_date) & (cd["时间段"].notna())]
sub_valid = sub[sub["储电量"].notna()]
s0 = sub_valid["储电量"].iloc[0] if len(sub_valid) >= 1 else 0
seg_soc = [s0]
for _, r in sub.iterrows():
    if pd.notna(r["充电量"]) and pd.notna(r["放电量"]):
        delta = 0.9*r["充电量"] - r["放电量"]/0.9
        seg_soc.append(seg_soc[-1] + delta)
seg_soc = seg_soc[1:]
seg_mid = [2, 6, 10, 14, 18, 22]

ax = axes[2]
ax.plot(seg_mid, seg_soc, 'o-', color='#8172B3', linewidth=2, markersize=8, label='储能电量（段末）')
ax.axhline(1200, color='red', linestyle='--', linewidth=1, label='下限 1200')
ax.axhline(10800, color='red', linestyle='--', linewidth=1, label='上限 10800')
ax.axhline(6000, color='gray', linestyle=':', linewidth=1, label='初始 6000')
ax.set_ylabel('储电量（kWh）'); ax.set_xlabel('时间（小时）')
ax.set_xticks(range(0, 25, 2)); ax.legend(fontsize=9, loc='lower left'); ax.grid(alpha=0.3)

plt.tight_layout()
plt.savefig("output/3/图6_单日调度详情.png", dpi=300, bbox_inches='tight')
plt.close()

print("\n===== 全部图表已生成 =====")
print("图1_费用构成.png")
print("图2_月度费用分布.png")
print("图3_指定日期对比.png")
print("图4_checkpoint阶梯实验.png")
if SMIN_RESULTS is not None:
    print("图5_储能边界灵敏度.png")
print("图6_单日调度详情.png")
