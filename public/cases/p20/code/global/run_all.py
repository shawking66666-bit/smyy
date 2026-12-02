# -*- coding: utf-8 -*-
"""一键复跑入口：依次完成三问求解并写出全部结果文件。

用法（在本文件所在目录执行）：
    python run_all.py

输出：output/result1.csv、result2.csv、result3.csv、timetable.csv、results.json。
随机种子固定在 common.py（SEED=20261114），同一输入与依赖版本下结果可复现。
"""
import sys

import q1


if __name__ == "__main__":
    q1.run_all()
    print("一键复跑完成；独立验算请在案例根执行：python 验算/audit.py")
