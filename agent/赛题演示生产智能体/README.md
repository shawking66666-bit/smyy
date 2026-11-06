# 赛题演示生产智能体 · Agent 包

把 `case-fivefolders` skill 工程化为一个**可独立调度、可注册到平台**的内容生产智能体（开发文档 v2.8，随包收录见 [docs/开发文档_v2.8.md](docs/开发文档_v2.8.md)）。输入题号 `pX`、由平台注入的 `slug`/`N`/题源，输出成套演示内容。与数模演易平台的定位区分见开发文档 §2。

> **交付范围（2026-11-03 裁剪）**：交付面只有 **animation（动画）** 与 **replay（复现）**。`guide / result` 不再产出；`code` 降级为数据通道中间物，落 `__build__/_stage/code/`，仍负责实算与 `data.json` 溯源，但不占交付面。

## 三层根与隔离模型（产物管理核心）

| 层 | 路径 | 写入方 | 是否进版本库 |
| --- | --- | --- | --- |
| **Agent 代码层** | `Agent/`（本目录） | 维护者 | 是（含本 README） |
| **运行态层** | `runtimes/{agentId}/{sessionId}/<pX>/` | 智能体运行时（`__build__` 构建区 → finalize 交付树） | **否**（`.gitignore` 屏蔽） |
| **外部交付层** | `public/cases/<pX>/`（外部 smyy 仓库） | 平台 publish 步骤 | 否（在外部仓库） |

- 生成阶段**只写** `R/<pX>/__build__/<folder>/`（交付面 `animation/` `replay/`）；中间物一律进 `R/<pX>/__build__/_stage/`（含 `_stage/code/` 实算脚本）。
- `finalize` 走 staging→校验→同盘原子 rename→删 `__build__`，可重入；中途失败交付树保持原状、`__build__` 保留可重试。落盘后顶层为 `animation/`、`replay/` 与 `_stage/`（中间物，非交付内容）。
- `runtimes/` 是隔离工作区，已加入 `.gitignore`（仅保留 `.gitkeep` 占位）。**交付树永不进本仓库**——它由 finalize 产生在运行态，由平台 publish 外推到外部仓库。

## 目录结构

```
Agent/
├─ AGENTS.md              # 平台文件型 agent 定义（frontmatter tags + 操作规范）← 注册入口
├─ manifest.json          # 机器可读注册契约（解析 §11.1），含 I-O / 隔离 / 知识包 / 工具 / 审核门 / 发布
├─ knowledge/             # 领域知识包（静态挂载真相源）
│  ├─ references/         #   spec.md / agent-io-spec.md / selfcheck.json / asset_baseline.json
│  └─ assets/             #   在用：animation-shell / replay-shell / p5-components.css / animation-interactions.js+.css；中间物：code-skeleton；已下线（vendored 快照保留）：guide/result-shell
├─ tools/                 # 智能体调用工具（vendored + 改进）
│  ├─ scaffold.py         #   init/finalize/clean/status/archive/publish/baseline（职责限 R 内）
│  └─ verify.py           #   §9 验收；--selfcheck 消费 selfcheck.json；--selftest 故障注入
├─ skills/                # 平台技能层（接入脚手架时经 SMYY_SKILLS_DIR 物化）
│  ├─ spec-0-规范与契约/       #   规范加载入口（SKILL.md，指向 knowledge/ 真相源）
│  ├─ spec-1-内容生成规范/     #   生成纪律：数据先行 / 模板 verbatim / 三通道 / 深度门禁 / replay 形态
│  └─ spec-2-构建验收与交接/   #   scaffold+verify 同源副本（scripts/）、requirements.txt、【TASK_RESULT】交接协议
├─ run/
│  └─ run_agent.py        # 流水线编排器 / 门禁执行器（入参校验→init→data.json 门禁→verify→finalize→publish）
├─ subagents/
│  └─ 二次校验智能体.md    # 审核门初审定义（§7.7 语义正确性抽检）
├─ docs/
│  ├─ 快速上手.md          # 接收人从零跑通一套交付物的入口
│  └─ 开发文档_v2.8.md     # 开发文档随包收录（§4/§5/§7.4/§7.7 等章节引用的权威依据）
├─ runtimes/              # 隔离工作区（gitignore；本地默认 R 落点）
├─ README.md  SYNC.md  CHANGELOG.md  .gitignore
```

## 如何注册到平台

本包是平台兼容的 **file-based agent**：把 `Agent/`（或其中内容）放到平台运行态的工作区：

