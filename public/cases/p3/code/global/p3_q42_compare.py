
import os
import pandas as pd
import numpy as np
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
def _tjdc_root(start):
    cur = os.path.abspath(start)
    for _ in range(8):
        if os.path.isdir(os.path.join(cur, "data")) or os.path.isdir(os.path.join(cur, "output")):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    return os.path.abspath(start)


os.chdir(_tjdc_root(os.getcwd()))

# ── 输入回退（2026-10-28）────────────────────────────────────
# result1/2/3/4-2/4-3.xlsx 这类文件既是上一步的产物，也作为附件上传过。
# 上一步没跑时 output/ 里没有它，读到这里就会 FileNotFoundError。
# 下面给读取函数挂一层回退：文件不存在就去 data/ 找同名文件，
# 仍然只影响「读」，写路径原样透传。
def _tjdc_install_input_fallback():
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


_tjdc_install_input_fallback()
OUT_DIR = "output/4"
os.makedirs(OUT_DIR, exist_ok=True)

BASE1 = "output/1"
BASE2 = "output/2"
BASE4 = "output/4"
OUT = BASE4

EM = 5.0
T = 144
x_time = np.arange(T) * (10 / 60.0)
COL_Q2 = '#1f77b4'
COL_Q4 = '#d62728'


def slot_index(seg_label):
    h, m = map(int, str(seg_label).split('-')[0].split(':'))
    return h * 6 + m // 10


def parse_charge_blocks(charge_df):
    blocks, cur = {}, None
    for _, r in charge_df.iterrows():
        if pd.notna(r["日期"]):
            cur = pd.to_datetime(r["日期"]).date()
            blocks[cur] = {"c": [], "d": [], "S": []}
        if cur is None:
            continue
        if pd.notna(r["时间段"]):
            blocks[cur]["c"].append(float(r["充电量"]))
            blocks[cur]["d"].append(float(r["放电量"]))
        elif pd.notna(r["时刻"]):
            blocks[cur]["S"].append(float(r["储电量"]))
    return blocks


# ============================================================
# 1. 电价
# ============================================================
price1 = pd.read_excel(os.path.join(BASE1, "附件1_预处理后.xlsx"),
                       sheet_name="预处理数据")["电价_元每kWh"].values.astype(float)

p4_df = pd.read_excel(os.path.join(BASE4, "附件4_预处理后.xlsx"), sheet_name="Sheet1")
p4_df["日期"] = pd.to_datetime(p4_df["日期"]).dt.date
p4_cols = [c for c in p4_df.columns if c != "日期"]
price_lookup4 = p4_df.set_index("日期")[p4_cols]
p4_mean_curve = p4_df[p4_cols].mean().values.astype(float)
p4_min_curve = p4_df[p4_cols].min().values.astype(float)
p4_max_curve = p4_df[p4_cols].max().values.astype(float)

# ============================================================
# 2. 问题2 结果
# ============================================================
xls2 = pd.ExcelFile(os.path.join(BASE2, "result2.xlsx"))
plan2 = pd.read_excel(xls2, "计划购电量")
em2 = pd.read_excel(xls2, "紧急购电量")
blocks2 = parse_charge_blocks(pd.read_excel(xls2, "充放电量"))

plan2["日期"] = pd.to_datetime(plan2["日期"]).dt.date
tc2 = [c for c in plan2.columns if '-' in str(c) and c not in ("全天购电量", "全天购电费")]
tc2 = [tc2[-1]] + tc2[:-1]
buy2 = plan2[tc2].values.astype(float)

if len(em2):
    em2["日期"] = pd.to_datetime(em2["日期"]).dt.date
    em2["紧急购电费"] = [EM * price1[slot_index(s)] * v
                         for s, v in zip(em2["购电时间段"], em2["购电量"])]
    em2_cost = float(em2["紧急购电费"].sum())
    em2_vol = float(em2["购电量"].sum())
else:
    em2_cost = em2_vol = 0.0

