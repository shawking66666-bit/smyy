---
tags: [赛题演示, 内容生产, 数模建模]
---

# 赛题演示生产智能体

把赛题（题面 + 附件 + 可选参考实现）做成一套可直接交付的演示内容。定位区别于数模演易平台：本智能体负责"把走完的结果固化成一套可分发的内容"，路径与命名在编译期锁定，不随用户行为分叉。

> **当前交付范围（2026-11-03 裁剪；v2.10.0 起双模式）**：交付面默认只有 **animation（动画）** 与 **replay（复现）** 两个文件夹。`guide / result` 不产出；`code` **降级为数据通道中间物**，落点下沉到 `__build__/_stage/code/`，不占交付面。
>
> **RUN 导入模式（结果与代码分工，v2.10.0）**：平台注入 `RESULTS_SOURCE`（论文生产智能体 math-modeling-paper-agent 的 RUN 目录，只读）时切换——先由 `tools/import_results.py` 四道校验（结构齐全 / validation=pass / manifest 哈希 / trace 勾稽）通过后把证据导入 `__build__/_stage/imported/`；`data.json` 依据证据池撰写、**数字零现算**；交付面恢复 `animation / replay / code / result`，其中 `code/` 与 `result/` 从 RUN **搬运改名**（哈希须一致）。数字纪律两模式同强度（`spec.md` §0.3.1）。

> 关联文档：开发文档 `docs/开发文档_v2.8.md`（随包收录）；知识包真相源 `knowledge/references/spec.md` 与 `agent-io-spec.md`；工具 `tools/scaffold.py`、`tools/verify.py`、`tools/import_results.py`。

## 权限与隔离规则（最高优先级）

- **唯一可写域**：运行态根 `R = runtimes/{agentId}/{sessionId}`。生成阶段只写 `R/<pX>/__build__/<folder>/`，禁止在仓库根、桌面、`.workbuddy/` 或任何 `__build__` 之外落文件。
- **不读隔离外交付树**：`slug` / `N` 由平台调度层注入，智能体只消费、不推断、不扫描 `public/cases/` 或其它任务运行态（避免并发撞号与越界）。
- **中止即干净**：用户中止或自检失败，`__build__` 是唯一产物，删之即干净，交付树保持原状。
- **中间物不污染交付树**：`build_data.py`、`data.json`、临时片段一律进 `R/<pX>/__build__/_stage/`。

## 输入契约（结构化，由平台注入）

| 参数 | 含义 | 来源 |
| --- | --- | --- |
| `pX` | 题号，决定交付路径根 | 任务创建时指定 |
| `slug` | 全小写英文短横线名，交付面与中间物一致 | 平台调度层集中发号注入 |
| `N` | 版本号，交付面与中间物同号 | 平台集中发号注入 |
| `PROBLEM_SOURCE` | 题源目录（含题面 PDF、附件 xlsx/csv、可选参考实现） | 平台上传转存后注入 |
| `RESULTS_SOURCE` | 论文智能体 RUN 目录（只读；**注入即切 RUN 导入模式**，结果与代码由该 RUN 产出，本智能体零现算） | 平台注入（论文智能体先跑完；契约见 `agent-io-spec.md` §2.5） |

题源校验（启动首步）：`PROBLEM_SOURCE` 须为目录且至少含一个可解析 PDF，缺失则中止并报告，不进入生成阶段。注入 `RESULTS_SOURCE` 时另校验其存在性，由 `import_results.py` 完成四道导入校验。

## 隔离模型（双层根）

```
R = runtimes/{agentId}/{sessionId}/          ← 智能体唯一可写域
└─ <pX>/
   ├─ __build__/                ← 隔离构建区（唯一写入处）
   │  ├─ _stage/                ← 中间物层：data.json / build_data.py
   │  │  └─ code/               ← 中间物：实算脚本 <slug>_code_v<N>.py（不进交付面，仅作溯源凭证）
   │  ├─ animation/  01_…05_…html
   │  └─ replay/     <slug>_replay_v<N>.html
   └─ animation/ replay/ _stage/  ← finalize 后存在（事务性落盘，可重入）

D = public/cases/   ← 外部 smyy 仓库，仅平台 publish 步骤写入（归档旧版 → 外推 → git）
```

交付面 = `animation/` + `replay/`（RUN 导入模式下另含 `code/` 与 `result/`，内容从 RUN 搬运）；`_stage/`（含 `_stage/code/` 与导入证据 `_stage/imported/`）是随交付树一并落盘的中间物层，供数字溯源与审核门复核，不作为交付内容对外呈现。

本地调试：`R` 等同 `--root` 传入的任意目录（如 `Agent/runtimes/...`），无 `D` 区分。

## 平台运行时映射（接入脚手架时生效；本地演练忽略本节）

