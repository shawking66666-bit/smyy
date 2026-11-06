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
OUT_DIR = "output/4.3"
os.makedirs(OUT_DIR, exist_ok=True)
# ============================================================
# 0. 路径配置
# ============================================================
RESULT_FILE = "output/4.3/result4-3.xlsx"
FILE2 = "output/2/附件2_预处理后.xlsx"
FILE4 = "output/4/附件4_预处理后.xlsx"
T = 144
EMERGENCY_MULT = 5.0
TARGET_DATES = [pd.Timestamp("2025-03-20").date(), pd.Timestamp("2025-06-21").date(),
                pd.Timestamp("2025-09-23").date(), pd.Timestamp("2025-12-21").date()]
# ============================================================
# 1. 读取result4-3.xlsx
# ============================================================
print("读取 result4-3.xlsx ...")
plan_df = pd.read_excel(RESULT_FILE, sheet_name="计划购电量")
adj_df = pd.read_excel(RESULT_FILE, sheet_name="调整购电量")
ch_df = pd.read_excel(RESULT_FILE, sheet_name="充放电量")
em_df = pd.read_excel(RESULT_FILE, sheet_name="紧急购电量")

plan_df["日期"] = pd.to_datetime(plan_df["日期"]).dt.date
adj_df["日期"] = pd.to_datetime(adj_df["日期"]).dt.date
time_cols = [c for c in plan_df.columns if c not in ("日期", "全天购电量", "全天购电费")]
# ============================================================
# 2. 读取附件4电价
# ============================================================
print("读取附件4电价 ...")
price4_df = pd.read_excel(FILE4, sheet_name="Sheet1")
price4_df["日期"] = pd.to_datetime(price4_df["日期"]).dt.date
price_cols = [c for c in price4_df.columns if c != "日期"]
if len(price_cols) == 24:
    price_raw = np.repeat(price4_df[price_cols].values.astype(float), 6, axis=1)
else:
    price_raw = price4_df[price_cols].values.astype(float)
price_by_date = {d: price_raw[i] for i, d in enumerate(price4_df["日期"].values)}

def get_start_time_str(seg_str):
    return seg_str.split("-")[0]

label_to_colidx = {}
for i, lbl in enumerate(time_cols):
    start_str = get_start_time_str(lbl)
    label_to_colidx[start_str] = i

def price_for_label(date, seg_label):
    start_str = get_start_time_str(seg_label)
    arr = price_by_date.get(date)
    if arr is None:
        return np.nan
    idx = label_to_colidx.get(start_str)
    if idx is None:
        return np.nan
    return arr[idx]

em_df["日期_ffill"] = em_df["日期"].ffill()
em_df["日期_ffill"] = pd.to_datetime(em_df["日期_ffill"]).dt.date
em_df["单价"] = em_df.apply(lambda r: price_for_label(r["日期_ffill"], r["购电时间段"]), axis=1)
missing = em_df["单价"].isna().sum()
if missing > 0:
    print(f"警告：{missing} 条紧急购电记录找不到对应电价")
em_df["紧急购电费"] = EMERGENCY_MULT * em_df["单价"] * em_df["购电量"]
# ============================================================
# 3. 2月-12月官方口径费用汇总
# ============================================================
febdec_plan_cost = plan_df["全天购电费"].sum()
febdec_plan_plus_adj = adj_df["全天购电费"].sum()
febdec_adj_cost = febdec_plan_plus_adj - febdec_plan_cost
febdec_em_cost = em_df["紧急购电费"].sum()
febdec_em_kwh = em_df["购电量"].sum()
febdec_total = febdec_plan_cost + febdec_adj_cost + febdec_em_cost
n_days = len(plan_df)

