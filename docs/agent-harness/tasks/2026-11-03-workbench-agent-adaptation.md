# 工作台适配新版建模智能体

Kind: Bounded

Status: IMPLEMENTED_WITH_VERIFICATION_LIMITS

## Goal and scope

用户已授权适配工作台。依据本仓库 agent/数学建模解答助手 的 2026-11-03 定义，适配 S3 四层自检与 S5a/S5b 产物。沿用 Vue、现有产物树和 Word 导出，不修改后端协议、部署、智能体定义或计费。开源参考为 AG-UI（https://github.com/ag-ui-protocol/ag-ui），保留仓库现有事件与会话机制，不引入依赖。

## Acceptance and plan

1. 框架单独识别、预览与下载，不得进入论文正文选稿；保留旧论文文件名兼容。
2. 代码质量、框架标准、论文证据清单、版式与独立质检报告可查看；文件存在不等于 PASS。
3. selftest 目录不进入主要代码和正式结果，包括只有自检文件的情况；未知交付仍保留兜底展示。
4. 工作台解释整题/逐问/动画/代码自检/正式回传/框架/标准论文流程，不承诺一次完成固定四问。
5. 修改生成器后生成旧工作台模块；运行真实分类/选稿/导出回归、生成幂等检查、npm test 和 npm run build。

## Evidence

| 验收项 | 证据 | 结果 |
| --- | --- | --- |
| AC1 框架/正文隔离 | tests/paper-sources.test.mjs 的角色、子会话、选稿、真实 DOCX 字节及预览回归；框架增加单独报告 Tab | 通过 |
| AC2 质量记录 | 8 类实际文件名分类与不宣称 PASS 的 HTML 断言 | 通过 |
| AC3 自检隔离 | 纯自检清单、正式 main.py 与自检入口混合、未知文件兜底回归 | 通过 |
| AC4 流程说明 | 修改生成源并生成 analysis.ts；检查入口及完成提示不再承诺固定四问，产物面板解释 S5a/S5b 与证据边界 | 静态通过 |
| AC5 生成与回归 | node --test tests/paper-sources.test.mjs tests/artifact-workbench-generation.test.mjs | 14/14 通过 |
| 全量回归 | npm test；outputs/workbench-adaptation-tests.log | 322/324 通过；成果外壳生成幂等、Word 分段函数大括号失败；涉及的生成器/外壳和公式实现本轮未修改，未扩大范围修复 |
| 构建 | npm run build；outputs/workbench-adaptation-build.log | 类型检查与打包通过；首次系统临时目录 Access denied，改 TEMP/TMP 为项目 outputs/build-temp 后成功 |
| 浏览器 | node scripts/port/probe-document-workbench.mjs；outputs/workbench-adaptation-browser.log | 两次 CDP Runtime.enable 超时，尚未进入页面验证，不能宣称视觉或浏览器交互通过 |

新增框架探针覆盖单独 Tab 选稿/预览、质量台账和自检隔离；探针保留在 scripts/port/probe-document-workbench.mjs，待浏览器环境可用后重跑。流程说明支持展开/收起过渡、键盘焦点与减少动态效果偏好，刷新保留展开状态。

真实平台调用、独立 QA 与 Word 实际分页不属于静态适配可验证范围。后端 API、数据库、部署、计费及智能体定义均未修改；未推送或发布。

已完成实现质量和需求覆盖两轮自查，未引入依赖；维持现有问题进度索引与动画通道映射，避免改变既有会话协议。状态仅反映文件角色，不从文件名推断独立审核 PASS。
