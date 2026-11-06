# 在 Qoder 中使用

本技能供项目组成员使用，不面向参赛用户。与脚手架用户版「数学建模解答助手」的区别见 `references/team-agent.md`。

本技能默认运行在 Host 模式：当前对话模型负责判断与写作，运行时负责状态、校验与落盘。模型不需要直接读写状态文件，也不需要 API Key。

## 1. 触发

当用户提出以下请求时加载本技能：

- 给出赛题 PDF、附件，要求产出完整求解代码与论文；
- 要求按「解析、建模、求解、核验、写作、校验」流程推进；
- 要求检查论文数字是否有出处；
- 要求把数模流程封装为可复用智能体。

不触发：单纯改写摘要、翻译、排版、无代码的文献综述。

## 2. 首次交互

建议先确认三件事，再初始化：

1. 赛题编号与标题；
2. PDF 与附件路径；
3. 运行目录，默认 `artifacts/<赛题号>`。

若用户只给了题面，没有附件，照常初始化，并在解析步骤把「无附件」写入假设与风险。

## 3. 标准循环

```bash
python scripts/mm_agent.py init --run artifacts/26C \
  --problem-id 26C --title "..." --pdf "题目/26C.pdf" \
  --attachment "题目/附件1.xlsx" --mode host

python scripts/mm_agent.py prompt --run artifacts/26C --step parse
# 模型按提示词写 解析/problem_spec.json 等文件
python scripts/mm_agent.py commit --run artifacts/26C --step parse
```

commit 的输出有三种结果：

| 结果 | 含义 | 下一步 |
| --- | --- | --- |
| `[OK]` + 闸门 | 校验通过，等待人工确认 | 向用户展示清单，执行 `gate` |
| `[OK]` + 下一步 | 无闸门步骤完成 | 继续 `prompt` |
| `[FAIL]` | 产物缺失或校验失败 | 按错误修复，再次 `commit` |

闸门必须由用户明确批准，模型不得代签。驳回时记录理由，回到当前步骤。

## 4. 模型在每一步做什么

| 步骤 | 模型工作 | 不应做 |
| --- | --- | --- |
| parse | 抽取问题、常数、附件字段、假设、符号 | 编造题面没有的常数 |
| plan | 选题、写可行性、风险、论文结构 | 提前写求解代码 |
| build | 写脚本、运行、导出数据与图表 | 声称未运行的結果 |
| verify | 读产物、做量纲/守恒/边界核验 | 修改数据掩盖异常 |
| paper | 按结构写论文与网页稿、处理深度待补项、登记 trace 与 manifest | 引用未核验数字 |
| audit | 处理待修正项、给出交付结论 | 删除数字规避校验 |

## 5. 文件写入协议

Host 模式下，提示词要求模型按以下格式提交文件：

```
<<<FILE: 解析/problem_spec.json>>>
{ ... }
<<<END>>>
```

在 Qoder 中可直接使用编辑工具写文件，效果等价。约束一致：

- 只能写当前运行目录；
- 不修改输入 PDF 与附件；
- 不写 `.state/`；
- 路径不得包含 `..`。

## 6. 代码执行

`build` 步骤的脚本执行必须显式授权：

```bash
python scripts/mm_agent.py commit --run artifacts/26C --step build --allow-exec
```

运行时只执行 `代码/` 下尚未成功运行过的 `.py`，设置 `MPLBACKEND=Agg` 与 UTF-8，超时默认 600 秒。子进程内安装审计钩子：写盘限定运行目录，默认禁止网络与新建进程，清除密钥类环境变量，临时目录重定向到 `.state/sandbox/`；拦截时退出码 97，报告写入 `代码/.runlogs/guard-*.json`。执行前应向用户说明将运行哪些脚本。

这仍不是操作系统级沙箱。不要在有敏感数据或凭据的环境中直接运行未经审阅的生成代码，也不要执行来源不明的脚本；需要更强隔离时改用容器或平台任务沙箱。

## 7. 闸门展示

每次闸门打开时，向用户展示：

1. 闸门编号与标题；
2. 本步骤产物清单与校验结果；
3. 需要人工判断的要点（来自 commit 输出的 checklist）；
4. 批准与驳回命令。

批准：

```bash
python scripts/mm_agent.py gate --run artifacts/26C --number 2 --approve --note "方法可行"
```

驳回：

```bash
python scripts/mm_agent.py gate --run artifacts/26C --number 2 --reject --note "补充灵敏度分析"
```

## 8. 中断与续跑

- 新会话先执行 `status`，读取 `current_step` 与下一步动作；
- 不重复初始化已有运行目录；
- 若状态为 `failed`，修复产物后重新 `commit`；
- 若状态为 `blocked`（API 模式修复轮次耗尽），需人工介入后重新 `run`。

## 9. 交付

```bash
python scripts/mm_agent.py check  --run artifacts/26C
python scripts/mm_agent.py audit  --run artifacts/26C
python scripts/mm_agent.py export --run artifacts/26C --format pdf
python scripts/mm_agent.py export --run artifacts/26C --format pdf --variant print
python scripts/mm_agent.py export --run artifacts/26C --format docx
```

交付时说明：

- 代码入口与运行方式；
- 数据与图表对应关系；
- 论文 PDF 路径：电子版 `论文/paper.pdf`、打印版 `论文/paper_print.pdf`（均含页码与书签），以及单文件网页稿路径（`论文/paper.html`）与 DOCX 路径；
- `校验清单.md` 的结论与论文深度得分（`校验报告/paper_depth.json`）；
- 仍存在的假设与局限。

## 10. 无模型自测

安装后先跑一次：

```bash
python scripts/mm_agent.py mock --run artifacts/_selftest --approve-gates
```

预期：状态 `completed`，`audit.json` 的 `issues` 为 0。该命令不调用任何模型，用于验证环境与产物契约。
