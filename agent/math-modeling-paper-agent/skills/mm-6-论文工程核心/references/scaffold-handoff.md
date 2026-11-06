# 脚手架接入准备（未合并）

## 0. 当前状态

- 状态：`prepared-not-merged`。
- 目标：未来以**独立的内部团队 Agent** 进入脚手架，不并入用户版「数学建模解答助手」。
- 边界：本文件只定义接口与映射；没有新增或修改脚手架文件，也没有改变核心运行逻辑。
- 仓库内声明：`agent/manifest.yaml` 的 `adapters.scaffold` 与 `profiles`。

## 1. 接入原则

1. **核心不感知平台**：`agent/runtime/` 不导入脚手架模块，平台差异全部放在适配层。
2. **不改核心 Schema**：脚手架字段由适配器读取并转成核心文件，不要求核心迁就平台命名。
3. **独立 Agent**：进入脚手架后有自己的 `AGENTS.md` 与子智能体，不与用户版共用角色定义。
4. **保留团队能力**：执行策略、PDF/HTML 出稿、`.state` 审计属于团队版能力，接入时不删除。
5. **不伪装验证**：平台缺少浏览器或依赖时，PDF 记为 `not_tested`，不写成已通过。

## 2. 目标形态

```text
<workspace-root>/agents/数模论文工程助手/
├── AGENTS.md                         # 内部团队总控
├── subagents/
│   ├── 题目工程智能体.md
│   ├── 代码与数据智能体.md
│   ├── 论文工程智能体.md
│   └── 独立复核智能体.md
└── skills/
    ├── mm-6-论文工程核心/
    │   ├── SKILL.md
    │   ├── scripts/                  # CLI 与工具入口，可经 <RUN> 调用
    │   ├── agent/                    # 由本包 agent/ 原样迁入，目录名不可改
    │   ├── adapters/                 # 平台端口实现
    │   ├── references/
    │   └── assets/
    └── mm-6-论文深度评分/
        ├── SKILL.md
        └── scripts/paper_depth.py
```

`agent/` 目录名必须保留：`agent/runtime/config.py` 以 `parents[2]` 计算 `SKILL_ROOT`，再拼 `agent/manifest.yaml`；改名或再嵌一层会导致核心找不到清单。

## 3. 运行档位

| 档位 | 使用对象 | 执行 | 主产物 | 闸门通道 |
| --- | --- | --- | --- | --- |
| `team-local`（当前） | 项目组成员本机 | 本地 `subprocess`，成员批准 | PDF + 单文件 HTML + Markdown | CLI `gate` |
| `platform-internal`（未来） | 脚手架内的内部 Agent | 由平台策略决定，默认需显式授权 | 单文件 HTML + DOCX（可选）；PDF 视宿主能力 | `ui_gate` / `ui_form_advanced` |

`platform-internal` 不继承用户版的“禁止执行”约束，但也不默认放开执行：执行策略由该 Agent 的 `AGENTS.md` 和平台配置共同决定。

## 4. 端口契约

核心已经通过少量接缝与外部交互。接入时替换实现，不改调用方。

| 端口 | 当前实现 | 平台替换 | 必须保持 |
| --- | --- | --- | --- |
| `llm` | `OpenAICompatibleClient.chat(messages, *, json_mode=None) -> str` | 平台模型网关 | `messages` 为 `role/content` 列表；返回纯文本；失败抛异常 |
| `filesystem` | 运行目录内相对路径 + 原子写 | `artifacts/<case_id>/` 映射 | 相对路径、原子写、SHA-256 |
| `executor` | `run_script(script, run_dir, args, timeout, log_dir)`，子进程内装审计钩子 | 平台 `execute` 或外部 runner | 仅 `.py`、`shell=False`、超时、日志落盘、运行目录限制；写盘边界、网络与子进程策略、环境清除 |
| `human` | `decide_gate(number, approve, note, decided_by, waivers)` | `ui_gate` / `ui_form_advanced` | 批准与驳回都留痕；不代签 |
| `progress` | stdout 与 `events.jsonl` | `[进度]` 行 + `[TASK_RESULT]` | 状态语义与阶段名一致 |
| `artifact_sink` | `数据/manifest.json` | 平台产物登记 | 路径、哈希、版本、缺失原因 |

### 4.1 `llm`

```python
class LLMPort(Protocol):
    def chat(self, messages: list[dict], *, json_mode: bool | None = None) -> str: ...
```

平台网关若只接受单条 prompt，由适配器拼接 `system` 与 `user`，不要改变核心的对话结构。

### 4.2 `executor`

