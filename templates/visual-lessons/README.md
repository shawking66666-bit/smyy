# SMYY 可视化讲解双样板

这是 P14「全局分析」和「问题一·分批」的独立样板源文件。面向学生自学；先跟随分幕讲解，再切换真实批次观察图、数字与说明。P12 仅用于研究已有交互，不复制其页面结构。

## 目录约定

- `docs/`：本功能的任务范围、规格、实施步骤与证据。
- `src/`：共用页面骨架、样式和交互；不能写入 P14 固定数字。
- `fixtures/`：从 P14 原始附件和结果复算出的可追溯配置，随模板保存。
- `scripts/`：从原始附件和结果 CSV 准备数据，校验配置并生成自包含 HTML。
- `tests/`：数据勾稽与输出结构测试。
- `.artifacts/`：本地生成物、截图和浏览器报告，按需清理，不提交。

优先修改 `docs/spec.md` 再改变行为。不要覆盖 `public/cases/p12` 或 `public/cases/p14`，不要修改数据库登记或平台服务。`CLAUDE.md` 是本地工作规则；仓库全局忽略该文件，因此本 README 保留可追踪的目录和清理约定。

## 生成与检查

在 SMYY 仓库根执行：

```powershell
python templates/visual-lessons/scripts/prepare_p14.py
python templates/visual-lessons/scripts/build.py
python -m unittest discover -s templates/visual-lessons/tests -v
```

配置写入 `fixtures/p14.json`，独立 HTML 和浏览器证据默认写入 `templates/visual-lessons/.artifacts/`。浏览器验收命令与视口要求见 `docs/spec.md`；正式完成报告必须说明独立页与平台内嵌各自的实测范围。

已有 Playwright Python 环境时可运行 `python templates/visual-lessons/scripts/verify_p14_browser.py`。本机使用 `E:\company_project\gitlab-migration\_jartmp\_venv_pw\Scripts\python.exe`，浏览器脚本调用 Chrome。生成的 `preview-global.html` 与 `preview-problem1.html` 模拟平台的 iframe 高度和沙箱属性，供正式入库前预览。

