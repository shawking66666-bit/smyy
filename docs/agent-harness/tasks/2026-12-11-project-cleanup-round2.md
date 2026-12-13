# SMYY 第二轮：原型生成链路整理

## Status

`DONE`

## Kind

`Bounded`

## Goal

生成入口定位脚本所在仓库，默认分片与原型输入不再依赖仓库外路径；说明历史全量生成与当前局部维护的边界。

## In Scope

- build-port、split-prototype 的仓库根与默认分片路径。
- 将现有原型 HTML 原样复制到 scripts/port/source，原文件保留。
- 分片器不再递归删除调用者指定的输出目录，索引定义本轮有效分片。
- 三项真实子进程回归，覆盖复制检出目录、不同 cwd、默认和显式分片路径、重复执行及全量入口的输入定位（输入断言处停止）。
- 脚本导航、生成源和输出对应表、长期约定。

## Out of Scope

不恢复旧全量生成器对当前页面的完整再生能力，不修改业务页面、智能体、案例正文、数据库或部署，不运行 --force，不提前进行第三轮业务拆分。

## Acceptance Criteria

1. 在另一份脚本检出目录、从其他 cwd 执行局部生成，只更新该检出目录文件，不触碰本机原仓库。
2. 分片器从当前仓库内读取原型，默认输出为该仓库的 .artifacts/port/split；保留原有 [outDir] 调用形式。
3. 默认分片可重复执行，显式输出目录中的无关文件保留，index 指向的应用和动画分片自检通过。
4. 原型快照与外部原文件 SHA256 相同；当前 src、agent、public/cases 不因整理而变化。
5. 相关回归、Node 全量测试、生产构建和差异检查实际通过；文档明确全量生成可能跳过写入，不能以退出码 0 当作再生成功。

## Relevant Context

- 用户明确要求“开始第二轮”，承接结构分析中已提出的生成链路整理。
- 开始时 Git 工作区干净，当前提交 31745e2；第一轮已提交。
- build-port 优先使用 E:/数模演易/smyy，split-prototype 读取仓库上级原型，两者默认共用系统临时目录 smyy-port。
- 分片器原有 fs.rmSync(OUT, {recursive:true}) 会清空任意传入目录；本轮直接去掉清目录行为，不增加清理框架。
- build-port 已有差异检测和整体跳过写入保护，保留原实现。core.ts 是当前手工维护模块，不能笼统描述为可由旧原型完整再生。
- 参考 [Vite create-vite](https://github.com/vitejs/vite/blob/main/packages/create-vite/src/index.ts) 的脚本相对资源定位方式，采用现有 Node 标准库，不新增依赖。

## Plan

1. 保存当前跟踪文件哈希和原型哈希，增加回归并确认旧实现失败。
2. 修改两个入口的路径定位和分片器写入方式，原样纳入原型快照。
3. 补齐输入、局部命令、输出对应表与维护边界。
4. 运行回归、全量测试、构建和源码不变检查，记录结果。

## Progress

- [x] 核查生成链路及已有保护行为。
- [x] 回归复现和路径修复。
- [x] 文档与输出地图。
- [x] 验证完成。

## Evidence

本地证据放 .artifacts/project-cleanup-20261211-round2/，最终结果在验证后补齐。

测试夹具首次使用 fs.cpSync 递归复制时，在本机 Node 24 的 Windows 扩展路径上报 EIO/Access is denied；沙箱外重试也未成功，尚未进入业务断言。三次未获得有效业务回归后停止原夹具方案，改为明确创建目录并逐文件 copyFileSync，仅复制入口需要的顶层 mjs 和原型输入。该调整不改变生产实现或验收条件。

改用逐文件复制后，两项回归在旧实现上如期失败：局部生成没有更新复制检出目录；分片器读取仓库外文件报 ENOENT。见 before-test.log。问题已复现，按原边界继续实现。

| Check | Command / Method | Result |
|---|---|---|
| 原缺陷复现 | node --test tests/port-paths.test.mjs，修复前两个用例 | 两项均因实际路径问题失败，日志 before-test.log |
| 入口语法 | node --check scripts/port/build-port.mjs；node --check scripts/port/split-prototype.mjs | 通过 |
| 路径回归 | node --test tests/port-paths.test.mjs | 3/3 通过，日志 after-test.log；全量路径用例只运行到输入断言，不执行全量生成 |
| 实际原型分片 | node scripts/port/split-prototype.mjs | 仓库内输入，默认输出 .artifacts/port/split；216 个应用分片、5 个动画模块，拼回自检通过，日志 split.log |
| 输入快照 | 对比仓库内快照与工作区上级原件 SHA256；git check-attr text | 1,936,549 字节，SHA256 相同；HTML text 属性 unset，保留原始行尾 |
| 入口和输出地图 | 对照 14 个 --*-only 参数及各 generate 函数实际输出路径 | 全部局部参数有文档，对应表见 scripts/port/README.md |
| 保护边界 | 初始 2048 个跟踪文件哈希与当前比对 | 只有 7 个计划内脚本/文档变化；1221 个 src、agent、public/cases 文件逐字节不变 |
| Node 全量回归 | pnpm test | 718 项：717 通过、1 跳过、0 失败，退出码 0，日志 node-test.log |
| 生产构建 | pnpm build | Python 包检查、vue-tsc、Vite 构建通过，退出码 0，日志 build.log |
| 差异检查 | git diff --check | 通过；未提交 |
| 文档链接 | 检查所有被编辑 Markdown 的本地链接，并与 HEAD 原文比较 | 本轮新增链接均有效；DECISIONS 中有 6 条既存失效链接，未扩大修复范围 |

详细哈希和链接核对见 verification.json，初始索引见 baseline.json。原型快照 SHA256 为 `431825c32f4007ab0cd006eb19106d88b79e2e10157475e7fa0633e7b4c736f1`。

未在当前产品执行任何局部更新、旧全量生成或 --force；真实写入回归均在独立复制目录内进行。没有浏览器、真实登录、智能体运行或远程部署验收；本轮未改变界面行为。

## Decisions

不抽象新生成框架；保留局部生成参数和全量差异保护，使用脚本位置计算仓库根。原型快照是历史移植输入，不代表当前产品全部业务源码。

## Follow-ups

旧全量生成器与当前手工维护模块的差异仍存在。将全部业务逻辑收回生成器不在本轮范围。

DECISIONS 的六条既存失效链接属于 2026-11-27 的 modeling-conflict-repair、modeling-output-discipline、retained-achievements、achievement-lazy-preview、achievement-viewers、achievement-fullscreen 历史任务，可另行核对归档位置；不补造历史验证记录。
