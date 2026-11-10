---
name: mm-2-分析到场景映射
description: 将已审核分析和附件事实映射为逐问差异化 scene_map.json：全局三幕、每问三幕（至少两幕），每幕按原型对齐规范组织主视觉、解释卡、数据层与 takeaway 收尾。不重新解题、不编造数值。
---

# mm-2-分析到场景映射

默认 S2 执行 [内部提纲与分析模式契约](references/差异化讲解与过程舞台.md)。题目解析智能体确定分镜，S2 核对当前版本、选模与来源，将分镜映射到组件。使用 `--analysis-only` 时按全局 3 幕、小问 2–3 幕、每幕至少 2 块执行。每问使用能改变比较对象或判定的 `evidence` 或 `story`。下文旧版的块数、具体日期图、结果面板和动效数量要求仅适用于旧调用。

## explanation-v1 开发分流

父任务显式指定explanation-v1时先读实现Skill的`templates/explanation-v1/README.md`，通过list/get精确版本选型，按global/question schema填配置；action/state_bindings/feedback_rule_id仅使用注册能力。三个全局与六类小问为local-prototype，支持单幕；full为全局三幕或小问2–3个不同模板且证据收尾，配方见recipes/question。过程和时间线只由显式seek推进数据索引，纯讲解拍不推进时间；未提供结果保持pending。生成用render_explanation.py并显式提供实际来源清单，非教学小问selection_ref必须指向当前JSON选模，不改模型套模板。下文固定幕数/四块/scene_map规则只适用于旧协议。全部为本地原型，真实智能体交接未通过，不把单幕或本地full冒充完整S2闭环。

### 读取与选型

1. 读父任务注入的当前 `analysis_result.json`，按实际 `primary_artifacts` 读取对应的整题或逐问分析。用 `problem_contract` 和 `facts` 核对条件、数据和依赖，用 `solution_map` 或本问 `selection.json` 核对已选模型。结果只使用已验证的本问引用，缺失则保持 `pending`。
2. 按下表用 `list_templates --scope --purpose --data-shape --mode` 查询。候选必须可渲染，再用 `get_template` 读取返回的精确版本和约束。某小问可选多个机制，但完整档限两至三幕，最后放证据幕。某问缺已选模型、关键分析或适用机制时，列出缺件或反馈 `UNSUPPORTED_CAPABILITY` 给总控。
3. 从当前分析提取任务、选模理由、机制、可操作的观察、条件性结论和检验。逐项记录实际 `scene_id/step_id → source_ref → 文档版本及标题或 JSON Pointer`，用这张覆盖表核对关键点后再生成。输入清单只绑定本档引用到的文档，某问专属分析、选模和结果使用该问的版本。

| scope | 讲解任务 | purpose / data-shape | 模式及输入条件 |
| --- | --- | --- | --- |
| global | 目标、对象与关系 | `objects-and-relations` / `object-graph` | explain，已确认的对象与关系 |
| global | 问题地图 | `question-dependencies` / `question-dag` | explain，真实问题列表及显式依赖 |
| global | 分析路线 | `analysis-route` / `three-stage-route` | explain，输入、方向、验证三段 |
| question | 参数影响 | `parameter-effect` / `scalar-function` | explain 或 compute，一元登记公式及参数范围 |
| question | 约束边界 | `interval-constraint` / `scalar-interval` | explain 或 compute，一维变量和闭区间 |
| question | 同口径对照 | `paired-comparison` / `paired-scalars` | explain，同单位的两组标量及来源 |
| question | 过程迁移 | `state-transfer` / `entity-frames` | explain，来源明确的实体和完整状态帧 |
| question | 信息与决策时点 | `information-timing` / `decision-windows` | explain，已知信息时点及决策窗口 |
| question | 结果证据 | `evidence-review` / `claims-and-checks` | explain，待检验项或实际核验结果 |

### 修改与失效

用户只调整标题、讲解文字或标量控件初值时，读取旧档配置和当前来源，用 `check_sources` 核对版本，再用 `render_explanation.py --previous` 生成到新的档目录并独立 QA。若返回 `STALE` 或 `STALE_SOURCE`，把受影响档交总控在现有问级台账打标，保留旧档并等待重做决定。已选模型、公式、结果或依赖关系变化时走原上游编排，按受影响问重新映射，使用其余问当前已验收的交付。

**先读 [references/原型对齐规范.md](references/原型对齐规范.md)**：它是 `template/原型` 的可执行提炼，规定每幕的解剖、组件配方、推荐骨架与反模式。**再读 [references/数值口径与证据核对.md](references/数值口径与证据核对.md)**：时间维度、功率/电量、价格倍数、平均与具体、结果与推断、证据链六本账，写 scene_map 前逐条过一遍。本 Skill 只负责把分析映射进这套结构，不另起一套页面骨架。

