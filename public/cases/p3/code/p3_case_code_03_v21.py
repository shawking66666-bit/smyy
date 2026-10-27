import pandas as pd

price_df = pd.read_excel(r"E:\Desktop\竞赛题目\C题\附件\附件4.xlsx", sheet_name="Sheet1")

price_df = price_df.rename(columns={price_df.columns[0]: "日期"})

price_df["日期"] = pd.to_datetime(price_df["日期"]).dt.strftime("%Y-%m-%d")

price_df = price_df.sort_values("日期").drop_duplicates("日期").reset_index(drop=True)

def fmt_time(h, m):
    return f"{h}:{m:02d}"

time_labels = []
for i in range(144):
    start_min = i * 10
    end_min = (i + 1) * 10
    h1, m1 = divmod(start_min, 60)
    h2, m2 = divmod(end_min, 60)
    time_labels.append(f"{fmt_time(h1, m1)}-{fmt_time(h2, m2)}")

assert price_df.shape[1] == 145, f"列数不对，实际为 {price_df.shape[1]} 列，应为 145 列"

price_df.columns = ["日期"] + time_labels

price_df = price_df.set_index("日期")
price_df.index.name = "日期"

print("形状 (行, 列):", price_df.shape)
print("缺失值总数:", price_df.isna().sum().sum())
print("前5个列名:", price_df.columns[:5].tolist())
print("前5行索引:", price_df.index[:5].tolist())


price_df.to_excel("附件4_预处理后.xlsx", sheet_name="Sheet1", index=True)
print("已保存为：附件4_预处理后.xlsx")