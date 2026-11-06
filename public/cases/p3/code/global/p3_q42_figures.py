
import os
import pandas as pd
import numpy as np
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt
import matplotlib.dates as mdates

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
OUT_DIR = "output/4"
os.makedirs(OUT_DIR, exist_ok=True)

# ============================================================
# 0. 路径与常量
# ============================================================
BASE = "output/4"
result_file = os.path.join(BASE, "result4-2_predicted.xlsx")
price_file = os.path.join(BASE, "附件4_预处理后.xlsx")
OUT = BASE

EMERGENCY_MULT = 5.0

xls = pd.ExcelFile(result_file)
plan_df = pd.read_excel(xls, sheet_name="计划购电量")
charge_df = pd.read_excel(xls, sheet_name="充放电量")
em_df = pd.read_excel(xls, sheet_name="紧急购电量")

plan_df["日期"] = pd.to_datetime(plan_df["日期"]).dt.date

time_cols = [c for c in plan_df.columns
             if '-' in str(c) and c not in ('全天购电量', '全天购电费')]
assert len(time_cols) == 144, f"时段列数 {len(time_cols)} != 144"
x_time = np.arange(144) * (10 / 60.0)

# 附件4 实际电价 (365, 144)
price_df = pd.read_excel(price_file, sheet_name="Sheet1")
price_df["日期"] = pd.to_datetime(price_df["日期"]).dt.date
price_cols = [c for c in price_df.columns if c != "日期"]
price_lookup = price_df.set_index("日期")[price_cols]


def day_price(d):
    return price_lookup.loc[d].values.astype(float)

def slot_index(seg_label):
    h, m = map(int, str(seg_label).split('-')[0].split(':'))
    return h * 6 + m // 10

# ============================================================
# 图1 波动电价特征：月均电价曲线 + 时段箱线图
# ============================================================
fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5))

cmap = plt.get_cmap('viridis')
months_avail = sorted({d.month for d in price_df["日期"]})
for i, m in enumerate(months_avail):
    rows = price_df[pd.to_datetime(price_df["日期"]).dt.month == m]
    mean_curve = rows[price_cols].mean().values
    ax1.plot(x_time, mean_curve, color=cmap(i / max(len(months_avail) - 1, 1)),
             linewidth=1.4, label=f'{m}月')
ax1.set_xlabel('时间 (小时)')
ax1.set_ylabel('电价 (元/kWh)')
ax1.set_title('各月平均日内电价曲线（附件4）')
ax1.set_xlim(0, 24)
ax1.set_xticks(range(0, 25, 4))
ax1.legend(ncol=2, fontsize=8, loc='upper left')
ax1.grid(alpha=0.3)

all_prices = price_df[price_cols].values.flatten()
bp = ax2.boxplot(all_prices.reshape(-1, 144)[:, ::6], patch_artist=True,
                 widths=0.6, showfliers=False)
for patch in bp['boxes']:
    patch.set_facecolor('#5B9BD5')
    patch.set_alpha(0.7)
ax2.set_xticklabels([f'{h}' for h in range(0, 24, 1)], fontsize=8)
ax2.set_xlabel('小时')
ax2.set_ylabel('电价 (元/kWh)')
ax2.set_title('全年各小时电价分布（箱线图）')
ax2.grid(axis='y', alpha=0.3)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图1_4-2_波动电价特征.png"), dpi=300)
plt.close()
print("已保存：图1_4-2_波动电价特征.png")

# ============================================================
# 图2 典型日期计划购电量 vs 实际电价（双轴）
# ============================================================
dates_to_plot = [pd.to_datetime(d).date()
                 for d in ['2025-03-20', '2025-06-21', '2025-09-23', '2025-12-21']]

fig, axes = plt.subplots(2, 2, figsize=(14, 8))
for ax, d in zip(axes.flatten(), dates_to_plot):
    row = plan_df[plan_df["日期"] == d]
    if len(row) == 0:
        ax.set_title(f"{d} 无数据")
        continue
    buy = row[time_cols].values.flatten().astype(float)
    price_plot = day_price(d)

    ax2 = ax.twinx()
    ax.bar(x_time, buy, width=0.15, color='steelblue', label='计划购电量')
    ax2.plot(x_time, price_plot, color='crimson', linewidth=1.5, label='实际电价')
    ax.set_xlabel('时间 (小时)')
    ax.set_ylabel('购电量 (kWh)', color='steelblue')
    ax2.set_ylabel('电价 (元/kWh)', color='crimson')
    ax.set_title(f'{d}  计划购电量与波动电价')
    ax.set_xlim(0, 24)
    ax.set_xticks(range(0, 25, 4))
    ax.grid(alpha=0.3)
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc='upper left', fontsize=8)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图2_4-2_典型日购电与电价.png"), dpi=300)
plt.close()
print("已保存：图2_4-2_典型日购电与电价.png")

