import pandas as pd
import numpy as np
import re

# ============================================================
# 1. 读取原始数据
# ============================================================
file_path = r"E:\Desktop\竞赛题目\C题\附件\附件1.xlsx"
df = pd.read_excel(file_path, sheet_name="Sheet1")

df.columns = [str(c).strip() for c in df.columns]
print("原始列名：", df.columns.tolist())
print("原始行数：", len(df))
print(df.head())

time_col = df.columns[0]
price_col = df.columns[1]
load_col = df.columns[2]
pv_col = df.columns[3]

# ============================================================
# 2. 时间解析函数
# ============================================================
def parse_time_to_minutes(x):
    s = str(x).strip()

    if "+1" in s:
        s = s.replace("+1", "")
        # 解析基础时间
        parts = s.split(":")
        h = int(parts[0])
        m = int(parts[1]) if len(parts) > 1 else 0
        return h * 60 + m + 24 * 60  # 加一天

    s = s.replace("：", ":")

    parts = s.split(":")
    if len(parts) == 2:
        h, m = int(parts[0]), int(parts[1])
        sec = 0
    elif len(parts) == 3:
        h, m, sec = int(parts[0]), int(parts[1]), int(parts[2])
    else:
        raise ValueError(f"无法解析时间：{x}")

    return h * 60 + m + sec / 60.0


df["结束分钟"] = df[time_col].apply(parse_time_to_minutes)

if not df["结束分钟"].is_monotonic_increasing:
    raise ValueError("时间列不是单调递增，请检查原始数据！")

n = len(df)
print("时段数：", n)
if n != 144:
    print(f"警告：时段数为 {n}，不是 144，请检查数据完整性。")

# ============================================================
# 3. 构造 144 个 10 分钟时段
# ============================================================
df["时段编号"] = np.arange(1, n + 1)
df["开始分钟"] = df["结束分钟"] - 10

def minutes_to_hhmm(m):
    """把分钟数转成 HH:MM 字符串"""
    m = int(round(m))
    h = (m // 60) % 24
    mm = m % 60
    return f"{h:02d}:{mm:02d}"

df["开始时间"] = df["开始分钟"].apply(minutes_to_hhmm)
df["结束时间"] = df["结束分钟"].apply(minutes_to_hhmm)

df.loc[df["结束分钟"] == 1440, "结束时间"] = "24:00"

# ============================================================
# 4. 单位转换：功率 kW -> 电量 kWh
# ============================================================
delta_t = 10 / 60.0

df["电价_元每kWh"] = df[price_col].astype(float)
df["负载功率_kW"] = df[load_col].astype(float)
df["光伏功率_kW"] = df[pv_col].astype(float)

df["负载电量_kWh"] = df["负载功率_kW"] * delta_t
df["光伏电量_kWh"] = df["光伏功率_kW"] * delta_t

# ============================================================
# 5. 数据检查
# ============================================================
print("\n========== 数据检查 ==========")
print("缺失值统计：")
print(df[["电价_元每kWh", "负载功率_kW", "光伏功率_kW"]].isnull().sum())

print("\n电价范围：", df["电价_元每kWh"].min(), "~", df["电价_元每kWh"].max())
print("负载范围：", df["负载功率_kW"].min(), "~", df["负载功率_kW"].max())
print("光伏范围：", df["光伏功率_kW"].min(), "~", df["光伏功率_kW"].max())

# 夜间光伏检查
night_mask = df["结束分钟"] <= 5 * 60
print("\n0:00—5:00 光伏功率最大值：", df.loc[night_mask, "光伏功率_kW"].max())

# 全天电量汇总
E_load_day = df["负载电量_kWh"].sum()
E_pv_day = df["光伏电量_kWh"].sum()
print(f"\n全天负载电量：{E_load_day:.2f} kWh")
print(f"全天光伏发电量：{E_pv_day:.2f} kWh")

# 指定时段检查
check_times = ["10:10", "12:10", "14:10", "16:10", "18:10", "20:10"]
print("\n指定时段对应行：")
for ct in check_times:
    sub = df[df["结束时间"] == ct]
    if len(sub) > 0:
        row = sub.iloc[0]
        print(f"{row['开始时间']}-{row['结束时间']}："
              f"电价={row['电价_元每kWh']}, "
              f"负载电量={row['负载电量_kWh']:.2f} kWh, "
              f"光伏电量={row['光伏电量_kWh']:.2f} kWh")

# ============================================================
# 6. 整理输出表
# ============================================================
out_cols = [
    "时段编号",
    "开始时间",
    "结束时间",
    "开始分钟",
    "结束分钟",
    "电价_元每kWh",
    "负载功率_kW",
    "光伏功率_kW",
    "负载电量_kWh",
    "光伏电量_kWh",
]

df_out = df[out_cols].copy()

# ============================================================
# 7. 保存
# ============================================================
output_path = r"E:\Desktop\竞赛题目\C题\output\1\附件1_预处理后.xlsx"
df_out.to_excel(output_path, index=False, sheet_name="预处理数据")
print(f"\n预处理完成，已保存到：{output_path}")
