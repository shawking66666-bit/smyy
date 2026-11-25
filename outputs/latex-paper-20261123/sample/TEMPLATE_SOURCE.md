# 模板来源与适用边界

- 上游：latexstudio/CUMCMThesis，https://github.com/latexstudio/CUMCMThesis
- 本地来源：用户指定 mm-case-factory/assets/cumcm-latex，2026-11-23 复制；类版本 2026/08/26 v2.9，样式版本 2026/08/23 v1.0。
- 保留上游 README 与文件内原有版权说明。此模板仅是排版基础，不代表当届赛事官方认可。
- 派生类命名为 smyycumcm.cls，将 Times New Roman / Arial 改为 TeX Live 自带 TeX Gyre Termes / Heros；入口通过 ctex 的 Fandol 字体集支持跨平台中文。部署时确认相应字体/宏包完整。
- 派生类将“关键字”统一为“关键词”，摘要结尾采用 clearpage，移除上游 newpage 后的空白占位，避免再分页时出现空页。
- 默认 withoutpreface 电子版，摘要首页、正文次页、附录另起页，不生成 Word，不混入旧 Word 模板的承诺书/编号页。赛事或用户要求前置页时按其真实模板另行适配并调整 PDF 检查，不能虚报通过默认检查。
- 源码交付需保留此文件和实际依赖，不能依赖开发机 C:/ 或 E:/ 路径。