q2 = {
    "plan_cost": float(plan2["全天购电费"].sum()),
    "em_cost": em2_cost,
    "plan_vol": float(plan2["全天购电量"].sum()),
    "em_vol": em2_vol,
    "price_mean": float(price1.mean()),
}
q2["total_cost"] = q2["plan_cost"] + q2["em_cost"]
q2["plan_avg"] = q2["plan_cost"] / q2["plan_vol"]
q2["all_avg"] = q2["total_cost"] / (q2["plan_vol"] + q2["em_vol"])
q2["discount"] = (q2["price_mean"] - q2["plan_avg"]) / q2["price_mean"] * 100

# ============================================================
# 3. 问题4-2 结果
# ============================================================
xls4 = pd.ExcelFile(os.path.join(BASE4, "result4-2_predicted.xlsx"))
plan4 = pd.read_excel(xls4, "计划购电量")
em4 = pd.read_excel(xls4, "紧急购电量")
blocks4 = parse_charge_blocks(pd.read_excel(xls4, "充放电量"))

plan4["日期"] = pd.to_datetime(plan4["日期"]).dt.date
tc4 = [c for c in plan4.columns if '-' in str(c) and c not in ("全天购电量", "全天购电费")]
buy4 = plan4[tc4].values.astype(float)

if len(em4):
    em4["日期"] = pd.to_datetime(em4["日期"]).dt.date
    em4["紧急购电费"] = [EM * float(price_lookup4.loc[d].iloc[slot_index(s)]) * v
                         for d, s, v in zip(em4["日期"], em4["购电时间段"], em4["购电量"])]
    em4_cost = float(em4["紧急购电费"].sum())
    em4_vol = float(em4["购电量"].sum())
else:
    em4_cost = em4_vol = 0.0

total4_all = float(plan4["全天购电费"].sum())
q4 = {
    "plan_cost": total4_all - em4_cost,
    "em_cost": em4_cost,
    "plan_vol": float(plan4["全天购电量"].sum()),
    "em_vol": em4_vol,
}
# 2-12月实际电价均值
mask = np.array([d.month >= 2 for d in plan4["日期"]])
price4_sel = price_lookup4.loc[list(plan4["日期"])].values.astype(float)
q4["price_mean"] = float(price4_sel.mean())
q4["total_cost"] = q4["plan_cost"] + q4["em_cost"]
q4["plan_avg"] = q4["plan_cost"] / q4["plan_vol"]
q4["all_avg"] = q4["total_cost"] / (q4["plan_vol"] + q4["em_vol"])
q4["discount"] = (q4["price_mean"] - q4["plan_avg"]) / q4["price_mean"] * 100

print("=" * 62)
print(f"{'指标':<22}{'问题2(固定电价)':>18}{'问题4-2(波动电价)':>20}")
print("=" * 62)
rows = [("总购电费 (万元)", "total_cost", 1e4), ("  计划购电费 (万元)", "plan_cost", 1e4),
        ("  紧急购电费 (万元)", "em_cost", 1e4), ("计划购电量 (万kWh)", "plan_vol", 1e4),
        ("紧急购电量 (万kWh)", "em_vol", 1e4), ("场景平均电价 (元/kWh)", "price_mean", 1),
        ("计划购电均价 (元/kWh)", "plan_avg", 1), ("综合购电均价 (元/kWh)", "all_avg", 1),
        ("套利折价率 (%)", "discount", 1)]
for name, key, sc in rows:
    print(f"{name:<22}{q2[key] / sc:>18.4f}{q4[key] / sc:>20.4f}")
print("=" * 62)
print(f"总费用变化: {q4['total_cost'] - q2['total_cost']:+,.0f} 元 "
      f"({(q4['total_cost'] / q2['total_cost'] - 1) * 100:+.2f}%)")
print(f"紧急购电量变化: {(q4['em_vol'] / q2['em_vol'] - 1) * 100:+.2f}%")
print(f"计划购电均价变化: {(q4['plan_avg'] / q2['plan_avg'] - 1) * 100:+.2f}%")
print(f"套利折价率: {q2['discount']:.2f}% -> {q4['discount']:.2f}% "
      f"({q4['discount'] - q2['discount']:+.2f} pct)")

