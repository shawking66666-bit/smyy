# 小问模板教学分析

## 机制说明
所有数字均为教学合成 不代表正式运行结果

{
  "parameter-effect": {
    "compute_id": "quadratic-v1",
    "variable": {
      "id": "x",
      "label": "偏差",
      "unit": "单位",
      "min": -5,
      "max": 5,
      "initial": 2,
      "step": 0.5,
      "precision": 1,
      "source_refs": [
        "analysis"
      ]
    },
    "coefficients": {
      "a": 1,
      "b": 0,
      "c": 0
    },
    "output": {
      "label": "教学平方误差",
      "unit": "平方单位",
      "precision": 2,
      "source_refs": [
        "analysis"
      ]
    }
  },
  "constraint": {
    "compute_id": "interval-v1",
    "variable": {
      "id": "x",
      "label": "偏差",
      "unit": "单位",
      "min": -5,
      "max": 5,
      "initial": 0,
      "step": 1,
      "precision": 1,
      "source_refs": [
        "analysis"
      ]
    },
    "lower": -2,
    "upper": 2,
    "source_refs": [
      "analysis"
    ]
  },
  "compare": {
    "left_label": "基准口径",
    "right_label": "调整口径",
    "metrics": [
      {
        "id": "primary",
        "label": "误差指标",
        "left": 6,
        "right": 4,
        "unit": "单位",
        "precision": 1,
        "criterion": "lower",
        "source_refs": [
          "analysis"
        ],
        "components": [
          {
            "label": "第一项变化",
            "delta": -3,
            "source_refs": [
              "analysis"
            ]
          },
          {
            "label": "第二项变化",
            "delta": 1,
            "source_refs": [
              "analysis"
            ]
          }
        ]
      },
      {
        "id": "secondary",
        "label": "偏差量",
        "left": -2,
        "right": 1,
        "unit": "单位",
        "precision": 1,
        "criterion": "neutral",
        "source_refs": [
          "analysis"
        ]
      }
    ]
  },
  "process": {
    "nodes": [
      {
        "id": "input",
        "label": "观测样本",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "a",
        "label": "处理分支甲",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "b",
        "label": "处理分支乙",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "output",
        "label": "汇总交付",
        "source_refs": [
          "analysis"
        ]
      }
    ],
    "entities": [
      {
        "id": "item1",
        "label": "样本1",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "item2",
        "label": "样本2",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "item3",
        "label": "样本3",
        "source_refs": [
          "analysis"
        ]
      }
    ],
    "initial_index": 0,
    "frames": [
      {
        "label": "输入登记",
        "positions": [
          {
            "entity_id": "item1",
            "node_id": "input"
          },
          {
            "entity_id": "item2",
            "node_id": "input"
          },
          {
            "entity_id": "item3",
            "node_id": "input"
          }
        ],
        "source_refs": [
          "analysis"
        ]
      },
      {
        "label": "对象分流",
        "positions": [
          {
            "entity_id": "item1",
            "node_id": "a"
          },
          {
            "entity_id": "item2",
            "node_id": "b"
          },
          {
            "entity_id": "item3",
            "node_id": "a"
          }
        ],
        "source_refs": [
          "analysis"
        ]
      },
      {
        "label": "合并交付",
        "positions": [
          {
            "entity_id": "item1",
            "node_id": "output"
          },
          {
            "entity_id": "item2",
            "node_id": "output"
          },
          {
            "entity_id": "item3",
            "node_id": "output"
          }
        ],
        "source_refs": [
          "analysis"
        ]
      }
    ]
  },
  "timeline": {
    "initial_index": 0,
    "times": [
      {
        "value": 0,
        "label": "08:00",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "value": 3,
        "label": "11:00",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "value": 8,
        "label": "16:00",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "value": 12,
        "label": "20:00",
        "source_refs": [
          "analysis"
        ]
      }
    ],
    "events": [
      {
        "id": "first",
        "label": "首批观测可见",
        "reveal_index": 0,
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "update",
        "label": "新增观测到达",
        "reveal_index": 2,
        "source_refs": [
          "analysis"
        ]
      }
    ],
    "decisions": [
      {
        "id": "early",
        "label": "首轮预测",
        "start_index": 0,
        "end_index": 1,
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "later",
        "label": "后续调整",
        "start_index": 2,
        "end_index": 3,
        "source_refs": [
          "analysis"
        ]
      }
    ]
  },
  "evidence": {
    "claims": [
      {
        "id": "result",
        "label": "调整是否改善误差仍待验证",
        "status": "pending",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "id": "scope",
        "label": "机制说明只覆盖已声明条件",
        "status": "limited",
        "source_refs": [
          "analysis"
        ]
      }
    ],
    "checks": [
      {
        "label": "实际结果与同口径输入对账",
        "status": "pending",
        "source_refs": [
          "analysis"
        ]
      },
      {
        "label": "边界与单位一致性复核",
        "status": "pending",
        "source_refs": [
          "analysis"
        ]
      }
    ],
    "limitations": [
      "当前为教学合成数据 不能替代正式结果",
      "未执行求解或实际方案效果评价"
    ]
  }
}
