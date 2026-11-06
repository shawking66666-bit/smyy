import pandas as pd
import numpy as np

# ─────────────────────────────────────────────────────────────
# 沙箱路径约定（原代码写死 E:\Desktop\... 本机绝对路径，已统一改造）
#   输入：data/<原始附件>         ← 平台把赛题数据装进 data/
#   产物：output/<问号>/<文件>     ← 跑完存到平台，下一步运行会自动装回来
#   相对路径在任何机器、任何环境下都成立，不需要再改代码。
# ─────────────────────────────────────────────────────────────
import os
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
OUT_DIR = "output/2"
os.makedirs(OUT_DIR, exist_ok=True)

# ============================================================
# 1. 读取附件2
# ============================================================
file2 = "data/附件2.xlsx"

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
output_file = "output/2/附件2_预处理后.xlsx"

with pd.ExcelWriter(output_file, engine="openpyxl") as writer:
    load_df.to_excel(writer, sheet_name="小区负载电量", index=False)
    pv_df.to_excel(writer, sheet_name="光伏发电量", index=False)

print(f"\n预处理完成，已保存到：{output_file}")
print(f"小区负载电量工作表：{load_df.shape[0]} 行 × {load_df.shape[1]} 列")
print(f"光伏发电量工作表：{pv_df.shape[0]} 行 × {pv_df.shape[1]} 列")