"""一键复跑：依次计算四问结果并冻结到 output/。"""
from __future__ import annotations

import json

import q1
import q2
import q3
import q4
import common


def main():
    q1.main()
    q2.main()
    q3.main()
    q4.main()
    merged = {}
    for key in ("q1", "q2", "q3", "q4"):
        path = common.result_dir() / (key + ".json")
        merged[key] = json.loads(path.read_text(encoding="utf-8"))
    common.write_json("results.json", merged)
    print("四问计算完成，结果见 case_config.RESULT_DIR")


if __name__ == "__main__":
    main()
