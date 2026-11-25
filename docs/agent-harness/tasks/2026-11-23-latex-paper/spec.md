# S5 LaTeX 论文交付

用户已授权使用 LaTeX 取代 Word。范围为用户版数学建模解答助手的 S5、共用论文技能、前端论文卡与产物预览。其他阶段、内部 math-modeling-paper-agent 和历史 Word 文件保持原状。

## 验收

1. S5a 框架、S4 证据约束和润色流程保留；S5b 用 XeLaTeX 生成 PDF，交付完整源码 ZIP，不调用 Word 构建或转换。
2. 编译器记录输入哈希、真实命令、退出码和日志；编译错误、缺字、未定义引用不可记成功。独立 PDF 检查验证摘要页、正文起页及附录分页；视觉检查单独报告。
3. 采用 mm-case-factory 随包的开源 CUMCMThesis，保留来源，使用 TeX Live 自带字体以适配 Linux；默认电子版无前置页，其他赛事不得套用为合规证明。
4. PDF 经现有 submit_result 交接。前端论文卡支持仅有 PDF、同版优先 PDF、原字节下载和预览；不再从论文 Markdown 生成 Word。分析报告的既有 Word 功能不变。
5. 用真实 XeLaTeX 编译中文、公式、表格和图片样稿，验证源码包可重编译；运行相关 Python/前端测试与构建。

部署镜像必须提供 xelatex、latexmk 和 Poppler。缺少依赖时输出明确错误，不自动安装或退回 Word。当前任务不部署、不修改后端 API 或数据库，不宣称认证端到端通过。
