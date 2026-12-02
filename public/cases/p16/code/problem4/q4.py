"""问题四：面向失业人员的人岗匹配与岗位推荐。"""
from __future__ import annotations

import numpy as np
import pandas as pd

from case_config import RESULT_DIR
from common import DISCIPLINE_SECTOR, load_external, load_tables, make_label, write_csv, write_json

EDU_RANK = {"10": 3, "21": 2, "20": 2, "31": 1, "30": 1, "90": 1}
HIGH_EDU_SECTORS = {"I", "J", "M", "P", "Q", "S"}
PHYSICAL_SECTORS = {"A", "B", "C", "E", "G"}


def score_matrix(unemployed: pd.DataFrame, wage: pd.DataFrame, demand: float) -> pd.DataFrame:
    """每行一个失业人员，每列一个行业门类的匹配分（0~1）。"""
    sectors = wage["行业门类"].tolist() + ["Z"]
    wages = wage.set_index("行业门类")["平均工资_元"].to_dict()
    wages["Z"] = float(np.mean(list(wages.values())))
    lo, hi = min(wages.values()), max(wages.values())

    past = unemployed["b_aab022"].where(unemployed["b_aab022"].notna(), "Z").astype(str).str[:1]
    past = past.where(past.isin(sectors), "Z")
    major = unemployed["c_aac182"].where(unemployed["c_aac182"].notna(), "99").astype(str).str[:2]
    major_sector = major.map(DISCIPLINE_SECTOR).fillna("")
    edu = unemployed["edu_level"].astype(str).map(EDU_RANK).fillna(1)
    age = pd.to_numeric(unemployed["age"], errors="coerce").fillna(31)

    scores = {}
    for sector in sectors:
        ind = np.where(past.to_numpy() == sector, 0.35, 0.0)
        maj = np.where(major_sector.to_numpy() == sector, 0.20, 0.0)
        need = 2 if sector in HIGH_EDU_SECTORS else 1
        edu_fit = np.where(edu.to_numpy() >= need, 0.15, 0.0)
        wage_fit = 0.15 * ((wages[sector] - lo) / (hi - lo))
        age_fit = np.where(sector in PHYSICAL_SECTORS,
                           np.where(age.to_numpy() <= 45, 0.10, 0.02), 0.10)
        demand_fit = 0.05 * min(demand / 10.0, 1.0)
        scores[sector] = ind + maj + edu_fit + wage_fit + age_fit + demand_fit
    return pd.DataFrame(scores, index=unemployed.index)