print("\n===== 报告区间（2025.2.1~12.31）费用汇总 =====")
print(f"  计划购电费   : {febdec_plan_cost:>15,.2f} 元 ({febdec_plan_cost/febdec_total*100:.2f}%)")
print(f"  调整偏差费   : {febdec_adj_cost:>15,.2f} 元 ({febdec_adj_cost/febdec_total*100:.2f}%)")
print(f"  紧急购电费   : {febdec_em_cost:>15,.2f} 元 ({febdec_em_cost/febdec_total*100:.2f}%)")
print(f"  ---------------------------------------------")
print(f"  合计         : {febdec_total:>15,.2f} 元")
print(f"  紧急购电量   : {febdec_em_kwh:>15,.2f} kWh")
print(f"  报告天数     : {n_days} 天")
print(f"  全天平均费用 : {febdec_total/n_days:>15,.2f} 元/天")

# ============================================================
# 图1：费用构成
# ============================================================
fig, axes = plt.subplots(1, 2, figsize=(14, 6))
labels = ["计划购电费", "调整偏差费", "紧急购电费"]
values = [febdec_plan_cost, febdec_adj_cost, febdec_em_cost]
colors = ["#4C72B0", "#DD8452", "#C44E52"]

bars = axes[0].bar(labels, values, color=colors)
axes[0].set_title(f"报告区间费用构成（2.1~12.31，共{n_days}天）")
axes[0].set_ylabel("费用（元）")
for bar, v in zip(bars, values):
    axes[0].text(bar.get_x()+bar.get_width()/2, bar.get_height(),
                 f"{v/1e4:.1f}万\n({v/febdec_total*100:.1f}%)", ha="center", va="bottom")

axes[1].pie(values, labels=labels, autopct="%.2f%%", colors=colors,
            wedgeprops={"edgecolor": "white"})
axes[1].set_title("费用占比")
plt.tight_layout()
plt.savefig("output/4.3/问题4-3_图1_费用构成.png", dpi=300)
plt.close()

# ============================================================
# 图2：月度费用分布
# ============================================================
plan_df["月份"] = pd.to_datetime(plan_df["日期"]).map(lambda d: d.month)
adj_df["月份"] = pd.to_datetime(adj_df["日期"]).map(lambda d: d.month)
em_df["月份"] = pd.to_datetime(em_df["日期_ffill"]).map(lambda d: d.month)

monthly_plan = plan_df.groupby("月份")["全天购电费"].sum()
monthly_plan_adj = adj_df.groupby("月份")["全天购电费"].sum()
monthly_adj = monthly_plan_adj - monthly_plan
monthly_em = em_df.groupby("月份")["紧急购电费"].sum().reindex(monthly_plan.index, fill_value=0)

months = monthly_plan.index.tolist()
month_labels = [f"{m}月" for m in months]

plt.figure(figsize=(14, 6))
plt.bar(month_labels, monthly_plan, label="计划购电费", color="#4C72B0")
plt.bar(month_labels, monthly_adj, bottom=monthly_plan, label="调整偏差费", color="#DD8452")
plt.bar(month_labels, monthly_em, bottom=monthly_plan+monthly_adj, label="紧急购电费", color="#C44E52")
plt.ylabel("费用（元）")
plt.title("报告区间月度购电费用分布（2月~12月）")
plt.legend()
plt.tight_layout()
plt.savefig("output/4.3/问题4-3_图2_月度费用分布.png", dpi=300)
plt.close()

print("\n" + "="*70)
print("2月-12月逐月费用明细（元）")
print("="*70)
print(f"{'月份':<6}{'计划购电费':>14}{'调整偏差费':>14}{'紧急购电费':>14}{'当月合计':>14}{'占全年比':>10}")
monthly_total_sum = 0.0
for m in months:
    p = monthly_plan.get(m, 0)
    a = monthly_adj.get(m, 0)
    e = monthly_em.get(m, 0)
    t = p + a + e
    monthly_total_sum += t
    print(f"{m}月{'':<4}{p:>14,.2f}{a:>14,.2f}{e:>14,.2f}{t:>14,.2f}{t/febdec_total*100:>9.2f}%")
