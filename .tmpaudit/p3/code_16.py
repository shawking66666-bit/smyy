import pandas as pd
import numpy as np
from datetime import datetime, timedelta
from sklearn.ensemble import RandomForestRegressor
import matplotlib
matplotlib.rcParams['font.sans-serif'] = ['SimHei']
matplotlib.rcParams['axes.unicode_minus'] = False
import matplotlib.pyplot as plt
# ============================================================
# 1. 读取附件2（负载真实值）
# ============================================================
file2 = r"C:\Users\29349\Desktop\H\附件2_预处理后.xlsx"
load_df = pd.read_excel(file2, sheet_name="小区负载电量")
load_df["日期"] = pd.to_datetime(load_df["日期"]).dt.date
time_cols = [c for c in load_df.columns if c != "日期"]
load_energy = load_df[time_cols].values.astype(float)
dates_list = list(load_df["日期"].values)
T = 144
N_LAGS = 7
print(f"数据形状: {load_energy.shape}")
# ============================================================
# 2. 构造训练集/测试集
# ============================================================
def build_features(i, n_lags=N_LAGS):
    dow = dates_list[i].weekday()
    feats = []
    for t in range(T):
        feat = [load_energy[i - lag, t] for lag in range(1, n_lags + 1)]
        feat += [t // 6, dow]
        feats.append(feat)
    return np.array(feats)

def train_rf(train_end):
    X_list, y_list = [], []
    for i in range(N_LAGS, train_end):
        X_list.append(build_features(i))
        y_list.append(load_energy[i])
    X = np.vstack(X_list)
    y = np.concatenate(y_list)
    rf = RandomForestRegressor(n_estimators=100, max_depth=15,
                               n_jobs=-1, random_state=42)
    rf.fit(X, y)
    return rf

def evaluate(train_days, test_days=30):
    if train_days < N_LAGS + 1:
        return None
    # 训练
    rf = train_rf(train_days)
    # 测试
    errors_rf, errors_lag7 = [], []
    end = min(train_days + test_days, len(load_energy))
    for i in range(train_days, end):
        # RF预测
        pred_rf = rf.predict(build_features(i))
        pred_rf = np.maximum(pred_rf, 0)
        errors_rf.append(np.abs(pred_rf - load_energy[i]).mean())
        # Lag-7基准
        errors_lag7.append(np.abs(load_energy[i - 7] - load_energy[i]).mean())
    return np.mean(errors_rf), np.mean(errors_lag7)

# ============================================================
# 3. 扫描不同的训练数据量
# ============================================================
print("\n===== 随机森林 vs Lag-7 在不同训练数据量下的表现 =====")
print(f"{'训练天数':>8} {'RF MAE':>10} {'Lag-7 MAE':>10} {'谁更好':>8} {'RF相对Lag7':>12}")

results = []
for train_days in [31, 45, 59, 75, 90, 120, 150, 180, 240]:
    r = evaluate(train_days, test_days=30)
    if r is None:
        continue
    mae_rf, mae_lag7 = r
    winner = "RF" if mae_rf < mae_lag7 else "Lag-7"
    improvement = (mae_lag7 - mae_rf) / mae_lag7 * 100
    results.append((train_days, mae_rf, mae_lag7, winner, improvement))
    print(f"{train_days:>8} {mae_rf:>10.2f} {mae_lag7:>10.2f} {winner:>8} {improvement:>+11.2f}%")

# ============================================================
# 4. 自动推荐门槛
# ============================================================
print("\n===== 自动推荐 =====")
# 找到RF首次优于Lag-7的最少训练天数
rf_wins = [r for r in results if r[3] == "RF"]
if rf_wins:
    first_win = rf_wins[0]
    print(f"RF首次优于Lag-7的训练天数: {first_win[0]}天")
    print(f"建议 RF_MIN_TRAIN_DAYS = {first_win[0]}")
    print(f"对应启用时间: 2025年{first_win[0] // 30 + 1}月左右")
else:
    print("在所有测试门槛下RF都未优于Lag-7，建议保持大训练量")

# ============================================================
# 5. 可视化
# ============================================================
train_days_list = [r[0] for r in results]
mae_rf_list = [r[1] for r in results]
mae_lag7_list = [r[2] for r in results]

plt.figure(figsize=(10, 5))
plt.plot(train_days_list, mae_rf_list, 'o-', label='随机森林', color='#4C72B0', linewidth=2)
plt.plot(train_days_list, mae_lag7_list, 's--', label='Lag-7', color='#C44E52', linewidth=2)
plt.axhline(np.mean(mae_lag7_list), color='#C44E52', linestyle=':', alpha=0.5)
plt.xlabel("训练数据量（天）")
plt.ylabel("MAE (kWh/时段)")
plt.title("随机森林 vs Lag-7：训练数据量对预测精度的影响")
plt.legend()
plt.grid(alpha=0.3)
plt.tight_layout()
plt.savefig("RF门槛诊断.png", dpi=300)
plt.show()

print("\n诊断图已保存: RF门槛诊断.png")