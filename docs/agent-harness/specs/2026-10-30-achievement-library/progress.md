# 验证记录

阶段：READY_TO_SHIP（本地实现完成，未部署）

- npm test：265/265 通过，包含 5 条新增真实读取器/生成器测试。
- npm run build：首次系统 TEMP 中 esbuild 删除被拒绝；使用项目内 TEMP/TMP 后通过，vue-tsc 与 Vite 成功。
- git diff --check：通过，存在仓库现有 CRLF 提示。
- 浏览器初始 Chrome/受限 Edge 启动失败，权限外运行的本地 Edge 可启动。
- REPLAN_REQUIRED（验证探针）：三次列表等待失败后停止猜测；页面显示已登录但空成果。检查探针发现 addScriptToEvaluateOnNewDocument 在所有 frame 清空同源 localStorage，原有探针只在 top frame 清理。修正探针以恢复真实登录上下文，再重新验证；产品代码未据此添加防御分支。

存储决策：复用后端会话、转录、产物目录作为唯一真相源；不复制文件，不承诺独立永久保存。
范围外：未上传的浏览器 Python 工作区文件、后端存储/清理策略调整、公开分享。

## 浏览器最终证据

`node scripts/port/probe-achievement-library.mjs http://127.0.0.1:5197`：9 项通过。
覆盖真实成果视图替换、分类筛选、搜索、代码预览、HTML sandbox 动画、文件下载、对话分析、390px 手机无横向溢出、无未捕获异常。
使用真实 Vue 界面与 HTTP 客户端，模拟后端响应；没有操作真实账号或生成服务。
桌面与手机截图：`.artifacts/achievement-library/desktop.png`、`mobile.png`，均已打开核对。

## 需求覆盖与代码审查

- spec 1：生成器幂等测试与浏览器页面检查；通过。
- spec 2：真实 collectAchievementFiles 递归分类测试及浏览器筛选搜索；通过。
- spec 3：浏览器代码、动画、下载及静态检查二进制提示分支；通过。真实 DOCX/PDF 内容未联调。
- spec 4：读取器重新实例化恢复测试、现有 session-history 测试及浏览器对话分析；通过。
- spec 5：账号切换/部分失败测试、卸载和资源回收代码审查；通过。
- spec 6：截图检查、交互检查、TransitionGroup/reduced-motion 样式审查；通过。
- 质量审查：沿用现有 API、历史读取器和图标库；请求分批，原始路径不重写；未增加依赖。
- 工作区中原有账号中心、导航、任务仓等未提交改动保留；外壳通过生成源局部更新。

限制：真实后端生成到重新登录恢复的完整流程、生产文件保留期限仍未验证；本次没有部署。

## 用户反馈后恢复原展示方式

上述初版全局筛选和弹窗已按用户要求替换为原有赛题卡片展开方式。
成果标题从远端工作台快照中的题面提取，内置题使用题库名称，缺失时保留会话标题。
展开后使用原 mini-tabs 在卡片内查看分析、动画、代码、论文；保留文件选择、下载、对话分析。
主题颜色、卡片宽度、边框、图标底色及页签均复用 prototype.scss，不改生成样式文件。

最终验证：
- npm test：267/267（新增标题提取、远端题面恢复测试）。
- npm run build：成功，vue-tsc 和 Vite 通过；使用项目内 TEMP/TMP。
- git diff --check：通过。
- 浏览器：11 项通过，覆盖题名提取、默认折叠、主题色复用、展开四类页签、代码预览、动画预览、下载、论文文件、对话分析、手机布局、收起及无未捕获异常。
- 桌面折叠/展开与手机截图均已实际打开核对：`.artifacts/achievement-library/original-collapsed.png`、`original-expanded.png`、`original-mobile.png`。
- 浏览器响应仍为模拟数据；真实后端联调和二进制论文内容预览未验证。
