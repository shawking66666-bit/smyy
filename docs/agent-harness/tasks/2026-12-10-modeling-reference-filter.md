# Task: 数学建模解答助手排除排版及赛事事务文献

## Status

DONE

## Kind

Bounded

## Goal

修复用户截图中《全国大学生数学建模竞赛论文格式规范》进入研究参考文献的问题。

## In Scope

- mm-5 文献规范和入口提示；替换排版类书目示例。
- 检索聚合、真伪核验、构建前门禁及独立证据检查共用类型筛选。
- 使用真实校验实现做离线回归。

## Out of Scope

- 不修改 WorkBuddy、其他智能体、模板类文件、现有案例或云端部署。
- 不更换检索提供方，不禁止全部网页、机构作者或官方资料。

## Acceptance Criteria

1. 图中条目及常见排版/赛事事务材料不进入候选；即使标记 verified=true，核验、构建和独立证据检查也拒绝。
2. 研究论文、官方统计资料和领域技术标准仍能通过类型筛选，检索候选继续保持 verified=false，空书目模式仍有效。
3. 修改来源规范而非生成论文；相关既有回归和静态引用检查通过。

## Relevant Context

- 源码：agent/数学建模解答助手/skills/mm-5-CUMCM论文模板。
- 原因：规范直接示例化截图条目，official_manual 只检查链接与已有人工标记，构建未筛文献用途。
- 复用现有 CNKI-search / OpenAlex / Crossref 检索及标准库，不增加依赖。
- 规则识别常见题名，全文相关性仍由论文作者及独立质检结合正文判断。

## Plan

1. 添加共享筛选并接入四个检查入口，同步说明与示例。
2. 回归拒绝路径和保留路径，运行既有论文与提示词检查。
3. 复核差异并记录证据。

## Progress

- [x] 已只读复现截图条目被核验与构建门禁放行。
- [x] 实现与回归完成；复核差异仅涉及 mm-5 和本任务记录/决策。

## Evidence

所有命令在仓库根目录执行。测试采用离线夹具，不代表真实文献已经联网核验。

| Check | Command / Method | Result |
|---|---|---|
| 检索/核验/构建/独立审核拒绝截图条目、保留研究资料与官方数据、CLI 不写出非法论文 | `python -B -m unittest discover -s agent/数学建模解答助手/skills/mm-5-CUMCM论文模板/tests -p test_paper_features.py -v` | 8/8 PASS |
| 原有结构、编号、版式与旧稿兼容 | `python -B -m unittest discover -s scripts/verify -p test_paper_reference_framework.py -v` | 12/12 PASS |
| 原有论文证据和文献记录一致性 | `python -B -m unittest discover -s scripts/verify -p test_paper_p1.py -v` | 12/12 PASS |
| 智能体引用/YAML/配置/体积 | `python -X utf8 -B scripts/verify/check_modeling_prompts.py` | PASS；124 Markdown、30 frontmatter、183 引用，无错误 |
| 补丁空白检查 | `git diff --check` | PASS |

首次新增CLI回归因Windows子进程默认编码而解析失败；该测试显式使用 `-X utf8` 后通过，未改变产品运行编码。文献核验回写测试只传被禁条目，避免对测试文献发起网络请求。

## Decisions

排版/赛事资料可存支撑材料用于核对，但不列入研究书目；不按 EB/OL 标记一刀切。

## Follow-ups

云端同步和真实模型生成整篇论文不属于本次本地修复。
