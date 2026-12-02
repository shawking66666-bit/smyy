# 代码助手（升级版）

数学建模案例代码助手：按 S3 形态（公共数据模块 + 逐问入口）编写或修改案例代码，代码必须能在 smyy 代码页沙箱里运行成功才算合格。支持在同一对话里多轮修订。

**定位**：独立于「数学建模解答助手」存在，不修改它的任何文件；但产出形态与它 S3 阶段一致，便于配合——数学建模解答助手做分析/选模/派发，本助手专注把代码写对、写到能在沙箱跑通。

## 代码产物形态

固定在会话工作区 `artifacts/<case_id>/code/`：

```
code/
├── src/
│   ├── code1_data_prep.py        # 公共数据整理模块（唯一）
│   ├── run_q01_具体任务.py        # 每问独立入口
│   └── ...
├── spec.json                     # code_architecture: shared-data-per-question-v1
├── quality_contract.json
├── README_RUN.md
├── expected_outputs.json
└── selftest/ {selftest,audit,check_package}.json
```

## 对话方式

直接聊天。贴报错、回答澄清、提修改意见、回传沙箱运行结果。总控按需派发或续用后台子智能体。

例如：先说「第二问读取 CSV 报错，帮我修」，看到改动后继续说「读取修复保留，导出列名沿用原来的」。

## 定义

- [总控](AGENTS.md)：理解意图、调度、交付；S3 形态与沙箱验收口径写在这里。
- [代码诊断与修改智能体](subagents/代码诊断与修改智能体.md)：读写代码、定位根因。
- [code-0-理解需求与定位](skills/code-0-理解需求与定位/SKILL.md)
- [code-1-诊断与修改](skills/code-1-诊断与修改/SKILL.md)
- [code-2-审查与交付](skills/code-2-审查与交付/SKILL.md)

## 部署到本地 AgentHub

1. 复制整个目录到工作区（目录名即 Agent 名）：

```powershell
Copy-Item -Recurse -Force `
  "E:\company_project\gitlab-migration\smyy\agent\代码助手-升级版" `
  "E:\company_project\agent-workspace\agents\"
```

2. 重启 8080（文件型智能体在装配期扫描注册）。

3. 在 AgentHub 对话里找到「代码助手-升级版」使用。配对使用方式：让数学建模解答助手完成 S1/S2 分析后，把题面、附件清单、`case_id`、已选模型注入代码助手，由它产出 S3 代码。

## 验收闭环

1. 代码助手产出代码到 `artifacts/<case_id>/code/`
2. 用户把代码放到 smyy 代码页（或由后续上传流程转入 `public/cases/<protoId>/code/`）
3. 在 smyy 代码页点运行
4. 跑通 → 完成；报错 → 把日志贴回代码助手，继续修订

## 已知边界

- 不主动运行解题代码，不伪造运行结果。静态自检只做 L0/L1 与逐问覆盖。
- **缺少自动桥梁**：代码产物落在会话产物 `artifacts/<case_id>/code/`，而沙箱运行的代码在案例库 `public/cases/<protoId>/code/global|problemN/<原名>.py`。两者之间没有自动搬运脚本。要真正跑通，需人工/脚本把会话代码按题分组、改名、上传进案例库。这是本助手当前最大的缺口。
- 调试阶段建议在对话页选个人模型凭证，避免占用公司额度。