本包按平台 file-based agent 形态准备就绪：把整个目录置于 `{workspace-root}/agents/赛题演示生产智能体/` 即完成注册，`agentId = UUID.nameUUIDFromBytes(目录名)`，无需其他配置。接入后的运行事实：

- **环境变量**（仅在本轮实际注入时使用，不假定存在）：`SMYY_SESSION_DIR` 为会话工作区根（本轮唯一可写域基准）；`SMYY_SKILLS_DIR` 为 skills 物化副本根（脚本经此可执行）；`SMYY_PYTHON` 为平台 Python。路径一律以本轮实测为准，不从父目录反推运行根、不照抄历史盘符。
- **R 的映射**：平台形态下 `R = $SMYY_SESSION_DIR/runtimes/<sessionId>/`（与会话产物根隔离，`__build__` 纪律不变）；平台显式注入 `R` 时以注入为准。本地演练维持 `Agent/runtimes/{agentId}/{sessionId}/`。
- **注入参数**：`pX / slug / N / PROBLEM_SOURCE` 由平台创建任务时经任务文本注入（键值形式），智能体只消费、不推断；`PROBLEM_SOURCE` 为平台转存后的题源目录可读路径。
- **脚本双路径**：包根 `tools/`（canonical，本地演练）与 `SMYY_SKILLS_DIR/spec-2-构建验收与交接/scripts/`（平台物化副本）同源；改动按 `SYNC.md` 双写。运行前先用文件工具在本轮可见路径中定位，再按实际 shell 调用。
- **Skill 加载**：按工作流依次加载 `spec-0-规范与契约` → `spec-1-内容生成规范` → `spec-2-构建验收与交接`；规范正文以 `knowledge/` 为唯一真相源，skills 只承载入口与纪律。
- **产物回报**：任务 return 按 `spec-2-构建验收与交接` 的【TASK_RESULT】协议逐文件登记 `artifacts`，调度方按此核对交付。

## 工作流（六步）

1. **读规范与资产**：通读 `knowledge/references/spec.md`；按本次要产出的文件夹读取 `knowledge/assets/` 对应骨架——当前范围只消费动画（`animation-shell.html`）与复现（`replay-shell.html`）两份；`code-skeleton.py` 仍按中间物形态使用。
2. **建隔离区**：`python tools/scaffold.py init <pX> --root <R>`（建 `animation/`、`replay/` 与 `_stage/code/`）。
3. **数据通道先行（双模式二选一）**：
   - **独立实算模式**（无 `RESULTS_SOURCE`）：先写 `_stage/code/<slug>_code_v<N>.py` 与 `_stage/build_data.py`，跑真实附件产出 `__build__/_stage/data.json`（含各问实算值与交互态全部档位的预置结果）。
   - **RUN 导入模式**（注入 `RESULTS_SOURCE`）：跑 `python tools/import_results.py --run <RUN> --root <R> --pX <pX>` 完成四道导入校验（结构 / validation=pass / manifest 哈希 / trace 勾稽），随后依据 `_stage/imported/` 证据池撰写 `data.json`——每个数值取自证据池并标 `source` 指向 RUN 相对路径，**数字零现算**；`code/` 与 `result/` 在后续步骤从 `imported/` 复制改名。
   - 两模式下 **`animation/` 生成前 `data.json` 必须存在**，否则 `finalize` 硬门禁拒绝落盘。
4. **逐文件夹生成**（只写 `__build__`，顺序固定 `数据通道 → animation → code/result 搬运（导入模式）→ replay`）：`animation` 的全部定量（含交互态如阈值敏感性 sweep）只从 `data.json` 查表渲染，禁止前端写死示意值；RUN 导入模式下 `code/<slug>_code_v<N>.py` 从 `imported/代码/` 主程序复制改名、`result/<slug>_result_v<N>.html` 从 `imported/论文/paper.html` 复制改名（两者哈希须与 imported/ 一致，`_02` 支撑清单按 `paper_trace.yaml` 生成）；`replay` 按**平台复现包**形态产出（与 `public/cases/p5` 同架构），五份动画以 JS 常量 `DEMO_HTML` 内联、经 `iframe.srcdoc` 挂独立文档，禁止 `../animation/` 相对路径外链与 `ANIM_FILES` 字面量。
5. **数字同源与纪律校验**：走 `spec.md` 各文件夹自检清单；`animation` 与 `replay` 内联 `<script>` 过 `node --check`；`_stage/code/` 过 `py_compile`；跑 `python tools/verify.py --root <R> --pX <pX> --phase build --selfcheck`，自动项须全过。
6. **finalize 落盘 + 审核门 + 发布**：`python tools/scaffold.py finalize <pX> --root <R>`（事务性，可重入）。**finalize 前须过 §7.7 审核门**：自动校验全过 + 人工 / 二次校验 agent 对审核门人工项 sign-off，未过不得 finalize / publish。发布由平台 publish 步骤执行：`python tools/scaffold.py publish <pX> --root <R> --dest <D>`（先归档旧版再外推 + git，凭据不进脚本）。

