---
name: mm-5-CUMCM论文模板
description: 数学建模论文 S5 两阶段规则：S5a 只搭论文框架并给每节最低完成标准；S5b 把初稿填充为标准论文，使用 LaTeX 编译 PDF 并交付完整源码包。论文作者和 S5 独立质检共同加载。
---

# mm-5-CUMCM论文模板

## 固定国赛论文模板

S5a 保留逐问论文框架与最低完成标准；S5b 和独立质检使用 mm-5 的 `build_paper.py`（`paper_spec.json` 确定性渲染）+ LaTeX 模板及《LaTeX编译与交付》。默认逐问独立章（`structure_variant=problem_chapters`），检验就近放在各问内。终稿只交付 LaTeX 源码与 PDF，另保留同源生成的 Markdown 审查稿，不生成 Word。默认电子版无前置页：摘要首页、正文次页、附录另页；参考文献默认 `verified_auto` 检索核验并渲染 `thebibliography`，附录沿用待用户填写规则。


本技能是用户模板、近三年优秀论文与修改意见的写作摘要，不是竞赛官方规则。来源及样例局限见 [references/来源与适用边界.md](references/来源与适用边界.md)。实际题面、用户本次明确要求和已核实的当年竞赛规则优先，样例不替代本案例事实。

论文生成分为两个**不可合并**的阶段：

| 阶段 | 只做什么 | 必读 | 交付 |
|---|---|---|---|
| **S5a 初稿框架** | 搭章节骨架、逐节写「最低完成标准」、规划图表与证据；不写完整正文 | [references/初稿框架与最低完成标准.md](references/初稿框架与最低完成标准.md) | `paper/paper_outline_v1.0.md`、`paper/draft_spec.json` |
| **S5b 标准化论文** | 填写 `paper_spec.json`，检索并核验文献，经 `build_paper.py` 同源输出 `.tex` 与 `.md`，编译 LaTeX/PDF 并做到图文相互对应 | [references/论文编写与深度规范.md](references/论文编写与深度规范.md)、[references/参考文献检索与核验规范.md](references/参考文献检索与核验规范.md)、[references/标准化论文格式规范.md](references/标准化论文格式规范.md)、[references/图文对应与图表规范.md](references/图文对应与图表规范.md)、[references/逐问写作与审核.md](references/逐问写作与审核.md) | `paper/paper_spec.json`、`paper/paper_v1.0.md`、`paper/paper_v1.0.tex`、`paper/paper_v1.0.pdf`、`paper/paper_v1.0_source.zip`、`qa/qa_paper_compile.json`、`paper/figures/*`、`paper/supporting_files.json`、`paper/layout_review.json`、`qa/qa_paper_layout.json`、`qa/qa_paper_format.json`、`qa/qa_paper_draft.json` |

S5b 的输入必须包含 S5a 实际交付的框架与 `draft_spec.json`；没有框架时不得直接跳到标准化。S5a 未确认前，S5b 只可做结构预检，不写正式正文。交付范围含论文时，按 [环境与交付链路预检](../mm-3-代码项目骨架与命名/references/环境与交付链路预检.md) 提前用原模板跑最小样例；S5a 定稿后、正文展开前复核实际标题、小节和图表语法。样例与正式证据隔离，不用烟测通过代替正式稿验收。

作者与独立质检共用 `references/逐问写作与审核.md` 的规则 ID：S5A-01～S5A-13 用于初稿框架，S5-01～S5-23 用于标准化论文。正文不粘贴技能、审核清单、会话路径或修改过程。

## 交付范围

论文唯一排版出口为 LaTeX → PDF，详见 [LaTeX编译与交付](references/LaTeX编译与交付.md)。默认随稿交付同版本 PDF 和源码 ZIP，不生成 Word 或使用 Word 转 PDF。Markdown 仅作为内容审查稿。模板在 `assets/cumcm-latex/`。