```
{workspace-root}/agents/赛题演示生产智能体/
```

`FileSystemAgentLoader` 会扫描该目录、用目录名派生稳定 UUID、解析 `AGENTS.md` 的 `tags:` frontmatter 完成注册。`knowledge/`、`tools/`、`subagents/` 随目录一并挂载，无需额外配置。注册后 `slug`/`N`/`PROBLEM_SOURCE` 由平台调度层在创建任务时注入。

## 如何运行（本地 / 平台内）

```bash
# 1) 建隔离区 + 生成内容（生成由 agent 读 AGENTS.md 完成，落 R/<pX>/__build__）
python run/run_agent.py --pX p6 --slug sem-ad-optimization --N 17 \
    --source "problems/2026/E题"

# 2) 仅跑验收（不 finalize）
python tools/verify.py --root runtimes/<agentId>/<sessionId> --pX p6 --phase build --selfcheck

# 3) 事务性落盘
python tools/scaffold.py finalize p6 --root runtimes/<agentId>/<sessionId>

# 4) 发布外推（仅平台发布步骤；本地可 --no-git 演练）
python tools/scaffold.py publish p6 --root runtimes/<agentId>/<sessionId> --dest public/cases [--no-git]
```

- 不传 `--root` 时，`run_agent.py` 默认把 `R` 落到 `Agent/runtimes/{agentId}/{sessionId}/`，本地即可演练隔离模型。
- 生产环境 `--root` 由平台注入运行态根，绝不默认写 `public/cases`（避免越界，见 scaffold.resolve_root）。

## 验收与自检

- `python tools/verify.py --selftest`：故障注入 + 幂等自测，确认 finalize 事务性。
- `python tools/verify.py --root R --pX pX --phase build --selfcheck`：§9 自动验收 + 打印 `selfcheck.json` 审核门勾稽清单（auto 项 verify 已覆盖，manual/semi 项交审核门 sign-off）。
- `python tools/scaffold.py baseline`：重算 `asset_baseline.json`（模板字节变更后）。

## 文件规范与脚手架接入

**平台消费文件**（`FileSystemAgentLoader` 按目录挂载，清单与 `manifest.json.registration` 对应）：

| 文件/目录 | 平台用途 | 改动约束 |
| --- | --- | --- |
| `AGENTS.md` | agent 定义入口（frontmatter `tags:` + 正文操作规范） | 可改，改后重新注册生效 |
| `knowledge/references/` | spec.md（唯一真相源）/ agent-io-spec.md / selfcheck.json / asset_baseline.json | spec 与 baseline 不可直接改 |
| `knowledge/assets/` | 四 shell 模板 + p5-components.css + animation-interactions.js/.css + code-skeleton.py | 不可直接改（哈希门禁） |
| `tools/`、`run/`、`subagents/` | 门禁、编排、审核门定义 | 谨慎改，改后跑 `verify.py --selftest` |
| `skills/` | 平台技能入口（spec-0/1/2）与可执行脚本副本 | `SKILL.md` 可改；`spec-2/scripts` 为 `tools/` 双源副本，改 `tools/` 后须按 `SYNC.md` 双写 |

**不可改清单**：`knowledge/assets/*.html`、`knowledge/references/spec.md`、`asset_baseline.json`。
模板确需更新时：改 skill 侧真相源 → 按 `SYNC.md` 重新 vendored → `python tools/scaffold.py baseline`
重算基线 → `verify.py --selfcheck` 确认全绿。目录名即 agent 身份（`UUID.nameUUIDFromBytes(dir_name)`），不得改名。

**分发与打包**：

```bash
python tools/package.py                 # 产出 ../dist/赛题演示生产智能体_v<version>.zip
python tools/package.py --out <path>    # 指定输出路径
```

打包自动排除 `runtimes/`、`__pycache__/`、`.git`、`dist/`，含清单校验与 zip 完整性自检。
接收人从 [docs/快速上手.md](docs/快速上手.md) 开始；许可条款见 `LICENSE`。

## 版本与变更

版本号见 `manifest.json`（`version: 2.9.0`，与开发文档 v2.8 对齐；小版本记录包内演进——`.1` 为交付范围裁剪，`.8.3` 为复现包形态改造，`.9.0` 为内容密度与交互深度门禁）。变更记录见 `CHANGELOG.md`（与维护者侧方案脉络的关联仅记录于该文件，包外文档不随包分发）。
