#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一键复跑入口：依次执行问题一和问题二。

用法（在本文件所在目录）：
    python run_all.py

两步共享同一份路径配置与 results.json；q2 在 q1 写出的缺陷明细上继续计算六绳安全分。
依赖：Python 3.10+，仅标准库；不需要 pandas / numpy / scipy。
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import case_config as cfg
import q1
import q2


def main():
    """跑完两问并打印结果文件位置。"""
    q1.main()
    q2.main()
    print("全部完成：结果目录 %s" % cfg.RESULT_DIR)
    print("关键文件：results.json、result1.csv、result2.csv、defect_regions.csv")


if __name__ == "__main__":
    main()
