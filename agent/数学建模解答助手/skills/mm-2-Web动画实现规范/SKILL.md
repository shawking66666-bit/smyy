---
name: mm-2-Web动画实现规范
description: 把 scene_map.json 渲染成分档分析动画 HTML 的唯一实现规范。说明 render_animation.py 的调用方式、结构闸门与退出码语义、真实附件数组的注入路径、依赖安装，以及本目录脚本与上游项目的同步规则。脚本不调用任何 LLM。
---

# mm-2-Web动画实现规范

## explanation-v1 开发分流（2026-11-05）

新协议资源与调用契约见 [templates/explanation-v1/README.md](templates/explanation-v1/README.md)。explanation_catalog.py 提供 list/get/validate，render_explanation.py 支持三个全局与六类小问的scene-demo，以及全局三幕、小问2–3幕full；小问以证据幕收尾，配方见recipes/question。--inputs必传实际来源清单（path/version/sha256），生成前核对实际文件、当前选模及绑定的结果数值。独立check_explanation.py在验收Skill。旧render/check入口显式按协议分派，不用旧四块/固定幕数/自测绕过。仅维护源本地实现，默认旧链路保留；真实智能体和运行态尚未验收，P3/M2仍未通过。

新版内容改版沿用调用契约中的 `check_sources` 和 `--previous`。提供实际上一版档目录及当前输入，输出独立新版并保留两版清单。

渲染是**确定性**的：同一份 `scene_map.json` + 同一份 `facts.json` 永远得到同一份 HTML。模型只负责场景内容，渲染由脚本完成——不要在提示词里手写 HTML 顶替这一步。

2026-11-03 原型对齐调整：页面结构与视觉语言对齐 `template/原型`——全局 3 幕、每问 3 幕（至少 2 幕）、每幕 ≥4 块且必须有主视觉；每幕用 `takeaway` 渲染「赛题对应与结论小结」。`templates/teaching_motion.css` 的配色恢复原型青绿/金色令牌，`explain-story` 降级为可选补充。包装层将 `templates/teaching_motion.css` 和 `templates/teaching_motion.js` 内联进每份 HTML；`teaching_template.html` 保留上游结构，仅保留本地修复（`takeaway`/`lead` 分段/顶栏控件），无 CDN/联网依赖。过程舞台字段和差异化讲解要求见映射 Skill 的 `references/差异化讲解与过程舞台.md`；版面配方见映射 Skill 的 `references/原型对齐规范.md`。

2026-11-04 数据口径与可用性修复（确定性层）：`render_animation.py` 在解析 facts 之后调用 `normalize_chart_specs`——**缺省纵轴自动按数据范围补齐**、`n` 对齐序列长度、图例按曲线条数重建、缺省横轴刻度补齐；滑杆长度与图表点数不一致直接拦为结构错误；问题档缺 `flow`/`explain-story` 过程演示、三个以上问题档首幕块序列完全相同也拦为结构错误。`teaching_motion.js` 增加滑杆联动读数（`slider.readouts`）、跨页导航文件名装饰修正（下载/另存为后仍能跳转）、场景 `source_anchor` 与图表 `source` 的来源小字；`teaching_motion.css` 增加手机端防溢出规则。质量报告新增重复布局、平均序列、量纲混用、强结论、文字过长、缺来源等字段；`check_animation.py` 新增 F8 纵轴 / F9 滑杆绑定 / F10 图例一致 / F11 布局与过程 / F12 证据与口径。

2026-11-04 动画密度层（解决「像 PPT」）：模板默认开启「自动讲解」，每幕逐块入场；`teaching_motion.js` 在块入场时触发 **图表从左到右绘制**、**SVG 路径描边**、**KPI 数字滚动**；CSS 让表格行、卡片、KPI、pills、矩阵格、steps、flow 节点、SVG 节点逐拍入场，story 活动对象带呼吸光，svgclick 活动节点带柔光脉冲；`flow` 与 `svgclick` 每 3–4 秒自动轮换聚焦节点；图表游标处绘制序列圆点。`quality_report.motion_scores` 统计每幕动画元素数，低于 8 的场景进入 `low_motion_scenes` 警告；`check_animation.py` 新增 F13 动画元素复核。

## 一、脚本清单（均在 `MM2_SCRIPTS` 下，探测方法见 `mm-0-路径与会话隔离` 第四节）

