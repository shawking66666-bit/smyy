# 文件运行流程的输入输出识别

Kind: Bounded。用户授权修正产物流图，不变更执行引擎、产物存储或数据库。

问题：嵌套 `open(os.path.join(...), "w", encoding="utf-8")` 被行级正则误判，结果文件进入输入清单；按原路径回收的示例输入数据进入最终成果。

实现：对 open 调用按括号层级和引号拆分参数，独立识别位置/关键字 mode，默认只读；解析已知路径变量与 os.path.join 字面量；忽略注释和字符串中的伪调用。生成后继续读取的 data 输入仍归入数据来源，不作为最终成果，文件打开/下载所需的实际回收路径保持原值。

验收及证据：

- 截图对应脚本：result.json、summary.txt 是写出及最终产物，sample.csv 是输入和数据来源。
- 多行、嵌套、变量 mode、默认只读及注释/字符串排除的回归测试通过。
- `node --test tests/artifact-flow.test.mjs`：20 项通过。
- `node node_modules/vue-tsc/bin/vue-tsc.js -b`：通过。

限制：仍是静态推断，不执行 Python；不能精确还原所有动态路径、控制流和第三方文件 API。不修改已有 Jupyter 路径传递修复或其他本地改动。
