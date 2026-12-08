---
name: mm-4-用户回传确定性核验
description: 对用户回传清单与 S3 输出契约做离线确定性文件、版本、哈希、结构核验；不执行建模程序。
---

# S4 用户回传确定性核验

**机械步骤替代**：作者收尾经核心速查stage_finalize一次调用本阶段机器检查并生成state、指针、登记及哈希。下列单项命令用于脚本内部、故障定位或原有独立复核，不在成功收尾后再重复执行；语义审核、逐问覆盖及独立验收仍须完成。

复用历史结果时，按 [结果复用与按依赖重跑](../mm-3-输出契约图表代码与用户运行包/references/结果复用与按依赖重跑.md) 保留原运行版本及冻结契约，使用原 spec、expected_outputs 和回传清单严格核验，再由总控与独立质检核对当前适用性。下文“本次”对这类核验指该原始运行；不得改写哈希、放宽版号核对或把不同版本拼成一次新执行。未经当前适用性复核的历史结果不能直接成为正式结论。

逐问 P0 契约、状态和返工规则以 `references/P0逐问核验.md` 为准。检查 `return_check.json` 的总体状态及 `p0.status`。`NEEDS_REVIEW` 须在对应阶段逐项出具证据，`NOT_TESTED` 不能视为 P0 通过。独立质检仍需审查题面及检查依据。

只接受本次 `case_id` 的 S3 `spec.json`、`expected_outputs.json`，以及用户上传 `return_manifest.json` 所在目录。先加载 `mm-0-核心速查`。禁止执行用户代码。经 `<RUN> "<实际MM4脚本目录>/verify_return.py" --spec <本轮可读路径> --expected <本轮可读路径> --problem-contract <当前题目契约> --return-dir <本轮可读路径> --out artifacts/<case_id>/qa/return_check.json` 执行，运行器按路径技能选择当前宿主。总体 `status=PASS` 是进入独立质检的前置条件，正式证据还需通过对应的 P0 与独立质检。

从 S3 起约定机器可核对的最小结构：`spec.json` 包含非空 `case_id`、`code_revision`、`source_code_sha256`、`input_data_sha256`；`expected_outputs.json` 包含同一 `case_id`、`code_revision` 和非空 `outputs` 数组，每项至少有 `path`（仅相对路径）、`question_id`、`kind` (`json|csv|xlsx|png|jpeg`)，数值类必须声明 `fields`（字段名及 `unit`，若无量纲使用 `1`），可选 `min_rows`；`return_manifest.json` 含同版号与两份 hash、`exit_code: 0`、`run_timestamp`、`files`（每项 `path`、`sha256`、`question_id`、`kind`；数值类还须 `units`（字段名到单位的映射，逐项与 S3 契约一致）），并附 `run_log.txt`。少字段直接 FAIL，不猜测或补写用户文件。文件逐项登记为可信证据时还需要问题对应、CSV/JSON/XLSX 字段与单位、非有限数和 SHA-256 均通过。输入文件和源码的原始 hash 应由 S3 另行保存并与实际文件对账；本脚本只验证回传声明是否与 S3 已冻结声明一致，不能自行证明 S3 声明真实。

相对路径不能有绝对路径、盘符、`.`、`..`、空段或符号链接；每个输入和文件最大 20MB，避免异常回传耗尽内存。输出是机器核验报告，不是论文 claims；结果接收智能体只从 PASS 的真实文件提取值，逐条记录 claim_id、文件哈希、单位和证据等级；脚本失败必须保持 WAIT_USER_RUN。

Excel 复用 mm-3 的表格核验器。工作表由本题输出契约的 sheet 指定，省略时取第一张表。默认至少有一行在契约列中填有实际值，同时执行输出契约的 min_rows 和 checks。如有题目模板，S3 须把实际表头写入 header_equals 断言。Excel 核验使用现有 openpyxl 环境，缺少依赖时记录 FAIL。报告记录实际回传清单和输出契约的 SHA-256。