def run():
    train, pred, _, industries = load_tables()
    external = load_external()
    wage = external["wage"]
    demand = float(external["fairs"]["检索到公告数"].sum())
    y = make_label(train)
    unemployed = train.loc[y == 0].copy()

    scores = score_matrix(unemployed, wage, demand)
    sector_name = dict(zip(wage["行业门类"], wage["行业名称"]))
    sector_name["Z"] = "其他/未分类"
    wage_map = dict(zip(wage["行业门类"], wage["平均工资_元"]))
    wage_map["Z"] = float(np.mean(list(wage_map.values())))

    recs = []
    for pos, (idx, row) in enumerate(scores.iterrows(), start=1):
        top = dict(sorted(row.items(), key=lambda kv: (kv[1], kv[0]), reverse=True)[:3])
        top_codes = list(top.keys())
        person = unemployed.loc[idx]
        rec = {
            "id": person["id"], "people_id": person["people_id"],
            "age": person["age"], "edu_level": person["edu_level"],
            "原行业门类": str(person["b_aab022"])[:1] if pd.notna(person["b_aab022"]) else "Z",
            "专业门类": DISCIPLINE_SECTOR.get(str(person["c_aac182"])[:2], ""),
        }
        for rank, (sector, score) in enumerate(top.items(), start=1):
            rec[f"推荐{rank}_行业门类"] = sector
            rec[f"推荐{rank}_行业"] = sector_name[sector]
            rec[f"推荐{rank}_匹配分"] = float(score)
            rec[f"推荐{rank}_工资参考_元"] = wage_map[sector]
        reason = []
        if rec["原行业门类"] == top_codes[0]:
            reason.append("原行业一致")
        if rec["专业门类"] == top_codes[0]:
            reason.append("专业对应")
        if str(person["edu_level"]) in ("10", "20", "21") and top_codes[0] in HIGH_EDU_SECTORS:
            reason.append("学历达标")
        rec["推荐理由"] = "、".join(reason) if reason else "工资与年龄适配"
        recs.append(rec)
    rec_df = pd.DataFrame(recs)
    write_csv(rec_df, "q4_recommendations.csv")

    top_counts = rec_df["推荐1_行业"].value_counts().rename_axis("行业").reset_index(name="人数")
    write_csv(top_counts, "q4_sector_summary.csv")

    # 基线：一律推荐失业人员中原行业最多的门类
    base_sector = rec_df["原行业门类"].value_counts().idxmax()
    base_scores = scores[base_sector] if base_sector in scores.columns else scores["Z"]
    baseline = pd.DataFrame({
        "策略": ["案例模型（加权匹配）", f"高频基线（一律推荐{base_sector}）"],
        "平均匹配分": [float(scores.max(axis=1).mean()), float(base_scores.mean())],
    })
    write_csv(baseline, "q4_baseline.csv")

    ext_rows = [
        {"变量": "分行业平均工资", "取值": "19个行业门类，50337~173999元/年", "单位": "元/年",
         "来源": "湖北省统计局来信公示（2024-05-28）",
         "链接": "https://tjj.hubei.gov.cn/hdjl/lxgs/202405/t20240528_5218775.shtml", "对应问题": "Q3/Q4"},
        {"变量": "招聘公告月度计数", "取值": f"全年检索到{int(demand)}条公告", "单位": "条",
         "来源": "宜昌市人民政府就业通知公告", "链接": "http://www.yichang.gov.cn/list-62561-0.html", "对应问题": "Q3/Q4"},
        {"变量": "岗位信息表（部分）", "取值": "200余家单位、4824个岗位、2424个见习岗位（页面文字）", "单位": "个",
         "来源": "宜昌市劳动就业管理局《宜昌200余家用人单位最新招聘信息》2023-04-18",
         "链接": "http://www.yichang.gov.cn/content-62561-1050753-1.html",
         "对应问题": "Q4（仅作市场存在性证据；明细为二维码/图片，未结构化，未用于打分）"},
        {"变量": "城镇登记失业人员", "取值": 3.31, "单位": "万人",
         "来源": "宜昌市2023年国民经济和社会发展统计公报",
         "链接": "https://www.yichang.gov.cn/zfxxgk/show.html?id=233339", "对应问题": "Q4（需求侧背景）"},
        {"变量": "行业代码与名称", "取值": f"{len(industries)}条", "单位": "条",
         "来源": "原题附件1·行业代码表", "链接": "支撑材料/02_数据与参考资料/数据附件/附件1 数据-C题.xls", "对应问题": "Q1/Q4"},
    ]
    write_csv(pd.DataFrame(ext_rows), "q4_external_vars.csv")

    result = {
        "n_unemployed": int(len(rec_df)),
        "n_recommendations": int(len(rec_df) * 3),
        "top_sector": rec_df["推荐1_行业"].value_counts().idxmax(),
        "mean_score": float(scores.max(axis=1).mean()),
        "baseline_mean_score": float(base_scores.mean()),
        "score_weights": {"原行业一致": 0.35, "专业对应": 0.20, "学历达标": 0.15,
                          "工资可达性": 0.15, "年龄适配": 0.10, "市场需求代理": 0.05},
        "limitations": "岗位明细为二维码图片，未获得结构化岗位-技能字段；推荐为行业级岗位画像，不是具体企业岗位投递结果。",
    }
    write_json(result, "q4_results.json")
    return result