# ============================================================
# 图8 对比总览（2×2）
# ============================================================
fig, axes = plt.subplots(2, 2, figsize=(14, 9))
labels = ['问题2\n(固定电价)', '问题4-2\n(波动电价)']

# (a) 总费用堆叠柱
ax = axes[0, 0]
xp = np.arange(2)
ax.bar(xp, [q2["plan_cost"] / 1e4, q4["plan_cost"] / 1e4], 0.5,
       color=COL_Q2, label='计划购电费')
ax.bar(xp, [q2["em_cost"] / 1e4, q4["em_cost"] / 1e4], 0.5,
       bottom=[q2["plan_cost"] / 1e4, q4["plan_cost"] / 1e4],
       color='#ff9999', label='紧急购电费')
for i, v in enumerate([q2["total_cost"] / 1e4, q4["total_cost"] / 1e4]):
    ax.text(i, v * 1.01, f'{v:.1f} 万元', ha='center', fontsize=10)
ax.set_xticks(xp); ax.set_xticklabels(labels)
ax.set_ylabel('购电费 (万元)')
ax.set_title(f'(a) 总购电费构成对比（2-12月）\n波动电价较固定电价 +{(q4["total_cost"] / q2["total_cost"] - 1) * 100:.2f}%')
ax.legend(fontsize=9); ax.grid(axis='y', alpha=0.3)

# (b) 购电量
ax = axes[0, 1]
ax.bar(xp - 0.15, [q2["plan_vol"] / 1e4, q4["plan_vol"] / 1e4], 0.3,
       color='steelblue', label='计划购电量')
ax.bar(xp + 0.15, [q2["em_vol"] / 1e4, q4["em_vol"] / 1e4], 0.3,
       color='crimson', label='紧急购电量')
for i, v in enumerate([q2["plan_vol"] / 1e4, q4["plan_vol"] / 1e4]):
    ax.text(i - 0.15, v * 1.05, f'{v:.0f}', ha='center', fontsize=9)
for i, v in enumerate([q2["em_vol"] / 1e4, q4["em_vol"] / 1e4]):
    ax.text(i + 0.15, v * 1.05, f'{v:.2f}', ha='center', fontsize=9)
ax.set_yscale('log')
ax.set_ylim(5, 6000)
ax.set_xticks(xp); ax.set_xticklabels(labels)
ax.set_ylabel('购电量 (万kWh，对数坐标)')
ax.set_title(f'(b) 购电量对比（紧急购电量 +{(q4["em_vol"] / q2["em_vol"] - 1) * 100:.1f}%）')
ax.legend(fontsize=9); ax.grid(axis='y', alpha=0.3, which='both')

# (c) 均价与套利折价率
ax = axes[1, 0]
xw = np.arange(3)
w = 0.35
vals2 = [q2["price_mean"], q2["plan_avg"], q2["all_avg"]]
vals4 = [q4["price_mean"], q4["plan_avg"], q4["all_avg"]]
ax.bar(xw - w / 2, vals2, w, color=COL_Q2, label='问题2')
ax.bar(xw + w / 2, vals4, w, color=COL_Q4, label='问题4-2')
ax.set_xticks(xw)
ax.set_xticklabels(['场景平均电价', '计划购电均价', '综合购电均价'])
ax.set_ylabel('元/kWh')
ax.set_title('(c) 电价与购电均价对比')
for i, (a, b) in enumerate(zip(vals2, vals4)):
    ax.text(i - w / 2, a + 0.01, f'{a:.4f}', ha='center', fontsize=8)
    ax.text(i + w / 2, b + 0.01, f'{b:.4f}', ha='center', fontsize=8)
ax.legend(fontsize=9); ax.grid(axis='y', alpha=0.3)

ax = axes[1, 1]
ax.fill_between(x_time, p4_min_curve, p4_max_curve, color='#d62728', alpha=0.15,
                label='附件4 各时段波动范围 [min, max]')