print("-"*70)
print(f"{'合计':<6}{monthly_plan.sum():>14,.2f}{monthly_adj.sum():>14,.2f}"
      f"{monthly_em.sum():>14,.2f}{monthly_total_sum:>14,.2f}{'100.00%':>10}")

# 顺带给出费用最高、最低的月份，方便论文里直接引用
max_month = max(months, key=lambda m: monthly_plan.get(m,0)+monthly_adj.get(m,0)+monthly_em.get(m,0))
min_month = min(months, key=lambda m: monthly_plan.get(m,0)+monthly_adj.get(m,0)+monthly_em.get(m,0))
max_val = monthly_plan.get(max_month,0)+monthly_adj.get(max_month,0)+monthly_em.get(max_month,0)
min_val = monthly_plan.get(min_month,0)+monthly_adj.get(min_month,0)+monthly_em.get(min_month,0)
print(f"\n费用最高月份: {max_month}月 ({max_val:,.2f}元)")
print(f"费用最低月份: {min_month}月 ({min_val:,.2f}元)")

# ============================================================
# 4. 提取四个指定日期的明细数据
# ============================================================
def get_day_record(date):
    row_p = plan_df[plan_df["日期"] == date]
    row_a = adj_df[adj_df["日期"] == date]
    if len(row_p) == 0 or len(row_a) == 0:
        return None
    G_plan = row_p[time_cols].values[0].astype(float)
    G_final = row_a[time_cols].values[0].astype(float)
    plan_cost = row_p["全天购电费"].values[0]
    total_cost = row_a["全天购电费"].values[0]
    return {"G_plan": G_plan, "G_final": G_final,
            "plan_cost": plan_cost, "adj_cost": total_cost - plan_cost}

daily_records = {}
for d in TARGET_DATES:
    rec = get_day_record(d)
    if rec is not None:
        daily_records[d] = rec
    else:
        print(f"警告：{d} 不在result4-3.xlsx里，跳过")

# 充放电、储电量按日期从ch_df里取(6段格式，日期列有合并单元格需要ffill)
ch_df["日期_ffill"] = ch_df["日期"].ffill()
ch_df["日期_ffill"] = pd.to_datetime(ch_df["日期_ffill"]).dt.date

def get_charge_record(date):
    sub = ch_df[ch_df["日期_ffill"] == date].reset_index(drop=True)
    if len(sub) == 0:
        return None
    ch_list = sub["充电量"].tolist()
    dis_list = sub["放电量"].tolist()
    seg_labels = sub["时间段"].tolist()
    S_start = sub.loc[0, "储电量"]
    S_end = sub.loc[1, "储电量"] if len(sub) > 1 else np.nan
    return {"ch": ch_list, "dis": dis_list, "seg_labels": seg_labels,
            "S_start": S_start, "S_end": S_end}

def get_emergency_record(date):
    sub = em_df[em_df["日期_ffill"] == date]
    return list(zip(sub["购电时间段"], sub["购电量"], sub["紧急购电费"]))

# ============================================================
# 5. 四个指定日期按表1/表2/表3格式单独打印
# ============================================================
target_slots_labels = ["10:00-10:10", "12:00-12:10", "14:00-14:10",
                        "16:00-16:10", "18:00-18:10", "20:00-20:10"]
slot_idx_map = {lbl: i for i, lbl in enumerate(time_cols)}

