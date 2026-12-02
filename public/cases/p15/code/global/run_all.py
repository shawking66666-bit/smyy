# -*- coding: utf-8 -*-
"""一键复跑：依次执行四问并把结果合并为 results.json。

运行：python -B run_all.py
输出：output/result1.csv ~ result4.csv、timetable.csv、results.json
"""
import json
import time

import common as cm
import q1
import q2
import q3
import q4


def collect():
    """按依赖顺序运行四问。"""
    started = time.time()
    one = q1.run()
    two = q2.run(one)
    three = q3.run(one, two)
    four = q4.run(one, three)
    three["coverage_before_pct"] = round(three["before"]["coverage"] * 100, 2)
    three["coverage_after_pct"] = round(three["after"]["coverage"] * 100, 2)
    three["overall_before_display"] = round(three["before"]["overall"], 4)
    three["overall_after_display"] = round(three["after"]["overall"], 4)
    return {
        "meta": {
            "title": "华中杯十七届 B 题 校园共享单车的调度与维护",
            "language": "zh-CN",
            "runtime_s": round(time.time() - started, 3),
            "python": "3.10+ 标准库",
        },
        "q1": one, "q2": two, "q3": three, "q4": four,
    }


def main():
    """入口：写盘并打印摘要。"""
    payload = collect()
    target = cm.save_json("results.json", payload)
    print("PASS 结果已写入", target)
    print("总量", payload["q1"]["fleet"]["point"], "辆")
    print("高峰", payload["q2"]["peak_interval"], "缺口", payload["q2"]["unmet_before"], "辆")
    print("布局调整", payload["q3"]["delta_overall"], "最优出发", payload["q4"]["best"]["start"])
    return payload


if __name__ == "__main__":
    main()
