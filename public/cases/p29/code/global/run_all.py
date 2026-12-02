"""一键复跑入口：依次求解三问并合并冻结结果。

运行：python run_all.py
输出：output/q1.json、q2.json、q3.json、results.json、result1.csv 至 result3.csv
"""

from pathlib import Path

import q1
import q2
import q3
import common as cm


def merge_payloads(parts):
    """按固定键顺序合并各问结果，避免复跑时字段顺序漂移。"""
    merged = {"schema": "c16-fiber-curve-reconstruction-v1"}
    merged.update(parts)
    return merged


def main():
    first = q1.main()
    second = q2.main()
    third = q3.main()
    merged = merge_payloads({
        "q1": first["q1"],
        "q2": second["q2"],
        "q3": third["q3"],
    })
    path = cm.write_json("results.json", merged)
    print("ALL OK  results -> %s" % path)
    return merged


if __name__ == "__main__":
    main()
