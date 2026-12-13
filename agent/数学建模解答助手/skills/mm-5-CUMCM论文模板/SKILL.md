---
name: mm-5-CUMCM论文模板
description: S5a框架、S5b同源论文与独立质检；按阶段加载结构、证据、真实文献核验、LaTeX构建和逐页验收规范。
---

# 论文阶段

**机械步骤替代**：作者收尾经核心速查stage_finalize一次调用本阶段机器检查并生成state、指针、登记及哈希。下列单项命令用于脚本内部、故障定位或原有独立复核，不在成功收尾后再重复执行；语义审核、逐问覆盖及独立验收仍须完成。

遵循 `mm-0-核心速查`。默认S5b首步内嵌框架，只交正式draft_spec，调用scripts/check_embedded_framework.py派生临时Markdown并跑原check_outline；机器通过才写正文，全部S5A语义并入最终独立QA。仅用户明确先看框架才单派S5a作者、脚本及总控审核；已有外部已审框架则复用。只用当前分析/已选模型/真实源码及S4冻结证据；缺关键题目/契约/分析BLOCKED；内嵌框架未生成先补，显式外部框架缺失BLOCKED，缺实算可PARTIAL并标【待用户回传运行结果】，不能填零或把示意、自检、样例当结果。

默认structure_variant=problem_chapters，每问独立章，模型建立/求解/结果分析在章内，检验就近；unified/per_question仅显式要求。新稿writing_profile=evidence_depth_v1，各问覆盖选型、数学表达、求解、实算、解释取舍、检验及局限；不统一限制页/字/图/公式数，不为凑数造内容。S5a防止写成正文的长度上限保留。

paper_spec.json是S5b内容源，build_paper.py同源渲染md/tex，再build_paper_latex.py编译PDF/源码ZIP；改源后重建，不手写排版壳、不改原cumcmthesis.cls/cumcm2026.sty。默认电子版无前置页/目录、摘要首页/正文次页/附录另页，不生成Word。

references_mode默认verified_auto：S5a规划5–10个本题中英文关键词，S5b以search_refs.py检索并--verify核真实文献，检索候选verified=false，另行核验后true；引文按首次出现编号、默认upcite，禁列而未引；仅离线不可检索或用户明确留空才empty与空条目/关键词。附录只留【待用户补充附录】由用户填，记deferred；题面必需正文证据/独立文件缺失仍blocking。

书目只收支撑本题背景、模型、算法或数据的资料；论文格式规范、排版教程、赛事通知/章程/参赛指南仅用于核对或支撑材料，不列入研究文献，不靠增加正文引用凑数。官方数据和领域技术标准按实际用途保留，筛选细则见参考文献规范。

## 按触发读取

| 当前工作 | 参考与脚本 |
|---|---|
| 搭S5a框架 | [初稿标准](references/初稿框架与最低完成标准.md)、[框架执行与交接](references/框架执行与交接.md)；选章节时读[指定框架](references/指定论文框架.md)，自检用scripts/check_outline.py --draft |
| 写S5b结构化内容 | [论文编写与深度规范](references/论文编写与深度规范.md)、[论文深度标准](references/论文深度标准.md)、[成稿执行与交接](references/成稿执行与交接.md) |
| 规划章节篇幅/摘要/图表 | [结构篇幅](references/结构篇幅与图文编排.md)、[图文规范](references/图文对应与图表规范.md) |
| 检索/核验/引用文献 | [参考文献规范](references/参考文献检索与核验规范.md)，scripts/search_refs.py |
| 确定正文格式或与mm-0冲突 | [标准格式](references/标准化论文格式规范.md)，本论文专用要求覆盖mm-0冲突条款 |
| 编译、分页、源码包、目视检查 | [LaTeX编译与交付](references/LaTeX编译与交付.md)，scripts/build_paper.py、scripts/build_paper_latex.py、scripts/check_pdf_layout.py、scripts/check_paper_format.py |
| 冻结/引用数值与交付要求 | [P1逐问审查](references/P1逐问审查与交付核对.md)，scripts/check_paper_evidence.py；P0按mm-4的P0逐问核验 |
| 作者自检 | [逐问写作与审核](references/逐问写作与审核.md)，S5a按S5A-01～S5A-13，S5b按S5-01～S5-23 |
| 框架审核（S5b最终独立、S5a总控） | [独立框架质检](references/独立框架质检.md)，独立运行check_outline.py |
| S5b独立审核 | [独立成稿质检](references/独立成稿质检.md)，独立运行证据/格式/PDF检查并逐页目视 |
| 核对缺项、变体、旧稿兼容及具体输出字段 | [论文阶段规则](references/论文阶段规则.md) |

作者与质检保留各自实际报告，不以作者PASS代独立审核。只有实证齐全、必需文件完整、文献/证据/格式/版式及独立QA通过且blocking为空，总控才DELIVERED；未测必需项不能PASS，模板附录待填不豁免题面要求。