| 脚本 | 用途 | 是否调用 LLM |
|---|---|---|
| `install_deps.py` | 安装/检查依赖（`--check-only` 只检查） | 否 |
| `prepare_input.py` | 把平台上传的平铺文件整理成「题目目录 + `附件/`」结构（只复制归类，不改内容） | 否 |
| `probe_inputs.py` | 盘点题目与附件、算事实、渲染页码图（见 `mm-2-分析到场景映射`） | 否 |
| `render_animation.py` | 清洗 → 结构闸门 → 注入真实数组 → 模板填充 → 写分档 HTML | 否 |
| `scene_parts.py` | S2 分档预检、封存、回收和对账，齐备后调用原渲染入口 | 否 |
| `modules/` | 上游模块（`deck_render` / `deck_enricher` / `data_facts` / `doc_parser`） | 否 |
| `templates/teaching_template.html` | 分档动画模板（`__TITLE__` / `__STEPS_JSON__` 两个占位符；`scene.takeaway` 自动渲染为「赛题对应与结论小结」卡片） | — |

## 二·五、场景字段与原型组件

- **`scene.takeaway`**：必填对象，`{"syllabus": "本幕对应题面哪一问/哪条交付", "conclusion": "本幕得出的具体判断"}`。模板在该幕所有块之后自动追加 `.card` 收尾卡；`syllabus`/`conclusion` 支持 `$$…$$` 公式。
- **`scene.lead`**：可用 `\n` 分段，模板会渲染为多个 `<p class="lead">`。
- **原型组件词汇**（`html` 块内可直接使用）：`.canvasbox` + `.cvtop` + `.legend` 图容器；`.card` + `<table class="tb">` 解释卡；`.grid2/3/4` 分栏；`.kpi` 指标卡；`.quote` 题面引用；`.note` / `.note.w` 结论与警示；`.formula` 等宽公式块；`.interact-hint` 可交互提示条；`.approach-tag` 方法标签；`.ctl` / `.hintbar` 控制条；`.badge` 状态标签。
- **主视觉判定**：`svgclick`、`chart`、`flow`、`matrix`，或 `html` 中包含 `<svg>` / `<div class="canvasbox">` 的块。只有 `steps`/`pills`/`slider` 的幕不算有主视觉。
- **视觉令牌**：底 `#f3fafa`、主青 `#12a594`、深青 `#0b6e68`、蓝 `#146c87`、金 `#e0a04a`、墨 `#0b2e36`、描边 `#d9e9e9`；正文 14–15px、图注 12–12.5px。`teaching_motion.css` 已按这套令牌覆盖，不要另起蓝紫配色。

## 二、渲染

### S2 分档与续跑

每档草稿为单独的 `{"name":"…","scenes":[…]}`。档名与正常渲染一致。分镜与分析都用实际注入的路径，`--source` 每次依次传该档的 `analysis_result.json` 和它指向的当前分析文件。即使两个输入分别水合，仍保留原分析指针，用实际分析文件名和内容对账。

```text
<RUN> scene_parts.py plan --contract "<当前契约>" --facts "<当前 facts>" --solution-map "<当前选模>" --source "<全局结果>" "<全局分析>" --source "<问题一结果>" "<问题一分析>" --parts-dir "artifacts/<case_id>/analysis/s2_parts"
<RUN> scene_parts.py seal --contract "<当前契约>" --facts "<当前 facts>" --solution-map "<当前选模>" --source "<指定档结果>" "<指定档分析>" --plan "<派发计划>" --only q01 --draft "<自身单档草稿>" --out "artifacts/<case_id>/analysis/s2_parts/q01.json"
<RUN> scene_parts.py merge --contract "<当前契约>" --facts "<当前 facts>" --solution-map "<当前选模>" --source "<全局结果>" "<全局分析>" --source "<问题一结果>" "<问题一分析>" --parts-dir "artifacts/<case_id>/analysis/s2_parts" --title "<赛题标题>" --scene-map "artifacts/<case_id>/analysis/scene_map.json" --problem "<题目文件或目录>" --out-dir "artifacts/<case_id>/animation"
```

- `plan` 和 `merge` 都要给全局与所有小问的 `--source`。用多个 `--accept "<已水合的检查点>"` 接收已有档；接收前核对内容摘要、输入来源和结构。缺件、损坏或输入改变时列出相应档，其余已对账档可复用。 `seal` 只传当前档的 `--source`，全局用 `--only global`。
- 检查点绑定案例、契约、facts、分析文件哈希、分镜哈希和有效路线。全局另绑定整题路线；小问绑定本问路线。历史路线表未合入选模时，必须先由总控对账独立的选模记录与注入的分析结果。合并清单随 `scene_map.json` 登记，渲染器仍执行原有分镜与结构验收。
- 只用总控实际注入的路径或平台水合产物。封存片段经成功交接后才算可恢复档。 `plan` 的 `pending` 与 `rejected` 用于下一轮调度，`merge` 缺任何档都会退出。完整渲染后沿用静态和独立质检。

### 历史完整场景入口

