# -*- coding: utf-8 -*-
"""一键复跑全案例：python run_all.py 依序执行问题一、问题二。

执行顺序不可换：问题二的检索重排要用问题一训练的逻辑回归。
两问的结果都落在 代码/output/：
  result1.csv                    逐对重复概率（问题一交付明细）
  result2.csv                    全部目标问题 top-10（问题二交付明细）
  result2_有重复目标top10.csv    已知有重复的目标问题 top-10 与记账
  results.json                   全量数字（页面与验算的唯一数据源）
"""

import q1
import q2


def main():
    ctx = q1.main()
    q2.main(ctx)


if __name__ == "__main__":
    main()
