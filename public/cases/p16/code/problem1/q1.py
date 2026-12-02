"""问题一：就业状态标注与群体特征分析。"""
from __future__ import annotations

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from case_config import RESULT_DIR
from common import (
    EDU_LABEL, MARRIAGE_LABEL, NATION_LABEL, SEX_LABEL,
    load_external, load_tables, make_label, write_csv, write_json,
)


def _cn_font():
    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "SimSun"]
    plt.rcParams["axes.unicode_minus"] = False


def _group_table(data: pd.DataFrame, col: str, label: str, order=None) -> pd.DataFrame:
    g = data.groupby(col, dropna=False)["y"].agg(["size", "sum"])
    g["就业"] = g["sum"]
    g["失业"] = g["size"] - g["sum"]
    g["就业率"] = g["就业"] / g["size"]
    g = g.reset_index().rename(columns={col: label, "size": "合计", "sum": "就业数"})
    g = g[[label, "合计", "就业", "失业", "就业率"]]
    #分组键缺失时显式记作“未知”，避免 to_dict 写出 NaN 这种非法 JSON 数值
    g[label] = g[label].fillna("未知").astype(str)
    if order is not None:
        g[label] = pd.Categorical(g[label], categories=[*order, "未知"], ordered=True)
        g = g.sort_values(label)
    return g.reset_index(drop=True)


def _save_bar(df: pd.DataFrame, category: str, filename: str, title: str, horizontal=False):
    _cn_font()
    fig, ax = plt.subplots(figsize=(8, 4.6))
    values = df["就业率"].to_numpy(dtype=float) * 100
    cats = df[category].astype(str).tolist()
    if horizontal:
        ax.barh(cats, values, color="#12a594")
        ax.set_xlabel("就业率（%）")
        ax.invert_yaxis()
    else:
        ax.bar(range(len(cats)), values, color="#12a594")
        ax.set_ylabel("就业率（%）")
        ax.set_xticks(range(len(cats)))
        ax.set_xticklabels(cats, rotation=25, ha="right")
    ax.set_title(title)
    ax.set_ylim(0, 100)
    ax.grid(axis="x" if horizontal else "y", alpha=0.25)
    for i, v in enumerate(values):
        if horizontal:
            ax.text(v + 1.2, i, f"{v:.1f}", va="center", fontsize=9)
        else:
            ax.text(i, v + 1.2, f"{v:.1f}", ha="center", fontsize=9)
    fig.tight_layout()
    if horizontal:
        fig.subplots_adjust(left=0.28)
    fig.savefig(RESULT_DIR / filename, dpi=180)
    plt.close(fig)


def run():
    train, pred, notes, industries = load_tables()
    external = load_external()
    y = make_label(train)
    data = train.copy()
    data["y"] = y

    status = pd.DataFrame({"就业失业状态": ["就业", "失业"], "数量": [int(y.sum()), int((1 - y).sum())]})
    write_csv(status, "q1_status_counts.csv")

    age_bins = [20, 25, 30, 35, 40, 45, 50, 55, 65]
    age_labels = ["21-25", "26-30", "31-35", "36-40", "41-45", "46-50", "51-55", "56-63"]
    data["年龄段"] = pd.cut(pd.to_numeric(data["age"], errors="coerce"), bins=age_bins, right=True, labels=age_labels)
    by_age = _group_table(data, "年龄段", "年龄段", age_labels)
    by_sex = _group_table(data, "sex", "性别", ["1", "2"])
    by_sex["性别"] = by_sex["性别"].map(SEX_LABEL).fillna("未知")
    by_edu = _group_table(data, "edu_level", "学历代码", ["10", "20", "30", "31", "21", "90"])
    by_edu["学历"] = by_edu["学历代码"].map(EDU_LABEL).fillna("其他")
    by_marriage = _group_table(data, "marriage", "婚姻代码", ["10", "20", "30", "40"])
    by_marriage["婚姻"] = by_marriage["婚姻代码"].map(MARRIAGE_LABEL).fillna("未知")
    by_nation = _group_table(data, "nation", "民族代码", ["1", "15", "97"])
    by_nation["民族"] = by_nation["民族代码"].map(NATION_LABEL).fillna("未知")

    code2 = data["c_aac182"].where(data["c_aac182"].notna(), "NA").astype(str).str[:2]
    disc = code2.map({"01": "哲学", "02": "经济学", "03": "法学", "04": "教育学", "05": "文学",
                      "06": "历史学", "07": "理学", "08": "工学", "09": "农学", "10": "医学",
                      "11": "军事学", "12": "管理学", "13": "艺术学"}).fillna("未识别/其他")
    data["专业门类"] = disc
    by_major = _group_table(data, "专业门类", "专业门类")
    by_major = by_major[by_major["合计"] >= 20].sort_values("就业率", ascending=False)

    wage = external["wage"]
    sector_name = dict(zip(wage["行业门类"], wage["行业名称"]))
    sector_name["Z"] = "其他/未分类"
    data["行业门类"] = data["b_aab022"].where(data["b_aab022"].notna(), "Z").astype(str).str[:1]
    data["行业名称"] = data["行业门类"].map(sector_name).fillna("其他/未分类")
    by_sector = _group_table(data, "行业名称", "行业名称")
    by_sector = by_sector.sort_values("合计", ascending=False)

    for df, name in [(by_age, "q1_by_age.csv"), (by_sex, "q1_by_sex.csv"),
                     (by_edu, "q1_by_edu.csv"), (by_major, "q1_by_major.csv"),
                     (by_sector, "q1_by_sector.csv"), (by_marriage, "q1_by_marriage.csv")]:
        write_csv(df, name)

    _save_bar(by_age, "年龄段", "q1_age_rate.png", "不同年龄段就业率")
    _save_bar(by_edu, "学历", "q1_edu_rate.png", "不同学历就业率")
    _save_bar(by_sector.head(12), "行业名称", "q1_sector_rate.png", "主要行业门类就业率", horizontal=True)
    _save_bar(by_major.head(10), "专业门类", "q1_major_rate.png", "主要专业门类就业率", horizontal=True)

    result = {
        "n_total": int(len(data)),
        "n_employed": int(y.sum()),
        "n_unemployed": int((1 - y).sum()),
        "employment_rate": float(y.mean()),
        "label_rule": "c_acc028（失业注销时间）非\\N→就业(1)，否则失业(0)",
        "by_age": by_age.to_dict("records"),
        "by_sex": by_sex.to_dict("records"),
        "by_edu": by_edu.to_dict("records"),
        "by_major": by_major.to_dict("records"),
        "by_sector": by_sector.to_dict("records"),
    }
    write_json(result, "q1_results.json")
    return result
