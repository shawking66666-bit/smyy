---
name: mm-0-路径与会话隔离
description: 数学建模解答助手路径与脚本调用的唯一权威来源。定义自身会话工作区、产物相对路径写法、跨会话输入与交接引用、execute 工作目录与 Skill 脚本路径的探测方法。所有子智能体（题目解析／分析动画／解题代码／结果接收／论文生成／质检）在读写文件、调用脚本、登记产物前必须先遵循本规范。
---

# mm-0-路径与会话隔离

路径约定的**唯一权威来源**。其它文件（AGENTS.md、子智能体定义、其它 Skill）一律引用本文，不得复制或改写规则。

> **以本轮执行环境为准**：先读 `AGENTS.md` 的「执行环境与路径事实」。历史盘符、用户名、宿主操作系统与环境变量保证都不能代替本轮注入信息，不为复现旧环境而修改平台配置。

## 一、会话工作区与宿主布局

**自身会话 ID**取本轮上下文的 `AgentStateStore ID:`，它只是 ID，不是工作区绝对路径。`Project (…)` 表示平台注入的工作区视图，不能固定理解成 agent 运行根，也不能拿它再盲目追加一次会话 ID。

当前宿主布局为 `runtimes/<agentId>/campaigns/<campaignId>/<sessionId>/`。`campaignId` 是根主会话 ID，同组的主、子会话各占一个目录。主会话路径出现两次相同 ID 是「组 / 会话」两层，不是多写了一层。**此布局只供理解，不用于模型手工构造读写路径**。

- 文件工具的相对路径与 `execute` 的 cwd 都以**自身会话工作区**为基准；沙箱内看到的是容器工作区（默认 `/workspace`），不是宿主目录。
- 需要自身工作区绝对路径时，只用本轮明确注入的真实值；未提供时，可首次通过 `execute` 的 `pwd`（POSIX）或无参数 `cd`（Windows cmd）读取 cwd，后续复用。不要从历史示例、其它会话 ID 或站点脱敏文本猜目录。
- 不要求 `SMYY_SESSION_DIR`、`SMYY_SKILLS_DIR` 必然存在；仅在本轮实际提供时使用。`${WORKSPACE_ROOT}` / `${SESSION_ID}` 不是约定的运行时变量，不得照抄。

## 二、两类写法（只有两种）

| 用途 | 写法 | 例子 |
|---|---|---|
| **读**（自身文件或平台注入输入） | 原样使用本轮可读路径，不追加会话 ID | `artifacts/<case_id>/analysis/input_digest.md` 或平台注入的 `inputs/<versionId>/<文件名>` |
| **写**（自己的产物） | **相对路径**，以 `artifacts/<case_id>/` 开头 | `artifacts/<case_id>/animation/01_全局问题分析.html` |

- 相对路径由文件工具自动定位到**自身会话工作区**；`write_file` 自动建多级父目录，**不需要 mkdir**。写入路径不带 `campaigns/`、主/子会话 ID 或重复的 `artifacts/artifacts/` 前缀。
- 交付件、中间分析、脚本输出和逐文件登记统一落在 `artifacts/<case_id>/`；`<case_id>` 替换为父任务注入的真实值。平台产物树只聚合各会话的 `artifacts/`，写在会话根目录即使文件存在也不会展示。仅 `python_path.txt`、`.env.local` 等运行配置保留在会话根目录。
- **禁止**把产物写进父会话或其它会话目录；**禁止**用相对路径去读别人的产物（会落到自己空间，误判为不存在）。
- **跨会话输入优先交接引用**：`submit_result` 成功返回的 `artifact://<versionId>` 原样放入下游 task；支持此机制的平台会将其转换为消费方工作区内的 `inputs/...`，用转换后的路径读取。若出现 `[MISSING: ...]`，返回缺件，不猜替代路径。引用不是文件路径，不能直接交给 `read_file` 或脚本。
- 旧版 `【TASK_RESULT】artifacts` 是会话组相对的交接标识（见交接协议），不是消费方的本地路径。没有引用机制时，只使用平台明确提供且当前工具可访问的实际输入路径；读取失败则由原产出方补交或修订，不跨桶写文件、不扫盘、不手拼宿主绝对路径。