## 输入前提

父任务已注入题目 PDF 与附件的**本轮可读路径**（可以是平台注入的 `inputs/...`）。没有拿到真实路径时返回 `BLOCKED`，不要扫盘找附件。

## 第一步：盘点输入（必做，不可跳过）

**先看输入是哪一种**，再决定要不要整备：

| 输入形态 | 动作 |
|---|---|
| 已经是「题目目录 + `附件/`」结构 | 直接跑下面的 `probe_inputs.py` |
| 平台聊天上传的平铺文件（`uploads/` 下一堆散文件） | **先整备**（只复制归类、不改内容）：`<RUN> prepare_input.py --pdf <题目.pdf> --title <题名> --out-dir artifacts/<case_id>/input <附件文件…>`，产出 `artifacts/<case_id>/input/<题名>/input_manifest.json` 及其同目录的题面与附件 |

```
<RUN> probe_inputs.py --problem "<题目目录或题目 PDF 的绝对路径>" --out-dir "artifacts/<case_id>/analysis"
```

`<MM2_SCRIPTS>` 的探测方法见 `mm-0-路径与会话隔离` 第四节（脚本路径因部署而异，首次使用必须先探测）。

产出：

| 文件 | 用途 |
|---|---|
| `<out-dir>/input_digest.md` | 题面正文 + 附件结构说明 + **已计算事实摘要**（你读这个） |
| `<out-dir>/facts.json` | 附件事实（渲染脚本据此把真实数组注入 chart；你只引用键名，不抄数组） |
| `<out-dir>/pages/page_NN.png` | 题目页码图（用 `read_image` 看，**公式以图为准**：文本层会把分式/上下标拉平） |

三项都落在 `--out-dir` 指定的目录下（上面命令里是 `artifacts/<case_id>/analysis/`），**不是固定的 `truth/facts.json`**。下游（渲染脚本）要用同一个实际路径，别按文件名猜目录。

盘点后先做三件事：
1. 用 `read_image` 逐页看页码图，核对文本层里的公式与数字有没有被拉平或错位；
2. 数清**题目问数**（问题一/二/…），它决定档数 = 1 + 问数；
3. 读 `facts.json` 的 `_catalog` / `_series` / `_series_meta` / `_stats` / `_labels` / `_notes`，确认每份附件支撑哪一问；`_notes` 里列出的读取问题必须如实反映到场景里（例如某份结果是空模板，就在对应幕标"待运行"）。**每条序列先看 `_series_meta` 的维度标记**（日内时刻谱 / 日序列 / 单日时刻谱 / 逐日固定时刻），维度决定它能配哪种滑杆。

### 第一步半：写「口径账本」（每问一行，先于 scene_map）

在草稿里为每个问题记下六项，写 scene_map 时逐项落位：

| 项 | 要写清的内容 |
|---|---|
| 时间维度 | 本问用的是 144 段 / 365 天 / 24 h 提前量 / 其他；滑杆与图必须同长度 |
| 功率与电量 | kW 与 kWh 的换算；`Δt = 1/6 h`；容量与功率不要混写 |
| 报告期 vs 数据期 | 数据覆盖多少天、报告期多少天、暖机期/剔除日怎么处理 |
| 价格口径 | 计划/调整/紧急购电分别是多少倍；倍数含不含原价；不明确就标「口径待核对」 |
| 具体 vs 平均 | 本问至少引用哪条 `:row` 具体日期/具体条件序列；平均曲线只作背景 |
| 结果状态 | 已审核分析里有没有数值结果；没有就写「待运行」并列出输出字段，不得用输入曲线冒充结果 |

## 第二步：产出 scene_map.json

先读 `references/原型对齐规范.md` 与 `references/差异化讲解与过程舞台.md` 决定每问的主视觉和讲解方式，再按 `references/scene_schema.md` 的字段契约写 `artifacts/<case_id>/analysis/scene_map.json`。