- S5a 初稿只有正文框架，承诺书、编号专用页、参考文献和附录都留到最终论文。参考文献默认 `draft_spec.references_mode=verified_auto`，并在 `reference_keywords` 写 5–10 个中英文检索关键词（仅离线或用户明确要求留空时设 `empty`、`[]`）。
- S5b 固定使用 `delivery_scope=full`。电子版无前置页，正文后必须有参考文献和附录。附录单独起页，章内只写 `【待用户补充附录】`。模板附录由用户填写，待填不阻断论文交付；缺必需正文证据或独立提交文件仍记 PARTIAL。
- AI 使用声明按适用模板/赛事要求单列，沿用模板时置于参考文献前；只据真实工具使用记录填写。缺记录列为待人工补齐，不能编造工具版本、提示过程或人工确认。
- `paper/supporting_files.json` 是内部覆盖和证据台账，即使不生成附录也必须交付，不代表已打包全部支撑文件。
- P1 按 [逐问审查与交付核对](references/P1逐问审查与交付核对.md) 对照 S4 证据、论文各处引用及题面要求的实际交付。S5b 和独立质检分别生成 `qa_paper_evidence.json`。

## 当前论文深度与参考文献

参考文献默认 `references_mode=verified_auto`：S5a 给出 `reference_keywords`（5–10 个），S5b 调用 `scripts/search_refs.py` 检索中文（`--cnki`）与英文（`--en`）文献并执行 `--verify paper_spec.json --write` 核验后写入 `paper_spec.json` 的 `references`（`verified: true`），正文以 `\cite{key}`/`\upcite{key}` 引用，由 `build_paper.py` 渲染为国赛 `thebibliography` 环境；严禁凭记忆编造或跳过核验。仅在离线不可检索或用户明确要求留空时退回 `empty`（留空标题、`references=[]`）。

新稿在 draft_spec 与 supporting_files 声明 `writing_profile=evidence_depth_v1`，必读 mm-5《论文深度标准》。每问核对选型、数学表达、求解过程、实算结果、解释与取舍、检验和局限；不设统一页数、字数、公式数或图数门槛，不为凑数造图或实验。S5a 框架防止写成正文的长度上限仍保留。

原始模板来自用户指定 CUMCMThesis 目录；运行态类与样式须和原件指纹一致，不改名、不换字体、不改版式。来源见 assets/cumcm-latex/TEMPLATE_SOURCE.md。

## 章节与逐问逻辑

无更具体模板要求时按 [references/指定论文框架.md](references/指定论文框架.md) 使用 `problem_chapters`：前四公共章 → 每问独立章（建立/求解/结果分析与检验）→ 模型的评价、改进与推广。S5b 另加参考文献、附录及同版 LaTeX/PDF。旧 `unified` / `per_question` 仅显式要求时使用。S5a 记录结构，S5b 严格沿用。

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
- **图表计划**：按题面交付和逐问解释需要规划，标明来源和正文锚点；不设统一数量，不编无证据结果图。
- **问题重述**：只允许 `1.1 问题背景` + `1.2 问题提出`/`问题要求`/`需要解决的问题` 三选一；不得同时出现“问题提出”和“需要解决的问题”，不得设“附件盘点/附件清单”。
- **结构变体**：`draft_spec.structure_variant` 为 `problem_chapters`（默认）、`unified` 或 `per_question`；unified 用一个「五、模型的建立与求解」+ 5.x 小节，per_question 每问一个「五/六/七……问题X模型的建立与求解」章且不留空总章；每问写 `question_template` 与 `subsections`，覆盖所选方法模板。
- 框架写完后经 `<RUN>` 运行 `"<MM5_SCRIPTS>/check_outline.py" --spec paper/draft_spec.json --outline paper/paper_outline_v1.0.md --out qa/qa_paper_outline_format.json`，有 FAIL 回改框架后重跑。
- `draft_spec.json` 的 `question_map` 必须覆盖题面每个问题的交付物；`planned_figures/tables` 必须区分 `schematic|result`、写来源与正文锚点。
- 缺关键题目、契约或分析返回 `BLOCKED`；缺运行结果不阻塞框架，但在 `missing_inputs` 与相关结果节明确标注。
- 框架完成后由独立质检按 S5A-01～S5A-13 审核；未通过不得进入 S5b。

