"""路径设置｜只改这里。

本文件是所有求解、验算与交付构建脚本共用的唯一配置入口。
平台分配 CASE_ID 后由使用者手工填写；本地案例保持为空字符串。
"""

from pathlib import Path

# 平台编号：SMYY 分配后再填，本地运行留空
CASE_ID = ""

# 案例根目录（脚本所在目录的上一级）
CASE_ROOT = Path(__file__).resolve().parent.parent

# 题源与附件：优先使用随案例分发的副本，便于独立复跑
SOURCE_DIR = Path(r"E:\company_project\国赛题\2026国赛\C题")
ATTACH_DIR = CASE_ROOT / "代码" / "附件"
if not (ATTACH_DIR / "附件1.xlsx").exists():
    ATTACH_DIR = SOURCE_DIR

# 输入文件
FILE_Q = ATTACH_DIR / "C题.pdf"
FILE_A1 = ATTACH_DIR / "附件1.xlsx"
FILE_A2 = ATTACH_DIR / "附件2.xlsx"
FILE_A3 = ATTACH_DIR / "附件3.xlsx"
FILE_A4 = ATTACH_DIR / "附件4.xlsx"
TEMPLATE_DIR = ATTACH_DIR / "附件5"

# 输出文件
RESULT_DIR = CASE_ROOT / "代码" / "output"
REPORT_JSON = RESULT_DIR / "results.json"

# 模型常量（题目附录 1）
DELTA_T = 1.0 / 6.0          # 10 分钟 = 1/6 小时
ETA = 0.9                    # 充、放电单向效率均取 90%
SOC_MAX = 10800.0            # 运行上限（题目给定安全区）
SOC_MIN = 1200.0             # 运行下限（题目给定安全区）
SOC_INIT = 6000.0            # 2025-01-01 00:00 初始储电量
POWER_MAX = 5000.0           # kW
ENERGY_MAX = POWER_MAX * DELTA_T  # 每 10 分钟充/放电量上限，kWh
EMERGENCY_FACTOR = 5.0       # 紧急购电价为交易时刻电价的 5 倍
ADJUST_PENALTY = 0.5         # 计划调整偏差按交易时刻电价的 50% 计费
PLAN_TARGET_SOC = 6000.0     # 逐日滚动计划的经济性日末目标储电量
EPS = 1e-7                   # 数值判定容差

# 结果文件清单（供支撑包与验收读取）
RESULT_FILES = [
    "result1.xlsx", "result2.xlsx", "result3.xlsx",
    "result4-2.xlsx", "result4-3.xlsx",
]