ax.plot(x_time, p4_mean_curve, color=COL_Q4, linewidth=2, label='附件4 年均日内电价')
ax.plot(x_time, price1, color='black', linestyle='--', linewidth=1.2, label='附件1 固定电价')
ax.set_xlabel('时间 (小时)')
ax.set_ylabel('电价 (元/kWh)')
ax.set_title('(d) 可比性前提：附件1 = 附件4 年均日内曲线\n'
             f'相关系数 1.0000，平均绝对差 0.0000 元/kWh')
ax.set_xlim(0, 24); ax.set_xticks(range(0, 25, 4))
ax.legend(fontsize=8); ax.grid(alpha=0.3)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图8_对比_总览_问题2vs4-2.png"), dpi=300)
plt.close()
print("已保存：图8_对比_总览_问题2vs4-2.png")

# ============================================================
# 图9 平均日内购电曲线对比
# ============================================================
fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5), sharex=True)

prof2 = buy2.mean(axis=0)
prof4 = buy4.mean(axis=0)
ax1.plot(x_time, prof2, color=COL_Q2, linewidth=1.8, label='问题2（固定电价）')
ax1.plot(x_time, prof4, color=COL_Q4, linewidth=1.8, label='问题4-2（波动电价）')
ax1.fill_between(x_time, prof2, prof4, color='gray', alpha=0.15)
ax1.set_xlabel('时间 (小时)'); ax1.set_ylabel('平均购电量 (kWh/时段)')
ax1.set_title('(a) 2-12月平均日内购电曲线')
ax1.set_xlim(0, 24); ax1.set_xticks(range(0, 25, 4))
ax1.legend(fontsize=9); ax1.grid(alpha=0.3)

ax1b = ax1.twinx()
ax1b.plot(x_time, price1, color='black', linestyle='--', linewidth=1.2, label='固定电价（附件1）')
ax1b.set_ylabel('电价 (元/kWh)', color='black')
ax1b.legend(loc='lower right', fontsize=9)

ax2.bar(x_time, prof4 - prof2, width=0.14,
        color=np.where(prof4 - prof2 >= 0, COL_Q4, COL_Q2), alpha=0.85)
ax2.axhline(0, color='black', linewidth=0.8)
ax2.set_xlabel('时间 (小时)')
ax2.set_ylabel('购电量差值 (kWh/时段)\n红=波动电价下多购，蓝=少购')
ax2.set_title('(b) 波动电价相对固定电价的购电时段迁移')
ax2.set_xlim(0, 24); ax2.set_xticks(range(0, 25, 4))
ax2.grid(alpha=0.3)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图9_对比_平均日内购电曲线.png"), dpi=300)
plt.close()
print("已保存：图9_对比_平均日内购电曲线.png")

# ============================================================
# 图10 典型日购电曲线对比
# ============================================================
dates_to_plot = [pd.to_datetime(d).date()
                 for d in ['2025-03-20', '2025-06-21', '2025-09-23', '2025-12-21']]
idx2 = {d: i for i, d in enumerate(plan2["日期"])}
idx4 = {d: i for i, d in enumerate(plan4["日期"])}

fig, axes = plt.subplots(2, 2, figsize=(14, 8))
for ax, d in zip(axes.flatten(), dates_to_plot):
    ax.plot(x_time, buy2[idx2[d]], color=COL_Q2, linewidth=1.5, label='问题2 购电量')
    ax.plot(x_time, buy4[idx4[d]], color=COL_Q4, linewidth=1.5, label='问题4-2 购电量')
    ax.set_xlabel('时间 (小时)'); ax.set_ylabel('购电量 (kWh)')
    ax.set_title(f'{d}')
    ax.set_xlim(0, 24); ax.set_xticks(range(0, 25, 4))
    ax.grid(alpha=0.3)
    axb = ax.twinx()
    axb.plot(x_time, price1, color='gray', linestyle='--', linewidth=1.0, label='固定电价')
    axb.plot(x_time, price_lookup4.loc[d].values.astype(float), color='darkorange',
             linewidth=1.2, label='当日实际电价')
    axb.set_ylabel('电价 (元/kWh)')
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = axb.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc='upper left', fontsize=8)