## 三、execute 的工作目录（最容易踩）

`execute` 的工作目录**就是自身会话工作区**，与文件工具里相对路径的基准一致。因此：

- 脚本的产物输出参数使用 `artifacts/<case_id>/...`；例如 `savefig('artifacts/<case_id>/results/figs/a.png')`，不要写到会话根的 `figs/`、临时目录或 skills 目录；
- 输入参数使用平台注入的真实可读路径，包括 `inputs/...`；沙箱内不要把宿主绝对路径直接传给脚本；
- 脚本输出同样遵循第五节和交接协议：只登记真实交付及下游必需证据，自身临时件不登记；不能因脚本自动写出就把全部页图、缓存和日志当成交付。
- 不改变到其它目录后继续用原来的相对输出参数；需要切换时必须恢复自身工作区再写产物。已写出的正式文件在交接前按原路径读取核对，工具报错或读不到时不宣称交付成功。

## 四、Skill 脚本路径与解释器（首次使用必做）

### 4.1 找脚本：用文件工具，不要依赖 shell 命令

**执行环境**：本地模式的 `execute` 在宿主会话工作区执行，沙箱模式在本轮绑定的容器内执行。解释器、shell 与路径以当前执行环境为准，不能从宿主操作系统推断容器环境，也不能假定 `python` 在 PATH 中。

两种宿主的**共同结论只有一条**，记住它就够了：**查路径一律用文件工具，跑脚本一律经 `<RUN>`**。不要为差异写两套流程。

查脚本路径先用**文件工具**，不要扫宿主磁盘：

- 首选 `glob_files(pattern="**/whole_demo.py")`，命中即得脚本目录；
- 或 `list_files("skills")`（定义区的脚本目录，文件工具按相对路径即可取到）。

优先使用本轮工作区可见的 `skills/.../scripts/`，或本轮平台注入、工具实际返回的脚本路径。沙箱中 skills 通常只读挂载在工作区下，本地模式可为会话定义副本；**不固定 `.harness/skills/` 的物理位置**。只有本轮确实提供 `SMYY_SKILLS_DIR` 时才引用它，不以未定义变量拼路径。

- `glob_files` 若命中多份脚本，选择本轮执行环境可见的那份；文件工具路径与 execute 可见路径不一致时，先核对平台注入或工作区内的 `skills/`，不要抄另一环境的宿主路径，也不要改写原脚本。
- 命中后记为 **`MM2_SCRIPTS`**（该目录含 `run.cmd`、`run.sh`、`whole_demo.py`、`probe_inputs.py`、`prepare_input.py`、`install_deps.py`、`modules/`）；整题验收复用同目录 `whole_demo.py check`，不另寻旧检查器。
- 论文阶段另记 **`MM5_SCRIPTS`**：用 `glob_files(pattern="**/build_paper_latex.py")` 命中 `mm-5-CUMCM论文模板/scripts`（含 `build_paper_latex.py`、`check_pdf_layout.py`、`check_paper_format.py`、`check_paper_evidence.py`、`check_outline.py`）。`<RUN>` 仍用 MM2 包装脚本，第一个参数传 MM5 中脚本的实际绝对路径。历史 Word 脚本不是当前构建入口。
- **产物路径模板一律用 `/`**，例如 `"artifacts/<case_id>/animation_source/demo.json"`。`run.cmd` 这个可执行文件自身的调用路径使用 `<MM2_SCRIPTS>\run.cmd`。
- **`MM2_SCRIPTS` 是多个子智能体共用的工具目录**：题目解析智能体用它跑 `prepare_input.py` / `probe_inputs.py`（输入整备与盘点），分析动画智能体用它跑 `whole_demo.py`（渲染），解题代码智能体用它借解释器跑自己的静态检查；论文标准化智能体用同一包装脚本跑 `MM5_SCRIPTS` 下的论文脚本（传绝对路径）。谁都不需要各自复制一份包装脚本。
- 两个值**本轮内复用**，不要每一步重新探测。
- 一个都找不到 → `[HITL_REQUIRED]` 并把 `glob_files` 原始结果贴出来，**不要**改去重写脚本或猜路径。