# ============================================================
# 图3 典型日期储能充放电（6段柱状，充+/放电-）
# ============================================================
charge_blocks = {}
cur_date = None
for _, r in charge_df.iterrows():
    if pd.notna(r["日期"]):
        cur_date = pd.to_datetime(r["日期"]).date()
        charge_blocks[cur_date] = {"charge": [], "discharge": [], "S": []}
    if cur_date is None:
        continue
    if pd.notna(r["时间段"]):
        charge_blocks[cur_date]["charge"].append(float(r["充电量"]))
        charge_blocks[cur_date]["discharge"].append(float(r["放电量"]))
    elif pd.notna(r["时刻"]):
        charge_blocks[cur_date]["S"].append(float(r["储电量"]))

segments = ["0:00-4:00", "4:00-8:00", "8:00-12:00",
            "12:00-16:00", "16:00-20:00", "20:00-24:00"]
seg_mid = np.array([2, 6, 10, 14, 18, 22])

fig, axes = plt.subplots(2, 2, figsize=(14, 8))
for ax, d in zip(axes.flatten(), dates_to_plot):
    if d not in charge_blocks:
        ax.set_title(f"{d} 无数据")
        continue
    blk = charge_blocks[d]
    charge_vals = np.array(blk["charge"][:6])
    discharge_vals = np.array(blk["discharge"][:6])
    S_start, S_end = blk["S"][0], blk["S"][1]

    width = 1.6
    ax.bar(seg_mid - width / 2, charge_vals, width=width,
           color='#2ca02c', edgecolor='black', linewidth=0.6, label='充电量')
    ax.bar(seg_mid + width / 2, -discharge_vals, width=width,
           color='#d62728', edgecolor='black', linewidth=0.6, label='放电量')
    ax.axhline(0, color='black', linewidth=0.8)
    ax.set_xlim(-0.5, 24.5)
    ax.set_xticks([0, 4, 8, 12, 16, 20, 24])
    ax.set_xlabel('时间 (小时)')
    ax.set_ylabel('充/放电量 (kWh)')
    ax.set_title(f'{d}  储能充放电量\n（0:00 SOC = {S_start:.0f} kWh，24:00 SOC = {S_end:.0f} kWh）',
                 fontsize=11)
    ax.legend(loc='upper left', fontsize=9, framealpha=0.9)
    ax.grid(axis='y', linestyle='--', alpha=0.4)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图3_4-2_典型日储能充放电.png"), dpi=300)
plt.close()
print("已保存：图3_4-2_典型日储能充放电.png")

# ============================================================
# 图4 月度购电量统计（计划 vs 紧急）+ 月度费用
# ============================================================
plan_df["月份"] = pd.to_datetime(plan_df["日期"]).dt.to_period("M")
monthly_buy = plan_df.groupby("月份")["全天购电量"].sum()
monthly_cost = plan_df.groupby("月份")["全天购电费"].sum()

if len(em_df) > 0:
    em_df["日期"] = pd.to_datetime(em_df["日期"]).dt.date
    em_df["月份"] = pd.to_datetime(em_df["日期"]).dt.to_period("M")
    monthly_em = em_df.groupby("月份")["购电量"].sum().reindex(monthly_buy.index, fill_value=0)
else:
    monthly_em = pd.Series(0, index=monthly_buy.index)

fig, ax1 = plt.subplots(figsize=(12, 5))
x = np.arange(len(monthly_buy))
ax1.bar(x - 0.2, monthly_buy.values / 1e4, width=0.4, label='计划购电量', color='steelblue')
ax1.bar(x + 0.2, monthly_em.values / 1e4, width=0.4, label='紧急购电量', color='crimson')
ax1.set_xticks(x)
ax1.set_xticklabels([str(m) for m in monthly_buy.index], rotation=45, ha='right')
ax1.set_ylabel('购电量 (万kWh)')
ax1.set_title('波动电价下月度购电量与购电费统计（本文模型）')
ax1.legend(loc='upper left')
ax1.grid(axis='y', alpha=0.3)

ax2 = ax1.twinx()
ax2.plot(x, monthly_cost.values / 1e4, 'o-', color='darkorange', label='月度总购电费')
ax2.set_ylabel('购电费 (万元)', color='darkorange')
ax2.tick_params(axis='y', labelcolor='darkorange')
ax2.legend(loc='upper right')

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图4_4-2_月度购电统计.png"), dpi=300)
plt.close()
print("已保存：图4_4-2_月度购电统计.png")

# ============================================================
# 图5 购电费构成与每日费用（紧急费用精确计算：5 × 时刻电价 × 电量）
# ============================================================
total_cost_all = plan_df["全天购电费"].sum()

em_cost = 0.0
if len(em_df) > 0:
    costs = []
    for _, r in em_df.iterrows():
        d = r["日期"]
        if d in price_lookup.index:
            p = price_lookup.loc[d].iloc[slot_index(r["购电时间段"])]
            costs.append(EMERGENCY_MULT * float(p) * float(r["购电量"]))
        else:
            costs.append(np.nan)
    em_df["紧急购电费"] = costs
    em_cost = float(np.nansum(em_df["紧急购电费"]))

plan_cost_only = total_cost_all - em_cost

