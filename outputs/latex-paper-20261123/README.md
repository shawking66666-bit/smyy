# LaTeX 论文链路验证

sample/paper_v1.0.pdf 是三页中文排版样稿，包含原生公式、表格、图片与附录，所有内容仅用于软件验证。

sample/paper_v1.0_source.zip 可解压后运行 COMPILE.txt 的 latexmk 命令重编译。该测试工程包含从本机发行版源码重新生成的 xeCJK 宏包，以避开本机系统副本异常；不修改系统安装。源码包仅验证排版链路，不作为赛题成果。

compile.json、layout.json 为实际编译与 PDF 结构检查记录，page-1/2/3.png 已逐页目视核对。build.log 为成功构建，test.log、baseline.log、p1-baseline.log 记录扩展检查的既有失败。完整说明见 docs/agent-harness/tasks/2026-11-23-latex-paper/evidence.md。