for d in TARGET_DATES:
    if d not in daily_records:
        continue
    rec = daily_records[d]
    ch_rec = get_charge_record(d)
    em_rec = get_emergency_record(d)

    print("\n" + "=" * 70)
    print(f"{d}  表1格式：计划购电量 / 调整购电量（指定时段，单位kWh）")
    print("=" * 70)
    print("时间段".ljust(14) + "计划购电量".rjust(12) + "调整购电量".rjust(12))
    for lbl in target_slots_labels:
        i = slot_idx_map.get(lbl)
        if i is None:
            continue
        print(f"{lbl.ljust(14)}{rec['G_plan'][i]:12.2f}{rec['G_final'][i]:12.2f}")
    print(f"\n全天计划购电量: {rec['G_plan'].sum():.2f} kWh   全天计划购电费: {rec['plan_cost']:.2f} 元")
    print(f"全天调整后购电量: {rec['G_final'].sum():.2f} kWh   计划+调整相关费用: "
          f"{rec['plan_cost']+rec['adj_cost']:.2f} 元")

    print(f"\n{d}  表2格式：储能设备充放电量")
    if ch_rec is not None:
        for lbl, c, dd in zip(ch_rec["seg_labels"], ch_rec["ch"], ch_rec["dis"]):
            print(f"  {lbl}: 充电量={c:.2f}, 放电量={dd:.2f}")
        print(f"  0:00储电量={ch_rec['S_start']:.2f} kWh,  24:00储电量={ch_rec['S_end']:.2f} kWh")

    print(f"\n{d}  表3格式：紧急购电时间段与购电量")
    if not em_rec:
        print("  当天无紧急购电")
    else:
        total_em_cost_day = 0.0
        for lbl, amt, cost in em_rec:
            print(f"  {lbl}: {amt:.2f} kWh, 费用={cost:.2f} 元")
            total_em_cost_day += cost
        print(f"  当天紧急购电费合计: {total_em_cost_day:.2f} 元")

seg6_names = ["0-4", "4-8", "8-12", "12-16", "16-20", "20-24"]
# ============================================================
# 图3：四个指定日期购电量对比
# ============================================================
fig, axes = plt.subplots(1, len(TARGET_DATES), figsize=(16, 4), sharey=False)
for col, d in enumerate(TARGET_DATES):
    ax = axes[col]
    if d not in daily_records:
        ax.set_title(f"{d}\n(无数据)")
        continue
    rec = daily_records[d]
    vals_plan = [rec["G_plan"][slot_idx_map[l]] for l in target_slots_labels if l in slot_idx_map]
    vals_final = [rec["G_final"][slot_idx_map[l]] for l in target_slots_labels if l in slot_idx_map]
    x = np.arange(len(target_slots_labels))
    w = 0.35
    ax.bar(x - w/2, vals_plan, w, label="计划", color="#4C72B0")
    ax.bar(x + w/2, vals_final, w, label="调整", color="#DD8452")
    ax.set_xticks(x)
    ax.set_xticklabels([l.split("-")[0] for l in target_slots_labels], rotation=45, fontsize=8)
    ax.set_title(str(d), fontsize=11)
    if col == 0:
        ax.set_ylabel("购电量（kWh）")
    ax.legend(fontsize=8)