默认 S2 使用分析模式。沿用下方命令并加 `--analysis-only --analysis-brief "<整题 analysis_result.json>" --analysis-brief "<问题一 analysis_result.json>"`，其余问题继续传 `--analysis-brief`。全局三幕、小问两至三幕，每幕至少两块。渲染前对照分镜版本、选模、标题和来源。每问须有有效的机制交互或结构化数据对照。`evidence` 从同批 facts 绑定数据，缺数据或比较状态相同会报错。未启用分析模式的调用继续沿用旧结构阈值。

```
<RUN> render_animation.py --scene-map "artifacts/<case_id>/analysis/scene_map.json" --problem "<题目目录或题目 PDF 的绝对路径>" --facts "<probe_inputs.py 的 --out-dir 下的 facts.json 绝对路径>" --out-dir "artifacts/<case_id>/animation"
```

- `--facts` **必须显式传入** `probe_inputs.py` 产出的那份，保证与场景映射用的是同一批事实。它的位置**由 `probe_inputs.py --out-dir` 决定，不固定在 `truth/` 下**——实测落在 `analysis/facts.json`。路径取父任务注入或上游 `artifacts` 登记的实际值，别按文件名猜目录。
- `--facts` 缺省时脚本会从题目附件现算。**注意这条回退不会报错**：路径写错时会静默走"现算"，得到的事实与 scene_map 引用的键名可能对不上——所以写完命令先确认该文件真实存在（`glob_files` 或 `list_files`）。
- `--title` 可覆盖标题；缺省用 `scene_map.title`。
- `--deterministic` 不用 scene_map，直接由题面与事实生成一版可审计产物（**链路自测**用，不是交付物）。

产出（均在 `--out-dir`）：

| 文件 | 内容 |
|---|---|
| `NN_<档名>.html` | 分档 HTML，每档一份，顶栏可切换；`01_` 必须是全局档 |
| `quality_report.json` | 分档/幕/块/图表点数与内容完整性 `warnings`；另含 `layout_signatures`、`average_only_parts`、`repeated_layouts`、`missing_process_parts`、`story_parts`、`missing_result_parts`、`missing_source_scenes`、`chart_title_mismatch`、`series_length_mismatch`、`unit_mix_charts`、`strong_claims`、`text_heavy`、`motion_scores`、`motion_score_total`、`low_motion_scenes`、`card_heavy_scenes` |
| `_generation_manifest.json` | 输入哈希（题面 PDF、scene_map）+ 附件清单 + 输出清单 |

## 三、退出码与修错

| 退出码 | 含义 | 动作 |
|---|---|---|
| 0 | 渲染成功（可能有 `warnings`） | 进验收；`warnings` 如实带回，不要隐藏 |
| 1 | **结构闸门**未通过 | stderr 会逐条列出 `structure_errors`，按条目改 `scene_map.json` 后重跑 |

闸门会拦这些（比 `references/scene_schema.md` 的契约更严）：

- 首档不是 `全局问题分析`、或只有一档；
- 全局幕数不是 3；问题档幕数不在 2–3 之间；
- 某一幕 `blocks` 少于 4 个、缺主视觉或小切换；
- 某一幕没有 `takeaway.syllabus` / `takeaway.conclusion`；
- 某一幕没有 `source_anchor`（题面页 / facts 键 / 已审核分析章节）；
- `chart` 没有可用数据系列（`spec` 为空或点数 < 2）、`slider` 没有 `id`、`svgclick` 少于两个节点；
- **滑杆长度与所绑定图表的点数不一致**（`max-min+1 ≠ n`），或一个滑杆混绑不同维度的图；
- **问题档缺少连续过程演示**（`flow` ≥2 节点或 `html` 里带 `data-story=`）；
- **三个以上问题档首幕块类型序列完全相同**；
- 出现禁用开场词（题目原文 / 题面原文 / 赛题原文 / 原题全文 / 封面 / 内容概览）。

闸门报错时**改 scene_map，不要改闸门、不要改模板、不要手写 HTML**。注意：结构类的缺失（少幕、少块、档名不对）会被 `deck_enricher` 自动补齐，能落到闸门上的基本是**内容问题**，必须回场景映射修。

## 四、依赖与环境