```python
def run_script(
    script, run_dir, args=None, timeout=600, log_dir=None,
    allow_network=False, allow_subprocess=False, memory_mb=None,
) -> dict:
    """返回 {"ok": bool, "exit_code": int, "blocked": bool,
    "containment": {...}, "violations": [...], "log_path": str, ...}"""
```

现行本机实现的子进程内由 `agent/tools/_guard.py` 安装审计钩子：写盘限定运行目录，默认禁止网络与新建进程，清除密钥类环境变量，临时目录重定向到 `.state/sandbox/`；POSIX 另设 CPU、文件大小、文件描述符上限，超时终止整个进程组。拦截时退出码为 97，报告写入 `代码/.runlogs/guard-*.json`。

这**不是操作系统级沙箱**：`ctypes`、已授权子进程等路径不受约束，只适合可信成员编写的代码。平台接入时应优先换成容器/任务沙箱；若沿用本机执行器，必须保留上述默认值，并在 `AGENTS.md` 写明适用范围。

平台若只能通过沙箱执行，必须补齐：依赖清单、超时、输出上限、失败日志、写盘范围、网络策略。平台不具备浏览器或 PDF 库时，不调用 PDF 导出；`paper.pdf` 与 `paper_print.pdf` 均记为 `not_tested`。DOCX 导出要求 python-docx，缺失时明确失败，不回退 HTML。

### 4.3 `human`

核心只负责把闸门置为 `open` 并给出清单。适配器把清单渲染成平台表单，用户提交后再调用 `decide_gate`。表单未提交、超时取消、只显示“会话已停止”都不算批准。

### 4.4 `progress` 与 `artifact_sink`

平台以 `[TASK_RESULT]` 和产物登记为准，核心以 `.state` 为准。两边都写，以平台为对外权威，`.state` 作为运行日志保留。模板见：

- `assets/scaffold/task_result.example.yaml`
- `assets/scaffold/gate_request.example.json`
- `assets/scaffold/artifact_map.json`

## 5. 输入映射

适配器读取脚手架文件，写成核心文件。方向固定为“平台 → 核心”，不反向要求平台改 Schema。

| 核心输入 | 脚手架来源 | 处理 |
| --- | --- | --- |
| `解析/problem_spec.json` | `truth/problem_contract.json` + 题面原文 | 问题、常数、约束、附件字段逐项映射；缺项写 `missing` |
| `解析/plan.json` | `truth/solution_map.json` + `questions/qNN/analysis_*` | 逐问模型取 `selected_model_id`；不重新选模 |
| `解析/attachments_profile.json` | `facts.json` + 附件目录 | 实测字段、行数、单位、缺失率；附件只读 |
| `解析/data_dictionary.csv` | `facts.json` + 附件表头 | 字段、类型、单位、来源文件 |
| `数据/manifest.json` | 无直接来源 | 由核心执行后生成；平台侧登记哈希 |
| `校验报告/validation.json` | 可参考 `truth/claims.json` | 只在本轮真实执行时生成；静态模式标 `expected` |
| `论文/paper_manifest.json` | `paper/supporting_files.json` | 双向映射，保留原字段为扩展键 |

禁止把脚手架里的“预期值”直接写成核心的“实测值”。没有执行证据时，`validation.json` 的状态必须是 `expected` 或 `not_tested`。

## 6. 产物映射

| 核心目录 | 脚手架目录 | 是否登记 | 说明 |
| --- | --- | --- | --- |
| `解析/` | `analysis/` + `truth/` | 是 | 题面、契约、逐问分析、事实 |
| `代码/` | `code/src/` | 是 | 源码与运行说明 |
| `数据/` | `data/` 或 `user_return/results/` | 是 | 团队实跑进 `data/`；平台静态模式只能来自用户回传 |
| `图表/` | `figures/` | 是 | 图名与正文引用保持一致 |
| `论文/` | `paper/` | 是 | Markdown 为主，PDF/HTML/DOCX 按档位 |
| `校验报告/` | `qa/` + `code/selftest/` | 是 | 静态检查与独立复核分开 |
| `.state/` | `.state/` | 否 | 运行日志；含模型调用记录，不对外登记 |

### 6.1 文件级映射