### 4.2 跑脚本：一律经 `<RUN>`

宿主上往往有多个解释器且依赖各不相同，`python` 也不在 `PATH` 上。统一用包装脚本当入口，它会自动挑一个已装渲染依赖的解释器。

**`<RUN>` 是本仓库文档的宿主相关占位符，定义只在本文这一处**（其余文档只引用、不复述）。按宿主二选一，**其余参数一字不改**：

| 宿主 | `<RUN>` 展开为 | 例 |
|---|---|---|
| Windows | `<MM2_SCRIPTS>\run.cmd` | `<MM2_SCRIPTS>\run.cmd probe_inputs.py --problem "D:/A题" --out-dir "…"` |
| Linux / macOS | `sh <MM2_SCRIPTS>/run.sh` | `sh <MM2_SCRIPTS>/run.sh probe_inputs.py --problem "/data/A题" --out-dir "…"` |

**脚本不在 `MM2_SCRIPTS` 时**：把脚本的实际绝对路径作为第一个参数传给同一个 `<RUN>`。论文例如 `<RUN> "<MM5_SCRIPTS>/build_paper_latex.py" --tex <本轮tex路径> --out <本轮PDF路径> --report <本轮编译报告路径>`；S4 同样传实际 `verify_return.py` 路径，不直接假定宿主支持 run.cmd。

**判执行环境（一次即可）**：优先使用平台注入的 shell/操作系统信息；未提供时，结合本轮 `pwd` 或无参数 `cd` 的结果确认实际 shell。命令不存在只说明该命令不可用，不能单凭 `ls` 失败断言是 Windows；沙箱按容器环境选择 `run.sh` 或 `run.cmd`。

- 首次提示缺依赖时只记录当前解释器、缺项和原始错误；工具链可用现有 `install_deps.py --check-only` 做只读核查，不因此执行安装。解题依赖按 mm-3 的受控工具规则核查/补齐，TeX、浏览器、字体等工具链缺口交部署维护者；没有本轮明确安装权限不调用 pip 或 install_deps 安装，也不改变共享环境。预检不扩大阶段权限，独立可做的工作继续。
- **`python_path.txt`**（放在 `scripts/` 下，一行，优先级最高；不生效或路径无效时自动回退候选探测）在两平台语义不同：
  - **Windows**：必须是**已存在文件的绝对路径**（如 `D:\Python311\python.exe`）——`run.cmd` 用 `if exist` 校验，写命令名无效。
  - **Linux/macOS**：绝对路径与命令名都可以（`run.sh` 用 `-x` / `command -v` 校验）。
  - **推荐一律写绝对路径**：`execute` 的 `PATH` 是固定的那一串，venv 不在里面；写 `/usr/bin/python3` 会命中系统解释器（通常没装渲染依赖），表现是「跑起来了但结果不对」。
  - 它是**机器专属**文件（已在 `.gitignore`），**绝不要在两台机器之间拷**——换机器第一件事是重写它。
- 包装脚本也失败时，才回退到"手工指定解释器绝对路径"，并把 `--version` 与原始报错一并上报。

**占位符规则**：文档里的 `<自身工作区绝对路径>`、`<自身会话目录>`（会话 ID）、`<MM2_SCRIPTS>`、`<MM2_ACCEPT>`、`<MM5_SCRIPTS>`、`<RUN>` 都必须替换为本轮真实值，禁止把尖括号原样传给工具。绝对工作区路径只在确有需要时使用，自己的产物默认仍用会话内相对路径。

### 4.3 禁止对二进制文件用 `read_file`（2026-09-29 实测，会毁掉整个会话）

