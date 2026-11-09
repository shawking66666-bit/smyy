---
name: mm-5-CUMCM论文模板
description: 数学建模论文 S5 两阶段规则：S5a 只搭论文框架并给每节最低完成标准；S5b 把初稿填充为标准论文，按用户指定论文的结构与 指定 PDF 实测字体/字号/行距/图文对应要求交付。论文作者和 S5 独立质检共同加载。
---

# mm-5-CUMCM论文模板

## 当前默认结构（2026-11-04 指定论文）

S5a、S5b 与独立质检必读 mm-5 的 `references/指定论文框架.md`，总控派发时一并注入。默认 `structure_variant=problem_chapters`、`structure_version=microgrid-reference-20261104`：逐问独立章、检验放问内，不因问数少自动切回 unified。字体排版按 `标准化论文格式规范.md` 的指定 PDF 实测参数，覆盖历史默认值。只参考框架和排版，本题内容仍来自实际分析、代码与 S4 用户结果。


本技能是用户模板、近三年优秀论文与修改意见的写作摘要，不是竞赛官方规则。来源及样例局限见 [references/来源与适用边界.md](references/来源与适用边界.md)。实际题面、用户本次明确要求和已核实的当年竞赛规则优先，样例不替代本案例事实。

论文生成分为两个**不可合并**的阶段：

| 阶段 | 只做什么 | 必读 | 交付 |
|---|---|---|---|
| **S5a 初稿框架** | 搭章节骨架、逐节写「最低完成标准」、规划图表与证据；不写完整正文 | [references/初稿框架与最低完成标准.md](references/初稿框架与最低完成标准.md) | `paper/paper_outline_v1.0.md`、`paper/draft_spec.json` |
| **S5b 标准化论文** | 把 S5a 的框架填充/修改成标准论文；按优秀论文格式排版，做到图文相互对应 | [references/标准化论文格式规范.md](references/标准化论文格式规范.md)、[references/图文对应与图表规范.md](references/图文对应与图表规范.md)、[references/逐问写作与审核.md](references/逐问写作与审核.md) | `paper/paper_v1.0.md`、`paper/paper_v1.0.docx`、`paper/figures/*`、`paper/supporting_files.json`、`paper/layout_review.json`、`qa/qa_paper_layout.json`、`qa/qa_paper_format.json`、`qa/qa_paper_draft.json` |

S5b 的输入必须包含 S5a 实际交付的框架与 `draft_spec.json`；没有框架时不得直接跳到标准化。S5a 未确认前，S5b 只可做结构预检，不写正式正文。

作者与独立质检共用 `references/逐问写作与审核.md` 的规则 ID：S5A-01～S5A-13 用于初稿框架，S5-01～S5-23 用于标准化论文。正文不粘贴技能、审核清单、会话路径或修改过程。

## 交付范围

- 默认输出中文题目、摘要、关键词与正文；保留「参考文献」章，条目按 `references_mode` 处理（默认 `user_fill`，待用户补充）。不默认加英文标题/摘要、建议信或“复现稿”等过程标签。题面要求的信件、方案、表格仍须完成。
- 附录 A 支撑材料文件列表、附录 B 实际使用的全部 Python 源码，本轮允许暂不生成；用户要求完整稿或题面/适用规则明确要求时才纳入。暂缓情况写交接，不在正文留空附录。
- AI 使用声明按适用模板/赛事要求单列，沿用模板时置于参考文献前；只据真实工具使用记录填写。缺记录列为待人工补齐，不能编造工具版本、提示过程或人工确认。
- `paper/supporting_files.json` 是内部覆盖和证据台账，即使不生成附录也必须交付，不代表已打包全部支撑文件。
- P1 按 [逐问审查与交付核对](references/P1逐问审查与交付核对.md) 对照 S4 证据、论文各处引用及题面要求的实际交付。S5b 和独立质检分别生成 `qa_paper_evidence.json`。

## 参考文献口径（2026-11-04）

平台没有联网检索工具；知网公开检索页依赖内网服务、登录与反爬，**不能可靠自动检索**。因此不自动抓取知网或任何网页，也不编造文献。参考文献由 `references_mode` 决定：

- `user_fill`（默认，用户未提供文献时）：保留「参考文献」章；章内写 `【待用户补充参考文献】` 并列出 `reference_keywords`（5–10 个检索关键词，供用户自行去知网检索）；正文引用位置用 `[待引]`；`supporting_files.references=[]`。`check_paper_format.py` 的 C6 记 WARN，不阻断交付。
- `user_provided`：只列用户提供或已核验可读的文献，正文按 `[1]` 与文末对应；不编 DOI、页码、作者；`supporting_files.references[]` 逐条登记 `verification_basis`。

S5a 在 `draft_spec.references_mode` 与 `reference_keywords` 记录；S5b 沿用并写入 `supporting_files.json`，不得中途改口径。用户提供文献后，可把 `user_fill` 升为 `user_provided` 并补条目。

## 章节与逐问逻辑