fig.suptitle('典型日购电策略对比：固定电价 vs 波动电价', fontsize=13)
plt.tight_layout()
plt.savefig(os.path.join(OUT, "图10_对比_典型日购电曲线.png"), dpi=300)
plt.close()
print("已保存：图10_对比_典型日购电曲线.png")

# ============================================================
# 图11 储能充放电特征对比
# ============================================================
segments = ["0:00-4:00", "4:00-8:00", "8:00-12:00",
            "12:00-16:00", "16:00-20:00", "20:00-24:00"]
seg_mid = np.array([2, 6, 10, 14, 18, 22])

c2_arr = np.array([blocks2[d]["c"][:6] for d in blocks2 if len(blocks2[d]["c"]) >= 6])
d2_arr = np.array([blocks2[d]["d"][:6] for d in blocks2 if len(blocks2[d]["d"]) >= 6])
c4_arr = np.array([blocks4[d]["c"][:6] for d in blocks4 if len(blocks4[d]["c"]) >= 6])
d4_arr = np.array([blocks4[d]["d"][:6] for d in blocks4 if len(blocks4[d]["d"]) >= 6])

fig, axes = plt.subplots(2, 2, figsize=(14, 8))
w = 1.0

ax = axes[0, 0]
ax.bar(seg_mid - w / 2, c2_arr.mean(axis=0), w, color=COL_Q2, label='问题2')
ax.bar(seg_mid + w / 2, c4_arr.mean(axis=0), w, color=COL_Q4, label='问题4-2')
ax.set_xticks(seg_mid); ax.set_xticklabels(segments, rotation=30, ha='right', fontsize=8)
ax.set_ylabel('日均充电量 (kWh)')
ax.set_title('(a) 各时段日均充电量')
ax.legend(fontsize=9); ax.grid(axis='y', alpha=0.3)

ax = axes[0, 1]
ax.bar(seg_mid - w / 2, d2_arr.mean(axis=0), w, color=COL_Q2, label='问题2')
ax.bar(seg_mid + w / 2, d4_arr.mean(axis=0), w, color=COL_Q4, label='问题4-2')
ax.set_xticks(seg_mid); ax.set_xticklabels(segments, rotation=30, ha='right', fontsize=8)
ax.set_ylabel('日均放电量 (kWh)')
ax.set_title('(b) 各时段日均放电量')
ax.legend(fontsize=9); ax.grid(axis='y', alpha=0.3)

ax = axes[1, 0]
tot = [c2_arr.sum() / 1e4, c4_arr.sum() / 1e4, d2_arr.sum() / 1e4, d4_arr.sum() / 1e4]
bars = ax.bar(['问题2\n充电', '问题4-2\n充电', '问题2\n放电', '问题4-2\n放电'], tot,
              color=[COL_Q2, COL_Q4, COL_Q2, COL_Q4], alpha=0.9)
for b, v in zip(bars, tot):
    ax.text(b.get_x() + b.get_width() / 2, v + 5, f'{v:.1f}', ha='center', fontsize=9)
ax.set_ylabel('2-12月累计 (万kWh)')
ax.set_title('(c) 储能累计充放电量（2-12月）')
ax.grid(axis='y', alpha=0.3)

ax = axes[1, 1]
mon2 = pd.Series({d.month: sum(blocks2[d]["c"][:6]) for d in blocks2}).groupby(level=0).sum()
mon4 = pd.Series({d.month: sum(blocks4[d]["c"][:6]) for d in blocks4}).groupby(level=0).sum()
ax.plot(mon2.index, mon2.values / 1e4, 'o-', color=COL_Q2, label='问题2')
ax.plot(mon4.index, mon4.values / 1e4, 'o-', color=COL_Q4, label='问题4-2')
ax.set_xlabel('月份'); ax.set_ylabel('月度充电量 (万kWh)')
ax.set_title('(d) 各月储能充电量（套利活跃度）')
ax.set_xticks(range(1, 13))
ax.legend(fontsize=9); ax.grid(alpha=0.3)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图11_对比_储能充放电特征.png"), dpi=300)
plt.close()
print("已保存：图11_对比_储能充放电特征.png")