`read_file` **只读文本、没有二进制分支**——对 PDF／xlsx／docx／png 调用它，返回的是**整个文件的 base64 原文**。

**后果比"读不出来"严重得多**：若该文件是后台异步读完的，结果会以「后台工具完成通知」的形式回来，消息类型是 **`hint` 而不是 `tool_result`** —— 于是两条兜底机制**同时失效**：

- `ToolResultEviction`（大结果转存 `large_tool_results/`）只处理 `tool_result`，**不管 `hint`**；
- 压缩摘要也覆盖不到它。

实测：对一份 **501 KB 的题目 PDF** 调 `read_file`，产生了一条 **737,970 字符**的 `hint` 消息，永久驻留 `context`，把会话状态从 7.8 万字符撑到 **81.7 万字符**（占 91%），随后状态持久化 CAS 失败、`Failed to get versioned state`、**SSE 流被掐断，前端从此冻结**——整轮 run 白跑。

**铁律**：

| 文件类型 | 正确做法 |
|---|---|
| PDF（题面） | `probe_inputs.py`（它抽正文文本 + 渲染页码图）；公式用 `read_image` 看页码图 |
| xlsx／docx（附件） | `probe_inputs.py` 盘点出 `facts.json` 与 `input_digest.md`，读那两个 |
| png（页码图／图表） | `read_image` |
| 其它二进制（`.mat`／`.npy`／`.zip`…） | 写 Python 脚本经 `<RUN>` 读，只输出需要的字段 |

`read_file` 只用于**确知是纯文本**的文件：自己刚写的 `.md`／`.json`／`.py`／`.log`。**拿不准是不是文本就不要读**——先 `glob_files`／`list_files` 看扩展名，或者直接走脚本。

## 五、产物与登记

- 建议的会话内目录（相对路径）：`artifacts/<case_id>/input_manifest.json`、`artifacts/<case_id>/input/`（整备后的题目目录）、`artifacts/<case_id>/analysis/`（盘点摘要、`facts.json`、页码图与源工程）、`artifacts/<case_id>/truth/`（问题契约与模型路线）、`artifacts/<case_id>/animation/`（整题 HTML、离线包与质量报告）、`artifacts/<case_id>/qa/`、`artifacts/<case_id>/logs/`。
- **`facts.json` 的位置由 `probe_inputs.py --out-dir` 决定，没有固定值**：新任务指定 `artifacts/<case_id>/analysis/`；历史任务可能落在会话根的 `analysis/`。`facts.json`／`input_digest.md`／`pages/` 与 `--out-dir` 同目录，消费方一律用父任务注入或产出方 `artifacts` 登记的实际路径，**不要按文件名假定目录**。
- 交付给用户看的动画放 `artifacts/<case_id>/animation/`；`qa/`、`logs/` 是审计用。
- 只将本轮真实交付及下游必需的交接证据逐条登记到 `【TASK_RESULT】artifacts` 或 `submit_result`；只供自身排查的临时件不登记。生成前先读 `mm-0-产物交接协议` 的“最小必要输出”，工作件使用固定路径，既有契约的目录和文件名保持不变。

## 六、用户运行代码包的路径（S3公共数据入口）

生成代码的运行路径与智能体自身会话的读写路径分别处理。S3新包统一由 `src/code1_data_prep.py` 定位，分问不得复制环境探测、附件路径或公共清洗逻辑。可复用模板位于 `mm-3-数据读取与预处理/templates/code1_data_prep.py`，由生成者按本题完善后随包交付。

### 6.1 代码包与运行工作区

