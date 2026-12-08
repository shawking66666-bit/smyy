# 模板来源与格式权威

使用随包的 cumcmthesis.cls 与 cumcm2026.sty；不得读取维护者电脑路径，不依赖仓库外的原件目录。上游开源来源为 https://github.com/latexstudio/CUMCMThesis。

cumcm2026.sty 与用户原件相同。cumcmthesis.cls 保留既有两处跨平台字体适配：ctex fontset=none 与 Fandol 中文字体链、TeX Gyre 西文字体链；字体缺失时沿既有系统字体回退，不在运行时另改模板。差异冻结于 font-portability.patch，原件、包内文件与补丁哈希记录于 template_manifest.json。不得声称类文件与原件逐字节相同，也不据此修改页边距、字号、行距、摘要环境或其他版式。

用 documentclass[withoutpreface,bwprint]{cumcmthesis} 和 usepackage{cumcm2026}；默认摘要首页、正文次页，无封面编号页。保留原 maketitle/abstract/keywords；原模板显示“关键字”，不改名称。abstract结束后不额外插入clearpage/newpage。前置页仅按已核实的用户要求生成。

参考文献按当前 verified_auto 检索核验规则；只有离线不可检索或用户明确留空才 empty。不复制示例题的正文或数据。保留版权与UPSTREAM_README，模板编译通过不证明赛事合规。