无更具体模板要求时按 [references/指定论文框架.md](references/指定论文框架.md) 使用 `problem_chapters`：前四公共章 → 每问独立章（建立/求解/结果分析与检验）→ 模型的评价、改进与推广 → 参考文献。旧 `unified` / `per_question` 仅显式要求时使用。S5a 记录结构，S5b 严格沿用。

问题重述默认仅设“1.1 问题背景”和“1.2 问题提出/问题要求/需要解决的问题”三选一；各问要求放在问题提出中，不另设重复的“需要解决的问题”。论文不设附件盘点章/节/表，必要数据来源和限制写入相关模型的数据处理段；facts 与内部台账继续保留。

问题分析、假设和建模求解均按真实问题编号对应。公共假设和符号集中列一次，逐问注明适用范围和新增项。每问按 `question_template` 选择小节：优化写变量/目标/约束/求解/结果，预测写数据/特征/模型/训练/误差，评价写指标/权重/评价/稳健，仿真写场景/模型/算法/结果/验证，几何写坐标/公式/求解/结果。非优化类问题不硬造目标函数；评价类必须写清指标、权重和归一化；预测类必须写清训练/验证窗口和误差指标。

先写正文及逐问结论，再据它们写摘要。摘要概括必要背景与总体路线，逐问写实际方法、关键结果及含义；不介绍编程依赖、平台流程或“对标省一”。名称、数字、区间、比例和结论与正文一致。

## 题目覆盖与结果证据

将 `problem_contract.tasks[].deliverables[]` 与题面原文逐项对照，保留已有 ID 和 source_refs。题面有而契约漏记的要求仍登记并反馈总控，不改上游契约。每项映射到正文小节、公式/表图和结果文件。不能用年度汇总代替指定日期、时段、字段或规定格式的表格。缺值保留原行列及单位，写 `【待用户回传运行结果】`，不能填零、省行或声称完成。

模型沿用 solution_map 已选路线并与实际源码核对；冲突登记并返回总控，不在写作时擅换模型。题面事实和附件统计指向题面/facts.json；所有实算数值与图表只消费通过 S4 的用户回传 claims.json 和 results_manifest.json。样例论文、HTML 合成数据和 S3 selftest 均不能提供正式结果。

证据 ID、来源、定位、单位和版本放台账；论文正文用自然语言、公式/图表号和正常文献引注。派生比例/合计只能从已核验 claim 透明换算，登记输入 claim_id、算式和单位；缺输入不计算、不运行模型补结果。无数据的敏感性分析只写拟检验方案，不伪造参数扫描表或声称验证通过。

## S5a 初稿框架规则

- 只写 `paper_outline_v1.0.md` 与 `draft_spec.json`：章节树、每节目的、每节最低完成标准、图表计划、证据与缺项。不得写完整摘要、完整正文或未核验结果。
- **长度上限**：outline 不超过 10,000 个中文字符；每节 `purpose` ≤150 字，`min_standard` 2–6 条；不得出现超过 300 字的完整正文段落。`check_outline.py` 对 >10000 字给 WARN，对 >12000 字或 ≥3 段长正文给 FAIL。
- 每节的最低完成标准必须是可勾选项，至少 2 条；空话（“内容完整”“论证充分”）不算标准。
- **图表计划**：至少 1 张总体思路示意图 + 每个问题至少 1 张解释图；确实不需要图的问写 `figure_exception_reason`。`check_outline.py` 的 O7 会拦截缺图计划。
- **问题重述**：只允许 `1.1 问题背景` + `1.2 问题提出`/`问题要求`/`需要解决的问题` 三选一；不得同时出现“问题提出”和“需要解决的问题”，不得设“附件盘点/附件清单”。
- **结构变体**：`draft_spec.structure_variant` 为 `problem_chapters`（默认）、`unified` 或 `per_question`；unified 用一个「五、模型的建立与求解」+ 5.x 小节，per_question 每问一个「五/六/七……问题X模型的建立与求解」章且不留空总章；每问写 `question_template` 与 `subsections`，覆盖所选方法模板。
- 框架写完后经 `<RUN>` 运行 `"<MM5_SCRIPTS>/check_outline.py" --spec paper/draft_spec.json --outline paper/paper_outline_v1.0.md --out qa/qa_paper_outline_format.json`，有 FAIL 回改框架后重跑。
- `draft_spec.json` 的 `question_map` 必须覆盖题面每个问题的交付物；`planned_figures/tables` 必须区分 `schematic|result`、写来源与正文锚点。
- 缺关键题目、契约或分析返回 `BLOCKED`；缺运行结果不阻塞框架，但在 `missing_inputs` 与相关结果节明确标注。
- 框架完成后由独立质检按 S5A-01～S5A-13 审核；未通过不得进入 S5b。

## S5b 标准化论文规则

