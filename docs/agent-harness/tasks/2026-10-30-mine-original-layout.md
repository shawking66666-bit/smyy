# 恢复我的成果原有展示

Kind: Bounded
Status: READY_TO_SHIP

用户要求：恢复原画风与卡片展开方式，以赛题题目为标题，展开查看分析、动画、代码、论文。
范围：MineLibrary、成果读取器标题提取及相关验证；沿用现有后端存储和权限。
验收：默认仅题目卡片，展开内按四类展示实际内容；使用原样式变量；题目取自快照/内置题；桌面手机核对。
计划：检查原 mine 样式 → 恢复原结构与内联预览 → 补标题验证 → 测试构建及浏览器截图。

完成：复用现有主题变量及 mine/wcard/wrow/wm-in/mini-tabs；取消全局文件库外观和弹窗，改为折叠赛题卡片、卡片内页签与内容；读取后端工作台快照提取题名，内置题使用题库标题。

验证：npm test 267/267；npm run build 成功；git diff --check 通过；浏览器模拟 API 检查 11 项通过。
已查看 original-collapsed.png、original-expanded.png、original-mobile.png，确认原色调和布局，无手机横向溢出。
未修改后端/数据库/权限，未部署，真实后端联调限制沿用原记录。