- **`python` 不在 PATH 上**：平台给 shell 的 `PATH` 被固定成 `/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin` 且 `inheritEnv=false`，所以**两种宿主**上 `python` / `py` 都解析不到（Linux 上 `/usr/bin/python3` 能解析到，但那是系统解释器、通常没装渲染依赖）。因此**不要直接敲 `python xxx.py`**，一律走 `<RUN>`（定义见 `mm-0-路径与会话隔离` §4.2）：它按候选清单探测解释器，优先挑已装齐依赖的那个。
- **shell 视宿主而变**：Windows 上是受限 cmd.exe（`find`/`ls`/`where`/`grep`/`bash` 不可用，列目录用 `dir /b`）；Linux/macOS 上是 `sh -c`（都可用）。**所以查路径一律用文件工具 `glob_files`／`list_files`**，不要写依赖某一侧 shell 的探测命令。
- 依赖：`python-docx`、`openpyxl`、`pymupdf`、`latex2mathml`（`pypdf` 仅在缺 `pymupdf` 时才需要，见 `requirements.txt`）。
- 补齐依赖：`<RUN> install_deps.py`；只想看缺什么就加 `--check-only`。
- Python 3.8+；脚本自行把 stdout/stderr 重设为 UTF-8（`reconfigure`），**不依赖宿主 locale**。
- `execute` 的工作目录是**会话目录**（不是运行态根），所以输出使用会话内 `artifacts/...`；跨会话输入使用平台注入的可读路径，不拼宿主根。

## 五、与上游项目的同步规则

本目录 modules 与 teaching_template.html 来源于上游项目（实训书动画生成）。teaching_template.html 仍保留上游结构；本地平台修复包括：deck_enricher 的作者图表保留/停止小问凑图与每问最多 3 幕、deck_render 的小问交互类型约束放开与原型结构闸门（每问 2–3 幕、每幕 ≥4 块、主视觉、`takeaway`、`source_anchor`）、teaching_template.html 的 `takeaway` 收尾卡、`lead` 分段与顶栏工具/分档导航、teaching_motion.css 的原型青绿/金色视觉令牌与手机防溢出规则。同步上游时必须保留并回归这些本地修复，不能整包覆盖后重新引入重复图表或蓝紫配色。`scripts/*.py` 和 teaching_motion.css/js 是平台维护源。

同步上游新版时：

1. 更新 doc_parser.py、data_facts.py 与 teaching_template.html；合并时必须保留 `takeaway` 卡、`lead` 分段、原型组件 CSS 与 deck_enricher 的 3 幕上限/作者图表保留；保留 teaching_motion.css/js 并用原型令牌覆盖上游配色。
2. `modules/deck_render.py` 来自上游 `animation_generator.py`，覆盖后**必须重做三处平台适配**（文件头部有注释标明）：
   - `from openai import OpenAI` 改为可选导入（平台内模型由 harness 提供，渲染链路不依赖 openai）；
   - `import config` 改为可选导入（无 `.env` 也能渲染）；
   - `TEMPLATE_DIR` 指向本 Skill 的 `templates/`（上游是 `prompt/`）。
3. 覆盖后自测（见下），通过再交付。

## 六、链路自测（首次部署或同步上游后必做）

三步依次跑：**先**检查解释器与依赖，**再**用真实题目跑一遍确定性渲染（确认模板与模块能跑通），**最后**过验收脚本（`check_animation.py` 在验收 Skill 下，把 `<MM2_ACCEPT>` 的绝对路径传给 `<RUN>` 即可）：

```
<RUN> install_deps.py --check-only

<RUN> render_animation.py --problem "<某道真实题目目录的绝对路径>" --out-dir "artifacts/<case_id>/animation/_selftest" --deterministic

<RUN> "<MM2_ACCEPT>/check_animation.py" --animation "<上一步的产物目录>"
```

> 上面三行**故意不加行内注释**：注释得用 `rem`（cmd）或 `#`（sh），两者互不通用——写进代码块会让另一侧执行失败。步骤说明一律写在代码块外面。

自测判定：渲染退出码 0、产出 ≥2 份 HTML、验收无 `FAIL`。自测产物放 `_selftest/`，**不登记为交付物**。

## 七、禁止事项

- 不用 `--deterministic` 的产物冒充正式交付（它没有模型写的公式与讲解）。
- 不修改 `templates/teaching_template.html` 来绕过闸门（模板是渲染出口，改它会破坏所有档）。
- 不把 `warnings` 当噪声丢掉：它们指向"该有公式/数据的地方缺了内容"，属于要回场景映射修的问题。

---

## 附：维护者须知（同步上游 / 改脚本前必读，与运行时无关）

- 本目录的上游与本地修复边界见第五节；动画扩展由包装层内联，不手改生成 HTML。
- `run.cmd` 必须保持**纯 ASCII + CRLF**、`run.sh` 必须保持**纯 ASCII + LF**（理由与 `core.autocrlf` 的坑见 `mm-0-路径与会话隔离` 末尾的「维护者须知」）。
- 当前 smyy/agent 下只有组装版使用此渲染链路。旧 agnet/数模动画生成助手 是独立定义，本轮不写入该目录或运行态副本。以后明确同步此版本时应按整套模块、包装层、扩展与回归测试一起同步，不能只复制某一个模板；旧的“只允许 docstring 不同”规则不再适用于本地分支。
