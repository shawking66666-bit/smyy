"""一键复跑入口：四问全部求解，输出 results.json 与四份明细表。

运行：python -B run_all.py
依赖：Python 3.10+ 标准库；附件为 GB18030 编码 CSV。
"""

from __future__ import annotations

import platform
import time

import common as C
import q1
import q2
import q3
import q4


def main():
    started = time.time()
    C.CFG.prepare_outputs()
    bank, queries = C.load_all()

    result_q1 = q1.analyse(bank)
    result_q2 = q2.analyse(bank)
    result_q3 = q3.analyse(bank)
    result_q4 = q4.analyse(bank, queries)

    elapsed = time.time() - started
    output = {
        "meta": {
            "title": "第十五届华中杯 B 题 小学数学应用题相似性度量及难度评估",
            "source": "附件1.csv 示例题库 100 题；附件2.csv 待评估 10 题",
            "bank_size": len(bank), "query_size": len(queries),
            "runtime_s": round(elapsed, 3),
            "python": platform.python_version(),
            "deps": "标准库；CSV 以 GB18030 解码",
            "seed": "无随机源；所有计算确定性",
        },
        "q1": result_q1, "q2": result_q2, "q3": result_q3, "q4": result_q4,
        "headline": {
            "pairs": result_q1["matrix"]["pairs"],
            "gap": result_q1["by_method"]["combined"]["gap"],
            "best_gap_method": result_q1["best_gap_method"],
            "hard_easy_gap": result_q2["anchor"]["gap"],
            "n_subclusters": result_q3["n_subclusters"],
            "n_isolated": len(result_q3["isolated"]),
            "n_nomatch": len(result_q4["no_match"]),
            "q001_best": result_q4["detail"]["Q001"]["best"],
        },
    }
    C.write_json(C.CFG.RESULT_DIR / "results.json", output)
    print("完成 %.2fs｜相似对 %d｜区分度 %.4f｜难度差 %.2f｜子簇 %d｜无匹配 %d"
          % (elapsed, result_q1["matrix"]["pairs"],
             result_q1["by_method"]["combined"]["gap"],
             result_q2["anchor"]["gap"], result_q3["n_subclusters"],
             len(result_q4["no_match"])))


if __name__ == "__main__":
    main()
