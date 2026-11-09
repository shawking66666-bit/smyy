---
name: spec-1-内容生成规范
description: 赛题演示生产智能体的内容生成纪律。固化数据通道先行（data.json 先于 animation）、模板 verbatim 内联、数值三通道归因、内容密度与交互深度下限、replay 平台复现包形态五条硬约束的执行口径，并给出 knowledge/assets 模板资产的清单与插入点规则。生成 animation/ 或 replay/ 任何文件前必须加载本 Skill。
---

# spec-1-内容生成规范

本 Skill 固化生成纪律的执行口径；规范细则以 `spec-0-规范与契约` 指向的 `knowledge/references/spec.md` 为准，模板资产在 `knowledge/assets/`。生成阶段只写运行态根 `R/<pX>/__build__/`，顺序固定 `数据通道（实算或 RUN 导入）→ animation → code/result 搬运（仅导入模式）→ replay`。

## 一、数据通道先行（硬门禁，双模式二选一）

- **独立实算模式**（无 `RESULTS_SOURCE`）：先写 `_stage/code/<slug>_code_v<N>.py` 与 `_stage/build_data.py`，跑真实附件产出 `__build__/_stage/data.json`（含各问实算值与交互态全部档位的预置结果）。
- **RUN 导入模式**（注入 `RESULTS_SOURCE`，平台正式形态）：先跑 `import_results.py --run <RUN> --root <R> --pX <pX>`（四道校验：结构 / validation=pass / manifest 哈希 / trace 勾稽），再依据 `_stage/imported/` 证据池撰写 `data.json`——每个数值取自证据池、`source` 标 RUN 相对路径，**数字零现算**；`code/` 与 `result/` 从 `imported/` 复制改名（哈希须一致）。
- 两模式下 `animation/` 生成前 `data.json` 必须存在，否则 `finalize` 硬门禁拒绝落盘。
- animation 全部定量（含交互态 sweep）只从 `data.json` 查表渲染，**禁止前端写死示意值**。

## 二、模板 verbatim 内联

- 只消费 `knowledge/assets/` 在用模板：`animation-shell.html`、`replay-shell.html`（哈希比对项）、`p5-components.css`、`animation-interactions.js` + `.css`（六类交互构件）、`code-skeleton.py`（中间物骨架）。
- 只替换模板预留插入点，**不改动引擎、CSS 或色板**；`verify.py` 对在用模板做 SHA-256 比对 `asset_baseline.json`，字节 diff≠0 即 fail。

## 三、数值三通道纪律（双模式同强度）

上屏数字必须可归入：题面引文 / 附件实算（RUN 导入模式下为「RUN 证据池」）/ 可复算派生（`data.json` 的 `derived`）。`inferred` 一律不得上屏；静态文案无约、左右、大概、近似、示意、示例等示意词。RUN 导入模式下另受 `check_import_provenance` 约束：`data.json` 数值 ⊆ `_stage/imported/` 证据池（数字零现算），`code/`、`result/` 与 RUN 产物哈希一致（搬运未改写）。详见 `spec.md` §0.3.1。

## 四、内容深度下限（verify 实测）

每份动画：**7–8 幕（下限 6）**、可见正文 **≥2000 字**、交互调用 **≥5 处**且构件种类 **≥3 类**，覆盖「问题陈述 / 方法模型 / 数据图表 / 推导敏感性 / 结论衔接」五板块。每处交互须回答一个不交互就答不了的问题；构件取自 `animation-interactions.js` + `.css`，自行另造构件视为违规。

## 五、replay 平台复现包形态

- 五份动画以 JS 常量 `DEMO_HTML` 内联进 replay 单文件，经 `iframe.srcdoc` 挂独立文档；**零外部相对路径外链**（无 `../animation/`、无 `ANIM_FILES` 字面量），离线 `file://` 直接打开可还原。
- 命名 `<pX>_<slug>_replay_v<N>.html`（题号前缀对齐 `public/cases/p5`）。

## 六、生成后自检

每生成一个文件夹即走 `spec.md` 对应自检清单；全部完成后按 `spec-2-构建验收与交接` 跑 `verify.py --phase build --selfcheck`，自动项全过方可进入审核门。