## S5b 标准化论文规则

- 输入必须包含 S5a 的 `paper_outline_v1.0.md` 与 `draft_spec.json`；逐节按最低完成标准填充，不能删掉必需节或交付物来“完成”论文。
- **结构一致**：默认 problem_chapters 每问一个问题章，建立/求解/结果分析在章内，检验就近安排，不设空总章。严格按 `draft_spec.structure_variant` 写；unified 只保留一个「模型的建立与求解」总章，per_question 每问一个模型章且不留空总章；每问小节按 `question_template` 展开。`check_paper_format.py --spec` 的 C17 会对照实际标题。
- 先写并润色 Markdown 审查稿，再编写同主名 LaTeX，按《LaTeX编译与交付》编译 PDF、打包源码并检查；内容和证据必须一致。
- **版式**按 `assets/cumcm-latex/`，默认电子版无前置页。S5a 框架不编译，S5b 按《LaTeX编译与交付》运行真实编译与检查。
- **摘要** 按实际内容与摘要首页检查，关键词 3–5 个、词间用中文分号「；」且与摘要同页；摘要最后写，不介绍编程依赖或流程。必须用 `check_pdf_layout.py` 检查摘要首页、正文次页和附录分页；缺检查环境不能凭字数声称一页。
- **分点**：正文并列事项用（1）（2）（3）；假设/步骤用 1. 2. 3.；不得使用 Markdown 的 `-`/`*` 项目符号，不得同一节混用两套编号。`check_paper_format.py` 的 C10 会拦截 bullet，C18 会拦截关键词未用中文分号分隔。
- **图文**按 [references/图文对应与图表规范.md](references/图文对应与图表规范.md)：每图/表先引用后展示、有编号标题和 有实质内容的解释段；示意图标“示意”，结果图/表追溯到 S4 claim 或题面/facts；表格保留题面规定字段、日期、时段、单位。图数按解释需要，不用数量代替论证深度。
- 数学式用独立 `$$ ... $$` LaTeX 块，重要公式用 `\tag{1}` 连续编号；符号表与公式后“其中”释义完整说明决策量、已知量、索引、单位和范围。
- 题目规定表式允许超过五列；宽表可分组/续表，但保留指定日期、时段、字段与单位。
- 论文首页不放案例编号、阶段、版本和生成日期等流程元信息；作者姓名/单位、目录、页眉默认不生成，模板/用户明确要求时按格式规范输出，作者信息必须由用户提供。这些流程信息放交接与台账。关键结果可在摘要、结果表及结论合理重复，来源保持一致。
- 不强制每节首句先下结论或将论证拆成列表，按因果关系展开段落并用正常中文标点。“本文”是正常用语，不作禁词；删去无关赛题标签、宣传和流程话语。
- 仍加载 mm-0-文档书写规范；S5b 的公式、表格、图注与版式要求覆盖其冲突条款，其他阶段不变。

## 版本、缺项和导出

缺关键题目、契约、当前分析或可读模板说明返回 BLOCKED。用户明确要求提前写稿时，S5b 可出 PARTIAL / PAPER_STANDARDIZED，摘要及相关正文/表格显式待回填。有任何必需交付缺项或未解决的模型/证据冲突也只能 PARTIAL，不能靠删章节获得通过。

S5a 修订递增 `paper_outline_v1.x.md` 与 `draft_spec.json` 版本；S5b 写 `paper/paper_v1.x.md`、`paper/paper_v1.x.tex`、`paper/paper_v1.x.pdf`、`paper/paper_v1.x_source.zip`、`paper/supporting_files.json`、`paper/layout_review.json`、`qa/qa_paper_draft.json`；同会话修订递增版本并注明替代对象，不覆盖已交付旧版。作者自检不能代替独立 `qa_paper.json`，只有总控在证据齐全且独立审核通过后可判定 `DELIVERED`。

LaTeX 编译成功不证明数学正确或赛事合规。按《LaTeX编译与交付》核对 PDF 与 Markdown/S4、逐页检查并登记真实交付；未测项记 NOT_TESTED，不虚报版式通过。
