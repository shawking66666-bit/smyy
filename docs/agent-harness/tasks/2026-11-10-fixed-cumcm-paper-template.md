# 固定国赛论文模板

类型 Bounded。本地实现与验证已完成，平台运行态待同步。

## 范围

用户版数学建模解答助手的 S5a、S5b、独立质检及同版 Word 下载。S5a 继续交付正文框架。S5b 加入承诺书、编号专用页、参考文献和附录 A/B。

以用户提供的《数学建模国赛论文模板.docx》为 Word 排版来源。将原文件按字节复制到 mm-5 的 assets 目录，沿用项目已有的 [python-docx](https://python-docx.readthedocs.io/en/latest/api/document.html) 读写流程。副本 SHA-256 为 `EF54C4D3E8CF96C406ABA9CA4C3C35AC3450EC14235EE8C05A361FFD900DB89A`。

## 验收

| 条件 | 证据 |
| --- | --- |
| 初稿只规划正文，文献元数据留在交接台账 | `check_outline.py --draft` 回归验证排除承诺书、参考文献与附录 |
| 终稿包含模板前置页、参考文献与附录 | `build_paper_docx.py --final` 从原模板构建。测试重新打开 DOCX 核对节、页脚、参考文献和附录，`check_paper_format.py --final` 拦截缺附录的稿件 |
| 终稿版式和页码 | Word COM 将样稿转为 A4 PDF。核对六页图像和页码，摘要从 1 开始，附录单独起页 |
| 工作台下载同稿 Word | `node --test tests/paper-sources.test.mjs` 通过 20 项，`npm run build` 通过 |

Python 论文回归通过 31 项。签名及队伍信息由人工填写，缺文献资料时保留待补章节。未运行平台真实案例。
