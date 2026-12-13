# SMYY 第一轮目录整理

## Status

`DONE`

## Kind

`Bounded`

## Goal

移出误入 Git 的缓存、临时资料与重复原图，保留可恢复备份，更新现有目录说明。

## In Scope

- npm 缓存退出 Git 跟踪，保留本机缓存。
- 临时指南、Shell 崩溃转储及无引用的重复封面归档至 `.artifacts/project-cleanup-20261211/`。
- 增加根目录缓存、临时工作区、崩溃转储的窄范围忽略规则。
- 更新现有项目结构说明、README 导航和长期存放约定。

## Out of Scope

- 不修改 src、生成器、依赖和锁文件。
- 不修改五个智能体、案例正文、既有验收证据、环境配置和后端。
- 不修改远程数据库或部署，不进行第二轮生成链路改造和第三轮业务拆分。

## Acceptance Criteria

1. `.cache/npm/`、`.tmp/` 和 `sh.exe.stackdump` 不再被 Git 跟踪，相应根目录临时路径被忽略；本机缓存保留。
2. 只移走与规范封面 SHA256 一致、仓库文本和当前业务库封面字段均无引用的九张原图，规范封面逐字节保持不变。
3. 所有归档内容具备原路径、归档路径、大小和 SHA256 清单，归档后逐文件校验。
4. src、agent、public/cases 和其他既有文件无意外变化，现有文档入口有效。
5. 运行相关完整性检查、Node 回归和生产构建，实际结果记录于本文件；失败不得作为通过。

## Relevant Context

- 授权：用户在结构分析后明确要求“做第一轮”。
- 入口：`docs/project-structure.md`、`scripts/README.md`、`.gitignore`。
- 开源参考：[github/gitignore 的 Node 模板](https://github.com/github/gitignore/blob/main/Node.gitignore)，按本项目目录添加规则，不引入新工具。
- 初始 Git 工作区干净，跟踪 2067 个文件。
- 九组重复图中，英文规范名由 scripts/port/build-port.mjs 引用；中文原图在已跟踪文本中无引用。检查包含源码、生成器、案例 HTML、文档和 outputs。
- 只读查询 245 当前业务库 `agents_backend_smyy`：22 条案例的 cover_image 无这九张原图引用；公开案例列表也无引用。本地 18081 未运行，未通过本地 API 验证。
- `.tmp` 中指南为下载的表单开发参考资料，不是业务源码；目录中其他部分为空目录。

## Plan

1. 保存初始文件索引和哈希，生成归档清单。
2. 归档临时资料和九张原图；缓存仅退出 Git 跟踪。
3. 添加忽略规则，更新既有目录文档和存放约定。
4. 核对归档、引用、保留文件与目录边界，运行测试和构建。

## Progress

- [x] 完成目录、文件内容、重复哈希和引用核对。
- [x] 完成归档和忽略规则。
- [x] 完成文档同步。
- [x] 完成验证和结果记录。

## Evidence

本地证据目录：`.artifacts/project-cleanup-20261211/`。清单不包含密钥、Token 或完整案例记录。

| Check | Command / Method | Result |
|---|---|---|
| 归档完整性 | manifest.json 与原文件、归档逐文件 SHA256 比对 | 20 项通过：9 个缓存本机保留，11 个文件移至归档 |
| Git 跟踪与忽略 | git ls-files、git check-ignore | 20 个目标退出跟踪，5 个忽略路径检查通过；未提交 |
| 重复图引用 | git grep -I -l -F -f .artifacts/project-cleanup-20261211/removed-image-names.txt -- . | 原名和 URL 编码名均无匹配，退出码 1 表示无匹配 |
| 数据库引用 | psql 只读查询 current_database、count、cover_image | agents_backend_smyy，22 条案例，无原图引用；没有写入 |
| 保护边界 | baseline.json 初始 2067 个跟踪文件与当前哈希对比 | 除计划文档及归档外，仅检测到下文其他并行任务变更，未覆盖 |
| 文档链接 | 检查 README、项目结构说明、本任务的 Markdown 本地链接 | 全部目标存在；移除旧任务失效链接 |
| Node 回归 | pnpm test，日志 node-test.log | 715 项：714 通过、1 跳过、0 失败，退出码 0 |
| 生产构建 | pnpm build，日志 build.log | Python 运行包检查、vue-tsc、Vite 构建通过，退出码 0 |
| 构建封面 | public/hero-assets 与 dist/hero-assets 文件名集合及逐文件哈希比对 | 保留 14 个文件，名称和内容一致，九张原图不进入构建 |
| 格式检查 | git diff --check；git diff --cached --check | 通过 |

变更期间另有任务修改 `src/components/workbench/WorkChatComposer.vue` 和 `scripts/verify/chat-queue-reconnect-browser.mjs`，本轮未编辑、暂存或还原这两个文件。测试与构建覆盖的是当时共享工作区快照，不代表对其他任务后续修改的验收。

验证详情保存在 verification.json、reference-check.json；迁移清单为 manifest.json，初始文件索引为 baseline.json。未做浏览器、真实登录、远程部署或智能体运行验收；本地 18081 API 未运行。本轮不涉及功能变更，无新增业务测试。

九张原图共 15,569,919 字节（约 14.85 MiB），缓存退出跟踪共 9,492,486 字节（约 9.05 MiB）。所有内容保留本机备份，未改写 Git 历史，不声称释放磁盘空间或压缩历史仓库。

## Decisions

缓存保留原路径以免影响本机工具；业务素材必须同时满足内容重复和无引用才归档。仅扫描没有引用不能证明业务文件可删除。

## Follow-ups

生成器路径和业务模块拆分留待后续轮次。历史结构说明中的 2026-11-23 任务链接失效，本轮修正为历史记录说明，不补造旧验证记录。
