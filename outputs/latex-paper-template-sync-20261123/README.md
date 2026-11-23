# 原模板同步验证

当前样稿：sample/paper_v1.0.pdf；完整源码：sample/paper_v1.0_source.zip。

类和样式直接来自 E:/数模演易/模板/国赛LaTeX模板_CUMCMThesis，未替换字体或修改格式。3 页 PDF 已逐页核对，参考文献仅留空标题；样稿只验证排版链路。

tests.log：7 项检查通过；compile.json：编译命令、输入及 PDF 哈希；layout.json：当前 PDF 页数/哈希和结构检查；page-1/2/3.png：当前 PDF 渲染页。全部测试使用项目内重生成的 xeCJK 测试副本，系统 TeX 安装未改。

完整变更与边界见 docs/agent-harness/tasks/2026-11-23-latex-paper/template-sync.md。此前 outputs/latex-paper-20261123 为旧派生模板的历史验证，不作为当前格式依据。
