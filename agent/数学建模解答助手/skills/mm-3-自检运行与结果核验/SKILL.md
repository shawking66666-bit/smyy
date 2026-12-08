---
name: mm-3-自检运行与结果核验
description: 全部有效小问源码落盘后统一做L0反模式、L1静态及逐问覆盖核对；静态步骤不执行求解代码，提供作者与独立质检的同一批规则。
---

# 静态检查与交接

**机械步骤替代**：作者收尾经核心速查stage_finalize一次调用本阶段机器检查并生成state、指针、登记及哈希。下列单项命令用于脚本内部、故障定位或原有独立复核，不在成功收尾后再重复执行；语义审核、逐问覆盖及独立验收仍须完成。

先遵循 `mm-0-核心速查`。质检先check_gate引用有效机器结论，不重跑下列作者/汇总者命令；明确独立附件复算仍执行。全部源码及契约写完才进入本Skill；先L0，再L1，再逐问读分析对照真实代码，不以脚本PASS替代模型/算法/附件/约束/输出覆盖。

```text
<RUN> <本Skill实际路径>/scripts/run_selftest.py --package artifacts/<case_id>/code --facts <本轮facts真实路径> --skip-run --out artifacts/<case_id>/code/selftest/selftest.json
```

脚本路径用文件工具定位，不猜；--skip-run必填，静态步骤不调用selftest_run.py/check_outputs.py或默认运行模式。Windows经run.cmd并显式timeout=120秒。只核口径时可调用scripts/audit_package.py的--package/--out/--facts。

- quality_contract.json必须存在。window/budget/data_rules按当前题判断适用性，仅确实不涉及才写not_applicable_reason；已有预算约束不能NA。
- 检查结果读取selftest/audit.json、check_package.json、selftest.json；L0/L1无FAIL，WARN修复或逐条known_risks，L2/L3=SKIP、总状态SKIP_L2_L3、executed_problem_code=false。不按规则条数证明覆盖。
- 源码包不得混入results/figures/selftest/run或运行输出；实际授权执行证据放包外，静态报告仍单独生成。selftest不作正式数值来源，不将external_run_verified置true。
- 新包shared-data-per-question-v1与唯一公共模块/逐问入口必须齐全，不删除协议绕过L1；人工核本题路径/映射/清洗，AST检查不证明沙箱可运行。
- 断言只来自题意或物理/数学必然事实，必须有依据；不能为过审删检查、弱化约束、静默漏问。同类失败3次REPLAN_REQUIRED并交总控。

按任务读取细节，不整包加载：

| 触发 | 参考 |
|---|---|
| 生成台账、审查模型设计或审核L0 | [反模式审计清单](references/反模式审计清单.md)，唯一16条完整表及字段/rule映射 |
| 写断言、判断NA/L1、解释状态或定位失败 | [静态检查与断言](references/静态检查与断言.md)；字段示例templates/quality_contract.example.json、校验函数templates/validate.py |
| S3独立审核 | [独立代码质检](references/独立代码质检.md)，保留原附件锚点独立复算和3处脆弱计算抽查 |
| 代码作者回报 | [代码交接字段](references/代码交接字段.md)，保留附加字段及状态 |

作者修机器失败并交真实报告及现有实现定位；独立质检引用当前有效机械结论，另做语义/锚点核验。明确要求独立执行的检查仍保留。缺报告、过期或输入变更先补对应检查，不沿用旧PASS。

CODE_DRAFT经L0至CODE_AUDITED，再经L1及逐问覆盖至CODE_STATIC_CHECKED；交付后WAIT_USER_RUN。静态未过停原状态；执行授权与S4核验另走原协议。
