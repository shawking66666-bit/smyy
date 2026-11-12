# SMYY 分析动画接入契约

本目录是模板库的运行时快照。先从 [index.json](index.json) 选画布和组件，再读 [组件手册](AGENT.md) 核对字段。真实题目的数据、模型、解释和来源仅进入本次 scene_map 与生成文件。模板文件保持通用，更新时同步运行时和重新生成的 index。

## 分档与渲染

沿用 S2 的 plan → seal → merge。三个子命令都加 `--protocol puzzle-v1`，其余路径、分析版本和哈希对账与实现 Skill 一致。每档填写 `{"protocol":"puzzle-v1","name":"全局问题分析","scenes":[...]}`，逐问档名用「问题一分析」等实际题序。档内 1–3 幕，数量、标题和来源逐幕与当前分析分镜一致。全局与各小问各生成一份 HTML，文件可离线打开。工作台的 Blob 预览使用外部档位切换，页面内相对链接用于直接打开文件时切换。

整批直接渲染时，scene_map 顶层写 `{"protocol":"puzzle-v1","title":"…","parts":[...]}`，以 `render_animation.py --analysis-only --scene-map … --facts … --problem … --analysis-brief … --out-dir …` 渲染，每档传一个当前 analysis_result.json。之后用验收 Skill 的 `check_animation.py --analysis-only`。

每幕字段：

| 字段 | 写法 |
|---|---|
| `h1` | 当前分镜的 claim，画布开场标题沿用它 |
| `title` | 可选，播放器顶栏短标题 |
| `source_anchor` / `takeaway` | 分镜来源锚点与一句本幕判断；同时把依据和判断写入画布里的可见说明 |
| `board` | 画布组件 spec，优先选择 `single-act`、`single-act-rail` 或 `single-act-duo` |
| `visual_choice` | `{slot,purpose,reason}`，指向 base slots 里本幕的主图 |
| `script` | `[{value,focus,caption,hold}]`；focus 是槽位 ID。只聚焦证据时省略 value。逐问须演示至少两个已登记条件 |

真实序列可在数组字段写 `{"from":"facts:<键>"}`。折线点写 `{"from":"facts:<纵轴键>","as":"points","x_from":"facts:<横轴键>"}`。只有横轴确为样本序次时才省略 x_from，此时生成 1 起的序次。派生或示意数据须在图旁标出算法或假设，来源不明确时回报缺口。组件接收纯文本，禁止嵌入自编 HTML、SVG、JS。

封存和渲染在 facts 展开后逐条件检查折线点数和显式 `match` 目标。失败时按档位、幕和字段修正当前草稿，重跑封存后再交付。折线每序列 2–80 点；长序列按观众问题选择时窗或聚合，在图旁写明口径。仅供读数的图可写 `pick: false`。

## 选图和动效

正文、步骤、定义、表格和联动说明中的行内公式用 $…$ 或 \(…\)，独立推导用 $$…$$ 或 \[…\]。公式卡的 expr 推荐用 $$…$$，旧的 Unicode 表达式仍可用 terms 做术语高亮。公式分隔符内写完整 LaTeX，动态读数放在公式旁的纯文本字段。JSON 中 LaTeX 命令的反斜杠须写成双反斜杠，例如 "$\\frac{a}{b}$"。渲染器在构建时生成 MathML，转换失败会保留原文并在 quality_report.json 标出分档。

| purpose | 首选方向 |
|---|---|
| trend | 折线、面积或时间带，讲连续变化 |
| comparison | 柱、条或点图，讲同量纲的离散对照 |
| classification | 阈值散点、矩阵，讲归类边界 |
| relationship | 关系图、桑基，讲节点联系和数据流 |
| process | 关系图、甘特、瀑布，讲过程与先后 |
| distribution | 箱线、散点、热力矩阵，讲离散度和分布 |
| threshold | 带基准的折线、柱、仪表或矩阵，讲条件与达标 |

先按本幕的观众问题选型，再比较其他档的主图。可替换时优先使用更适合且不同的图，避免用条形图讲依赖、分类或机制。确需共用同一图型时在 reason 写明共同指标、标尺或比较目的。质量报告列出跨档重复主图，由独立质检按用途复核。

图元、滑杆、读数、解释和证据从同一条件取值。数据未变时仅更新选中态。自动讲解依次聚焦对推理有意义的区域，结合图上变化和短句讲清证据；不要为增加数量重复播放入场。保留减少动效、暂停、重播和窄屏阅读。尚未求解的结论继续标为待验证。

puzzle-v1 是当前唯一生成协议。旧检查点须按当前分析和事实重新封存。