| 核心文件 | 脚手架文件 | 备注 |
| --- | --- | --- |
| `论文/paper.md` | `paper/paper_v1.0.md` | 版本号按重做递增 |
| `论文/paper.html` | `paper/paper_v1.0.html` | 单文件，可直接打开 |
| `论文/paper.pdf` | `paper/paper_v1.0.pdf` | 电子版，摘要页起；宿主无浏览器时省略并记 `not_tested` |
| `论文/paper_print.pdf` | `paper/paper_v1.0_print.pdf` | 打印版，含承诺书与编号专用页；与电子版同时生成或同时省略 |
| `论文/paper.docx` | `paper/paper_v1.0.docx` | 可选；需要时再接版式检查 |
| `论文/paper_trace.yaml` | `paper/supporting_files.json` 的 `claim_refs` | 每个数字保留 source 与 locator |
| `论文/paper_manifest.json` | `paper/supporting_files.json` | 保留 coverage、缺项与图表索引 |
| `校验报告/validation.json` | `qa/qa_numbers.json` | 静态与实测分开标注 |
| `校验报告/paper_depth.json` | `qa/qa_paper_depth.json` | 18 分制结果原样保留 |
| `校验报告/audit.json` | `qa/qa_audit.json` | 待修正项与 blocking 对齐 |

## 7. 闸门映射

不追求一一对应，按里程碑对齐：

| 核心闸门 | 团队版含义 | 平台内部版落点 |
| --- | --- | --- |
| 1 事实底座 | 题面与附件盘点确认 | S1a 完成后的整题确认 |
| 2 写代码前 | 模型与方案确认 | S1b 选模 + S3 开工确认 |
| 3 写论文前 | 数据核验通过 | S4 结果核验 |
| 4 初稿确认 | 论文结构与正文确认 | S5a 框架通过 |
| 5 待修正项 | 有遗留项时裁定 | S5b 与独立复核收口 |

平台侧仍受“单次 run 不超过 6 张表单、单表单在途”的限制。核心一次只开一个闸门，适配器负责排队。

## 8. 合并时需要新增的文件

以下是未来合并阶段的工作，不在当前阶段执行：

1. `AGENTS.md`：内部团队总控，声明执行策略、产物格式、闸门预算与只读纪律。
2. `subagents/*.md`：至少四个角色，frontmatter 含 `mode`、`steps`、`workspace.mode`、工具白名单。
3. `skills/mm-6-论文工程核心/SKILL.md`：脚手架可加载入口，脚本自包含。
4. `skills/mm-6-论文工程核心/agent/`：由本包 `agent/` 原样迁入，目录名不可改。
5. `skills/mm-6-论文工程核心/adapters/`：实现第 4 节六个端口。
6. `skills/mm-6-论文工程核心/references/` 与 `assets/`：随核心迁入，供子智能体按路径加载。
7. `skills/mm-6-论文深度评分/`：把 `paper_depth.py` 独立成 Skill，供独立复核调用。
8. 契约测试：验证 `[TASK_RESULT]`、闸门、路径、静态模式、附件中文名。

## 9. 未决项

| 项 | 现状 | 需要决定 |
| --- | --- | --- |
| PyYAML | 脚手架运行包没有 PyYAML，核心的 `manifest.yaml`、`workflow.yaml`、`paper_trace.yaml` 依赖它 | 改成 JSON，或在 Skill 内自带最小解析器 |
| PDF | 已是可选产物，分电子版与打印版；宿主能力由 `doctor` 探测，缺失时 `pdf_status.json` 记 `not_tested` | 平台是否提供浏览器渲染服务；若不提供，对外只交付 HTML |
| DOCX | 已改为缺 python-docx 时明确失败，不再静默回退 HTML | 是否接平台的 DOCX 构建器 |
| 执行策略 | 本机执行器已有审计钩子（写盘、网络、子进程、环境清理），但仍是本机进程 | 平台内部版是否改用容器/任务沙箱；若沿用本机，需在 `AGENTS.md` 限定可信成员 |
| 附件中文名 | 平台上传后文件名会变成 `<uuid>-1.xlsx` | 用附件清单接口取原名，并用哈希配对 |
| case_id | 团队版用题号目录，平台要求日期 + 题号 + 随机段 | 由平台总控在 S0 生成并注入 |

## 10. 验收清单

- [ ] 核心目录可独立导入，不依赖脚手架模块。
- [ ] 适配器注入 `llm` 后，至少完成一个步骤。
- [ ] 闸门由外部裁决，批准与驳回都能推进或回退。
- [ ] 产物写入 `artifacts/<case_id>/`，登记路径真实存在。
- [ ] `.state/` 不进入平台产物登记。
- [ ] 静态模式不产生 `results/`、`figures/` 或任何运行数字。
- [ ] 执行模式下，脚本仍受目录、扩展名、超时、日志与写盘/网络/子进程策略限制。
- [ ] `doctor.json` 与 `pdf_status.json` 随运行归档；`not_tested` 不被写成通过。
- [ ] `paper_trace` 的每个数字能命中同源值。
- [ ] `paper_depth.json` 由独立复核读取，不采信作者自评。
- [ ] 中断后能用 `.state` 恢复到正确步骤。
