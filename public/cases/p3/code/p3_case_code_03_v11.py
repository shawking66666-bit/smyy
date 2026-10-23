import pandas as pd
import numpy as np

# ============================================================
# 1. 读取附件2
# ============================================================
file2 = r"E:\Desktop\竞赛题目\C题\附件\附件2.xlsx"

load_sheet = pd.read_excel(file2, sheet_name="小区负载")
pv_sheet = pd.read_excel(file2, sheet_name="光伏发电实际功率")

print("小区负载原始形状：", load_sheet.shape)
print("光伏发电原始形状：", pv_sheet.shape)

# ============================================================
# 2. 提取日期和功率数据
# ============================================================
load_dates = pd.to_datetime(load_sheet.iloc[:, 0]).dt.date
pv_dates = pd.to_datetime(pv_sheet.iloc[:, 0]).dt.date

load_power = load_sheet.iloc[:, 1:].values
pv_power = pv_sheet.iloc[:, 1:].values

T = 144
if load_power.shape[1] != T:
    raise ValueError(f"小区负载列数不是 {T}，而是 {load_power.shape[1]}")
if pv_power.shape[1] != T:
    raise ValueError(f"光伏发电列数不是 {T}，而是 {pv_power.shape[1]}")

# ============================================================
# 3. 功率转电量（kWh）
# ============================================================
dt = 10 / 60.0
load_energy = load_power * dt
pv_energy = pv_power * dt

# ============================================================
# 4. 生成统一的时间段列名
# ============================================================
def fmt_time(minutes):
    h = minutes // 60
    m = minutes % 60
    return f"{h}:{m:02d}"

time_labels = []
for i in range(T):
    start_min = i * 10
    end_min = start_min + 10
    if end_min == 1440:  # 24:00
        time_labels.append(f"{fmt_time(start_min)}-24:00")
    else:
        time_labels.append(f"{fmt_time(start_min)}-{fmt_time(end_min)}")

print("前5个时间段列名：", time_labels[:5])
print("后5个时间段列名：", time_labels[-5:])

# ============================================================
# 5. 构造 DataFrame
# ============================================================
load_df = pd.DataFrame(load_energy, columns=time_labels)
load_df.insert(0, "日期", load_dates)

pv_df = pd.DataFrame(pv_energy, columns=time_labels)
pv_df.insert(0, "日期", pv_dates)

# ============================================================
# 6. 数据检查
# ============================================================
print("\n===== 数据检查 =====")
print("小区负载电量缺失值：", load_df.isnull().sum().sum())
print("光伏发电量缺失值：", pv_df.isnull().sum().sum())

print("小区负载电量范围：", load_df[time_labels].min().min(), "~", load_df[time_labels].max().max())
print("光伏发电量范围：", pv_df[time_labels].min().min(), "~", pv_df[time_labels].max().max())

# ============================================================
# 7. 保存
# ============================================================
output_file = r"E:\Desktop\竞赛题目\C题\output\2\附件2_预处理后.xlsx"

with pd.ExcelWriter(output_file, engine="openpyxl") as writer:
    load_df.to_excel(writer, sheet_name="小区负载电量", index=False)
    pv_df.to_excel(writer, sheet_name="光伏发电量", index=False)

print(f"\n预处理完成，已保存到：{output_file}")
print(f"小区负载电量工作表：{load_df.shape[0]} 行 × {load_df.shape[1]} 列")
print(f"光伏发电量工作表：{pv_df.shape[0]} 行 × {pv_df.shape[1]} 列")