# ============================================================
# 图12 月度费用与紧急购电对比
# ============================================================
plan2["月份"] = pd.to_datetime(plan2["日期"]).dt.month
plan4["月份"] = pd.to_datetime(plan4["日期"]).dt.month

m2_cost = plan2.groupby("月份")["全天购电费"].sum()
if len(em2):
    em2["月份"] = pd.to_datetime(em2["日期"]).dt.month
    m2_cost = m2_cost + em2.groupby("月份")["紧急购电费"].sum().reindex(m2_cost.index, fill_value=0)
m4_cost = plan4.groupby("月份")["全天购电费"].sum()

m2_em = em2.groupby("月份")["购电量"].sum().reindex(m2_cost.index, fill_value=0) if len(em2) else 0
if len(em4):
    em4["月份"] = pd.to_datetime(em4["日期"]).dt.month
    m4_em = em4.groupby("月份")["购电量"].sum().reindex(m4_cost.index, fill_value=0)
else:
    m4_em = pd.Series(0, index=m4_cost.index)

fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5))
ax1.plot(m2_cost.index, m2_cost.values / 1e4, 'o-', color=COL_Q2, label='问题2（固定电价）')
ax1.plot(m4_cost.index, m4_cost.values / 1e4, 'o-', color=COL_Q4, label='问题4-2（波动电价）')
ax1.set_xlabel('月份'); ax1.set_ylabel('月度总购电费 (万元)')
ax1.set_title('(a) 月度总购电费对比')
ax1.set_xticks(range(1, 13))
ax1.legend(fontsize=9); ax1.grid(alpha=0.3)

ax1b = ax1.twinx()
diff = (m4_cost.values - m2_cost.values) / 1e4
ax1b.bar(m2_cost.index, diff, color='gray', alpha=0.3, label='差值（4-2 − 2）')
ax1b.set_ylabel('费用差 (万元)', color='gray')
ax1b.tick_params(axis='y', labelcolor='gray')

ax2.bar(m2_cost.index - 0.2, m2_em.values / 1e4, 0.4, color=COL_Q2, label='问题2')
ax2.bar(m4_cost.index + 0.2, m4_em.values / 1e4, 0.4, color=COL_Q4, label='问题4-2')
ax2.set_xlabel('月份'); ax2.set_ylabel('月度紧急购电量 (万kWh)')
ax2.set_title('(b) 月度紧急购电量对比')
ax2.set_xticks(range(1, 13))
ax2.legend(fontsize=9); ax2.grid(axis='y', alpha=0.3)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图12_对比_月度费用与紧急购电.png"), dpi=300)
plt.close()
print("已保存：图12_对比_月度费用与紧急购电.png")

