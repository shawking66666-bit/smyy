# 原始模板来源与格式权威

用户指定原件：E:/数模演易/模板/国赛LaTeX模板_CUMCMThesis，2026-11-23 同步。
上游开源项目：https://github.com/latexstudio/CUMCMThesis。

cumcmthesis.cls、cumcm2026.sty 与原件逐字节一致，不改名、不替换字体、不调整字号、行距、页边距或摘要环境。上次 smyycumcm 派生类停用。字体与宏包缺失时报告真实缺项，不回退其他字体或更改原模板。

入口 paper.tex 是适配 SMYY 分阶段写作的内容骨架；版式仍由原类与样式决定。使用 documentclass[withoutpreface,bwprint]{cumcmthesis}、usepackage{cumcm2026} 和原有 maketitle/abstract/keywords。原模板显示“关键字”，不改为其他字样。abstract 结束后不要再额外 clearpage/newpage，以免原类 null 占位产生空页。默认电子版无封面与编号页，其他要求按用户真实指定处理。

参考文献按最新用户约定只留空标题，来源证据另存。题目正文及图表不复制 example.tex 的演示内容。保留原文件版权说明和 UPSTREAM_README.md；不宣称模板等于赛事合规。

原件 SHA-256：
- cumcmthesis.cls: 3d329326a55860990434fbc90516de16fdadc2282413f82b33b7b57079f3f91e
- cumcm2026.sty: 5e69cc102eacd75543887ba23424d9a2a4744b223ca0ae2013d752b1ee41c951
- README.md: 317c2abce84af99d523941fa7070a2aa37398526a6d00cae4457c6c94df26c39
