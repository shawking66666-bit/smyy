---
name: preview-0 产物交接协议
description: 定义封面调度的 TASK_RESULT 交接格式。
---

# 封面产物交接

每轮最终响应只输出一个 `【TASK_RESULT】` YAML 块。

```yaml
【TASK_RESULT】
status: COMPLETED
case_id: herb-drying
artifacts:
  - candidates/herb-drying/Preview.webp
  - candidates/herb-drying/case-cover.png
missing_artifacts: []
summary: 封面已生成并通过检查
```

路径以本会话可下载产物目录为起点。只登记本轮真实生成且验收通过的文件。题意不足或运行环境缺少必要能力时用 `BLOCKED`。生成、导出或验收失败时用 `FAILED`。两种情况下均使用空的 `artifacts`，在 `missing_artifacts` 和 `summary` 中说明缺失及原因。
