# Task: 恢复关键选择主动发闸门的优先级

Kind: Bounded

Status: IMPLEMENTED_WITH_VERIFICATION_LIMITS

## Problem

用户截图显示模型/路线与关键约束尚待选择，却只收到文字选项。原总控规定逐问模型选择默认发表单；开题与追问却泛化了「能一句话问清就不发表单」，新增收尾示例进一步突出对话回复，形成优先级冲突。没有读取当前会话工具日志，不能断言本次是否还有表单失败或额度耗尽。

## Scope and acceptance

1. 开题与追问请求明确：初析后模型、路线及影响结论的关键约束未选定，主动调用选择表单，不等用户要求。
2. 用户已明确选好时免重复；普通阅读反馈仍走对话。已有待答表单不重复创建。
3. 工具失败或额度耗尽须说明具体原因才文字兜底；保持单轮上限，不新增 API、自动审批或前端代选。
4. 本地总控定义同步规则；实际请求构造用例验证关键指令及冲突措辞删除，记录类型构建结果。

## Limits

提示词约束不是模型实际调用表单的端到端证明。本地总控定义未部署到远端；下一次开题或用户对话请求附带新规则，不重启正在运行的任务。

## Evidence

- 删除开题与追问中泛化的「能用一句话问清的就别发表单」，收尾提示明确区分关键选择和普通阅读反馈。
- `node --test tests/continuity.test.mjs`：19/19 通过，实际开题请求含主动表单要求、失败/额度兜底，且仍处理真实结构的模拟中断事件。
- `node --test --test-name-pattern '切换任务后回到原任务' tests/gate-resume-follow.test.mjs`：1/1 通过，实际追问请求含相同优先级、待答表单去重与冲突语句删除断言。
- `npm run build`：Python 检查、vue-tsc、Vite 通过；仅对子进程设置项目内 TEMP/TMP。
- `git diff --check`：通过。本轮未重复全量测试；此前全量的三项失败未在本轮范围内处理。
- 日志：`outputs/gate-priority-tests.log`、`outputs/gate-priority-ask.log`、`outputs/gate-priority-build.log`。

自查：未改表单提交链路、上限、状态机与用户选择；没有把提示词检查宣称为模型已主动发闸门的实测。
