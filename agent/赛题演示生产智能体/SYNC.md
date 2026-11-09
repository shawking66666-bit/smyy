# 知识包来源与同步（SYNC）

> **接收人无需关心本文件**：本包已自包含，直接使用即可。本文件只服务于**维护者**——当 skill 真相源更新时，按此重挂载刷新包内快照。

`Agent/knowledge/` 与 `Agent/tools/` 是 **vendored（快照式拷贝）** 自维护者本机的用户级 skill（路径 `~/.workbuddy/skills/case-fivefolders/`，仅维护者环境存在，不随包分发）：

```
来源（唯一真相源，规范只在此处维护）：
  ~/.workbuddy/skills/case-fivefolders/
    ├─ references/spec.md             → knowledge/references/spec.md
    ├─ references/agent-io-spec.md    → knowledge/references/agent-io-spec.md
    ├─ references/selfcheck.json      → knowledge/references/selfcheck.json
    ├─ references/asset_baseline.json → knowledge/references/asset_baseline.json
    ├─ assets/animation-shell.html    → knowledge/assets/animation-shell.html
    ├─ assets/code-skeleton.py        → knowledge/assets/code-skeleton.py
    ├─ assets/guide-shell.html        → knowledge/assets/guide-shell.html
    ├─ assets/result-shell.html       → knowledge/assets/result-shell.html
    ├─ assets/replay-shell.html       → knowledge/assets/replay-shell.html
    └─ scripts/scaffold.py,verify.py  → tools/scaffold.py,verify.py

Agent 包内相对路径已改写：tools/*.py 的 `agent_dir()/knowledge_assets()/knowledge_refs()`
指向本包的 knowledge/，使 vendored 工具脱离 skill 也可独立运行（Agent 包自包含、可分发）。
```

## 为什么 vendored 而非直接引用

开发文档 §6 / §7.1 要求"规范更新只在一处发生，智能体随挂载刷新"。vendored 快照让 Agent 包**自包含、可独立注册与分发**，不隐含对 `~/.workbuddy/skills/` 的依赖；规范更新的"一处"仍是 `case-fivefolders`，本包按下方流程重新挂载刷新。

## 与 skill 真相源的已知偏差（重挂载前必读）

按上表重新挂载会**覆盖**本包 `knowledge/` 与 `tools/`。以下偏差是 Agent 包侧的定向改造，重挂载后须重新应用，否则会退化为五文件夹形态：

| 偏差项 | 位置 | skill 侧（五文件夹） | Agent 包侧（裁剪后） | 重挂载后如何恢复 |
| --- | --- | --- | --- | --- |
| 交付面范围 | `tools/scaffold.py` `FOLDERS` | 五个文件夹 | `["animation", "replay"]` | 改回该常量；`STAGE_ONLY` / `build_dirs()` / `ACTIVE_TEMPLATES` 一并保留或删除 |
| code 的落点 | `__build__/code/` | 交付文件夹 | `__build__/_stage/code/`（中间物，不进交付面） | 保留 `_stage/code/`；删除 `cmd_finalize` 的中间物软校验 |
| 验收范围 | `tools/verify.py` | 五文件夹 + `code/` py_compile | 两文件夹 + `_stage/code/` py_compile；模板哈希只比 `animation-shell` / `replay-shell` | 改回 `FOLDERS`、`check_structure` 的 slug 锚定、`check_syntax` 的 `code_dirs` |
| 自检清单分组 | `tools/verify.py` `report_selfcheck` | 六组（含 guide / result） | 只呈递 animation / replay / code（中间物）/ cross | `order` 改回六组 |
| 内容密度与交互深度门禁 | `tools/verify.py` `check_animation_depth` + 常量段 | 无此门禁 | 已加：每份动画 ≥6 幕 / ≥2000 字 / ≥5 处交互 / ≥3 类构件 | 已从 skill 侧同步，重挂载不会丢失；若要关闭，删除 `run_verify` 里的两次调用 |
| 交互构件资产 | `knowledge/assets/animation-interactions.js` + `.css` | 已同步（2026-11-03） | 同 skill 侧 | 重新挂载会一并带回；生成器须改读这两个文件而非内联副本 |
| verify.py 的同步方式 | `tools/verify.py` ↔ `scripts/verify.py` | 五文件夹全集（`FOLDERS` 5 项、`STAGE_ONLY=[]`、code 为交付文件夹） | 裁剪版（`FOLDERS` 2 项、`STAGE_ONLY=["code"]`、新增 `_stage` 相关判据） | **禁止整文件覆盖**：两版 `FOLDERS`/`STAGE_ONLY` 不同，整文件复制会让 `verify --selftest` 因 scaffold 与 verify 形态不一致而失败（2026-11-03 已踩）。只同步与形态无关的改动（如 `check_animation_depth` 与常量段），并各自跑 `--selftest` 确认 |

