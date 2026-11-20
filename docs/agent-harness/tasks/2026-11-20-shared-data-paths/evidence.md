# 验证证据

日期：2026-11-20。范围为数学建模解答助手维护源、公共数据模板、L1检查器及源码快照通路；不执行真实赛题求解。

## 路径取证

- `src/views/FileEditorView.vue` 的案例加载将附件命名为 `data/<附件名>`；执行前组装源码快照并等待附件同步。
- `src/engine/pythonWorkspace.ts` 保留后台相对源码路径，并在运行分问入口时携带同包Python模块、`quality_contract.json` 和实际需要的配置。
- 用户提供的案例UUID/p_N和重复任务名目录作为合成场景。候选Java后端的通用智能体容器路径不能证明Jupyter业务接口的实际cwd；本次没有绑定真实远端沙箱，也没有远端环境诊断回执。

## Python回归

实际执行：

```text
py -3.12 -B E:/象数演易/s3-path-upgrade-checks/run_checks.py
```

该本地启动器聚合 `tests/python/test_shared_data_paths.py` 和 `tests/python/test_code_audit.py`，临时文件位于会话工作目录。复查修复后重跑结果：32项，0失败，0错误，退出码0；完整日志位于本会话的 `s3-path-upgrade-checks/native-tests.log`。（修复前的首轮为29项全通过。）

覆盖：案例与工作台目录、平台环境优先、显式覆盖、本地src与交互式模式、不同启动目录、代码包嵌在工作区时的三个启动点、根目录附件与别名、内容歧义/哈希/缺失/越界、字段与CSV行宽、加载对象隔离、只读诊断、新协议与旧包兼容、分问入口与公共加载、明显顶层副作用、附件映射的四种写法、环境变量读取与纯文字提及的区分。

此前默认Python 3.11进程在Bash与原生终端均无法创建临时文件，测试未进入逻辑。保留此失败事实；切换 `py -3.12` 是验证环境调整，不是删改失败测例。没有据此修改平台权限或安装依赖。

## 前端通路回归

在仓库根实际执行：

```text
node --test tests/python-workspace.test.mjs tests/sandbox-code-names.test.mjs tests/code-assistant-files.test.mjs
```

结果：11项通过，0失败，0跳过，退出码0。新增用例验证 `src/run_q01_水量计算.py` 的快照同时包含同包 `src/code1_data_prep.py` 与 `quality_contract.json`，排除另一题同名模块及契约。其他用例覆盖既有分问命名、子会话路径、源码读取失败和大小限制。

## 差异与复查

`git diff --check` 已执行，无补丁格式错误。Git仅提示既有 `core.autocrlf` 下的LF/CRLF转换；没有修改共享包装脚本。

需求覆盖复查已核对：公共模块与分问职责、协议及交付清单、路径权威、实际cwd/环境变量分支、附件失败规则、输出契约、全部生成后统一静态检查、保留现有 `authorized_run` 规则，以及新旧包兼容。

## 代码质量复查

复查对象为 `templates/code1_data_prep.py`、`scripts/check_package.py` 与 `tests/python/test_shared_data_paths.py`。复查用两个一次性探针直接驱动模板与检查器（`s3-path-upgrade-checks/probe_nested_code.py`、`probe_filled_mapping.py`），不运行任何赛题代码。发现并修复三处真实缺陷：

1. **代码包嵌在工作区时把代码目录当工作区**（模板）。从 `<工作区>`、`<工作区>/code` 启动时 `workspace_root` 解析为 `code/`，导致 `<工作区>/data/附件.csv` 找不到、结果写进 `code/output`。改为 `_platform_workspace()`：在 `workspaces/` 下按层级取本题工作区，优先最近的已含输入目录的一层，上溯不越过平台根；`get_paths()` 在平台树内一律以该工作区为输入输出根，只有不在平台树、且 cwd 确有输入目录时才用 cwd。探针复测三个启动点均得到 `workspace_root=<工作区>`、`output_dir=<工作区>/output`。
2. **带注解的空映射逃过检查**（L1检查器）。`ATTACHMENTS: dict = {}` 通过而 `ATTACHMENTS = {}` 失败；同时 `ATTACHMENTS['role'] = {...}` 这种合法逐键填充被误判。改为 `_empty_attachment_mapping()`，识别 `AnnAssign`、下标赋值、`.update`/`.setdefault`，按内容而非写法判断。
3. **字符串里出现变量名被判为重复解析**（L1检查器）。错误文案或文档字符串中的 `"SMYY_WORKSPACE"` 被当成各问自己读环境变量。改为 `_reads_workspace_env()`，只统计真实的 `os.environ.get/getenv/[...]`、`in` 比较等读取行为。

三处均补了回归：附件映射四种写法、环境变量读取与纯文字提及的正反例、代码包嵌在工作区的三个启动点。`mm-0-路径与会话隔离` §6.1 同步改为修复后的定位规则。修复后 Python 回归 32项全通过，前端 11项全通过，`git diff --check` 无格式问题。

独立复查智能体在本次交付前未返回结果（启动后长时间无输出），因此上述结论来自我自己的代码走查与探针，没有外部独立意见；这一点按未验证记录，不以后续补跑代替。

## 验收条件对照

| 条件 | 本地证据 | 结论 |
|---|---|---|
| AC1 公共模块与逐问入口 | 总控/子智能体/骨架同步；公共接口、入口保护和加载调用正反例 | 通过 |
| AC2 案例/工作台/本地定位 | UUID/p_N、重复任务名、代码包嵌在工作区的三个启动点、环境优先、src、交互式及不同cwd回归 | 通过 |
| AC3 附件核对与失败处理 | 名称/别名、哈希、缺失、歧义、越界和输入对象隔离回归 | 通过 |
| AC4 输入/输出分离与契约兼容 | 显式目录覆盖、默认output根与无提前建目录回归；输出规范复查 | 通过 |
| AC5 新L1与旧包兼容 | 新协议与缺件/漏接口/未调用/副作用反例及旧包回归 | 通过 |
| AC6 执行与验证边界 | 只执行合成测试；保留授权运行规则；远端未验证已披露 | 通过（本地范围） |

## 验证边界

静态检查只识别常见AST结构，不能证明所有间接调用和动态行为。数据模板需按真实题目填充附件映射、清洗、单位与公共评价规则；合成CSV测试不能证明任意实际附件或模型正确。

本次没有修改前端运行实现、工作台API、数据库、生产配置或历史运行态副本；没有提交、推送、部署。真实Jupyter沙箱及线上智能体生成效果未验证，不以本地测试代替。