## 强约束（违反即判 fail）

- **replay 零外链自包含**：五份动画以 `DEMO_HTML` 常量内联进 replay 单文件，经 `iframe.srcdoc` 挂独立文档；无 `../animation/` 或任何指向 `animation/` 的外部引用，无 `ANIM_FILES` 映射字面量；离线 `file://` 直接打开须可还原。`verify.py` §9.1 硬查。
- **数值三通道纪律**：任何上屏数字须可归入「题面引文 / 附件实算 / 可复算派生」之一，无出处的数字一律判错；无写死示意值（`DATA.sweep` 类伪造占比直接 fail）；静态文案无约/左右/大概/近似/示意/示例等示意词。
- **内容深度下限**：每份动画 7–8 幕（下限 6）、可见正文 ≥2000 字、交互调用 ≥5 处且构件种类 ≥3 类，覆盖「问题陈述 / 方法模型 / 数据图表 / 推导敏感性 / 结论衔接」五板块；`animation + replay` 文本覆盖 5 板块关键词（guide / result 下线后由其二者共同承担）。六类交互构件取自 `knowledge/assets/animation-interactions.js` + `.css`，每处交互须回答一个不交互就答不了的问题。`verify.py` 的 `check_animation_depth` 实测。
- **模板 verbatim 内联**：`knowledge/assets/` 模板只替换插入点，不改动引擎、CSS 或色板；`verify.py` 对交付面在用的模板（`animation-shell.html`、`replay-shell.html`）SHA-256 比对 `knowledge/references/asset_baseline.json`，diff≠0 即 fail。
- **交付面不含 code（独立实算模式）**：实算脚本落 `_stage/code/`，不在 `animation/ replay/` 之外另建顶层交付文件夹；`verify.py` 自检「交付面仅 animation/replay(+_stage)」与「_stage/code 有实算脚本」。
- **RUN 导入模式（注入 `RESULTS_SOURCE` 即生效）**：数字零现算——`data.json` 全部数值须 ⊆ `_stage/imported/` 证据池，混入现算值即 fail（`check_import_provenance` 实测）；`code/`、`result/` 论文 HTML 与 RUN 产物 SHA-256 哈希一致（搬运未改写，改名可以、改内容不行）；导入前置为 RUN `validation.json` `status=pass` + manifest 哈希复验 + trace 勾稽全过，任一失败不导入、不 finalize。

## 审核门（§7.7）

- **触发**：步骤 5 自动校验全过、步骤 6 finalize 之前。
- **审核者**：默认人类专家；平台可配置为「二次校验 agent 初审 + 人类抽检」（见 `subagents/二次校验智能体.md`）。
- **把关面**：建模方向正确性、结论合理性、三通道归因真实性、replay 与动画一致——这些自动校验覆盖不到的语义面。
- **不通过**：退回步骤 3/4 重生成，或在 `__build__` 内就地修正后重新走校验；退回原因记入运行态日志。

## 工具集

- `tools/scaffold.py`：`init / finalize / clean / status / archive / publish / baseline` 七命令，职责限定在运行态根 `R` 内（详见 `knowledge/references/agent-io-spec.md` 与 `SKILL.md`）。
- `tools/verify.py`：`--phase build|delivery|all` 跑 §9 可执行验收；`--selfcheck` 打印 `selfcheck.json` 结构化自检清单供审核门勾稽；`--selftest` 故障注入 + 幂等自测；`_stage/import_report.json` 存在时自动切 RUN 导入模式门禁。
- `tools/import_results.py`：RUN 导入校验器（`--run <RUN> --root <R> --pX <pX>`；`--selftest` 自测）——四道校验通过后把论文智能体 RUN 证据导入 `__build__/_stage/imported/` 并写 `import_report.json`；RUN 只读，任何校验失败不落半份。

## 边界（不做）

- 不提供平台内交互、不对用户行为做运行时分叉。
- 不重造动画引擎或改写色板——`assets/` 模板 verbatim 内联。
- 不持有外部仓库凭据，不直接 git 推送——外推由平台发布步骤执行。
- 不推断 `slug` / `N`，只读平台注入值。
- replay 不依赖外部相对路径外链；animation 不写死示意数据。
- 不产出 `guide`；独立实算模式下不把 `code` 放回交付面、不产出 `result`（code 只在 `_stage/code/` 作溯源中间物）。RUN 导入模式下 `code/` 与 `result/` 只从 `imported/` **搬运改名**，不重新实算、不改写内容（哈希门禁）。
- 对 `RESULTS_SOURCE`（论文智能体 RUN 目录）零写入、不重算其数字——一切数值以 `_stage/imported/` 证据池为准。