- 代码包根用于读取 `spec.json`、`quality_contract.json` 及配置；模块位于 `src/` 时取其父目录，位于包根时取本目录。交互式环境没有 `__file__` 时使用本轮实际cwd，不盲目取两层父目录。
- 运行工作区优先取顶部显式配置，其次本轮实际提供的 `SMYY_WORKSPACE`。都未提供时，按平台目录结构定位本题工作区，而不是代码目录：`workspaces/` 下取“用户或任务”这一层再下一层；cwd 落在代码子目录（如 `<工作区>/code/src`）时仍以该工作区为输入与输出根。不在平台目录树下时，代码嵌在当前目录且当前目录有本题输入目录才用cwd，其余本地场景回退代码包根。
- 案例可位于 `data/data/workspaces/<用户标识>/p_N/`，工作台可位于 `data/data/workspaces/<任务名称>/<任务名称>/`。这些仅描述可能的布局，不用于拼接读写路径；是否带前导斜杠、是否映射为 `/workspace`，以当前执行环境为准。
- 不保证Jupyter注入 `SMYY_WORKSPACE`，不得因为变量缺失而继续使用错误的代码包父目录，也不把任务名称重复当成路径错误。

### 6.2 输入与输出

- 输入目录显式配置时只使用该目录；否则只在已确定的本题工作区中按 `data/`、`附件/`、`attachments/`、`uploads/` 和工作区本目录查找声明的相对附件名。已声明子目录原样保留，不扫上级、其他任务或其他案例。
- 附件映射来自本题真实清单，登记实际文件名、已知别名、可用哈希、工作表及必需字段。重名候选内容不同且无法用登记哈希唯一确定时失败；缺件或哈希不符时列出实际检查路径，不以第一份同扩展名文件替代。
- 最终输出根由同一公共模块定位，默认 `<实际运行工作区>/output/`；保留 `results/qNN/`、`figures/qNN/`、`logs/qNN/` 与 `intermediate/` 的既有契约。公共目录解析本身不创建这些目录，实际运行写出时才按需创建。
- 输入目录、输出目录和代码包位置允许各自显式配置。代码里不固化生成会话的绝对输入路径、UUID或任务名；用户在运行时填写的明确目录配置不等同于生成者猜测路径。

### 6.3 只读环境诊断

用户要求核对运行位置时，可在该轮实际绑定的执行环境运行以下标准库探针。它只说明用户、解释器和cwd，不读取赛题、不导入生成包、不启动求解、不写运行产物，不构成题目执行授权：

```python
import getpass
import sys
from pathlib import Path

print("用户:", getpass.getuser())
print("Python:", sys.version)
print("工作目录:", Path.cwd())
print("sandbox-update-check: OK")
```

公共模块另提供 `--diagnose` 只读入口，可打印解析后的代码包、输入目录和输出目录。必须标明探针实际运行环境；本地开发进程的输出不能冒充工作台沙箱诊断。默认S3仍只执行静态自检，诊断不改变其 `executed_problem_code: false`。

---

## 附：维护者须知（改这两个包装脚本前必读，与运行时无关）

- **`run.cmd` 必须保持纯 ASCII + CRLF 行尾**：cmd.exe 按系统 OEM 码页（中文 Windows 是 GBK）读批处理，UTF-8 中文注释会被解成乱码碎片并当命令执行；LF 行尾会让 `goto`/标签解析出错。
- **`run.sh` 必须保持纯 ASCII + LF 行尾**。⚠ 本仓库 `core.autocrlf=true`——Windows 工作树里的 `run.sh` 是 **CRLF**，而 git blob 是 LF。**Linux 侧必须用 `git clone`/`git archive` 取文件**；若走工作树拷贝（scp/rsync/zip），**先 `dos2unix`**，否则 `HERE=$(cd "$(dirname "$0")" && pwd)` 的赋值尾部会粘上 `\r`，导致 `python_path.txt` **被静默忽略**、候选解释器路径全部解析失败，最后只报一句含糊的退出码 3。
- **两个包装脚本在「数学建模解答助手」与「数模动画生成助手」下必须逐字节相同**；改一处必须同步另一处。
- git 里 `run.sh` 的 mode 是 **100644（没有执行位）**，所以文档与命令模板一律写 **`sh run.sh`**，**不要写 `./run.sh`**（会 permission denied）。要补执行位：`git update-index --chmod=+x <path>`（Windows 上 `core.fileMode=false`，本机 `chmod` 不会被记录）。
