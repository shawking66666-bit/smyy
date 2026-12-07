---
name: mm-2-Web动画实现规范
description: 开发整题互动场景并构建离线单文件，进行真实浏览器检查与独立复核。
---

# mm-2-Web动画实现规范

默认唯一主路径：`whole-problem-v1` + `stage3d`（Three.js 统一三维舞台 `S2Stage3D` + `smyy-stage.css` 干净自适应页面壳 + `S2Drive` 连续数据驱动）。按 [整题可视化开发与验收](references/整题可视化开发与验收.md)、[3D场景与题型适配](references/3D场景与题型适配.md) 与 [一题一形与场景契约](references/一题一形与场景契约.md) 开发并交付唯一整题页面与离线包。技能目录只读，工程与产物写本会话 `artifacts/<case_id>/`。不再提供旧分档生成入口。

## 一、默认生产流程与三层开发

1. **上游检查与场景契约**：确认 `problem_contract`、`solution_map`、当前分析与 `facts`（若有）已就绪；对照 [3D场景与题型适配](references/3D场景与题型适配.md) 与 [一题一形与场景契约](references/一题一形与场景契约.md) 确定本题三维主对象、`grammar`、物理/决策连续驱动轴 `scene.driver.axis`（**禁用** `progress`/`frame`/`t` 等通用词）与 3–4 个关键派生指标。纯一维无空间/多维耦合题才退回 `--example drive`（纯 SVG），其余一律默认 `stage3d`。
2. **初始化与三层开发**：通过 `<RUN> whole_demo.py init --project "artifacts/<case_id>/animation_source"` 初始化（默认即 `starter-3d/`：`layout: "stage-v1"` + `vendors: ["three"]`）。构建时自动内联 `smyy-stage.css`、`smyy-theme.css`、`three-r128.min.js`、`S2Stage3D`、`S2Drive`、`S2Story`、`S2Svg` 和 `morphdom`，**不要自己手写整页 CSS 骨架或 Three.js 相机/光照样板**。只需修改：
   - `demo.json`：填写 `title`、`question_ids`、`design`、`scene`（含 `version: "one-problem-one-form-v1"`、`fingerprint`、`subject`、`grammar`、`objects`、`channels`、`driver`）、`evidence`、`quantities`、`checks`。
   - `data.json`：写入题面事实、模型假设、情景选项与 5–8 步 `story` 讲解脚本。
   - `model.js`：纯函数 `CaseModel.derive(data, state)`（**零 DOM、零 `Math.random()`、零系统时间**，支持 `node verify-model.mjs` 独立复算）。
   - `scene.js`：调用 `S2Stage3D.mountSafe(...)` 搭建本题专属 3D 几何并在 `update(state, result)` 中实时重算几何与 3D 标签（通过 `sceneObject` 输出 `data-scene-object`），同时实现 `#fallback` 二维 SVG 降级。
   - `app.js` / `verify-model.mjs`：接好控件回调与联动双图表（左结构对照条、右连续响应曲线），补充独立算例校验。
3. **独立验算与离线构建**：先运行 `node "artifacts/<case_id>/animation_source/verify-model.mjs"`，再读 [首次交付质量](references/首次交付质量.md) 完成构建、真实浏览器检查与内部局部修复后交付。

## 二、复杂度预算与跨设备一致性

- **复杂度预算**：`scene.js` 专注本题 3D 几何与 `#fallback` 降级，**控制在 220 行以内**；控件总数 **3–5 个**（1 组情景按钮 + 1–2 个滑块 + 0–1 个开关），关键 KPI **3–4 个**，联动分析图 **2 个**，因果链 **3–5 节**，自动讲解 **5–8 步**；禁止堆砌多套独立画布、全量表格墙或无关装饰动画。
- **跨设备一致性与降级**：`model.js` 与 `scene.js` 禁用 `Math.random()`、系统时间戳或远程请求；统一由 `smyy-stage.css` 控制字体与 `tabular-nums`（禁用 `Bahnschrift` 等平台独占字体）；`S2Stage3D.mountSafe` 在无 WebGL 时自动切换至 `#fallback` SVG 视图；禁止复制 `examples/solar-shading` 或其他案例的 `scene.js`/`model.js`/数据。

可视化只使用本流程。S4结果核验仍按mm-4执行，不再提供独立旧式结果动画。