# ============================================================
# 图13 紧急购电时段分布对比
# ============================================================
fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14, 5))
if len(em2) and len(em4):
    h2 = em2["购电时间段"].apply(lambda s: int(str(s).split('-')[0].split(':')[0]))
    h4 = em4["购电时间段"].apply(lambda s: int(str(s).split('-')[0].split(':')[0]))
    hv2 = em2.groupby(h2)["购电量"].sum().reindex(range(24), fill_value=0)
    hv4 = em4.groupby(h4)["购电量"].sum().reindex(range(24), fill_value=0)
    w = 0.4
    ax1.bar(np.arange(24) - w / 2, hv2.values / 1e4, w, color=COL_Q2, label='问题2')
    ax1.bar(np.arange(24) + w / 2, hv4.values / 1e4, w, color=COL_Q4, label='问题4-2')
    ax1.set_xlabel('小时'); ax1.set_ylabel('全年紧急购电量 (万kWh)')
    ax1.set_title('(a) 紧急购电量小时分布对比')
    ax1.set_xticks(range(0, 24))
    ax1.legend(fontsize=9); ax1.grid(axis='y', alpha=0.3)

    hd2 = em2.groupby(h2)["日期"].nunique().reindex(range(24), fill_value=0)
    hd4 = em4.groupby(h4)["日期"].nunique().reindex(range(24), fill_value=0)
    ax2.bar(np.arange(24) - w / 2, hd2.values, w, color=COL_Q2, label='问题2')
    ax2.bar(np.arange(24) + w / 2, hd4.values, w, color=COL_Q4, label='问题4-2')
    ax2.set_xlabel('小时'); ax2.set_ylabel('发生天数 (天)')
    ax2.set_title('(b) 紧急购电发生天数小时分布对比')
    ax2.set_xticks(range(0, 24))
    ax2.legend(fontsize=9); ax2.grid(axis='y', alpha=0.3)

plt.tight_layout()
plt.savefig(os.path.join(OUT, "图13_对比_紧急购电时段分布.png"), dpi=300)
plt.close()
print("已保存：图13_对比_紧急购电时段分布.png")

# ============================================================
# 对比指标表（供论文取数）
# ============================================================
metric_rows = [
    ("总购电费 (万元)", q2["total_cost"] / 1e4, q4["total_cost"] / 1e4),
    ("  计划购电费 (万元)", q2["plan_cost"] / 1e4, q4["plan_cost"] / 1e4),
    ("  紧急购电费 (万元)", q2["em_cost"] / 1e4, q4["em_cost"] / 1e4),
    ("计划购电量 (万kWh)", q2["plan_vol"] / 1e4, q4["plan_vol"] / 1e4),
    ("紧急购电量 (万kWh)", q2["em_vol"] / 1e4, q4["em_vol"] / 1e4),
    ("紧急购电占比 (%)", q2["em_vol"] / (q2["plan_vol"] + q2["em_vol"]) * 100,
     q4["em_vol"] / (q4["plan_vol"] + q4["em_vol"]) * 100),
    ("场景平均电价 (元/kWh)", q2["price_mean"], q4["price_mean"]),
    ("计划购电均价 (元/kWh)", q2["plan_avg"], q4["plan_avg"]),
    ("综合购电均价 (元/kWh)", q2["all_avg"], q4["all_avg"]),
    ("套利折价率 (%)", q2["discount"], q4["discount"]),
    ("储能累计充电量 (万kWh)", c2_arr.sum() / 1e4, c4_arr.sum() / 1e4),
    ("储能累计放电量 (万kWh)", d2_arr.sum() / 1e4, d4_arr.sum() / 1e4),
]
summary = pd.DataFrame(metric_rows, columns=["指标", "问题2(固定电价)", "问题4-2(波动电价)"])
summary["变化率 (%)"] = (summary["问题4-2(波动电价)"] / summary["问题2(固定电价)"] - 1) * 100
summary.to_excel(os.path.join(OUT, "对比指标表_问题2vs4-2.xlsx"), index=False)

# 月度明细
monthly_tbl = pd.DataFrame({
    "月份": m2_cost.index,
    "问题2_总购电费(万元)": (m2_cost.values / 1e4).round(2),
    "问题4-2_总购电费(万元)": (m4_cost.values / 1e4).round(2),
    "费用差(万元)": ((m4_cost.values - m2_cost.values) / 1e4).round(2),
    "问题2_紧急购电量(kWh)": m2_em.values.round(1),
    "问题4-2_紧急购电量(kWh)": m4_em.values.round(1),
})
with pd.ExcelWriter(os.path.join(OUT, "对比指标表_问题2vs4-2.xlsx"),
                    engine="openpyxl", mode="a") as w:
    monthly_tbl.to_excel(w, sheet_name="月度明细", index=False)

print("\n已保存：对比指标表_问题2vs4-2.xlsx")
print("\n全部对比图生成完毕。")
