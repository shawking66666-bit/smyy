# 验证记录 2026-11-23

## 当前完成

用户版数学建模解答助手 S5 采用 LaTeX/PDF，不再调用 Word 构建或转换。保留 S5a、S4 证据纪律和 Markdown 审查/润色；历史 Word 文件和独立内部论文工程智能体不变。历史 Word 脚本保留供历史记录/测试，当前 S5 无执行入口。

前端论文卡支持仅有 PDF，按版本优先选择同主名 PDF；不再从论文 Markdown 生成 Word。主产物区可展示源码 ZIP。PDF 通过既有鉴权 /artifacts/download 获取原字节，显式 application/pdf 创建 object URL；iframe 预览结束释放资源。无需新增上传服务器或 API。作者需先 submit_result 成功登记真实文件，不能只回复路径。

## 验收证据

| 验收 | 命令/观察 | 结果 |
| --- | --- | --- |
| 真编译、中文/公式/表图、源码包依赖及独立重编译 | Python scripts/verify/test_paper_latex.py | 3/3 PASS，包括未定义引用拒绝、过期 PDF 报告拒绝 |
| PDF 排版 | outputs/latex-paper-20261123/layout.json，pdftoppm -png -r 90，逐页查看 page-1/2/3.png | 3 页；摘要首页、正文次页、附录另页，图片/公式/中文无可见乱码、重叠、裁切；这是排版样稿，不满足正式论文内容长度要求，不验证数学正确性 |
| 论文前端 | node --test --test-force-exit tests/paper-sources.test.mjs | 22/22 PASS；PDF 单独主稿、子会话字节通道、PDF MIME、object URL 释放、旧版不误配、Markdown 不转 Word；接口响应由测试环境提供，不是线上认证 E2E |
| 构建/类型 | npm run build，TEMP/TMP 临时指定 outputs/latex-paper-20261123/build-temp | PASS；日志 build.log。系统临时目录曾导致 esbuild remove access denied，外部执行同样失败；项目临时目录成功，无仓库构建配置修改 |
| 全量前端 | npm test | 462 PASS / 1 FAIL，日志 test.log。outsourced-cases 在 import.meta.env.VITE_AUTH_MODE 处失败；check-baseline.mjs 用 HEAD 全部 src 复跑同错，baseline.log 已记录。另一次直接 node --test 的总数略有差异，不以未执行测试充当通过 |
| 原有 S5 证据回归 | Python scripts/verify/test_paper_p1.py | 6 PASS / 4 FAIL；S4 review 的 NEEDS_REVIEW 与旧预期不一致。git archive HEAD 的完整 scripts/verify、mm-4/scripts、mm-5/scripts 副本复跑同样 4 FAIL（p1-baseline.log），相关实现未改，不削弱现行证据审核 |
| 差异检查 | git diff --check | PASS |

## 环境问题及边界

本机 F:/Latex/2025 的 xeCJK.sty 内容异常，为普通论文正文（含 documentclass），首次中文编译失败。仅将发行版自带 xeCJK.dtx/ins 复制到项目 outputs/latex-paper-20261123/xecjk-source 并运行 xetex xeCJK.ins 生成测试宏包，测试通过 SMYY_TEST_TEX_PACKAGE_DIR 注入副本。没有修改系统 TeX 安装，也没有将本机修复逻辑写入生产构建器。测试源码 ZIP 记录实际用到的本地宏包副本，可独立重编译；技能模板不夹带该环境修复。

平台运行容器的 TeX Live、字体、宏包、Poppler 尚未验证。智能体定义与前端未部署，未执行真实用户认证、submit_result、服务端文件树到浏览器 PDF 的端到端验证。后端读取能力已从本地 SessionArtifactController 确认，接口单文件返回 octet-stream，前端针对 PDF 指定 MIME。

部署时同步本次 agent/数学建模解答助手 维护源和前端构建，预装并验证完整 TeX/Poppler，然后用真实会话完成编译、提交、预览和下载验证。默认无前置页电子版不代表当届比赛合规。
