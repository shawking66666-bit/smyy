# Task: 按用户指定微网论文优化 S5 框架

## Status

READY_TO_REVIEW

## Kind

Bounded

## Goal

将用户指定《基于多阶段滚动线性规划的微网与外部电网电力调控策略研究》的逐问分章结构设为论文智能体默认框架，统一 S5a、S5b、总控、独立质检及确定性检查器；按用户澄清同时参考字体排版，接入 DOCX 构建脚本，不参考论文内容。

## In Scope

- 默认 problem_chapters：公共前四章，每问独立章，章内建立/求解/结果分析及检验，末尾评价改进推广、参考文献、按需附录。
- 旧 unified/per_question 显式选择仍兼容；字体采用 PDF 实测值覆盖旧格式表冲突项，保留文献口径和 S4 证据边界。
- 保留开始任务前 check_outline.py 的未提交变更，在其基础上补齐检查器一致性。

## Out of Scope

不改前端、后端、数据库、运行环境及已有用户论文；不发布远端定义，不运行题目求解代码，不复制样例数值、模型、源码或参考文献。生成单独的排版说明样张以供审阅，不是题目解答。

## Acceptance Criteria

1. 可读参考结构包含原文前四章、每问模型/求解/分析、评价改进推广及按需附录，明确样例的编号/内容错误不可照抄。
2. 总控、作者、质检和共用规范默认使用同一框架，3–4 问也不自动切回 unified；保留用户明确结构要求优先。
3. 真实检查器接受逐问章及章内检验，拒绝缺问、混合总章、缺建立/求解/结果分析；两个旧变体继续通过相关结构项。
4. DOCX 生成器实际写入题目黑体16 pt、一级/摘要14 pt、二三级12 pt、正文宋体12 pt/西文 Times New Roman、固定19.5 pt行距和24 pt首行；运行 OOXML 检查并尝试渲染。
5. 有可重复检查记录和差异检查，静态结果不宣称为模型遵循、DOCX 版式或远端部署验证。

## Plan

1. 提取 PDF 并目视核对相关页，调研开源 CUMCMThesis。
2. 更新共享框架及各入口规则，补齐结构检查。
3. 用真实检查器执行正反例，登记证据。

## Decisions

- 指定论文同时提供框架和字体排版；字体字号由 PDF 元数据实测，间距/页边距按坐标近似，不作为内容来源。
- 检验放逐问章内，不再强制单独的全篇检验章；题面要求的检验不能省略。
- 开源调研：latexstudio/CUMCMThesis，仅参考结构组织，不下载或引入依赖。

## Evidence

| 验收项 | 验证 | 结果 |
|---|---|---|
| AC1 来源 | pdftotext 提取标题，pdffonts/pdfplumber 检查第 1/2/4/5/30/33 页字体与坐标；目视第 2 页 | 已落实框架及排版参数，不复制正文 |
| AC2 规则一致 | 人工复核总控、两作者、质检、mm-5 及参考规范 | 默认 problem_chapters；旧结构仅显式要求 |
| AC3 结构 | 捆绑 Python 执行 scripts/verify/test_paper_reference_framework.py | 9 tests PASS，覆盖正例、缺问、缺小节、混合总章、旧变体及实际 OOXML 样式 |
| AC4 DOCX | build_paper_docx.py 默认样式及真实 docx 读取 | 题目16/章14/节12 pt、黑体宋体、西文、19.5 pt 行距、24 pt 缩进、左右3.175 cm 检查通过 |
| AC4 分页 | canonical render_docx.py；check_docx_layout.py 经 WPS/Word COM/soffice 尝试 | 无转换工具，NOT_TESTED；未生成 PDF，不声称逐页视觉通过 |
| AC5 回归/差异 | node --test tests/paper-sources.test.mjs；git diff --check | 20 PASS；差异检查通过 |

排版说明样张与 NOT_TESTED 报告在 outputs/paper-reference-20261104；并非当前题目的解答。未改后端、前端或 .env，未发布/重载远端智能体，未执行真实 LLM 论文生成。