fig, axes = plt.subplots(1, 2, figsize=(14, 5))
sizes = [plan_cost_only, em_cost]
labels = [f'计划购电费\n{plan_cost_only:,.0f} 元\n({plan_cost_only / total_cost_all * 100:.1f}%)',
          f'紧急购电费\n{em_cost:,.0f} 元\n({em_cost / total_cost_all * 100:.1f}%)']
axes[0].pie(sizes, labels=labels, colors=['steelblue', 'crimson'],
            autopct='%1.1f%%', startangle=90, textprops={'fontsize': 11})
axes[0].set_title(f'波动电价下 2-12月 购电费构成（本文模型）\n'
                  f'合计 {total_cost_all / 1e4:,.2f} 万元')

plan_df["日期_dt"] = pd.to_datetime(plan_df["日期"])
axes[1].plot(plan_df["日期_dt"], plan_df["全天购电费"], color='steelblue', linewidth=0.8)
axes[1].set_xlabel('日期')
axes[1].set_ylabel('每日总购电费 (元)')
axes[1].set_title('波动电价下 2-12月 每日总购电费（计划 + 紧急）')
axes[1].xaxis.set_major_formatter(mdates.DateFormatter('%m-%d'))
axes[1].xaxis.set_major_locator(mdates.MonthLocator())
plt.setp(axes[1].xaxis.get_majorticklabels(), rotation=45)
axes[1].grid(alpha=0.3)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图5_4-2_费用构成与每日费用.png"), dpi=300)
plt.close()
print("已保存：图5_4-2_费用构成与每日费用.png")

# ============================================================
# 图6 紧急购电小时分布（左：电量；右：发生天数）
# ============================================================
if len(em_df) > 0:
    em_df["小时"] = em_df["购电时间段"].apply(lambda s: int(str(s).split('-')[0].split(':')[0]))
    hourly_vol = em_df.groupby("小时")["购电量"].sum().reindex(range(24), fill_value=0)
    hourly_days = em_df.groupby("小时")["日期"].nunique().reindex(range(24), fill_value=0)

    fig, (axa, axb) = plt.subplots(1, 2, figsize=(14, 4.5))
    axa.bar(hourly_vol.index, hourly_vol.values, color='crimson', alpha=0.8)
    axa.set_xlabel('小时')
    axa.set_ylabel('紧急购电量 (kWh)')
    axa.set_title('紧急购电量小时分布（全年累计）')
    axa.set_xticks(range(0, 24))
    axa.grid(axis='y', alpha=0.3)

    axb.bar(hourly_days.index, hourly_days.values, color='#ff7f0e', alpha=0.8)
    axb.set_xlabel('小时')
    axb.set_ylabel('发生天数 (天)')
    axb.set_title('紧急购电发生天数小时分布（全年累计）')
    axb.set_xticks(range(0, 24))
    axb.grid(axis='y', alpha=0.3)

    plt.tight_layout()
    plt.savefig(os.path.join(OUT, "图6_4-2_紧急购电小时分布.png"), dpi=300)
    plt.close()
    print("已保存：图6_4-2_紧急购电小时分布.png")
else:
    print("无紧急购电记录，跳过图6")

# ============================================================
# 图7 全年每日计划购电量热力图（2-12月）
# ============================================================
plan_df["月"] = plan_df["日期_dt"].dt.month
plan_df["日"] = plan_df["日期_dt"].dt.day

heatmap = np.full((12, 31), np.nan)
for _, r in plan_df.iterrows():
    heatmap[int(r["月"]) - 1, int(r["日"]) - 1] = r["全天购电量"]

plt.figure(figsize=(14, 5))
im = plt.imshow(heatmap, aspect='auto', cmap='YlOrRd', interpolation='nearest')
plt.colorbar(im, label='全天购电量 (kWh)')
plt.xlabel('日')
plt.ylabel('月')
plt.title('波动电价下 2-12月 每日计划购电量热力图（本文模型）')
plt.yticks(range(12), [f'{m}月' for m in range(1, 13)])
plt.xticks(range(0, 31, 2), [str(d) for d in range(1, 32, 2)])
plt.tight_layout()
plt.savefig(os.path.join(OUT, "图7_4-2_购电量热力图.png"), dpi=300)
plt.close()
print("已保存：图7_4-2_购电量热力图.png")

# ============================================================
# 汇总输出
# ============================================================
print("\n===== 关键统计（本文模型 predicted，2-12月，共334天） =====")
print(f"总购电费（计划+紧急）: {total_cost_all:,.2f} 元  ({total_cost_all / 1e4:,.2f} 万元)")
print(f"  计划购电费         : {plan_cost_only:,.2f} 元  ({plan_cost_only / 1e4:,.2f} 万元)")
print(f"  紧急购电费(5倍电价): {em_cost:,.2f} 元  ({em_cost / 1e4:,.2f} 万元)")
print(f"计划购电量          : {plan_df['全天购电量'].sum():,.2f} kWh")
print(f"紧急购电量          : {em_df['购电量'].sum() if len(em_df) else 0:,.2f} kWh")
print(f"紧急购电记录数      : {len(em_df)}")
print("\n全部可视化完成。")
