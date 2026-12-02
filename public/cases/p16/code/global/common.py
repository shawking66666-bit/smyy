"""公共数据层：题源读取、标签构造、特征口径、外部数据与结果写出。"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from case_config import ATTACH_DIRS, RESULT_DIR, attachment_path, prepare_outputs

MISSING_TOKENS = {"\\N", "", "nan", "None", "-", "NULL", "null"}
SEED = 42
ANALYSIS_YEAR = 2023

CAT_COLS = [
    "sex", "nation", "marriage", "edu_level", "politic", "c_aac009",
    "c_aac011", "type", "military_status", "is_disability", "is_elder",
    "is_living_alone", "live_status", "religion", "region4", "major2", "prof1",
]
NUM_COLS = ["age", "grad_year", "years_since_grad", "birth_year"]
FEATURE_COLS = NUM_COLS + CAT_COLS

EDU_LABEL = {"10": "研究生", "20": "本科", "30": "专科", "31": "大学专科", "21": "大学本科", "90": "其他"}
SEX_LABEL = {"1": "男", "2": "女"}
MARRIAGE_LABEL = {"10": "未婚", "20": "已婚", "30": "丧偶", "40": "离婚"}
NATION_LABEL = {"1": "汉族", "15": "土家族", "97": "其他"}

DISCIPLINE_SECTOR = {
    "01": "P", "02": "J", "03": "S", "04": "P", "05": "R", "06": "R",
    "07": "M", "08": "C", "09": "A", "10": "Q", "11": "S", "12": "L",
    "13": "R", "99": "",
}


def _clean(df: pd.DataFrame) -> pd.DataFrame:
    return df.replace(list(MISSING_TOKENS), np.nan)


def _as_str(series: pd.Series) -> pd.Series:
    return series.where(series.notna(), "NA").astype(str).str.strip()


def load_tables():
    """读取四张表；数据集三级表头取第2行代码，预测集两级表头取第1行代码。"""
    source = attachment_path("附件1 数据-C题.xlsx")
    raw = pd.read_excel(source, sheet_name="数据集", header=None, dtype=object)
    codes = [str(v).strip() for v in raw.iloc[1].tolist()]
    train = raw.iloc[3:].copy()
    train.columns = codes
    train = _clean(train).reset_index(drop=True)

    praw = pd.read_excel(source, sheet_name="预测集", header=None, dtype=object)
    pcodes = [str(v).strip() for v in praw.iloc[0].tolist()]
    pred = praw.iloc[2:].copy()
    pred.columns = pcodes
    pred = _clean(pred).reset_index(drop=True)

    notes = pd.read_excel(source, sheet_name="字段注释", dtype=object)
    industries = pd.read_excel(source, sheet_name="行业代码", dtype=object)
    return train, pred, notes, industries


def make_label(train: pd.DataFrame) -> np.ndarray:
    """标签口径：有失业注销时间 c_acc028 视为已就业(1)，缺失标记视为仍失业(0)。"""
    cancelled = train["c_acc028"].notna()
    return cancelled.astype(int).to_numpy()


def build_features(frame: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame(index=frame.index)
    age = pd.to_numeric(frame["age"], errors="coerce")
    out["age"] = age.where(age.between(16, 70), np.nan)

    grad = pd.to_datetime(frame["c_aac181"], errors="coerce")
    gy = grad.dt.year.astype("float")
    gy = gy.where(gy.between(1950, ANALYSIS_YEAR), np.nan)
    out["grad_year"] = gy
    out["years_since_grad"] = (ANALYSIS_YEAR - gy).clip(0, 60)

    birth = pd.to_datetime(frame["birthday"], errors="coerce").dt.year.astype("float")
    out["birth_year"] = birth.where(birth.between(1940, 2010), np.nan)

    for col in ["sex", "nation", "marriage", "edu_level", "politic", "c_aac009",
                "c_aac011", "type", "military_status", "is_disability", "is_elder",
                "is_living_alone", "live_status", "religion"]:
        out[col] = _as_str(frame[col])

    out["region4"] = _as_str(frame["c_aab299"]).str[:4]
    out["major2"] = _as_str(frame["c_aac182"]).str[:2]
    out["prof1"] = _as_str(frame["profession"]).str.split(",").str[0].str[:3]

    for col in NUM_COLS:
        out[col] = out[col].fillna(out[col].median())
    return out[FEATURE_COLS]


def major_to_sector(frame: pd.DataFrame) -> pd.Series:
    code = _as_str(frame["c_aac182"]).str[:2]
    return code.map(DISCIPLINE_SECTOR).fillna("")


def load_external():
    base = Path(__file__).resolve().parent / "外部数据"
    macro = pd.read_csv(base / "宜昌宏观2023.csv", dtype={"数值": float})
    wage = pd.read_csv(base / "湖北行业平均工资2023.csv", dtype={"行业门类": str})
    mapping = pd.read_csv(base / "学科门类行业映射.csv", dtype={"专业代码前2位": str})
    fairs = pd.read_csv(base / "宜昌招聘公告2023.csv")
    return {"macro": macro, "wage": wage, "mapping": mapping, "fairs": fairs}


def external_wage_feature(frame: pd.DataFrame, wage: pd.DataFrame) -> pd.Series:
    """按专业学科门类映射行业后取湖北省2023年行业平均工资；未映射取全省平均。"""
    sector = major_to_sector(frame)
    table = wage.set_index("行业门类")["平均工资_元"]
    overall = float(np.mean(wage["平均工资_元"]))
    return sector.map(table).fillna(overall).astype(float)


def cramers_v(x: pd.Series, y: pd.Series) -> float:
    table = pd.crosstab(x, y)
    if table.size == 0 or table.shape[0] < 2 or table.shape[1] < 2:
        return 0.0
    obs = table.to_numpy(dtype=float)
    exp = np.outer(obs.sum(axis=1), obs.sum(axis=0)) / obs.sum()
    with np.errstate(divide="ignore", invalid="ignore"):
        chi2 = np.where(exp > 0, (obs - exp) ** 2 / exp, 0.0).sum()
    n = obs.sum()
    phi2 = chi2 / n
    r, k = table.shape
    phi2corr = max(0.0, phi2 - (k - 1) * (r - 1) / max(n - 1, 1))
    rcorr = r - (r - 1) ** 2 / max(n - 1, 1)
    kcorr = k - (k - 1) ** 2 / max(n - 1, 1)
    denom = min(kcorr - 1, rcorr - 1)
    return float(np.sqrt(phi2corr / denom)) if denom > 0 else 0.0


def select_features(X: pd.DataFrame, y: np.ndarray, k: int = 10) -> list[str]:
    scores = {}
    for col in X.columns:
        if pd.api.types.is_numeric_dtype(X[col]):
            a = X[col].to_numpy(dtype=float)
            if np.std(a) == 0:
                scores[col] = 0.0
            else:
                scores[col] = abs(float(np.corrcoef(a, y)[0, 1]))
        else:
            scores[col] = cramers_v(X[col], pd.Series(y, index=X.index))
    ranked = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))
    return [name for name, _ in ranked[:k]]


def write_json(obj, filename: str) -> Path:
    prepare_outputs()
    path = RESULT_DIR / filename
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def write_csv(df: pd.DataFrame, filename: str) -> Path:
    prepare_outputs()
    path = RESULT_DIR / filename
    df.to_csv(path, index=False, encoding="utf-8-sig")
    return path


def metrics_from(y_true, y_pred) -> dict:
    yt = np.asarray(y_true, dtype=int)
    yp = np.asarray(y_pred, dtype=int)
    tp = int(((yt == 1) & (yp == 1)).sum())
    tn = int(((yt == 0) & (yp == 0)).sum())
    fp = int(((yt == 0) & (yp == 1)).sum())
    fn = int(((yt == 1) & (yp == 0)).sum())
    acc = (tp + tn) / len(yt)
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {
        "accuracy": float(acc), "precision": float(precision),
        "recall": float(recall), "f1": float(f1),
        "tp": tp, "tn": tn, "fp": fp, "fn": fn, "n": int(len(yt)),
    }
