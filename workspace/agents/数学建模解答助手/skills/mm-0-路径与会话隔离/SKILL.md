---
name: mm-0-路径与会话隔离
description: 数学建模解答助手路径与脚本调用的唯一权威来源。定义运行态根与自身会话目录的读取位置、产物相对路径写法、跨会话绝对路径读法、execute 工作目录与 Skill 脚本路径的探测方法。所有子智能体（题目解析／分析动画／解题代码）在读写文件、调用脚本、登记产物前必须先遵循本规范。
---

# mm-0-路径与会话隔离

路径约定的**唯一权威来源**。其它文件（AGENTS.md、子智能体定义、其它 Skill）一律引用本文，不得复制或改写规则。

> **先读 `AGENTS.md` 的「本机环境事实」一节**：shell 的 `PATH`／`HOME` 缺失是平台**刻意隔离**，属预期行为，不要试图"修复"，也不要据此判定"环境损坏／被污染／是上一台机器的残留"。历史盘符（`D:\Desktop\…`、`C:\Users\吴海燕\…`、`C:\Users\Stitch\…`）一律忽略。

## 一、两个值从哪来（不要猜、不要 echo）

| 值 | 读哪里 | 形如 |
|---|---|---|
| **运行态根** | 自己 system prompt 的 `## Workspace` 段，`Project (…)` 行给出的绝对路径 | `…/workspace/runtimes/<agentId>` |
| **自身会话目录** | 自己 system prompt 的 `## AgentStateStore Context` 段，`AgentStateStore ID:` 行 | 主编 `main-<uuid>` / 子智能体 `sub-<uuid>` |

这两个值框架在每个会话的 system prompt 里都给出。**不要**执行 `echo`，不要从别处抄示例值，不要用 `${WORKSPACE_ROOT}` / `${SESSION_ID}` —— 平台**不存在**这两个占位符，写了只会得到字面量目录名，谁都找不到。

## 二、两类写法（只有两种）

| 用途 | 写法 | 例子 |
|---|---|---|
| **读**（含跨会话输入） | **绝对路径** = 运行态根 + 产出方会话目录 + 相对路径，**原样使用** | `<运行态根>/sub-1a2b3c4d/analysis/input_digest.md` |
| **写**（自己的产物） | **相对路径** | `animation/01_全局问题分析.html` |

- 相对路径由文件工具自动拼到**本会话空间**，即 `<运行态根>/<自身会话目录>/<相对路径>`；`write_file` 自动建多级父目录，**不需要 mkdir**。
- **禁止**把产物写进父会话或其它会话目录；**禁止**用相对路径去读别人的产物（会落到自己空间，误判为不存在）。
- 跨会话路径里的「产出方会话目录」段来自**产出方自己的汇报**（`【TASK_RESULT】artifacts`）。父编排**原样转发**，不要自己拼、不要缩写、不要改成相对路径。

## 三、execute 的工作目录（最容易踩）

`execute` 的工作目录是**运行态根**，不是你的会话目录。因此：

- 用 `execute` 跑脚本时，**所有输入输出路径都要显式给全**——输入用绝对路径；输出用 `<运行态根>/<自身会话目录>/…` 的绝对路径。
- 脚本写出的文件等同于你写的产物，**必须**按第五节登记进 `artifacts`。
- 不要把 `cd` 当成路径隔离手段；脚本参数里的路径一律写全。

## 四、Skill 脚本路径与解释器（首次使用必做）

### 4.1 找脚本：用文件工具，不要依赖 shell 命令

平台的 `execute` 是**受限 cmd.exe**（实测）：白名单环境、不继承宿主（防凭据泄漏）。`PATH` 已按宿主 OS 构造 —— Windows 下有 `C:\Windows\System32` 系与 `SystemRoot`／`COMSPEC`／`PATHEXT`，`where`／`dir`／`findstr` 可用；`ls`／`grep`／`find`／`bash` 等 unix 命令仍不可用属预期。这是平台**刻意隔离**，不是故障。

- 首选 `glob_files(pattern="**/render_animation.py")`，命中即得脚本目录；
- 或 `list_files(".harness/skills")`、cmd 下 `dir /b ".harness\skills"`。

