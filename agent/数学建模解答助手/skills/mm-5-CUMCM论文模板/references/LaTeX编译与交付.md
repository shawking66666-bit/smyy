# LaTeX 编译与交付（S5b）

本规范替代历史 Word 构建、转换及前置页规则。论文只生成 LaTeX 与 PDF，Markdown 保留为内容审查稿，不能冒充已编译论文。

## 环境和模板

先遵循 [环境与交付链路预检](../../mm-3-代码项目骨架与命名/references/环境与交付链路预检.md)：本次含论文时，将工具、原模板和最小样例的编译/检查前置到正式写作前；S5a 确认后复核其实际结构。沿用下文脚本，不因预检另换工具链；缺项按能力分别记录，继续独立可做工作。只预检过开发机时，不宣称平台环境就绪。

本轮首次确认 xelatex、latexmk、pdftotext、pdftoppm 可用。平台运行环境需预装 TeX Live、ctex、原模板所需字体（含 Times New Roman、Arial 与平台对应中文字体）、模板宏包和 Poppler；开发机能运行不代表平台已具备。缺少时报告具体命令、字体或宏包，不静默安装，不退回 Word。

将 `assets/cumcm-latex/` 中的类、样式、来源说明及入口复制到本会话 `artifacts/<case_id>/paper/`，入口改名 `paper_v<版本>.tex`，采用润色稿时保留 `_polished`。与同版 `.md`、`.pdf` 同主名。保持相对路径，不修改技能定义区的模板。类与样式逐字节保留用户原模板，不替换字体或改类文件；来源与哈希见 `TEMPLATE_SOURCE.md`。

默认 `withoutpreface` 电子版：第 1 页为题目/摘要/关键词、第 2 页开始问题重述，参考文献后附录另起页；无承诺书、编号专用页、目录和身份信息。不是赛事合规承诺。用户要求其他版式时先据真实模板适配，不能用默认检查虚报合规。

## 写作和对应

先完成及润色 Markdown，再按同一版本编写 LaTeX。不是让模型重新写一篇论文：标题、段落、关键数字、结论、公式、表图、文献与缺项须逐项对应。内容变更同时修订审查稿与台账，重新核对 S4 来源。独立质检必须对照 PDF 实际提取文本，不能只审 Markdown。

- 原生数学环境 `equation/align` 配合 `label/ref`，图题在下、表题在上。沿用逐问结构与各节最低完成标准。Markdown 中保留既有 `$$`/编号格式用于现有静态审查，TeX 不重复加号。
- 图表只来自题面/facts 或通过 S4 的证据，矢量 PDF/清晰 PNG；不运行求解器补结果，不从动画截图取得结果。
- 结果片段可由已核验来源生成后 `input` 引入；生成件不手改。普通文本中的 `% & _ #` 等转义，数学内容保留 TeX 语法。
- 参考文献默认 `references_mode=verified_auto`：通过 `search_refs.py` 检索并 `--verify` 核验后填入 `paper_spec.json`，正文以 `\cite{key}`/`\upcite{key}` 引用，由 `build_paper.py` 自动生成国赛 `thebibliography`；严禁编造文献。仅离线不可检索或用户明确要求留空时退回 `empty`（留空标题、`references=[]`）。附录待用户填写与真实 AI 使用说明仍保留。

## 构建与检查

`<RUN>` 与脚本位置遵循 mm-0，所有产物在本会话内。脚本参数下列 `paper/`、`qa/` 均相对 `artifacts/<case_id>/`，实际调用应补完整的会话内路径或在该案例目录运行。

```text
<RUN> "<MM5_SCRIPTS>/build_paper_latex.py" --tex paper/paper_v1.0.tex --out paper/paper_v1.0.pdf --report qa/qa_paper_compile.json
<RUN> "<MM5_SCRIPTS>/check_pdf_layout.py" --pdf paper/paper_v1.0.pdf --out qa/qa_paper_layout.json
<RUN> "<MM5_SCRIPTS>/check_paper_format.py" --final --markdown paper/paper_v1.0.md --pdf paper/paper_v1.0.pdf --base-dir paper --supporting paper/supporting_files.json --spec paper/draft_spec.json --layout qa/qa_paper_layout.json --out qa/qa_paper_format.json
```

另按 P1 规范运行 `check_paper_evidence.py`。编译报告记录真实命令/退出码、输入与 PDF 哈希、编译日志和实际源码依赖。缺字、未定义引用、编译失败不能交付为完成；修源文件再编译。Overfull 警告须结合页面修复，不靠压字号凑页。

用 `pdftotext -layout` 核对 PDF 中摘要/正文/表格的关键数值、单位、结论和待补标记与审查稿及 S4 一致。用 `pdftoppm -png -r 100 <PDF> <会话内检查目录>/page` 渲染并通过 read_image 逐页检查公式、图表、分页、乱码和溢出。`layout_review.json` 写 PDF 哈希、实际检查页码、截图路径和逐项结果。未实际目视的项为 NOT_TESTED；自动检查 PASS 仅代表该脚本覆盖的结构规则。

## 前端交付

版面检查页图统一写 `qa/paper-pages/`，同一未发布且未被审核绑定的工作版本使用固定 page 前缀重渲染，不再复制到 paper/results 或新增 pass/final/时间戳目录。现有逐页检查要求保留；最终审核绑定真实 PDF 哈希及本次页码，只引用该 PDF 实际页数对应的图，不把旧版遗留页图当作当前证据。正式修订及已发布/审核引用证据仍按 mm-0 版本规则保护。

页图和编译中间件不作为论文成果逐张登记；独立质检必需的页图通过现有 layout_review 路径交接。源码包不包含 `.latex-build`、页图、日志、未引用旧稿或其他 ZIP；保留全部实际引用源码、图表、原模板、来源许可与重编译命令。同版 Markdown、LaTeX、PDF 和源码 ZIP 属于必要的不同用途，不能为减少格式省掉。

编译写盘不是完成交付。在结束前通过 `submit_result` 登记真实的同版 PDF、`paper_v1.0_source.zip`、`.md`、台账及 QA；path 用本会话内相对路径，不带会话 ID。不把 `.latex-build` 缓存列成主要产物，编译日志可单独交接。

源码 ZIP 包含入口、实际引用的分章/图表/样式/文献与构建命令，应在独立目录可重编译。报告成功返回的 artifact 引用原样交给总控。总控收到后核对真实路径与版本，再在对话给出论文入口；前端通过既有产物树与鉴权下载接口取 PDF 字节进行预览/下载，无需智能体额外上传到外部服务器。没有成功结构化回执时依照 mm-0 的旧版 YAML 路径规则，并如实说明未取得回执。

缺结果保留 PARTIAL；缺编译环境交付草稿源码并列缺项；独立 QA 未通过不宣布 DELIVERED。编译、版面、数学证据和赛事要求是分别核验的结论。

## 最新内容验收

新稿在 draft_spec 与 supporting_files 声明 `writing_profile=evidence_depth_v1`，必读 mm-5《论文深度标准》。每问核对选型、数学表达、求解过程、实算结果、解释与取舍、检验和局限；不设统一页数、字数、公式数或图数门槛，不为凑数造图或实验。S5a 框架防止写成正文的长度上限仍保留。

原模板 abstract 已负责翻页，结束后直接写正文章节，禁止额外 clearpage/newpage 导致空页。保留原“关键字”显示。不能通过修改字体、页边距或类样式硬塞摘要。
