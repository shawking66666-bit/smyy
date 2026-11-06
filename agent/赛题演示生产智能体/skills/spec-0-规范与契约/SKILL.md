---
name: spec-0-规范与契约
description: 赛题演示生产智能体的规范加载入口。定义内容制作规范（spec.md）、I/O 契约（agent-io-spec.md）、自检清单（selfcheck.json）与模板哈希基线（asset_baseline.json）的唯一真相源位置、运行时路径发现规则与加载顺序。开始任何 pX 任务的第一步必须加载本 Skill 并通读规范。
---

# spec-0-规范与契约

本 Skill 是规范层**入口**，不含脚本。规范正文以包内 `knowledge/` 为**唯一真相源**，本 Skill 不复制正文，只定义加载方式。

## 一、真相源清单（按加载顺序）

| 顺序 | 文件 | 作用 | 加载要求 |
| --- | --- | --- | --- |
| 1 | `knowledge/references/spec.md` | 内容制作规范（唯一真相源）：交付面范围、数字纪律、各文件夹自检清单、§9 验收 | 任务开始**通读**一次；单文件夹生成前重读对应章节 |
| 2 | `knowledge/references/agent-io-spec.md` | I/O 契约：输入（PROBLEM_SOURCE / RESULTS_SOURCE）、输出（R/<pX>/ 交付树）、命名（slug/N）、RUN 导入模式（§2.5） | 建隔离区前读；路径与命名以此为准 |
| 3 | `knowledge/references/selfcheck.json` | 自检清单：`auto=true` 项由 verify.py 实测，`auto=false/semi` 项为审核门人工勾稽清单 | finalize 前逐项核对 |
| 4 | `knowledge/references/asset_baseline.json` | 模板 SHA-256 基线 | 只读；与 verify.py 的模板哈希比对联动，不可手改 |

## 二、运行时路径发现

真相源文件的位置按以下顺序定位，找到即用，不反复探测：

1. **平台运行时**：智能体定义区 `agents/<agent目录名>/knowledge/references/`（用文件工具 glob/read 读取；shell 不依赖此区）。
2. **本地演练**：包根 `Agent/knowledge/references/`（相对包根直接读）。

`agents/<agent目录名>` 即本智能体被挂载的目录名；不得假设具体盘符或绝对路径，一律以本轮文件工具实测为准。

## 三、加载纪律

- 规范正文**不得改写**：`knowledge/` 下任何文件都是只读真相源，发现问题按 README「文件规范」章节的模板更新流程处理，禁止在会话内就地修改。
- 本 Skill 与 `spec-1-内容生成规范`（生成纪律）、`spec-2-构建验收与交接`（工具与交接）配套：先读本 Skill，再按工作流加载其余两个。
