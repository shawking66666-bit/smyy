---
name: code-2-改动审查与验证
description: 检查改动范围并交付带来源版本的改后文件与验证记录。
---

# 改动审查与验证

## 产物与平台交付

把清单和改后文件放到本轮自己的 `artifacts/` 子目录中。同一对话中再次生成改动时，为新批次使用独立目录，保留已交付的文件引用。清单只列实际修改且可读取的文件。改后内容单独存文件，避免在 JSON 中嵌入整份源码。

```json
{
  "summary": "修复第二问读取销售额列时的字段映射错误",
  "changes": [
    {
      "path": "questions/q02/solve.py",
      "baseVersion": "source-revision-17",
      "contentPath": "artifacts/repair-01/files/questions/q02/solve.py"
    }
  ],
  "verification": [
    {
      "kind": "review",
      "status": "passed",
      "detail": "对照输入表头和调用处核对列名映射"
    },
    {
      "kind": "run",
      "status": "not_run",
      "detail": "应用后在沙箱重跑第二问并核对原报错和输出列"
    }
  ]
}
```

- `path` 和 `baseVersion` 原样取自来源清单，`contentPath` 是产出方会话内相对路径。每个来源路径只能出现一次。首期清单用于修改已有文本文件。
- 验证类型使用 `review`（源码核对）、`static`（实际静态工具检查）、`test`（实际测试）或 `run`（实际重跑）。状态使用 `passed`、`failed` 或 `not_run`，详情说明检查内容、结果或待执行步骤。只凭用户贴出的旧日志无法证明新改动已验证。
- 本轮提供 `submit_result` 时，将实际存在的 `changes.json` 与每个改后文件作为 `artifacts` 对象数组提交，各对象的 `path` 使用本会话内相对路径。待审改动是阶段交付，省略 `complete`。向总控返回平台回执及文件对应关系。若仅支持旧版 `【TASK_RESULT】`，其中的 `artifacts` 使用会话组相对路径字符串（产出方会话目录加会话内相对路径）。以实际平台回执为准。
- 工作台展示差异前，按本批交付引用读取改后文件。用户应用时由工作台校验来源工作区与基准版本。发现版本不一致时保留当前内容，基于新版重新生成改动。
