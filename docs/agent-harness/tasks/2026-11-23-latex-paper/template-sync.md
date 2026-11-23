# 追加任务：同步最新论文规范与原始模板

Kind: Bounded；用户已授权同步刚更新的 mm-case-factory，并指定整个格式以 E:/数模演易/模板/国赛LaTeX模板_CUMCMThesis 为准。

范围：仅 S5 指令、mm-5 模板/文献检查/深度规则及对应测试；保留已有前端 PDF 链路与工作区其他修改。原模板目录只读，不改系统 TeX 安装。

验收：
1. 运行态 cumcmthesis.cls、cumcm2026.sty 与指定原件 SHA-256 完全一致；不再加载 smyycumcm 或替换字体/改类文件。
2. 同步逐问论述深度，单篇/批量同标准；不靠固定字数、公式数或配图数验深度。保留 S4 来源与独立 QA。
3. 默认 references_mode=empty，只有参考文献标题；正文无文献编号/待引、节下无占位/关键词，不启用 bib。来源仍登记支撑台账。只有后续明确要求才补文献。
4. 新规则的实际检查脚本通过正反测试；原模板真实编译、源码包可重编译、PDF 逐页核对。旧规则兼容仅供历史稿，不能覆盖当前默认。

Status: READY_TO_SHIP（本地已同步，未部署）

## 验证

- scripts/verify/test_paper_latex.py：7/7 PASS。覆盖原件字节/哈希、真实原模板编译、源码 ZIP 独立重编译、未定义引用拒绝、过期 PDF 报告拒绝、文献空标题及反例、新深度配置无固定字数/图数、S5a 空文献计划。
- 样稿在 outputs/latex-paper-template-sync-20261123/sample/paper_v1.0.pdf，3 页；已提取文本并逐页查看 page-1/2/3.png，关键字原样显示，正文次页，参考文献只留空标题，附录另页，未见可见乱码、重叠或裁切。样稿只验证排版，不代表完整建模论文或数学正确性。
- 当前 PDF SHA-256：45d557da48f1845d5664d6961eeed6d4feb6d7aba9d346813e50b4a5766fcfc8。记录详见同目录 compile.json、layout.json、tests.log。
- cumcmthesis.cls、cumcm2026.sty 与用户原目录逐字节相同，指纹保存在 assets/cumcm-latex/template_manifest.json；已停用并移除本次此前创建的 smyycumcm 派生文件。原模板目录未改。
- git diff --check 通过。本次只改论文定义、技能、检查与对应测试，未改前端 PDF 链路；工作区其他任务的修改保留。
- 本机系统 xeCJK.sty 异常仍通过此前生成的项目内测试副本验证（SMYY_TEST_TEX_PACKAGE_DIR），不改系统安装，不替换原模板字体。平台字体/TeX 环境及真实会话端到端仍未验证。
- 旧稿保留 user_fill/user_provided 检查兼容；新稿明确 writing_profile=evidence_depth_v1、references_mode=empty。语义深度由作者与独立 QA 逐问审查，不能把静态结构检查当成论证正确。