**实测命中路径**：`<运行态根>\.harness\skills\mm-2-Web动画实现规范\scripts` —— 平台把定义区的 skills 物化到运行态根的 `.harness\skills\` 下，而 `execute` 的 cwd 正是运行态根，所以 `.harness\skills\...` 这种**相对写法在 shell 里也能直接用**。

- 若 `glob_files` 同时命中定义区与物化副本，**先试 `.harness\skills\` 那条**（shell 直接可达）；**若读不到就回退用定义区 `skills\` 那条**，并把回退记进 `[进度]` 行的 `下步`。实测两种情形都出现过：S1 首轮曾报「`.harness/...` 路径读取失败，但 `skills/...` 路径可用」。**不要因为一条读不到就停下或改写脚本**——两条路径指的是同一份内容。
- 命中后记为 **`MM2_SCRIPTS`**（该目录含 `run.cmd`、`render_animation.py`、`probe_inputs.py`、`prepare_input.py`、`install_deps.py`、`modules\`）；`MM2_ACCEPT` 同理用 `glob_files(pattern="**/check_animation.py")` 找。
- **`MM2_SCRIPTS` 是三个子智能体共用的工具目录**：题目解析智能体用它跑 `prepare_input.py` / `probe_inputs.py`（输入整备与盘点），分析动画智能体用它跑 `render_animation.py`（渲染），解题代码智能体用它借解释器跑自己的静态检查。谁都不需要各自复制一份脚本。
- 两个值**本轮内复用**，不要每一步重新探测。
- 一个都找不到 → `[HITL_REQUIRED]` 并把 `glob_files` 原始结果贴出来，**不要**改去重写脚本或猜路径。

### 4.2 跑脚本：一律经 `run.cmd`（Windows 宿主）或 `run.sh`（Linux/macOS 宿主）

宿主上往往有多个解释器且依赖各不相同，`python` 也不一定在 `PATH` 上。统一用包装脚本当入口，它会自动挑一个已装渲染依赖的解释器：

```
# Windows 宿主（受限 cmd.exe）
<MM2_SCRIPTS>\run.cmd <脚本名.py> [参数...]

# Linux / macOS 宿主
sh <MM2_SCRIPTS>/run.sh <脚本名.py> [参数...]
```

- **先判断宿主类型**：`execute` 能跑 `dir /b` 就是 Windows，能跑 `ls` 就是 POSIX。选错包装脚本会直接报"命令找不到"。
- 首次运行若提示缺依赖 → 跑 `run.cmd install_deps.py`（或 `sh run.sh install_deps.py`）补齐。
- 两个包装脚本都支持**覆盖文件**：在 `scripts/` 下放一个 `python_path.txt`（一行 = 解释器绝对路径），优先级最高；不生效或路径无效时自动回退到候选探测。
- **每个任务可自带解释器**：把一行解释器绝对路径写进**本会话目录**的 `python_path.txt`（**不要**写进 `scripts/`，那是三个子智能体共用的），平台执行 `execute` 时会注入 `SMYY_PYTHON`，`run.cmd`／`run.sh` **优先采用**它。同一会话目录下的 `.env.local`（逐行 `KEY=VALUE`，`#` 注释）可再补环境变量；二者都只影响本任务，不干扰其他会话。此外平台总会注入 `SMYY_SESSION_DIR`（本会话目录的绝对路径），可直接引用。
- 包装脚本也失败时，才回退到"手工指定解释器绝对路径"，并把 `--version` 与原始报错一并上报。

**占位符规则**：文档里出现的 `<运行态根>`、`<自身会话目录>`、`<MM2_SCRIPTS>`、`<MM2_ACCEPT>` 都表示**运行时填入的真实值**，禁止把尖括号原样传给工具。

## 五、产物与登记

- 建议的会话内目录（相对路径）：`input_manifest.json`、`input/`（整备后的题目目录）、`analysis/`（盘点摘要、`facts.json`、页码图与 scene_map）、`truth/`（问题契约与模型路线）、`animation/`（分档 HTML 与质量报告）、`qa/`、`logs/`。
- **`facts.json` 的位置由 `probe_inputs.py --out-dir` 决定，没有固定值**：实测落在 `analysis/`（不是 `truth/`）。`facts.json`／`input_digest.md`／`pages/` 与 `--out-dir` 同目录，消费方一律用父任务注入或产出方 `artifacts` 登记的实际路径，**不要按文件名假定目录**。
- 交付给用户看的东西一律放 `animation/`，它是唯一"可交付"目录；`qa/`、`logs/` 是审计用。
- 每个真实产出的文件都要逐条登记到 `【TASK_RESULT】artifacts`，写法见 `mm-0-产物交接协议`。