- 第一档固定 `name="全局问题分析"`，**恰好 3 幕**：对象与关系 → 附件与任务矩阵 → 共同底座（变量/边界/评价口径）；
- 其后每个子问题一档，`name="问题N分析"`（中文数字），**3 幕为宜、至少 2 幕**：新增条件与主视觉 → 机制/推导/算法 → 结果与交付闭环；
- 每幕 `h1`/`lead` 非空、`blocks` ≥ 4；必须有一个**主视觉**（手绘 SVG／`chart`／`flow`／`matrix` 之一）和至少一种真正改变对象/模型/数据状态的交互；短文字不靠无关图补齐；
- 每幕必须有 `takeaway`，含 `syllabus`（对应题面哪一问/哪条交付）与 `conclusion`（本幕判断），渲染为「赛题对应与结论小结」卡片；
- 问题档必须在本档内重述本问真正用到的公式与符号口径，不能只写「同问题二」；
- 数值只来自三步：(a) 题面明确给出，(b) `chart` 块用 `spec.from = "facts:<键名>"` 引用真实序列，(c) 明确标注为示意/待运行。**没有第四种**。
- 每个 chart 的 `drag` 与配对 slider 的 `chartIds` 必须双向声明，且滑杆长度 = 图表点数；同一滑杆只驱动同维度曲线（日序列不能拖 144 段谱）。滑杆建议写 `readouts`，让拖动同步显示该时段的派生量（电费、净负荷等）。
- 每问至少一个连续过程演示（`flow` ≥3 节点，或 `explain-story` ≥3 拍且同一对象连续移动）；只有 `steps` 不算。**整份动画至少有一问用 `explain-story`** 做真正的连续形变演示（机制/滚动/优化过程最适合），其余问可用 `flow`，避免每问都套同一个舞台。
- **动画密度**：每幕 ≥8 个动画元素，每问至少一个会自动演示的主视觉。图表入场会从左到右绘制、SVG 路径会描边、KPI/计数器会滚动、表格行/卡片/节点逐拍入场；不要整幕只有静态文字卡和一张不动的图。质量报告会统计 `motion_scores` 并点名低密度场景。
- 每问首幕的主视觉和块序列要与其他问不同；三个以上问题档首幕布局完全相同会被结构闸门拒绝。
- 每问至少一张具体日期/具体条件图（`:row` 或明确条件的序列）；全用 `:slot_mean` / `:daily_mean` 会被质量报告点名。
- 结果幕必须有结果/交付面板：有已审核结果就画结果表/图并写 `source`；没有就标「待运行」并列出输出字段与核验口径，不得用输入曲线冒充结果。
- 每幕写 `source_anchor`；每张 chart 写 `source`；派生序列写清公式并标「按模型公式派生，非最优解」。
- 单位与计价口径按 `数值口径与证据核对.md` 核对；不明确的倍数用 `<span class="badge w">口径待核对</span>`，强结论必须带前提或「待运行验证」。
- `lead` 最多 2 段、合计 ≤240 字；优先图形/表格/公式，避免整屏文字。

**分次写盘**：先写合法骨架——全局 3 幕完整，每个问题档先写 `"scenes": []` 占位；再用 `edit_file` 逐问替换占位为 2–3 幕，单问过长时先写第 1 幕再追加第 2/3 幕。每次编辑后都必须保持 JSON 合法（无注释、无尾逗号、无 markdown 代码块包裹）。不要一次输出整份 15 幕 JSON。

## 第三步：交给渲染

scene_map 落盘后不要再手工拼 HTML —— 交给 `mm-2-Web动画实现规范` 的 `render_animation.py`，它负责清洗、结构闸门、真实数组注入与模板填充。

## 失败分支

| 情况 | 动作 |
|---|---|
| 题面正文为空且没有页码图 | `BLOCKED`，列出问题（可能是扫描件或加密 PDF） |
| 附件读不出或 `_notes` 提示解析失败 | 若影响图表 → `PARTIAL` 并在对应幕标"数据缺失"；若整档无法成立 → `BLOCKED` |
| 问数无法判定（题面表述含糊） | `[HITL_REQUIRED]` 交父编排，给出你判断的候选问数与依据 |
| 结构与闸门冲突 | 以**闸门**为准（见实现规范），改 JSON 重跑，不要改闸门或本文 |

## 自检

- [ ] 档数 = 1 + 问数，第一档 3 幕、问题档 3 幕（至少 2 幕）
- [ ] 每幕 `h1`/`lead` 非空、`blocks` ≥ 4、有主视觉与有效交互、有 `source_anchor`
- [ ] 每幕都有 `takeaway.syllabus` 与 `takeaway.conclusion`
- [ ] 遮住标题仍能区分不同问题的对象和机制；没有每问同一套节点舞台
- [ ] 无封面/概览/题面原文/禁用开场词（题目原文、题面原文、赛题原文、原题全文、封面、内容概览）
- [ ] 每个 chart 的 `from` 键名都能在 `facts.json`（`--out-dir` 下的那份）里找到，且序列维度与滑杆长度一致
- [ ] 每问有连续过程演示（flow 或 explain-story）；三问以上首幕布局不完全相同
- [ ] 每幕动画元素 ≥8（图表/SVG 路径/flow/KPI/表格行/卡片入场），不是整屏静态文字卡
- [ ] 每问至少一张具体日期/条件图，不全用 `:slot_mean` / `:daily_mean`
- [ ] 结果面板区分「已算」与「待运行」；没有用输入曲线冒充最优结果
- [ ] kW/kWh 换算、倍价口径、报告期与数据期都写清；不明确处标「口径待核对」
- [ ] 没有把示意数字写成实测结论；缺数据处明确标注
- [ ] 问题档内重述了本问公式与符号口径
