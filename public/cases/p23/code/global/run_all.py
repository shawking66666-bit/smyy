"""一键复跑四问：python run_all.py。

结果统一写入 case_config.py 指定的 output/ 目录；每个问题同时保留自己的
results_qN.json，便于单独核对。results.json 是页面和验收的唯一数字源。
"""

import sys

import case_config as cfg
import common as C
import q1
import q2
import q3
import q4


def main():
    cfg.prepare_outputs()
    documents = {
        "meta": {
            "title": "第十五届华中杯 A 题 新型镇静药物临床实验疗效分析与预测",
            "source": "附件1.xls 胃镜项目全数据",
            "sample_size": len(C.read_rows()),
            "seed": 20231123,
            "solver": "纯 Python 标准库 + xlrd 读取旧版 xls",
        },
        "q1": q1.solve(),
        "q2": q2.solve(),
        "q3": q3.solve(),
        "q4": q4.solve(),
    }
    for number, name in enumerate(("q1", "q2", "q3", "q4"), 1):
        C.dump_json(C.RESULT_DIR / f"results_{name}.json", documents[name])
    C.dump_json(C.RESULT_DIR / "results.json", documents)
    print("results:", C.RESULT_DIR / "results.json")
    print("q1 AUC:", {k: round(v["auc"], 4) for k, v in documents["q1"]["models"].items()})
    print("q2 significant adjusted:", documents["q2"]["summary"]["n_adjusted_significant"])
    print("q3 3min RMSE:", round(documents["q3"]["targets"]["诱导后3min"]["metrics"]["rmse"], 4))
    print("q4 significant factors:", documents["q4"]["significant_factors"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