- 输入必须包含 S5a 的 `paper_outline_v1.0.md` 与 `draft_spec.json`；逐节按最低完成标准填充，不能删掉必需节或交付物来“完成”论文。
- **结构一致**：默认 problem_chapters 每问一个问题章，建立/求解/结果分析在章内，检验就近安排，不设空总章。严格按 `draft_spec.structure_variant` 写；unified 只保留一个「模型的建立与求解」总章，per_question 每问一个模型章且不留空总章；每问小节按 `question_template` 展开。`check_paper_format.py --spec` 的 C17 会对照实际标题。
- 先写 `paper/paper_v1.0.md`（内容源），再跑 `build_paper_docx.py` 生成 `paper/paper_v1.0.docx`；两者内容必须一致，DOCX 不得另行改数。随后运行 `check_docx_layout.py` 与 `check_paper_format.py --supporting ... --layout ...`，有 FAIL 回改 Markdown。
- **版式**按 [references/标准化论文格式规范.md](references/标准化论文格式规范.md)：A4、上下 2.54cm、左右约 3.175cm；首页题目/摘要/关键词一页；题目 16 pt 黑体居中（固定 31.1 pt 行距）、“摘要”四号黑体、一级标题四号黑体、二级标题小四黑体、三级标题小四黑体顶格、正文小四宋体固定 19.5 pt 行距首行缩进、图题约 10 pt 宋体、表内 12 pt 宋体、参考文献正文小四宋体固定 19.5 pt 行距、页脚居中页码（小五）；关键词 3–5 个、词间用中文分号「；」；图下表上、公式右侧编号、无封面/目录/页眉（模板要求时按规范生成作者、目录、页眉）。
- **摘要** 650–800 个中文字符（硬上限 820），关键词 3–5 个、词间用中文分号「；」且与摘要同页；摘要最后写，不介绍编程依赖或流程。必须用 `check_docx_layout.py` 导出 PDF 验证第 1 页摘要/关键词、第 2 页从“一、问题重述”开始（模板要求目录时加 `--toc`，验证第 2 页目录、第 3 页从问题重述开始）；无转换工具记 NOT_TESTED，不能凭字数声称一页。
- **分点**：正文并列事项用（1）（2）（3）；假设/步骤用 1. 2. 3.；不得使用 Markdown 的 `-`/`*` 项目符号，不得同一节混用两套编号。`check_paper_format.py` 的 C10 会拦截 bullet，C18 会拦截关键词未用中文分号分隔。
- **图文**按 [references/图文对应与图表规范.md](references/图文对应与图表规范.md)：每图/表先引用后展示、有编号标题和 ≥40 字解释段；示意图标“示意”，结果图/表追溯到 S4 claim 或题面/facts；表格保留题面规定字段、日期、时段、单位。图数目标为“问题数 + 1”（总体图 + 每问一张），不足时在 `supporting_files.json` 写 `figure_exception_reason`。
- 数学式用独立 `$$ ... $$` LaTeX 块，重要公式用 `\tag{1}` 连续编号；符号表与公式后“其中”释义完整说明决策量、已知量、索引、单位和范围。
- 题目规定表式允许超过五列；宽表可分组/续表，但保留指定日期、时段、字段与单位。
- 论文首页不放案例编号、阶段、版本和生成日期等流程元信息；作者姓名/单位、目录、页眉默认不生成，模板/用户明确要求时按格式规范输出，作者信息必须由用户提供。这些流程信息放交接与台账。关键结果可在摘要、结果表及结论合理重复，来源保持一致。
- 不强制每节首句先下结论或将论证拆成列表，按因果关系展开段落并用正常中文标点。“本文”是正常用语，不作禁词；删去无关赛题标签、宣传和流程话语。
- 仍加载 mm-0-文档书写规范；S5b 的公式、表格、图注与版式要求覆盖其冲突条款，其他阶段不变。

## 版本、缺项和导出

缺关键题目、契约、当前分析或可读模板说明返回 BLOCKED。用户明确要求提前写稿时，S5b 可出 PARTIAL / PAPER_STANDARDIZED，摘要及相关正文/表格显式待回填。有任何必需交付缺项或未解决的模型/证据冲突也只能 PARTIAL，不能靠删章节获得通过。

S5a 修订递增 `paper_outline_v1.x.md` 与 `draft_spec.json` 版本；S5b 写 `paper/paper_v1.x.md`、`paper/paper_v1.x.docx`、`paper/supporting_files.json`、`paper/layout_review.json`、`qa/qa_paper_draft.json`；同会话修订递增版本并注明替代对象，不覆盖已交付旧版。作者自检不能代替独立 `qa_paper.json`，只有总控在证据齐全且独立审核通过后可判定 `DELIVERED`。

DOCX 由确定性脚本生成，不保证公式 OMML、字体、分页和图片在每台机器上完全一致；导出后必须按实际模板检查摘要页、分节页码、公式、图表、字体与身份信息。未能真实打开 DOCX 逐页目视核验时，`layout_review` 相应项记 `NOT_TESTED`，不得声称版式保真。纸质模板的承诺书、编号专用页不混入电子正文。