plt.suptitle("问题4-3：4个指定日期计划/调整购电量对比", fontsize=13)
plt.tight_layout()
plt.savefig("output/4.3/问题4-3_图3_指定日期购电量对比.png", dpi=200, bbox_inches="tight")
plt.close()
# ============================================================
# 6. 合并版Excel：四个日期的表1/2/3各自合并成一张横向对比表
# ============================================================
def export_consolidated_tables_43(out_file="output/4.3/问题4-3_论文指定日期汇总表.xlsx"):
    date_labels = [d.strftime("%Y-%m-%d") for d in TARGET_DATES]

    # 表1
    rows1 = []
    for lbl in target_slots_labels:
        i = slot_idx_map.get(lbl)
        row = {"时间段": lbl}
        for d, dl in zip(TARGET_DATES, date_labels):
            if d in daily_records:
                rec = daily_records[d]
                row[f"{dl}_计划购电量"] = round(float(rec["G_plan"][i]), 2)
                row[f"{dl}_调整购电量"] = round(float(rec["G_final"][i]), 2)
            else:
                row[f"{dl}_计划购电量"] = None
                row[f"{dl}_调整购电量"] = None
        rows1.append(row)
    row_total = {"时间段": "全天购电量(kWh)"}
    row_cost = {"时间段": "全天购电费(元)"}
    for d, dl in zip(TARGET_DATES, date_labels):
        if d in daily_records:
            rec = daily_records[d]
            row_total[f"{dl}_计划购电量"] = round(float(rec["G_plan"].sum()), 2)
            row_total[f"{dl}_调整购电量"] = round(float(rec["G_final"].sum()), 2)
            row_cost[f"{dl}_计划购电量"] = round(rec["plan_cost"], 2)
            row_cost[f"{dl}_调整购电量"] = round(rec["plan_cost"]+rec["adj_cost"], 2)
        else:
            row_total[f"{dl}_计划购电量"]=None; row_total[f"{dl}_调整购电量"]=None
            row_cost[f"{dl}_计划购电量"]=None; row_cost[f"{dl}_调整购电量"]=None
    rows1 += [row_total, row_cost]
    table1 = pd.DataFrame(rows1)

    # 表2
    rows2 = []
    for seg_name in seg6_names:
        row = {"时间段": seg_name}
        for d, dl in zip(TARGET_DATES, date_labels):
            ch_rec = get_charge_record(d)
            if ch_rec is not None and seg_name in ch_rec["seg_labels"]:
                k = ch_rec["seg_labels"].index(seg_name)
                row[f"{dl}_充电量"] = round(float(ch_rec["ch"][k]), 2)
                row[f"{dl}_放电量"] = round(float(ch_rec["dis"][k]), 2)
            else:
                row[f"{dl}_充电量"] = None; row[f"{dl}_放电量"] = None
        rows2.append(row)
    row_s0 = {"时间段": "0:00储电量(kWh)"}
    row_s24 = {"时间段": "24:00储电量(kWh)"}
    for d, dl in zip(TARGET_DATES, date_labels):
        ch_rec = get_charge_record(d)
        if ch_rec is not None:
            row_s0[f"{dl}_充电量"] = round(ch_rec["S_start"], 2); row_s0[f"{dl}_放电量"] = None
            row_s24[f"{dl}_充电量"] = round(ch_rec["S_end"], 2); row_s24[f"{dl}_放电量"] = None
        else:
            row_s0[f"{dl}_充电量"]=None; row_s0[f"{dl}_放电量"]=None
            row_s24[f"{dl}_充电量"]=None; row_s24[f"{dl}_放电量"]=None
    rows2 += [row_s0, row_s24]
    table2 = pd.DataFrame(rows2)

    # 表3
    per_date_segs = {}
    max_len = 0
    for d in TARGET_DATES:
        segs = get_emergency_record(d)
        per_date_segs[d] = segs
        max_len = max(max_len, len(segs), 1)
    rows3 = []
    for r in range(max_len):
        row = {}
        for d, dl in zip(TARGET_DATES, date_labels):
            segs = per_date_segs[d]
            if r < len(segs):
                row[f"{dl}_时间段"] = segs[r][0]
                row[f"{dl}_购电量"] = round(float(segs[r][1]), 2)
                row[f"{dl}_费用"] = round(float(segs[r][2]), 2)
            elif r == 0 and len(segs) == 0:
                row[f"{dl}_时间段"] = "无紧急购电"
                row[f"{dl}_购电量"] = 0.0
                row[f"{dl}_费用"] = 0.0
            else:
                row[f"{dl}_时间段"] = None; row[f"{dl}_购电量"] = None; row[f"{dl}_费用"] = None
        rows3.append(row)
    table3 = pd.DataFrame(rows3)

    with pd.ExcelWriter(out_file, engine="openpyxl") as writer:
        table1.to_excel(writer, sheet_name="表1_计划与调整购电量", index=False)
        table2.to_excel(writer, sheet_name="表2_储能充放电量", index=False)
        table3.to_excel(writer, sheet_name="表3_紧急购电", index=False)
    print(f"\n合并表格已保存到: {out_file}")

export_consolidated_tables_43()

print("\n===== 全部图表与表格已生成 =====")
print("问题4-3_图1_费用构成.png")
print("问题4-3_图2_月度费用分布.png")
print("问题4-3_图3_指定日期对比.png")
print("问题4-3_论文指定日期汇总表.xlsx")