import pandas as pd
import numpy as np
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt
from matplotlib.patches import Patch
import matplotlib.dates as mdates

# ============================================================
# 0. 读取结果文件
# ============================================================
result_file = r"E:\Desktop\竞赛题目\C题\output\2\result2.xlsx"
xls = pd.ExcelFile(result_file)

plan_df = pd.read_excel(xls, sheet_name="计划购电量")
charge_df = pd.read_excel(xls, sheet_name="充放电量")
em_df = pd.read_excel(xls, sheet_name="紧急购电量")

# 时间列提取与重排
all_time_cols = [c for c in plan_df.columns if '-' in str(c) and c not in ['全天购电量', '全天购电费']]
last_col = None
rest_cols = []
for c in all_time_cols:
    if c == "0:00-0:10+1":
        last_col = c
    else:
        rest_cols.append(c)
time_cols = [last_col] + rest_cols

x_time = np.arange(len(time_cols)) * (10/60.0)   # 0, 1/6, 2/6, ... 约24小时

# 处理日期
plan_df["日期"] = pd.to_datetime(plan_df["日期"]).dt.date

# ============================================================
# 1. 典型日期购电量 vs 电价（双轴）
# ============================================================
file1 = r"E:\Desktop\竞赛题目\C题\output\1\附件1_预处理后.xlsx"
df1 = pd.read_excel(file1, sheet_name="预处理数据")
price_144 = df1["电价_元每kWh"].values
price_plot = np.concatenate([[price_144[-1]], price_144[:-1]])

dates_to_plot = [pd.to_datetime(d).date() for d in ['2025-03-20','2025-06-21','2025-09-23','2025-12-21']]

fig, axes = plt.subplots(2, 2, figsize=(14, 8))
for ax, d in zip(axes.flatten(), dates_to_plot):
    row = plan_df[plan_df["日期"] == d]
    if len(row) == 0:
        ax.set_title(f"{d} 无数据")
        continue
    buy = row[time_cols].values.flatten()

    ax2 = ax.twinx()
    ax.bar(x_time, buy, width=0.15, color='steelblue', label='计划购电量')
    ax2.plot(x_time, price_plot, color='crimson', linewidth=1.5, label='电价')
    ax.set_xlabel('时间 (小时)')
    ax.set_ylabel('购电量 (kWh)', color='steelblue')
    ax2.set_ylabel('电价 (元/kWh)', color='crimson')
    ax.set_title(f'{d}  计划购电量与电价')
    ax.set_xlim(0, 24)
    ax.set_xticks(range(0, 25, 4))
    ax.grid(alpha=0.3)

    # 合并图例
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc='upper left', fontsize=8)

plt.tight_layout()
plt.savefig("典型日期购电与电价.png", dpi=300)
plt.show()

# ============================================================
# 3. 月度购电量统计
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
ax1.bar(x - 0.2, monthly_buy.values, width=0.4, label='计划购电量', color='steelblue')
ax1.bar(x + 0.2, monthly_em.values, width=0.4, label='紧急购电量', color='crimson')
ax1.set_xticks(x)
ax1.set_xticklabels([str(m) for m in monthly_buy.index], rotation=45, ha='right')
ax1.set_ylabel('购电量 (kWh)')
ax1.set_title('月度购电量统计（计划 vs 紧急）')
ax1.legend(loc='upper left')
ax1.grid(axis='y', alpha=0.3)

ax2 = ax1.twinx()
ax2.plot(x, monthly_cost.values, 'o-', color='orange', label='购电费')
ax2.set_ylabel('购电费 (元)', color='orange')
ax2.tick_params(axis='y', labelcolor='orange')
ax2.legend(loc='upper right')

plt.tight_layout()
plt.savefig("月度购电统计.png", dpi=300)
plt.show()

# ============================================================
# 4. 全年购电费构成 + 每日费用
# ============================================================
total_plan_cost = plan_df["全天购电费"].sum()
total_em_cost = 0.0
if len(em_df) > 0:
    total_em_cost = em_df["购电量"].sum() * 0.8 * 5

fig, axes = plt.subplots(1, 2, figsize=(14, 5))

# 饼图
sizes = [total_plan_cost, total_em_cost]
labels = [f'计划购电费\n{total_plan_cost:,.0f} 元',
          f'紧急购电费\n{total_em_cost:,.0f} 元']
colors = ['steelblue', 'crimson']
axes[0].pie(sizes, labels=labels, colors=colors, autopct='%1.1f%%',
            startangle=90, textprops={'fontsize': 11})
axes[0].set_title('2-12月购电费构成')
# 每日费用
plan_df["日期_dt"] = pd.to_datetime(plan_df["日期"])
axes[1].plot(plan_df["日期_dt"], plan_df["全天购电费"], color='steelblue', linewidth=0.8)
axes[1].set_xlabel('日期')
axes[1].set_ylabel('每日购电费 (元)')
axes[1].set_title('2-12月每日计划购电费')
axes[1].xaxis.set_major_formatter(mdates.DateFormatter('%m-%d'))
axes[1].xaxis.set_major_locator(mdates.MonthLocator())
plt.setp(axes[1].xaxis.get_majorticklabels(), rotation=45)
axes[1].grid(alpha=0.3)

