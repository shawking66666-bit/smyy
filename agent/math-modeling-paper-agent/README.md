# 数模论文工程助手

项目组内部使用的数模论文工程 Agent。输入赛题 PDF 与附件，产出可运行求解代码、数据、图表、论文与一致性校验报告。论文中的每个数字必须来自题面引文、附件数据或代码实出。

本 Agent 独立于 `数学建模解答助手`，不面向参赛用户，不并入用户版工作流。

## 目录

```text
math-modeling-paper-agent/
├── AGENTS.md
├── README.md
├── manifest.json
├── requirements.txt
├── .gitignore
└── skills/
    └── mm-6-论文工程核心/
        ├── SKILL.md
        ├── skill.yaml
        ├── agent/
        ├── references/
        ├── scripts/
        ├── assets/
        └── tests/
```

## 快速开始

```bash
cd agent/math-modeling-paper-agent

python skills/mm-6-论文工程核心/scripts/mm_agent.py doctor

python skills/mm-6-论文工程核心/scripts/mm_agent.py init \
  --run artifacts/26C --problem-id 26C --title "题目标题" \
  --pdf "题目/C题.pdf" --attachment "题目/附件/附件1.xlsx" \
  --mode host

python skills/mm-6-论文工程核心/scripts/mm_agent.py prompt --run artifacts/26C --step parse
python skills/mm-6-论文工程核心/scripts/mm_agent.py commit --run artifacts/26C --step parse
python skills/mm-6-论文工程核心/scripts/mm_agent.py gate --run artifacts/26C --number 1 --approve --note "确认通过"
```

后续按 `prompt → 写产物 → commit → gate` 推进，直到 `audit` 完成。

## 产物

```text
<RUN>/
├── 解析/
├── 代码/            # 含 .runlogs/
├── 数据/            # 含 manifest.json
├── 图表/
├── 论文/            # paper.md、paper.pdf、paper_print.pdf、paper.html、trace、manifest
├── 校验报告/        # validation.json、audit.json、pdf_status.json 等
└── .state/
```

两个 PDF 版本：

- `论文/paper.pdf`：电子版，摘要页起排，页码从 1 开始。
- `论文/paper_print.pdf`：打印版，前置承诺书与编号专用页，摘要页为第 1 页。

## 依赖

- Python >= 3.10
- 必需：PyYAML、openpyxl
- 可选：PyMuPDF、python-docx、matplotlib
- PDF 打印：Microsoft Edge 或 Chrome

缺少可选能力时先运行 `doctor` 查看状态，不用未经验证的导出结果冒充完成。

## 人工闸门

五个闸门都必须由成员明确批准。智能体不得代签，也不得因超时、会话中断或“看起来没问题”自动通过。驳回后回到原步骤重做，并记录理由。

## 测试

```bash
cd skills/mm-6-论文工程核心
python -m unittest discover -s tests
```

## 部署

将本目录放在 `{workspace-root}/agents/math-modeling-paper-agent/`。平台注入题源与运行目录后，按 `AGENTS.md` 的步骤推进。当前入口为 CLI host 模式，平台端口适配说明见 `skills/mm-6-论文工程核心/references/scaffold-handoff.md`。
