# -*- coding: utf-8 -*-
"""公共层：附件读取、字段对齐、特征工程、模型与评价口径。

三问共用这一层：附件1（神经外科）与附件2（急诊危重）共 1158 条训练记录，
附件3 为 20 条待预测记录。训练表 63 列，测试表 59 列；训练第 2..59 列
与测试第 0..57 列逐列对齐，训练第 60 列（病情相关不良事件）对应测试
末列“是否发生不良事件”（附件3 中留空待填）。任何结果数字只在此处定义口径。
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

import case_config as cfg

SEED = 20261201
RESULT_DIR = cfg.RESULT_DIR
ATTACH1 = cfg.attachment_path("附件1：神经外科患者转运数据.xls")
ATTACH2 = cfg.attachment_path("附件2：急诊危重患者转运数据.xls")
ATTACH3 = cfg.attachment_path("附件3：模型测试数据.xls")

# 训练附件 0..62 列语义名（题面说明 + 表头逐列核对）
RAW_NAMES = [
    "date", "case_id", "age", "history", "time_out", "time_back",
    "P_pre", "R_pre", "BP_pre", "SpO2_pre", "T_pre", "GCS_pre", "pain",
    "consciousness", "rass", "sedation", "sed_drug", "restraint", "airway",
    "tube_depth", "ventilation", "fio2", "oxygen", "vasoactive", "vaso_drug",
    "tube_I", "tube_II", "tube_III", "venous_access", "needle", "patency",
    "administration", "exam_items", "glucose", "doctor_yn", "nurse_yn",
    "escort_yn", "doctor_grade", "nurse_grade", "communication", "equipment",
    "emergency_drug", "other_supplies", "clinical_problem", "expect_min",
    "P_trans", "R_trans", "BP_trans", "SpO2_trans", "T_trans", "GCS_trans",
    "deterioration", "P_post", "R_post", "BP_post", "SpO2_post", "T_post",
    "GCS_post", "handover_items", "handover_report", "condition_event",
    "technical_event", "complication",
]
NUMERIC_BASE = [
    "age", "P_pre", "R_pre", "BP_sys_pre", "BP_dia_pre", "MAP_pre",
    "SpO2_pre", "T_pre", "GCS_pre", "pain", "glucose", "duration_min",
    "expect_min", "exam_n", "equipment_n", "history_n",
]
ORDINAL_BASE = [
    "consciousness", "rass", "sedation", "restraint", "airway", "ventilation",
    "fio2", "oxygen", "vasoactive", "vaso_drug", "tube_I", "tube_II",
    "tube_III", "venous_n", "needle", "patency", "administration",
    "doctor_grade", "nurse_grade", "communication", "clinical_problem",
]
CATEGORICAL_BASE = ["history_top", "exam_top", "equipment_top"]
TRANS_NUMERIC = ["P_trans", "R_trans", "BP_sys_trans", "BP_dia_trans",
                 "MAP_trans", "SpO2_trans", "T_trans", "GCS_trans"]
DELTA_NUMERIC = ["dP", "dR", "dMAP", "dSpO2", "dGCS"]

# 面向读者的中文标签（论文/指导书/动画共用）
FEATURE_LABELS = {
    "age": "年龄", "history_n": "既往史条目数", "history_top": "主要既往史",
    "duration_min": "转运时长", "expect_min": "预计转运时间等级",
    "P_pre": "转运前脉搏", "R_pre": "转运前呼吸", "MAP_pre": "转运前平均动脉压",
    "SpO2_pre": "转运前血氧", "T_pre": "转运前体温", "GCS_pre": "转运前GCS",
    "BP_sys_pre": "转运前收缩压", "BP_dia_pre": "转运前舒张压",
    "BP_sys_trans": "转运中收缩压", "BP_dia_trans": "转运中舒张压",
    "pain": "疼痛评分", "glucose": "血糖", "consciousness": "意识等级",
    "rass": "RASS镇静评分", "sedation": "药物镇静", "restraint": "身体约束",
    "airway": "人工气道", "ventilation": "机械通气", "fio2": "吸入氧浓度",
    "oxygen": "氧疗方式", "vasoactive": "血管活性药", "vaso_drug": "使用血管活性药",
    "tube_I": "Ⅰ类管道",
    "tube_II": "Ⅱ类管道", "tube_III": "Ⅲ类管道", "venous_n": "静脉通路数",
    "patency": "静脉通路通畅", "administration": "给药方式",
    "doctor_grade": "转运医师职称", "nurse_grade": "转运护士职称",
    "communication": "转运沟通对象", "equipment_n": "随行设备数",
    "equipment_top": "主要随行设备", "emergency_drug": "备用急救药",
    "other_supplies": "其他用物", "clinical_problem": "主要临床问题",
    "exam_n": "检查项目数", "exam_top": "主要检查项目",
    "P_trans": "转运中脉搏", "R_trans": "转运中呼吸", "MAP_trans": "转运中平均动脉压",
    "SpO2_trans": "转运中血氧", "T_trans": "转运中体温", "GCS_trans": "转运中GCS",
    "dP": "脉搏变化", "dR": "呼吸变化", "dMAP": "平均动脉压变化",
    "dSpO2": "血氧变化", "dGCS": "GCS变化", "deterioration": "病情变化",
}


# ---------------------------------------------------------------- 数据读取
def _sheet_rows(path, sheet_name=0):
    df = pd.read_excel(path, sheet_name=sheet_name, header=None)
    if isinstance(df, dict):
        df = next(iter(df.values()))
    if df.shape[1] < 63:
        raise ValueError("附件列数不足：%s" % path)
    out = df.iloc[5:, :63].copy()
    out.columns = RAW_NAMES
    return out[out["case_id"].notna()].reset_index(drop=True)


def load_raw():
    """返回 (训练大表, 训练来源标签, 测试原始表) 及样本量体检信息。"""
    a1 = _sheet_rows(ATTACH1)
    a2 = pd.concat([_sheet_rows(ATTACH2, s) for s in pd.ExcelFile(ATTACH2).sheet_names],
                   ignore_index=True)
    test = pd.read_excel(ATTACH3, header=None)
    test = test.iloc[5:, :59].copy()
    test.columns = RAW_NAMES[2:61]  # 训练第2..60列与测试第0..58列逐列对齐
    test = test[test["age"].notna()].reset_index(drop=True)
    train = pd.concat([a1.assign(source="神经外科"), a2.assign(source="急诊危重")],
                      ignore_index=True)
    info = {"n1": int(len(a1)), "n2": int(len(a2)), "n_train": int(len(train)),
            "n_test": int(len(test)), "n1_doc": 866, "n2_doc": 292,
            "sheets2": pd.ExcelFile(ATTACH2).sheet_names}
    return train, test, info


# ---------------------------------------------------------------- 解析工具
def first_codes(value):
    """把 '1，2，3' / '1 2' / '0无' / 数值 统一解析成整数码列表。"""
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return []
    s = str(value).strip()
    if not s or s.lower() in ("nan", "none", "不祥", "不详"):
        return []
    nums = re.findall(r"(?<!\d)\d+(?!\d)", s)
    return [int(x) for x in nums]


def first_code(value, default=np.nan):
    codes = first_codes(value)
    return codes[0] if codes else default


def parse_bp(value):
    s = str(value)
    m = re.search(r"(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)", s)
    if m:
        return float(m.group(1)), float(m.group(2))
    return np.nan, np.nan


def parse_time(value):
    m = re.search(r"(\d{1,2}):(\d{2})", str(value))
    if not m:
        return np.nan
    return int(m.group(1)) * 60 + int(m.group(2))


def duration(out_time, back_time):
    a, b = parse_time(out_time), parse_time(back_time)
    if np.isnan(a) or np.isnan(b):
        return np.nan
    return float((b - a) % (24 * 60))


def checked(value):
    return 1.0 if "√" in str(value) or str(value).strip() in ("1", "1.0") else 0.0


def to_num(value):
    try:
        v = float(str(value).replace(",", "."))
        return v if np.isfinite(v) else np.nan
    except (TypeError, ValueError):
        return np.nan


# ---------------------------------------------------------------- 特征工程
def build_features(raw):
    """把训练或测试原始列转成统一特征表；不使用任何结局列。"""
    n = len(raw)
    f = pd.DataFrame(index=range(n))
    f["age"] = raw["age"].map(to_num)
    hist = raw["history"].fillna("").astype(str)
    f["history_n"] = hist.map(lambda s: 0 if s.strip() in ("无", "不祥", "", "nan") else len(re.findall(r"[^，,、;；]+", s)))
    f["history_top"] = hist.map(lambda s: next((t for t in ("高血压", "糖尿病", "冠心病", "脑出血", "脑梗", "脑外伤") if t in s), "其他/不详"))
    f["duration_min"] = [duration(a, b) for a, b in zip(raw["time_out"], raw["time_back"])]
    for src, dst in [("P_pre", "P_pre"), ("R_pre", "R_pre"), ("SpO2_pre", "SpO2_pre"),
                     ("T_pre", "T_pre"), ("GCS_pre", "GCS_pre")]:
        f[dst] = raw[src].map(to_num)
    for src, dst in [("BP_pre", "pre"), ("BP_trans", "trans")]:
        sysv, diav = zip(*[parse_bp(v) for v in raw[src]])
        f["BP_sys_" + dst] = sysv
        f["BP_dia_" + dst] = diav
        f["MAP_" + dst] = [s / 3 + 2 * d / 3 if np.isfinite(s) and np.isfinite(d) else np.nan
                           for s, d in zip(sysv, diav)]
    f["pain"] = raw["pain"].map(to_num)
    f["glucose"] = raw["glucose"].map(to_num)
    f["expect_min"] = raw["expect_min"].map(first_code)
    for col in ("consciousness", "rass", "airway", "ventilation", "fio2", "oxygen",
                "vasoactive", "vaso_drug", "tube_I", "tube_II", "tube_III",
                "needle", "patency", "administration", "doctor_grade", "nurse_grade",
                "communication", "clinical_problem"):
        f[col] = raw[col].map(first_code)
    f["sedation"] = raw["sedation"].map(first_code)
    f["restraint"] = raw["restraint"].map(first_code)
    f["venous_n"] = raw["venous_access"].map(lambda v: len(first_codes(v)))
    f["exam_n"] = raw["exam_items"].map(lambda v: len(first_codes(v)))
    f["exam_top"] = raw["exam_items"].map(lambda v: first_code(v, 0))
    f["equipment_n"] = raw["equipment"].map(lambda v: len(first_codes(v)))
    f["equipment_top"] = raw["equipment"].map(lambda v: first_code(v, 0))
    f["emergency_drug"] = raw["emergency_drug"].map(lambda v: 0.0 if first_code(v, 0) == 0 else 1.0)
    f["other_supplies"] = raw["other_supplies"].map(first_code)
    for src, dst in [("P_trans", "P_trans"), ("R_trans", "R_trans"),
                     ("SpO2_trans", "SpO2_trans"), ("T_trans", "T_trans"),
                     ("GCS_trans", "GCS_trans")]:
        f[dst] = raw[src].map(to_num)
    for a, b, dst in [("P_pre", "P_trans", "dP"), ("R_pre", "R_trans", "dR"),
                      ("SpO2_pre", "SpO2_trans", "dSpO2"), ("GCS_pre", "GCS_trans", "dGCS")]:
        f[dst] = f[b] - f[a]
    f["dMAP"] = f["MAP_trans"] - f["MAP_pre"]
    f["deterioration"] = raw["deterioration"].map(first_code)
    # 缺失率过高的自由文本列（插管深度、镇静药名、急救药名）不作数值特征
    for c in f.columns:
        if c not in CAT_COLUMNS:
            f[c] = pd.to_numeric(f[c], errors="coerce")
    for c in ("exam_top", "equipment_top"):
        f[c] = f[c].map(lambda v: "缺失" if pd.isna(v) else str(int(v)))
    return f


PRE_FEATURES = [c for c in (NUMERIC_BASE + ORDINAL_BASE + CATEGORICAL_BASE)
                if c not in ("doctor_yn",)]
TRANS_FEATURES = TRANS_NUMERIC + DELTA_NUMERIC + ["deterioration"]
FEATURE_SETS = {
    "q1": PRE_FEATURES,
    "q2": PRE_FEATURES + TRANS_FEATURES,
}
# 测试表没有 outcomes，也不含训练表中的医生/护士勾选项；统一使用 q2 交集
FEATURE_SETS["q3"] = [c for c in FEATURE_SETS["q2"] if c in PRE_FEATURES + TRANS_FEATURES]


def labels(raw):
    """病情变化 y1 与不良事件 y2。多事件编码 '7.8' 视为有两个事件。"""
    y1 = pd.to_numeric(raw["deterioration"].map(first_code), errors="coerce").to_numpy()
    def event(v):
        codes = first_codes(v)
        return int(any(c > 0 for c in codes))
    y2 = (raw["condition_event"].map(event) | raw["technical_event"].map(event)).astype(int).to_numpy()
    return y1, y2


CAT_COLUMNS = set(CATEGORICAL_BASE) | {"history_top"}


def make_pipeline(estimator, columns):
    numeric = [c for c in columns if c not in CAT_COLUMNS]
    categorical = [c for c in columns if c in CAT_COLUMNS]
    pre = ColumnTransformer([
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")),
                          ("sc", StandardScaler())]), numeric),
        ("cat", Pipeline([("imp", SimpleImputer(strategy="constant", fill_value="缺失")),
                          ("oh", OneHotEncoder(handle_unknown="ignore", sparse_output=False))]),
         categorical),
    ])
    return Pipeline([("pre", pre), ("model", estimator)])


def new_estimator(kind):
    if kind == "logit":
        return LogisticRegression(max_iter=3000, C=1.0, class_weight="balanced",
                                  random_state=SEED)
    if kind == "forest":
        return RandomForestClassifier(n_estimators=240, min_samples_leaf=3,
                                      max_features=0.7, class_weight="balanced_subsample",
                                      random_state=SEED, n_jobs=-1)
    if kind == "gboost":
        return HistGradientBoostingClassifier(max_iter=160, learning_rate=0.06,
                                              max_leaf_nodes=15, l2_regularization=1.0,
                                              random_state=SEED)
    raise ValueError("未知模型：" + kind)


def sk_auc(y, p):
    return float(roc_auc_score(y, p)) if len(set(y)) > 1 else float("nan")


def permutation_importance_by_column(pipe, X, y, columns, repeats=4, seed=SEED):
    """按原始列（而非 one-hot 展开列）置换，返回 AUC 平均下降量。"""
    rng = np.random.default_rng(seed)
    base = sk_auc(y, pipe.predict_proba(X)[:, 1])
    out = {}
    for col in columns:
        drops = []
        for _ in range(repeats):
            Xp = X.copy()
            Xp[col] = rng.permutation(Xp[col].to_numpy())
            drops.append(base - sk_auc(y, pipe.predict_proba(Xp)[:, 1]))
        out[col] = float(np.mean(drops))
    return out, base


def save_json(obj, name):
    RESULT_DIR.mkdir(parents=True, exist_ok=True)
    path = RESULT_DIR / name
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")
    return path