plt.tight_layout()
plt.savefig("购电费构成与每日费用.png", dpi=300)
plt.show()

# ============================================================
# 5. 紧急购电小时分布
# ============================================================
if len(em_df) > 0:
    def get_hour(s):
        try:
            return int(str(s).split(':')[0])
        except:
            return 0
    em_df["小时"] = em_df["购电时间段"].apply(get_hour)
    hourly = em_df.groupby("小时")["购电量"].sum().reindex(range(24), fill_value=0)

    plt.figure(figsize=(10, 4))
    plt.bar(hourly.index, hourly.values, color='crimson', alpha=0.8)
    plt.xlabel('小时')
    plt.ylabel('紧急购电量 (kWh)')
    plt.title('紧急购电小时分布（全年累计）')
    plt.xticks(range(0, 24, 1))
    plt.grid(axis='y', alpha=0.3)
    plt.tight_layout()
    plt.savefig("紧急购电小时分布.png", dpi=300)
    plt.show()
else:
    print("无紧急购电记录，跳过图5")

# ============================================================
# 6. 全年每日购电量热力图
# ============================================================
plan_df["日期_dt"] = pd.to_datetime(plan_df["日期"])
plan_df["月"] = plan_df["日期_dt"].dt.month
plan_df["日"] = plan_df["日期_dt"].dt.day

heatmap = np.full((12, 31), np.nan)
for _, r in plan_df.iterrows():
    heatmap[r["月"]-1, r["日"]-1] = r["全天购电量"]

plt.figure(figsize=(14, 5))
im = plt.imshow(heatmap, aspect='auto', cmap='YlOrRd', interpolation='nearest')
plt.colorbar(im, label='全天购电量 (kWh)')
plt.xlabel('日')
plt.ylabel('月')
plt.title('2-12月每日计划购电量热力图')
plt.yticks(range(12), [f'{m}月' for m in range(1, 13)])
plt.xticks(range(0, 31, 2), [str(d) for d in range(1, 32, 2)])
plt.tight_layout()
plt.savefig("2-12月购电量热力图.png", dpi=300)
plt.show()

print("\n全部可视化完成，图片已保存：")
print(" 图1_典型日期购电与电价.png")
print(" 图3_月度购电统计.png")
print(" 图4_购电费构成与每日费用.png")
print(" 图5_紧急购电小时分布.png")
print(" 图6_全年购电量热力图.png")


import pandas as pd
import numpy as np
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt

# ============================================================
# 读取结果文件
# ============================================================
result_file = r"E:\Desktop\竞赛题目\C题\output\2\result2.xlsx"
xls = pd.ExcelFile(result_file)
charge_df = pd.read_excel(xls, sheet_name="充放电量")

dates_to_plot = ['2025-03-20', '2025-06-21', '2025-09-23', '2025-12-21']

segments = ["0:00-4:00", "4:00-8:00", "8:00-12:00",
            "12:00-16:00", "16:00-20:00", "20:00-24:00"]

seg_mid = np.array([2, 6, 10, 14, 18, 22])

# ============================================================
# 逐日生成 4 张独立图
# ============================================================
for d in dates_to_plot:

    idx_list = charge_df.index[charge_df["日期"].astype(str).str.startswith(d)].tolist()
    if not idx_list:
        print(f"{d} 无数据，跳过")
        continue
    start_i = idx_list[0]
    block = charge_df.iloc[start_i:start_i+8]   # 6段 + 2时刻

    segs = block.iloc[:6]
    charge_vals = segs["充电量"].astype(float).values
    discharge_vals = segs["放电量"].astype(float).values

    S_start = float(block.iloc[6]["储电量"])
    S_end   = float(block.iloc[7]["储电量"])

    # ============================================================
    # 绘图
    # ============================================================
    fig, ax = plt.subplots(figsize=(10, 5.5))

    width = 1.6   # 柱宽

    ax.bar(seg_mid - width/2, charge_vals, width=width,
           color='#2ca02c', edgecolor='black', linewidth=0.6,
           label='充电量', zorder=2)
    ax.bar(seg_mid + width/2, -discharge_vals, width=width,
           color='#d62728', edgecolor='black', linewidth=0.6,
           label='放电量', zorder=2)

    ax.axhline(0, color='black', linewidth=0.8)
    ax.set_xlim(-0.5, 24.5)
    ax.set_xticks([0, 4, 8, 12, 16, 20, 24])
    ax.set_xlabel('时间 (小时)', fontsize=11)
    ax.set_ylabel('充/放电量 (kWh)', fontsize=11, color='black')
    ax.grid(axis='y', linestyle='--', alpha=0.4, zorder=1)

    # ---- 标题与图例 ----
    ax.set_title(f'{d}  储能充放电量\n'
                 f'（0:00 SOC = {S_start:.0f} kWh，24:00 SOC = {S_end:.0f} kWh）',
                 fontsize=12)
    ax.legend(loc='upper left', fontsize=10, framealpha=0.9)

    plt.tight_layout()
    fname = f"图2_{d}_储能充放电.png"
    plt.savefig(fname, dpi=300, bbox_inches='tight')
    plt.show()
    print(f"已保存：{fname}")

print("\n四张图全部生成完毕。")