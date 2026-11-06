---
name: spec-2-构建验收与交接
description: 赛题演示生产智能体的构建工具、验收门禁与产物交接协议。定义 scaffold.py（init/finalize/clean/status/archive/publish/baseline）与 verify.py（--phase/--selfcheck/--selftest）的调用方式、data.json 先行硬门禁、审核门（§7.7）时序，以及向调度方回报产物的【TASK_RESULT】登记格式。建隔离区、跑验收、finalize 与回报产物前必须加载本 Skill。
---

# spec-2-构建验收与交接

## 一、脚本与调用

脚本在本 Skill 的 `scripts/` 下（`scaffold.py`、`verify.py`），与包根 `tools/` 为**同源双副本**（改动须按 `SYNC.md` 双写）。平台运行时经物化副本路径调用（`SMYY_SKILLS_DIR/spec-2-构建验收与交接/scripts/`），本地演练用 `Agent/tools/`；一律先以文件工具在本轮可见路径中定位，再按实际 shell 调用，不硬编码盘符。

```bash
# 建隔离构建区（R = 运行态根，职责限定在 R 内）
python scaffold.py init <pX> --root <R>

# 验收（§9 自动项 + 审核门勾稽清单）
python verify.py --root <R> --pX <pX> --phase build --selfcheck

# 事务性落盘（审核门 sign-off 之后才允许）
python scaffold.py finalize <pX> --root <R>

# 发布外推（仅平台发布步骤执行；本地演练 --no-git）
python scaffold.py publish <pX> --root <R> --dest <D>

# 其它：clean / status / archive / baseline（模板字节变更后重算基线）
```

## 二、门禁时序（违反即 fail）

1. `init` → `_stage/code` 实算 → `build_data.py` 产出 `data.json` → 生成 animation / replay。
2. `verify.py --phase build --selfcheck` 自动项全过。
3. **审核门（§7.7）**：人工 / 二次校验智能体对 `selfcheck.json` 的 `auto=false/semi` 项 sign-off。
4. `finalize`（事务性、可重入；animation 已写但 `data.json` 缺失时硬门禁拒绝落盘）。
5. publish 由平台执行，凭据不进脚本、不进交付树。

## 三、产物交接协议（【TASK_RESULT】）

任务 return 前必须输出且只输出一个 `【TASK_RESULT】` YAML 块；调度方按 `artifacts` 逐文件核对，**写错路径等于没交付**。

```yaml
【TASK_RESULT】
status: COMPLETED            # COMPLETED | PARTIAL | BLOCKED | FAILED
stage: FINALIZED             # BUILD_READY | REVIEW_PASSED | FINALIZED | PUBLISHED
completed: ["题源校验", "实算与 data.json", "animation", "replay", "verify 自动项", "审核门 sign-off"]
in_progress: []
remaining: []
artifacts:                   # 逐文件登记，路径以本轮实际可读位置为准
  - runtimes/<sessionId>/pX/animation/01_全局问题分析.html
  - runtimes/<sessionId>/pX/animation/02_问题一分析.html
  - runtimes/<sessionId>/pX/replay/<pX>_<slug>_replay_v<N>.html
  - runtimes/<sessionId>/pX/_stage/data.json
missing_artifacts: []        # 应有而未产出（附原因）
next_action: 平台执行 publish 外推到交付根 D
summary: 五份动画 + 复现包已 finalize，verify 自动项全过，审核门已 sign-off
resumable: true
```

- 禁止把「计划要做」写成 `completed`；缺件即 `BLOCKED`/`PARTIAL` 并列入 `missing_artifacts`，不用示例数据顶替。
- 审核门未过不得把 `stage` 写成 `FINALIZED`；中途失败时 `__build__` 是唯一产物，删除即干净。

## 四、依赖

Python ≥3.12、Node ≥18（`node --check` 校验动画内联脚本）；Python 依赖见本 Skill `requirements.txt`（openpyxl、PyMuPDF）。