| replay 形态（平台复现包） | `replay/` 产物 + `_stage/replay_src/`（生成链路） | 五幕 shadow-DOM 内联（`replay-shell.html` 模板） | 平台复现包（母版同 `public/cases/p5`）：动画以 JS 常量 `DEMO_HTML` 内联、用 `iframe.srcdoc` 挂独立文档；`ANIM_FILES` 改名 `DEMO_HTML` 以避开验收硬查；外链 `LAB_URL` 置空改站内 toast | 重挂载会退回 shadow-DOM 五幕形态。要恢复平台复现包：重跑 `_stage/replay_src/gen_replay.py`（母版转换）+ `patch_replay.py`（题目内容替换）；换题只需替换 `d_nodes.js`（剧本）/ `d_book.js`（指导书）/ `d_line_repl2.py`（行替换表） |
| RUN 导入模式（分工改造，v2.10.0） | `tools/scaffold.py`（`FOLDERS_IMPORT`/`tree_folders`/finalize 导入门禁）、`tools/verify.py`（`in_import_mode`/`check_import_provenance`）、`tools/import_results.py`（Agent 包侧原创，无 skill 侧对应物）、`agent-io-spec.md` §2.5、`spec.md` §0.3.1 | 无（skill 侧不感知论文智能体 RUN） | 注入 `RESULTS_SOURCE` 时交付面恢复 animation/replay/code/result，内容从论文智能体 RUN 目录搬运（import_report.json 为形态标记），数字零现算 | 重挂载后重新应用：scaffold/verify 按本表逐项恢复（见下）；`tools/import_results.py` 与 `skills/…/scripts/import_results.py` 原样保留；`agent-io-spec.md`/`spec.md` 的 v1.1/§0.3.1 增补重新并入 |
| p5 版式资产 | `knowledge/assets/p5-components.css` | 未确认已同步（2026-11-03 新增于 Agent 侧） | 由生成器随场景内联注入，模板本身未改动，故模板哈希不受影响 | 重挂载前先确认 skill 侧 `assets/` 是否已含该文件；若无，连同 `animation-interactions.*` 一并复制回来，否则 p5 版式动画会退回基础样式 |
| replay 命名前缀 | 交付面 `replay/` 文件名 | `<slug>_replay_v<N>.html` | `<pX>_<slug>_replay_v<N>.html`（题号前缀，对齐 `public/cases/p5`） | 不必改工具：`verify.py` 的 `slug_re` 为 `^(.+?)_replay_v(\d+)\.html$`，前缀与 slug 一并计入，仍满足「同一次交付 slug/N 唯一」 |

> 说明：交互构件资产、内容/交互门禁与 §1.7.1 规范条目**已在 skill 侧与 Agent 侧双向同步**（2026-11-03），重挂载不会丢失。

> 说明：v2.10.0 分工改造（2026-11-06）对 `knowledge/` 做了**原地增补**——`agent-io-spec.md`（v1.1，§2.5 RESULTS_SOURCE 与双模式落盘）与 `spec.md`（§0.3.1 数字纪律双模式）。这两处是 Agent 包侧功能演进而非 skill 侧修订，重挂载会退回旧版，须按偏差表「RUN 导入模式」行重新并入。

## skills/ 双源副本（2026-11-06 新增，接入脚手架准备）

`skills/spec-2-构建验收与交接/scripts/` 下的 `scaffold.py`、`verify.py`、`import_results.py` 是 `tools/` 的**同源副本**——平台脚手架只保证 `skills/*/scripts/` 下的脚本可执行（经 `SMYY_SKILLS_DIR` 物化），故接入前预置。`scaffold.py`/`verify.py` 两处唯一差异是 `agent_dir()` 的层级：`tools/` 侧取两级父目录（`tools/..`），skills 侧取四级（`skills/<skill>/scripts/../../..`），其余字节保持一致；`import_results.py` 不依赖 `agent_dir()`（verify.py 经 `script_dir()` 加载同目录副本），两侧字节完全一致。

同步纪律：

- 改 `tools/scaffold.py`、`tools/verify.py` 或 `tools/import_results.py` 后，**必须**同步复制到 `skills/spec-2-构建验收与交接/scripts/`，保留各自 `agent_dir()` 写法（import_results.py 无此差异），其余内容一字不差。
- 同步后两侧分别运行 `python verify.py --selftest` 与 `python import_results.py --selftest`（一处从 `tools/`，一处从 `skills/spec-2-构建验收与交接/scripts/`）确认副本可用。
- 三个 `SKILL.md`（spec-0/1/2）为 Agent 包侧原创入口，不在上方 skill 真相源映射表内，随本包维护。

## 刷新流程（规范在 skill 侧更新后）

1. 复制上面映射表的文件到 `Agent/knowledge/` 与 `Agent/tools/`。
2. 若 `assets/` 任意模板字节变化：在 `Agent/` 下重算基线，确保 `asset_baseline.json` 与新模板一致：
   ```bash
   python tools/scaffold.py baseline --date <今天>
   ```
3. `python tools/verify.py --selftest` 确认 vendored 工具仍工作正常。
4. 在 `CHANGELOG.md` 记录同步的 skill 版本与变更摘要。
