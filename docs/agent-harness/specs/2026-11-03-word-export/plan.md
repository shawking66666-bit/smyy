# 实施与验证计划

1. 在既有 docxWriter 扩展数学 token、图片解析、Word 样式与编号。
2. docExport 负责图片同源路径和鉴权读取；报告卡传递模板，产物卡识别阅读型文档后导出 Word。
3. node:test 调用实际导出器解包检查公式、媒体关系、编号、表格和缺图失败；执行既有 paper-sources 回归。
4. 导出真实 SEM 原稿保留全部内容，检查 OOXML；执行 npm test / npm run build / git diff --check，记录渲染边界。
