# 案例详情文档公式排版

## Status
DONE

## Kind
Bounded

## Goal
让实训指导书和成果文档的行内公式、独立公式按数学结构显示。

## In Scope
案例详情的 HTML、Markdown、纯文本预览，以及内置案例中显式标记的公式块。

## Out of Scope
不修改已存储文件、PDF/Word 原件、代码预览和其他页面。

## Acceptance Criteria
1. 常见 LaTeX 定界符生成 MathML，行内和独立公式分别排版。
2. 无效公式保留原文，代码与已有 MathML 不被重新解析。
3. 指导书目录、下载和多文件内容仍可用；长公式可在其所在区域横向滚动。

## Plan
复用已安装的 Temml 和 MarkdownIt，接入详情页文本入口，验证实际渲染和构建。

## Evidence
- Chrome 本地验证：HTML 和 Markdown 的行内公式、独立分式和上下标生成 MathML，原有 MathML、代码、价格和无效公式保留。
- Chrome 本地验证：多文件目录顺序正常，320px 容器内长公式可横向滚动，下载的 HTML 包含 MathML 和对应样式；三个内置示例指导书和论文公式均正常生成。
- 全量 Node 测试通过；使用项目内临时目录运行 npm run build 通过。
- 未连接生产案例库。已上传且无公式标记的纯文本公式需要补录 LaTeX。